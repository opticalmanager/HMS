import "server-only";
import { eq, and, desc, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  prescriptions,
  type PrescriptionEntity,
  type NewPrescriptionEntity,
  type PrescriptionTherapyItem,
} from "@/db/schema/prescriptions";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { appointments } from "@/db/schema/appointments";
import { branches } from "@/db/schema/branches";
import { env } from "@/lib/env";
import { fuzzyMatchMedicines } from "@/lib/fuzzy-search";
import { enqueueWebhookEvent } from "./notification-service";
import type { VisitExtraction } from "@/lib/validations/clinical-ai";

export class AlreadyApprovedError extends Error {
  code = "ALREADY_APPROVED";
  status = 409;
  constructor(message = "This prescription is already approved and cannot be modified.") {
    super(message);
    this.name = "AlreadyApprovedError";
  }
}

export class PrescriptionNotFoundError extends Error {
  code = "PRESCRIPTION_NOT_FOUND";
  status = 404;
  constructor(message = "Prescription not found.") {
    super(message);
    this.name = "PrescriptionNotFoundError";
  }
}

export interface GroundedPrescriptionItem {
  spokenName: string;
  brandName: string;
  genericName?: string | null;
  medicineMasterId?: string | null;
  strength?: string | null;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions?: string;
  confidence: number;
  matchScore: number;
  needsReview: boolean;
}

export interface CreateDraftPrescriptionInput {
  organizationId: string;
  branchId?: string | null;
  doctorId: string;
  patientId: string;
  appointmentId?: string | null;
  rawTranscript?: string | null;
  extraction: VisitExtraction;
  groundedItems?: GroundedPrescriptionItem[];
  /** The medicine names were typed or read on screen, so they are saved as they are. */
  namesChecked?: boolean;
  followUpDate?: Date | null;
}

export interface UpdateDraftPrescriptionInput {
  chiefComplaint?: string | null;
  symptomsJson?: string[];
  diagnosis?: string | null;
  items?: GroundedPrescriptionItem[];
  therapiesJson?: PrescriptionTherapyItem[];
  advice?: string | null;
  followUpDate?: Date | null;
  followUpInstructions?: string | null;
}

export class PrescriptionDomainService {
  /**
   * Retrieves a prescription by ID with tenant isolation.
   */
  static async getPrescriptionById(
    organizationId: string,
    prescriptionId: string
  ): Promise<PrescriptionEntity | null> {
    const [row] = await db
      .select()
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.organizationId, organizationId),
          eq(prescriptions.id, prescriptionId)
        )
      )
      .limit(1);

    return row || null;
  }

  /**
   * Lists prescriptions for a clinic with optional filters.
   */
  static async listPrescriptions(
    organizationId: string,
    options: {
      patientId?: string;
      doctorId?: string;
      branchId?: string;
      allowedBranchIds?: string[];
      status?: "DRAFT" | "APPROVED";
      limit?: number;
    } = {}
  ): Promise<PrescriptionEntity[]> {
    if (options.allowedBranchIds && options.allowedBranchIds.length === 0) {
      return [];
    }

    const conditions = [eq(prescriptions.organizationId, organizationId)];

    if (options.patientId) {
      conditions.push(eq(prescriptions.patientId, options.patientId));
    }
    if (options.doctorId) {
      conditions.push(eq(prescriptions.doctorId, options.doctorId));
    }
    if (options.allowedBranchIds) {
      conditions.push(inArray(prescriptions.branchId, options.allowedBranchIds));
    }
    if (options.branchId) {
      if (options.allowedBranchIds && !options.allowedBranchIds.includes(options.branchId)) {
        return [];
      }
      conditions.push(eq(prescriptions.branchId, options.branchId));
    }
    if (options.status) {
      conditions.push(eq(prescriptions.status, options.status));
    }

    const limit = Math.max(1, Math.min(100, options.limit || 50));

    return db
      .select()
      .from(prescriptions)
      .where(and(...conditions))
      .orderBy(desc(prescriptions.createdAt))
      .limit(limit);
  }

  /**
   * Grounds extracted medicine items against the clinic's medicine_master using pg_trgm fuzzy matching.
   * Sets needsReview: true if match score < 0.45 OR confidence < 0.75 OR missing dosage/duration.
   * A weak match never replaces the name, because that would prescribe another medicine. With
   * `namesChecked` the names were read on screen, so only the same name counts as a match.
   */
  static async groundExtractionMedicines(
    organizationId: string,
    medicines: VisitExtraction["medicines"],
    { namesChecked = false } = {}
  ): Promise<GroundedPrescriptionItem[]> {
    const groundedItems: GroundedPrescriptionItem[] = [];

    for (const item of medicines) {
      const matches = await fuzzyMatchMedicines(organizationId, item.spokenName, 1);
      const closest = matches[0] ?? null;
      const matchScore = closest ? closest.score : 0;
      const sameName =
        closest?.brandName.trim().toLowerCase() === item.spokenName.trim().toLowerCase();
      const topMatch = (namesChecked ? sameName : matchScore >= 0.45) ? closest : null;

      const cleanDosage = (item.dosage || "").trim();
      const cleanFrequency = (item.frequency || "").trim();
      const cleanDuration =
        typeof item.durationDays === "number" && Number.isFinite(item.durationDays) && item.durationDays > 0
          ? Math.floor(item.durationDays)
          : 0;
      const confidence = typeof item.confidence === "number" ? item.confidence : 0.9;

      const hasMissingDosage = cleanDosage === "";
      const hasMissingFrequency = cleanFrequency === "";
      const hasMissingDuration = cleanDuration <= 0;
      const lowMatchScore = !topMatch;
      const lowConfidence = confidence < 0.75;

      const needsReview =
        lowMatchScore || lowConfidence || hasMissingDosage || hasMissingFrequency || hasMissingDuration;

      groundedItems.push({
        spokenName: item.spokenName,
        brandName: topMatch ? topMatch.brandName : item.spokenName,
        genericName: topMatch?.genericName || null,
        medicineMasterId: topMatch?.id || null,
        strength: topMatch?.strength || null,
        dosage: cleanDosage,
        frequency: cleanFrequency,
        durationDays: cleanDuration,
        instructions: item.instructions?.trim() || undefined,
        confidence,
        matchScore,
        needsReview,
      });
    }

    return groundedItems;
  }

  /**
   * Creates a draft prescription from structured visit extraction with deterministic grounding.
   * Fuzzy matches extracted medicines against medicine_master.
   * Sets needsReview: true if match score < 0.45 OR confidence < 0.75 OR missing dosage/duration.
   * Always persists with status: "DRAFT" (HITL requirement - Law 4.1).
   */
  static async createDraftPrescription(
    input: CreateDraftPrescriptionInput
  ): Promise<PrescriptionEntity> {
    const { organizationId, doctorId, patientId, appointmentId, rawTranscript, extraction } = input;

    // Resolve branchId deterministically: explicit -> linked appointment -> patient's home branch
    let resolvedBranchId: string | null = input.branchId ?? null;
    if (!resolvedBranchId && appointmentId) {
      const [apptRow] = await db
        .select({ branchId: appointments.branchId })
        .from(appointments)
        .where(and(eq(appointments.organizationId, organizationId), eq(appointments.id, appointmentId)))
        .limit(1);
      resolvedBranchId = apptRow?.branchId ?? null;
    }
    if (!resolvedBranchId) {
      const [ptRow] = await db
        .select({ branchId: patients.branchId })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, patientId)))
        .limit(1);
      resolvedBranchId = ptRow?.branchId ?? null;
    }

    const groundedItems =
      input.groundedItems ?? (await this.groundExtractionMedicines(organizationId, extraction.medicines, {
        namesChecked: input.namesChecked,
      }));

    let followUpDate: Date | null = input.followUpDate ?? null;
    if (input.followUpDate === undefined && extraction.followUpDays && extraction.followUpDays > 0) {
      followUpDate = new Date(Date.now() + extraction.followUpDays * 24 * 60 * 60 * 1000);
    }

    const [created] = await db
      .insert(prescriptions)
      .values({
        organizationId,
        branchId: resolvedBranchId,
        doctorId,
        patientId,
        appointmentId: appointmentId || null,
        status: "DRAFT",
        rawTranscript: rawTranscript || extraction.transcript || null,
        chiefComplaint: extraction.chiefComplaint || null,
        symptomsJson: Array.isArray(extraction.symptoms) ? extraction.symptoms : [],
        diagnosis: extraction.diagnosis || null,
        itemsJson: groundedItems as any,
        therapiesJson: Array.isArray(extraction.therapies)
          ? extraction.therapies.map((t) => ({
              ...(t.itemType ? { itemType: t.itemType } : {}),
              therapyName: t.therapyName,
              frequency: t.frequency || undefined,
              duration: t.duration || undefined,
              instructions: t.instructions || undefined,
              ...(t.fromOpd ? { fromOpd: true } : {}),
            }))
          : [],
        advice: extraction.clinicalAdvice || null,
        followUpDate,
        followUpInstructions: extraction.followUpInstructions || null,
      })
      .returning();

    return created;
  }

  /**
   * Updates a draft prescription. Rejects modification if already approved.
   */
  static async updateDraftPrescription(
    organizationId: string,
    prescriptionId: string,
    updates: UpdateDraftPrescriptionInput
  ): Promise<PrescriptionEntity> {
    const existing = await this.getPrescriptionById(organizationId, prescriptionId);
    if (!existing) {
      throw new PrescriptionNotFoundError();
    }

    if (existing.status === "APPROVED") {
      throw new AlreadyApprovedError();
    }

    const updateValues: Partial<NewPrescriptionEntity> = {
      updatedAt: new Date(),
    };

    if (updates.chiefComplaint !== undefined) updateValues.chiefComplaint = updates.chiefComplaint;
    if (updates.symptomsJson !== undefined) updateValues.symptomsJson = updates.symptomsJson;
    if (updates.diagnosis !== undefined) updateValues.diagnosis = updates.diagnosis;
    if (updates.items !== undefined) updateValues.itemsJson = updates.items as any;
    if (updates.therapiesJson !== undefined) updateValues.therapiesJson = updates.therapiesJson;
    if (updates.advice !== undefined) updateValues.advice = updates.advice;
    if (updates.followUpDate !== undefined) updateValues.followUpDate = updates.followUpDate;
    if (updates.followUpInstructions !== undefined) updateValues.followUpInstructions = updates.followUpInstructions;

    const [updated] = await db
      .update(prescriptions)
      .set(updateValues)
      .where(
        and(
          eq(prescriptions.organizationId, organizationId),
          eq(prescriptions.id, prescriptionId)
        )
      )
      .returning();

    return updated;
  }

  /**
   * Transitions DRAFT prescription to APPROVED status atomically inside a transaction,
   * stamps approvedByUserId and approvedAt, and enqueues prescription.approved into webhook_outbox.
   */
  static async approvePrescription(options: {
    organizationId: string;
    prescriptionId: string;
    approvedByUserId: string;
  }): Promise<PrescriptionEntity> {
    const { organizationId, prescriptionId, approvedByUserId } = options;

    const existing = await this.getPrescriptionById(organizationId, prescriptionId);
    if (!existing) {
      throw new PrescriptionNotFoundError();
    }

    if (existing.status === "APPROVED") {
      throw new AlreadyApprovedError("Prescription is already approved.");
    }

    return await db.transaction(async (tx) => {
      const [approved] = await tx
        .update(prescriptions)
        .set({
          status: "APPROVED",
          approvedByUserId,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(prescriptions.organizationId, organizationId),
            eq(prescriptions.id, prescriptionId),
            eq(prescriptions.status, "DRAFT")
          )
        )
        .returning();

      if (!approved) {
        // Concurrency guard: check if already approved by another worker
        const [current] = await tx
          .select({ status: prescriptions.status })
          .from(prescriptions)
          .where(and(eq(prescriptions.organizationId, organizationId), eq(prescriptions.id, prescriptionId)))
          .limit(1);

        if (current?.status === "APPROVED") {
          throw new AlreadyApprovedError("Prescription is already approved.");
        }
        throw new PrescriptionNotFoundError();
      }

      const [patientRow] = await tx
        .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, approved.patientId)))
        .limit(1);

      const [doctorRow] = await tx
        .select({ fullName: doctors.fullName })
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, approved.doctorId)))
        .limit(1);

      let aptBranchInfo: {
        branchId: string | null;
        branchName: string | null;
        branchCode: string | null;
        branchPhone: string | null;
        appointmentDate: string | null;
        timeSlot: string | null;
        tokenNumber: number | null;
      } = {
        branchId: null,
        branchName: null,
        branchCode: null,
        branchPhone: null,
        appointmentDate: null,
        timeSlot: null,
        tokenNumber: null,
      };

      if (approved.appointmentId) {
        const [aptRow] = await tx
          .select({
            branchId: appointments.branchId,
            appointmentDate: appointments.appointmentDate,
            timeSlot: appointments.timeSlot,
            tokenNumber: appointments.tokenNumber,
            branchName: branches.name,
            branchCode: branches.branchCode,
            branchPhone: branches.phone,
          })
          .from(appointments)
          .leftJoin(branches, eq(appointments.branchId, branches.id))
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              eq(appointments.id, approved.appointmentId)
            )
          )
          .limit(1);

        if (aptRow) {
          aptBranchInfo = {
            branchId: aptRow.branchId,
            branchName: aptRow.branchName,
            branchCode: aptRow.branchCode,
            branchPhone: aptRow.branchPhone,
            appointmentDate: aptRow.appointmentDate,
            timeSlot: aptRow.timeSlot,
            tokenNumber: aptRow.tokenNumber,
          };
        }
      }

      const appBaseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
      const pdfUrl = `${appBaseUrl}/opd?prescriptionId=${approved.id}&print=1`;

      // Enqueue prescription.approved event into webhook_outbox inside same transaction
      await enqueueWebhookEvent(tx, {
        organizationId,
        eventType: "prescription.approved",
        payload: {
          prescriptionId: approved.id,
          doctorId: approved.doctorId,
          doctorName: doctorRow?.fullName ?? null,
          patientId: approved.patientId,
          patientName: patientRow?.fullName ?? null,
          recipientPhone: patientRow?.phoneE164 ?? null,
          appointmentId: approved.appointmentId,
          branchId: aptBranchInfo.branchId,
          branchName: aptBranchInfo.branchName,
          branchCode: aptBranchInfo.branchCode,
          branchPhone: aptBranchInfo.branchPhone,
          appointmentDate: aptBranchInfo.appointmentDate,
          timeSlot: aptBranchInfo.timeSlot,
          tokenNumber: aptBranchInfo.tokenNumber,
          pdfUrl,
          approvedByUserId,
          approvedAt: approved.approvedAt ? approved.approvedAt.toISOString() : new Date().toISOString(),
          diagnosis: approved.diagnosis,
          itemsCount: (approved.itemsJson as any[])?.length || 0,
        },
      });

      return approved;
    });
  }
}
