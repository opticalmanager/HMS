import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { auditLogs } from "@/db/schema/audit";
import {
  patientDocumentFiles,
  patientDocuments,
  type PatientDocumentEntity,
} from "@/db/schema/patient-documents";
import { patients } from "@/db/schema/patients";
import { detectDocumentType, type PatientDocumentCategory } from "@/lib/patient-documents";
import type { ClinicRole } from "@/lib/auth-permissions";
import { PatientDomainError, PatientDomainService } from "./patient-service";

export interface DocumentActor {
  userId: string;
  role: ClinicRole;
  userEmail?: string;
  userName?: string | null;
  /** Doctors and owners may remove anyone's document. Others only their own. */
  canApprove: boolean;
}

/** Postgres "undefined_table": migration 0015 has not been applied to this database. */
export function isMissingTable(error: unknown): boolean {
  for (let e = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === "42P01") return true;
  }
  return false;
}

async function whenSetUp<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isMissingTable(error)) throw error;
    throw new PatientDomainError(
      "Document storage is not switched on for this clinic yet. The database update 0015 is still to be applied.",
      503,
      "NOT_SET_UP"
    );
  }
}

export class PatientDocumentService {
  private static async getPatientBranch(
    organizationId: string,
    patientId: string,
    branchLimit: string[] | null
  ): Promise<string | null> {
    const [patient] = await db
      .select({ branchId: patients.branchId })
      .from(patients)
      .where(and(eq(patients.organizationId, organizationId), eq(patients.id, patientId)))
      .limit(1);
    if (!patient) throw new PatientDomainError("Patient not found", 404, "NOT_FOUND");
    await PatientDomainService.assertPatientInBranches(
      db,
      organizationId,
      patientId,
      patient.branchId,
      branchLimit
    );
    return patient.branchId;
  }

  private static async getOpenDocument(
    organizationId: string,
    documentId: string,
    branchLimit: string[] | null
  ): Promise<PatientDocumentEntity> {
    const [row] = await db
      .select()
      .from(patientDocuments)
      .where(
        and(
          eq(patientDocuments.organizationId, organizationId),
          eq(patientDocuments.id, documentId),
          isNull(patientDocuments.removedAt)
        )
      )
      .limit(1);
    if (!row) throw new PatientDomainError("Document not found", 404, "NOT_FOUND");
    await this.getPatientBranch(organizationId, row.patientId, branchLimit);
    return row;
  }

  static async list(
    organizationId: string,
    patientId: string,
    branchLimit: string[] | null
  ): Promise<PatientDocumentEntity[]> {
    return whenSetUp(async () => {
      await this.getPatientBranch(organizationId, patientId, branchLimit);
      return db
        .select()
        .from(patientDocuments)
        .where(
          and(
            eq(patientDocuments.organizationId, organizationId),
            eq(patientDocuments.patientId, patientId),
            isNull(patientDocuments.removedAt)
          )
        )
        .orderBy(desc(patientDocuments.createdAt))
        .limit(200);
    });
  }

  /** Stores the file. The same file sent twice for a patient is kept once. */
  static async add(
    organizationId: string,
    input: {
      patientId: string;
      appointmentId: string | null;
      title: string;
      category: PatientDocumentCategory;
      notes: string | null;
      content: Buffer;
    },
    branchLimit: string[] | null,
    actor: DocumentActor
  ): Promise<{ document: PatientDocumentEntity; alreadySaved: boolean }> {
    const mimeType = detectDocumentType(input.content);
    if (!mimeType) {
      throw new PatientDomainError(
        "This file type cannot be saved. Use a PDF, PNG, JPG, WebP or DICOM file.",
        400,
        "UNSUPPORTED_FILE"
      );
    }
    const sha256 = createHash("sha256").update(input.content).digest("hex");

    return whenSetUp(async () => {
      const patientBranchId = await this.getPatientBranch(
        organizationId,
        input.patientId,
        branchLimit
      );
      let branchId = patientBranchId;
      if (input.appointmentId) {
        const [visit] = await db
          .select({ branchId: appointments.branchId })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              eq(appointments.id, input.appointmentId),
              eq(appointments.patientId, input.patientId)
            )
          )
          .limit(1);
        if (!visit) {
          throw new PatientDomainError("The visit is not this patient's", 400, "WRONG_VISIT");
        }
        branchId = visit.branchId ?? patientBranchId;
      }

      return db.transaction(async (tx) => {
        // Two clicks, or a retry after a lost answer, must not store the file twice.
        await tx
          .select({ id: patients.id })
          .from(patients)
          .where(and(eq(patients.organizationId, organizationId), eq(patients.id, input.patientId)))
          .for("update");
        const [same] = await tx
          .select()
          .from(patientDocuments)
          .where(
            and(
              eq(patientDocuments.organizationId, organizationId),
              eq(patientDocuments.patientId, input.patientId),
              eq(patientDocuments.sha256, sha256),
              isNull(patientDocuments.removedAt)
            )
          )
          .limit(1);
        if (same) return { document: same, alreadySaved: true };

        const [document] = await tx
          .insert(patientDocuments)
          .values({
            organizationId,
            branchId,
            patientId: input.patientId,
            appointmentId: input.appointmentId,
            title: input.title,
            category: input.category,
            notes: input.notes,
            mimeType,
            sizeBytes: input.content.length,
            sha256,
            uploadedByUserId: actor.userId,
            uploadedByName: actor.userName || null,
          })
          .returning();
        await tx
          .insert(patientDocumentFiles)
          .values({ documentId: document.id, organizationId, content: input.content });
        await tx.insert(auditLogs).values({
          ...this.auditEntry(organizationId, document, actor),
          action: "PATIENT_DOCUMENT_ADDED",
        });
        return { document, alreadySaved: false };
      });
    });
  }

  static async getFile(
    organizationId: string,
    documentId: string,
    branchLimit: string[] | null
  ): Promise<{ document: PatientDocumentEntity; content: Buffer }> {
    return whenSetUp(async () => {
      const document = await this.getOpenDocument(organizationId, documentId, branchLimit);
      const [file] = await db
        .select({ content: patientDocumentFiles.content })
        .from(patientDocumentFiles)
        .where(
          and(
            eq(patientDocumentFiles.organizationId, organizationId),
            eq(patientDocumentFiles.documentId, documentId)
          )
        )
        .limit(1);
      if (!file) throw new PatientDomainError("Document not found", 404, "NOT_FOUND");
      return { document, content: file.content };
    });
  }

  /** Hides the document from the record. The file itself is kept. */
  static async remove(
    organizationId: string,
    documentId: string,
    branchLimit: string[] | null,
    actor: DocumentActor
  ): Promise<void> {
    await whenSetUp(async () => {
      const document = await this.getOpenDocument(organizationId, documentId, branchLimit);
      if (!canRemoveDocument(document, actor)) {
        throw new PatientDomainError(
          "Only the person who added this document, or a doctor, can remove it",
          403,
          "FORBIDDEN"
        );
      }
      await db.transaction(async (tx) => {
        await tx
          .update(patientDocuments)
          .set({ removedAt: new Date(), removedByUserId: actor.userId })
          .where(
            and(
              eq(patientDocuments.organizationId, organizationId),
              eq(patientDocuments.id, documentId)
            )
          );
        await tx.insert(auditLogs).values({
          ...this.auditEntry(organizationId, document, actor),
          action: "PATIENT_DOCUMENT_REMOVED",
        });
      });
    });
  }

  private static auditEntry(
    organizationId: string,
    document: PatientDocumentEntity,
    actor: DocumentActor
  ) {
    return {
      organizationId,
      branchId: document.branchId,
      actorUserId: actor.userId,
      userEmail: actor.userEmail || "staff@clinic.local",
      userRole: actor.role,
      module: "opd",
      entityType: "patient",
      entityId: document.patientId,
      newData: { documentId: document.id, title: document.title, category: document.category },
    };
  }
}

export function canRemoveDocument(
  document: Pick<PatientDocumentEntity, "uploadedByUserId">,
  actor: Pick<DocumentActor, "userId" | "canApprove">
): boolean {
  return actor.canApprove || document.uploadedByUserId === actor.userId;
}
