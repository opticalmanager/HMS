import "server-only";
import { eq, and, asc, desc, lte, gte, lt, gt, or, isNull, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { waitlistEntries, type WaitlistEntryEntity } from "@/db/schema/waitlist";
import { branches } from "@/db/schema/branches";
import { patients } from "@/db/schema/patients";
import { doctors, doctorBranchAssignments } from "@/db/schema/doctors";
import { appointmentTypes, type AppointmentTypeEntity } from "@/db/schema/appointment-types";
import { appointments } from "@/db/schema/appointments";
import { clinicHolidays, doctorSlotBlocks } from "@/db/schema/schedules";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { enquiryTickets } from "@/db/schema/enquiry-tickets";
import { isPractitionerEligibleForType } from "./appointment-type-service";
import { enqueueWebhookEvent } from "./notification-service";
import { env } from "@/lib/env";
import type { ClinicRole } from "@/lib/auth-permissions";

export class WaitlistDomainError extends Error {
  code: string;
  status: number;
  constructor(message: string, status = 400, code = "WAITLIST_ERROR") {
    super(message);
    this.name = "WaitlistDomainError";
    this.status = status;
    this.code = code;
  }
}

export interface WaitlistEntryWithDetails extends WaitlistEntryEntity {
  patientName?: string | null;
  patientPhone?: string | null;
  patientUhid?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  preferredDoctorName?: string | null;
  offeredDoctorName?: string | null;
  appointmentTypeName?: string | null;
}

export interface FreedSlotContext {
  branchId: string | null;
  doctorId: string;
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string; // HH:mm
  slotStart: Date | null;
  slotEnd: Date | null;
  freedFromAppointmentId?: string | null;
  now?: Date;
}

function getTimeWindowForTimeSlot(
  timeSlot: string
): "MORNING" | "AFTERNOON" | "EVENING" {
  const [hhStr] = (timeSlot || "09:30").split(":");
  const hour = parseInt(hhStr, 10) || 9;
  if (hour < 12) return "MORNING";
  if (hour < 16) return "AFTERNOON";
  return "EVENING";
}

function priorityRank(priority: WaitlistEntryEntity["priority"]): number {
  if (priority === "emergency") return 0;
  if (priority === "urgent") return 1;
  return 2;
}

function formatDisplayTime(date: Date, timeZone: string): string {
  return date.toLocaleTimeString("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export class WaitlistService {
  static async addToWaitlist(
    clinicId: string,
    input: {
      branchId: string;
      patientId: string;
      appointmentTypeId?: string | null;
      preferredDoctorId?: string | null;
      preferredDateStart: string;
      preferredDateEnd: string;
      preferredTimeWindow?: WaitlistEntryEntity["preferredTimeWindow"];
      priority?: WaitlistEntryEntity["priority"];
      channel?: WaitlistEntryEntity["channel"];
      enquiryTicketId?: string | null;
      hasReferral?: boolean;
      referralSource?: string | null;
      referringDoctorName?: string | null;
      chiefComplaints?: string | null;
      notes?: string | null;
    },
    actor?: { userId: string; role: ClinicRole }
  ): Promise<WaitlistEntryEntity> {
    if (input.preferredDateStart > input.preferredDateEnd) {
      throw new WaitlistDomainError(
        "preferredDateStart must be on or before preferredDateEnd.",
        400,
        "INVALID_DATE_RANGE"
      );
    }

    if (input.referralSource === "DOCTOR_REFERRAL" && !input.referringDoctorName?.trim()) {
      throw new WaitlistDomainError(
        "Referring Doctor Name is mandatory when Referral Source is Doctor Referral.",
        400,
        "REFERRING_DOCTOR_REQUIRED"
      );
    }

    const [branchRow] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, clinicId), eq(branches.id, input.branchId)))
      .limit(1);
    if (!branchRow || !branchRow.isActive) {
      throw new WaitlistDomainError("Selected branch is invalid or inactive.", 400, "INVALID_BRANCH");
    }

    const [patientRow] = await db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        phoneE164: patients.phoneE164,
        communicationConsent: patients.communicationConsent,
        mergedIntoPatientId: patients.mergedIntoPatientId,
      })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, input.patientId)))
      .limit(1);
    if (!patientRow || patientRow.mergedIntoPatientId) {
      throw new WaitlistDomainError("Selected patient does not belong to this clinic.", 400, "INVALID_PATIENT");
    }
    if (patientRow.communicationConsent === false) {
      throw new WaitlistDomainError(
        "Patient communication consent is required for waitlist WhatsApp alerts.",
        400,
        "COMMUNICATION_CONSENT_REQUIRED"
      );
    }

    let atRow: AppointmentTypeEntity | null = null;
    if (input.appointmentTypeId) {
      const [foundAt] = await db
        .select()
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.organizationId, clinicId),
            eq(appointmentTypes.id, input.appointmentTypeId),
            eq(appointmentTypes.isActive, true)
          )
        )
        .limit(1);
      if (!foundAt) {
        throw new WaitlistDomainError("Selected appointment type is invalid or inactive.", 400, "INVALID_APPOINTMENT_TYPE");
      }
      if (foundAt.allowedBranchIds.length > 0 && !foundAt.allowedBranchIds.includes(input.branchId)) {
        throw new WaitlistDomainError(
          `${foundAt.name} is not offered at ${branchRow.name}.`,
          400,
          "BRANCH_NOT_ELIGIBLE"
        );
      }
      atRow = foundAt;
    }

    if (input.preferredDoctorId) {
      const [docRow] = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, input.preferredDoctorId)))
        .limit(1);
      if (!docRow || !docRow.isActive) {
        throw new WaitlistDomainError("Preferred practitioner is inactive or invalid.", 400, "INVALID_DOCTOR");
      }
      const docAssignments = await db
        .select()
        .from(doctorBranchAssignments)
        .where(
          and(
            eq(doctorBranchAssignments.organizationId, clinicId),
            eq(doctorBranchAssignments.doctorId, docRow.id)
          )
        );
      const branchAssign = docAssignments.find((a) => a.branchId === input.branchId) || null;
      if (branchAssign) {
        if (!branchAssign.isActive || branchAssign.assignmentMode === "UNAVAILABLE") {
          throw new WaitlistDomainError(
            `${docRow.fullName} is not available at ${branchRow.name}.`,
            400,
            "DOCTOR_UNAVAILABLE_AT_BRANCH"
          );
        }
      } else if (docAssignments.length > 0) {
        throw new WaitlistDomainError(
          `${docRow.fullName} is not assigned to ${branchRow.name}.`,
          400,
          "DOCTOR_NOT_ASSIGNED_TO_BRANCH"
        );
      }
      if (atRow) {
        const eligible = isPractitionerEligibleForType({
          appointmentType: atRow,
          doctor: docRow,
          assignment: branchAssign,
          branchId: input.branchId,
        });
        if (!eligible) {
          throw new WaitlistDomainError(
            `${docRow.fullName} is not eligible for ${atRow.name} at ${branchRow.name}.`,
            400,
            "PRACTITIONER_NOT_ELIGIBLE"
          );
        }
      }
    }

    const providedEnquiryTicketId = input.enquiryTicketId?.trim() || null;
    if (providedEnquiryTicketId) {
      const [ticketRow] = await db
        .select({ id: enquiryTickets.id })
        .from(enquiryTickets)
        .where(
          and(
            eq(enquiryTickets.organizationId, clinicId),
            eq(enquiryTickets.id, providedEnquiryTicketId)
          )
        )
        .limit(1);
      if (!ticketRow) {
        throw new WaitlistDomainError(
          "Selected enquiry ticket does not belong to this clinic.",
          400,
          "INVALID_ENQUIRY_TICKET"
        );
      }
    }

    return await db.transaction(async (tx) => {
      const [entry] = await tx
        .insert(waitlistEntries)
        .values({
          organizationId: clinicId,
          branchId: input.branchId,
          patientId: input.patientId,
          appointmentTypeId: input.appointmentTypeId || null,
          preferredDoctorId: input.preferredDoctorId || null,
          preferredDateStart: input.preferredDateStart,
          preferredDateEnd: input.preferredDateEnd,
          preferredTimeWindow: input.preferredTimeWindow || "ANY",
          priority: input.priority || "normal",
          channel: input.channel || "WEB",
          enquiryTicketId: input.enquiryTicketId || null,
          hasReferral: Boolean(input.hasReferral || input.referralSource === "DOCTOR_REFERRAL"),
          referralSource: input.referralSource || null,
          referringDoctorName: input.referringDoctorName?.trim() || null,
          chiefComplaints: input.chiefComplaints?.trim() || null,
          notes: input.notes?.trim() || null,
          status: "WAITING",
          createdByUserId: actor?.userId || null,
        })
        .returning();

      if (input.enquiryTicketId) {
        await tx
          .update(enquiryTickets)
          .set({
            status: "WAITLISTED",
            waitlistEntryId: entry.id,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(enquiryTickets.organizationId, clinicId),
              eq(enquiryTickets.id, input.enquiryTicketId)
            )
          );
      }

      await enqueueWebhookEvent(tx, {
        organizationId: clinicId,
        eventType: "waitlist.joined",
        payload: {
          waitlistEntryId: entry.id,
          branchId: entry.branchId,
          patientId: entry.patientId,
          patientName: patientRow.fullName,
          recipientPhone: patientRow.phoneE164,
          preferredDateStart: entry.preferredDateStart,
          preferredDateEnd: entry.preferredDateEnd,
          preferredTimeWindow: entry.preferredTimeWindow,
        },
      });

      return entry;
    });
  }

  static async listWaitlistEntries(
    clinicId: string,
    filters: {
      branchId?: string;
      status?: string;
      limit?: number;
    } = {}
  ): Promise<WaitlistEntryWithDetails[]> {
    const conds = [eq(waitlistEntries.organizationId, clinicId)];
    if (filters.branchId && filters.branchId !== "all") {
      conds.push(eq(waitlistEntries.branchId, filters.branchId));
    }
    if (filters.status && filters.status !== "all") {
      conds.push(eq(waitlistEntries.status, filters.status as WaitlistEntryEntity["status"]));
    }

    const rows = await db
      .select({
        entry: waitlistEntries,
        patientName: patients.fullName,
        patientPhone: patients.phone,
        patientUhid: patients.uhid,
        branchName: branches.name,
        branchCode: branches.branchCode,
        appointmentTypeName: appointmentTypes.name,
      })
      .from(waitlistEntries)
      .leftJoin(patients, eq(waitlistEntries.patientId, patients.id))
      .leftJoin(branches, eq(waitlistEntries.branchId, branches.id))
      .leftJoin(appointmentTypes, eq(waitlistEntries.appointmentTypeId, appointmentTypes.id))
      .where(and(...conds))
      .orderBy(desc(waitlistEntries.createdAt))
      .limit(Math.max(1, Math.min(200, filters.limit ?? 100)));

    const clinicDoctors = await db
      .select({ id: doctors.id, fullName: doctors.fullName })
      .from(doctors)
      .where(eq(doctors.organizationId, clinicId));
    const docMap = new Map(clinicDoctors.map((d) => [d.id, d.fullName]));

    return rows.map((r) => ({
      ...r.entry,
      patientName: r.patientName,
      patientPhone: r.patientPhone,
      patientUhid: r.patientUhid,
      branchName: r.branchName,
      branchCode: r.branchCode,
      appointmentTypeName: r.appointmentTypeName,
      preferredDoctorName: r.entry.preferredDoctorId
        ? docMap.get(r.entry.preferredDoctorId) ?? null
        : null,
      offeredDoctorName: r.entry.offeredDoctorId
        ? docMap.get(r.entry.offeredDoctorId) ?? null
        : null,
    }));
  }

  static async cancelWaitlistEntry(
    clinicId: string,
    waitlistId: string,
    reason?: string
  ): Promise<WaitlistEntryEntity | null> {
    const [updated] = await db
      .update(waitlistEntries)
      .set({
        status: "CANCELLED",
        notes: reason?.trim() || undefined,
        updatedAt: new Date(),
      })
      .where(
        and(eq(waitlistEntries.organizationId, clinicId), eq(waitlistEntries.id, waitlistId))
      )
      .returning();

    return updated || null;
  }

  /**
   * Auto-cascades a freed slot to the highest-priority FIFO eligible WAITING patient
   * on the branch waitlist, locking a 2-hour confirmation offer and queuing a WhatsApp prompt.
   */
  static async triggerCascadeForFreedSlot(
    executor: typeof db | any,
    clinicId: string,
    freed: FreedSlotContext
  ): Promise<WaitlistEntryEntity | null> {
    if (!freed.branchId || !freed.slotStart || !freed.slotEnd) {
      return null;
    }
    const client = executor || db;
    const now = freed.now ?? new Date();

    // Do not offer past slots
    if (freed.slotStart.getTime() <= now.getTime()) {
      return null;
    }

    // 1. Verify branch is not closed on freed.appointmentDate (holiday/emergency closure)
    const [holiday] = await client
      .select({ id: clinicHolidays.id })
      .from(clinicHolidays)
      .where(
        and(
          eq(clinicHolidays.organizationId, clinicId),
          eq(clinicHolidays.holidayDate, freed.appointmentDate),
          eq(clinicHolidays.isActive, true),
          or(eq(clinicHolidays.branchId, freed.branchId), isNull(clinicHolidays.branchId))!
        )
      )
      .limit(1);
    if (holiday) {
      return null;
    }

    // 2. Verify doctor exists & fetch branch assignment
    const [docRow] = await client
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, freed.doctorId)))
      .limit(1);
    if (!docRow || !docRow.isActive) {
      return null;
    }

    const [assignRow] = await client
      .select()
      .from(doctorBranchAssignments)
      .where(
        and(
          eq(doctorBranchAssignments.organizationId, clinicId),
          eq(doctorBranchAssignments.doctorId, freed.doctorId),
          eq(doctorBranchAssignments.branchId, freed.branchId)
        )
      )
      .limit(1);

    if (assignRow && (!assignRow.isActive || assignRow.assignmentMode === "UNAVAILABLE")) {
      return null;
    }

    // 3. Verify freed base slot isn't covered by a doctor_slot_block or another active appointment
    const [blockingBlock] = await client
      .select({ id: doctorSlotBlocks.id })
      .from(doctorSlotBlocks)
      .where(
        and(
          eq(doctorSlotBlocks.organizationId, clinicId),
          eq(doctorSlotBlocks.doctorId, freed.doctorId),
          lt(doctorSlotBlocks.startAt, freed.slotEnd),
          gt(doctorSlotBlocks.endAt, freed.slotStart),
          or(eq(doctorSlotBlocks.branchId, freed.branchId), isNull(doctorSlotBlocks.branchId))!
        )
      )
      .limit(1);
    if (blockingBlock) {
      return null;
    }

    const [conflictingApt] = await client
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, clinicId),
          eq(appointments.doctorId, freed.doctorId),
          inArray(appointments.status, [
            "pending_approval",
            "scheduled",
            "arrived",
            "in_consultation",
          ]),
          lt(appointments.slotStart, freed.slotEnd),
          gt(
            sql`COALESCE(${appointments.slotEnd}, ${appointments.slotStart} + (COALESCE(${appointments.durationMinutes}, 15) + COALESCE(${appointments.bufferMinutes}, 0)) * INTERVAL '1 minute')`,
            freed.slotStart.toISOString()
          )
        )
      )
      .limit(1);
    if (conflictingApt) {
      return null;
    }

    // 4. Query WAITING candidates at this branch whose date range includes freed.appointmentDate
    const candidates: WaitlistEntryEntity[] = await client
      .select()
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.organizationId, clinicId),
          eq(waitlistEntries.branchId, freed.branchId),
          eq(waitlistEntries.status, "WAITING"),
          lte(waitlistEntries.preferredDateStart, freed.appointmentDate),
          gte(waitlistEntries.preferredDateEnd, freed.appointmentDate),
          or(
            isNull(waitlistEntries.preferredDoctorId),
            eq(waitlistEntries.preferredDoctorId, freed.doctorId)
          )!
        )
      )
      .orderBy(asc(waitlistEntries.createdAt));

    if (candidates.length === 0) {
      return null;
    }

    // Sort by priority (emergency > urgent > normal), then FIFO createdAt
    candidates.sort((a, b) => {
      const pDiff = priorityRank(a.priority) - priorityRank(b.priority);
      if (pDiff !== 0) return pDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    const freedWindow = getTimeWindowForTimeSlot(freed.timeSlot);
    const typeIds = Array.from(
      new Set(candidates.map((c) => c.appointmentTypeId).filter(Boolean) as string[])
    );
    const typeMap = new Map<string, AppointmentTypeEntity>();
    if (typeIds.length > 0) {
      const typeRows: AppointmentTypeEntity[] = await client
        .select()
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.organizationId, clinicId),
            inArray(appointmentTypes.id, typeIds)
          )
        );
      for (const t of typeRows) {
        typeMap.set(t.id, t);
      }
    }

    const [branchInfo] = await client
      .select({ name: branches.name, branchCode: branches.branchCode, timezone: branches.timezone })
      .from(branches)
      .where(eq(branches.id, freed.branchId))
      .limit(1);
    const [profile] = await client
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, clinicId))
      .limit(1);
    const timeZone = branchInfo?.timezone || profile?.timezone || "Asia/Kolkata";

    for (const candidate of candidates) {
      if (
        candidate.preferredTimeWindow !== "ANY" &&
        candidate.preferredTimeWindow !== freedWindow
      ) {
        continue;
      }

      const [candPat] = await client
        .select({
          id: patients.id,
          fullName: patients.fullName,
          phoneE164: patients.phoneE164,
          communicationConsent: patients.communicationConsent,
          mergedIntoPatientId: patients.mergedIntoPatientId,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, candidate.patientId)))
        .limit(1);

      if (!candPat || candPat.mergedIntoPatientId || candPat.communicationConsent === false) {
        continue;
      }

      let candidateSlotEnd = freed.slotEnd;
      if (candidate.appointmentTypeId) {
        const at = typeMap.get(candidate.appointmentTypeId);
        if (!at || !at.isActive) continue;
        if (at.allowedBranchIds.length > 0 && !at.allowedBranchIds.includes(freed.branchId)) {
          continue;
        }
        const eligible = isPractitionerEligibleForType({
          appointmentType: at,
          doctor: docRow,
          assignment: assignRow || null,
          branchId: freed.branchId,
        });
        if (!eligible) continue;

        if (at.requiresReferral && !candidate.hasReferral) continue;

        if (at.requiresExistingPatient || (at.allowExistingOrReferral && !candidate.hasReferral)) {
          const [priorVisit] = await client
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.patientId, candidate.patientId),
                inArray(appointments.status, [
                  "pending_approval",
                  "scheduled",
                  "arrived",
                  "in_consultation",
                  "completed",
                ])
              )
            )
            .limit(1);
          if (!priorVisit) continue;
        }

        const neededEnd = new Date(
          freed.slotStart.getTime() + (at.durationMinutes + (at.bufferAfterMinutes || 0)) * 60_000
        );
        if (neededEnd.getTime() > freed.slotEnd.getTime()) {
          // Verify extended duration doesn't collide with blocks or active appointments
          const [extBlock] = await client
            .select({ id: doctorSlotBlocks.id })
            .from(doctorSlotBlocks)
            .where(
              and(
                eq(doctorSlotBlocks.organizationId, clinicId),
                eq(doctorSlotBlocks.doctorId, freed.doctorId),
                lt(doctorSlotBlocks.startAt, neededEnd),
                gt(doctorSlotBlocks.endAt, freed.slotStart)
              )
            )
            .limit(1);
          if (extBlock) continue;

          const [extApt] = await client
            .select({ id: appointments.id })
            .from(appointments)
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.doctorId, freed.doctorId),
                inArray(appointments.status, [
                  "pending_approval",
                  "scheduled",
                  "arrived",
                  "in_consultation",
                ]),
                lt(appointments.slotStart, neededEnd),
                gt(
                  sql`COALESCE(${appointments.slotEnd}, ${appointments.slotStart} + (COALESCE(${appointments.durationMinutes}, 15) + COALESCE(${appointments.bufferMinutes}, 0)) * INTERVAL '1 minute')`,
                  freed.slotStart.toISOString()
                )
              )
            )
            .limit(1);
          if (extApt) continue;
        }
        candidateSlotEnd = neededEnd;
      }

      const offerExpiresAt = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      const [claimed] = await client
        .update(waitlistEntries)
        .set({
          status: "OFFERED",
          offeredAppointmentDate: freed.appointmentDate,
          offeredTimeSlot: freed.timeSlot,
          offeredSlotStart: freed.slotStart,
          offeredSlotEnd: candidateSlotEnd,
          offeredDoctorId: freed.doctorId,
          offeredFromAppointmentId: freed.freedFromAppointmentId || null,
          offerSentAt: now,
          offerExpiresAt,
          offerReplyCode: "YES",
          cascadeAttemptCount: sql`${waitlistEntries.cascadeAttemptCount} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(waitlistEntries.organizationId, clinicId),
            eq(waitlistEntries.id, candidate.id),
            eq(waitlistEntries.status, "WAITING")
          )
        )
        .returning();

      if (!claimed) {
        continue;
      }

      const [pat] = await client
        .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
        .from(patients)
        .where(eq(patients.id, claimed.patientId))
        .limit(1);

      await enqueueWebhookEvent(client, {
        organizationId: clinicId,
        eventType: "waitlist.slot_offered",
        payload: {
          waitlistEntryId: claimed.id,
          branchId: claimed.branchId,
          branchCode: branchInfo?.branchCode ?? null,
          branchName: branchInfo?.name ?? null,
          doctorId: freed.doctorId,
          doctorName: docRow.fullName,
          patientId: claimed.patientId,
          patientName: pat?.fullName ?? null,
          recipientPhone: pat?.phoneE164 ?? null,
          offeredAppointmentDate: freed.appointmentDate,
          offeredTimeSlot: freed.timeSlot,
          localDisplay: formatDisplayTime(freed.slotStart, timeZone),
          offerExpiresAt: offerExpiresAt.toISOString(),
          replyInstruction: "Slot open - reply YES to confirm within 2 hours",
        },
      });

      return claimed;
    }

    return null;
  }

  /**
   * Confirms a 2-hour waitlist offer (e.g. patient replies YES via WhatsApp or staff confirms),
   * creating the appointment atomically and transitioning waitlist status to CONFIRMED.
   */
  static async confirmWaitlistOffer(
    clinicId: string,
    waitlistId: string,
    options: {
      replyCode?: string;
      idempotencyKey?: string;
      actor?: { userId: string; role: ClinicRole; userEmail?: string };
      now?: Date;
    } = {}
  ) {
    const now = options.now ?? new Date();
    const reply = (options.replyCode || "YES").trim().toUpperCase();
    if (reply !== "YES" && reply !== "CONFIRM") {
      throw new WaitlistDomainError(
        "Invalid confirmation reply code. Reply YES to confirm the offered slot.",
        400,
        "INVALID_REPLY_CODE"
      );
    }

    const [entry] = await db
      .select()
      .from(waitlistEntries)
      .where(
        and(eq(waitlistEntries.organizationId, clinicId), eq(waitlistEntries.id, waitlistId))
      )
      .limit(1);

    if (!entry) {
      return null;
    }

    if (entry.status === "CONFIRMED" && entry.confirmedAppointmentId) {
      const [existingApt] = await db
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.id, entry.confirmedAppointmentId)
          )
        )
        .limit(1);
      return { waitlistEntry: entry, appointment: existingApt || null, isDuplicate: true };
    }

    if (entry.status !== "OFFERED") {
      throw new WaitlistDomainError(
        `Waitlist entry is in '${entry.status}' status and cannot be confirmed.`,
        409,
        "WAITLIST_NOT_OFFERED"
      );
    }

    if (entry.offerExpiresAt && entry.offerExpiresAt.getTime() <= now.getTime()) {
      // Offer has expired: expire and cascade immediately to next patient!
      await this.expireSingleOfferAndCascade(clinicId, entry, now);
      throw new WaitlistDomainError(
        "This 2-hour waitlist offer has expired and the slot has been offered to the next patient on the waitlist.",
        409,
        "WAITLIST_OFFER_EXPIRED"
      );
    }

    if (!entry.offeredDoctorId || !entry.offeredAppointmentDate || !entry.offeredTimeSlot) {
      throw new WaitlistDomainError("Waitlist offer slot details are incomplete.", 400, "INCOMPLETE_OFFER");
    }

    let department = "Optometry Consultation";
    if (entry.appointmentTypeId) {
      const [at] = await db
        .select({ name: appointmentTypes.name })
        .from(appointmentTypes)
        .where(eq(appointmentTypes.id, entry.appointmentTypeId))
        .limit(1);
      if (at) department = at.name;
    }

    const { AppointmentDomainService, SlotConflictError, SlotBlockedError } = await import(
      "./appointment-service"
    );
    let appointmentResult: { appointment: typeof appointments.$inferSelect; isDuplicate?: boolean };
    try {
      appointmentResult = await AppointmentDomainService.createAppointment(
        clinicId,
        {
          patientId: entry.patientId,
          doctorId: entry.offeredDoctorId,
          branchId: entry.branchId,
          appointmentTypeId: entry.appointmentTypeId,
          department,
          appointmentDate: entry.offeredAppointmentDate,
          timeSlot: entry.offeredTimeSlot,
          slotStart: entry.offeredSlotStart,
          slotEnd: entry.offeredSlotEnd,
          source:
            entry.channel === "WHATSAPP"
              ? "WHATSAPP"
              : entry.channel === "VOICE_DOGRAH"
              ? "VOICE_DOGRAH"
              : "WEB",
          bookingChannel: entry.channel,
          enquiryTicketId: entry.enquiryTicketId,
          waitlistEntryId: entry.id,
          idempotencyKey:
            options.idempotencyKey || `waitlist:${entry.id}:${entry.cascadeAttemptCount}`,
          hasReferral: entry.hasReferral,
          referralSource: entry.referralSource,
          referringDoctorName: entry.referringDoctorName,
          priority: entry.priority,
          chiefComplaints: entry.chiefComplaints,
          enforceAdvanceNotice: false, // Freed waitlist slots may fall inside normal advance notice windows
          now,
        },
        options.actor
      );
    } catch (err) {
      if (err instanceof SlotConflictError || err instanceof SlotBlockedError) {
        // Restore waitlist entry back to WAITING so patient does not lose FIFO place
        await db
          .update(waitlistEntries)
          .set({
            status: "WAITING",
            offeredAppointmentDate: null,
            offeredTimeSlot: null,
            offeredSlotStart: null,
            offeredSlotEnd: null,
            offeredDoctorId: null,
            offeredFromAppointmentId: null,
            offerSentAt: null,
            offerExpiresAt: null,
            updatedAt: now,
          })
          .where(and(eq(waitlistEntries.organizationId, clinicId), eq(waitlistEntries.id, entry.id)));
      }
      throw err;
    }
    const { appointment } = appointmentResult;

    const [confirmedEntry] = await db
      .update(waitlistEntries)
      .set({
        status: "CONFIRMED",
        enquiryTicketId: entry.enquiryTicketId || appointment.enquiryTicketId || null,
        confirmedAppointmentId: appointment.id,
        confirmedAt: now,
        updatedAt: now,
      })
      .where(and(eq(waitlistEntries.organizationId, clinicId), eq(waitlistEntries.id, entry.id)))
      .returning();

    if (entry.enquiryTicketId) {
      await db
        .update(enquiryTickets)
        .set({
          status: "CONVERTED",
          appointmentId: appointment.id,
          updatedAt: now,
        })
        .where(
          and(
            eq(enquiryTickets.organizationId, clinicId),
            eq(enquiryTickets.id, entry.enquiryTicketId)
          )
        );
    }

    return { waitlistEntry: confirmedEntry, appointment, isDuplicate: false };
  }

  private static async expireSingleOfferAndCascade(
    clinicId: string,
    entry: WaitlistEntryEntity,
    now: Date
  ): Promise<WaitlistEntryEntity | null> {
    const [expired] = await db
      .update(waitlistEntries)
      .set({
        status: "EXPIRED",
        updatedAt: now,
      })
      .where(
        and(
          eq(waitlistEntries.organizationId, clinicId),
          eq(waitlistEntries.id, entry.id),
          eq(waitlistEntries.status, "OFFERED")
        )
      )
      .returning();

    if (!expired) return null;

    const [expPat] = await db
      .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, expired.patientId)))
      .limit(1);

    const [expBranch] = await db
      .select({ name: branches.name, branchCode: branches.branchCode, phone: branches.phone })
      .from(branches)
      .where(and(eq(branches.organizationId, clinicId), eq(branches.id, expired.branchId)))
      .limit(1);

    const bookingLink = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/appointments`;

    await enqueueWebhookEvent(db, {
      organizationId: clinicId,
      eventType: "waitlist.offer_expired",
      payload: {
        waitlistEntryId: expired.id,
        branchId: expired.branchId,
        branchName: expBranch?.name ?? null,
        branchCode: expBranch?.branchCode ?? null,
        branchPhone: expBranch?.phone ?? null,
        patientId: expired.patientId,
        patientName: expPat?.fullName ?? null,
        recipientPhone: expPat?.phoneE164 ?? null,
        offeredAppointmentDate: expired.offeredAppointmentDate,
        offeredTimeSlot: expired.offeredTimeSlot,
        bookingLink,
      },
    });

    if (
      expired.offeredDoctorId &&
      expired.offeredAppointmentDate &&
      expired.offeredTimeSlot &&
      expired.offeredSlotStart &&
      expired.offeredSlotEnd
    ) {
      return await this.triggerCascadeForFreedSlot(db, clinicId, {
        branchId: expired.branchId,
        doctorId: expired.offeredDoctorId,
        appointmentDate: expired.offeredAppointmentDate,
        timeSlot: expired.offeredTimeSlot,
        slotStart: expired.offeredSlotStart,
        slotEnd: expired.offeredSlotEnd,
        freedFromAppointmentId: expired.offeredFromAppointmentId,
        now,
      });
    }

    return null;
  }

  /**
   * Finds all OFFERED waitlist entries whose 2-hour confirmation window has elapsed,
   * marks them EXPIRED, and auto-cascades the freed slot to the next eligible WAITING patient.
   */
  static async processExpiredWaitlistOffers(
    clinicId?: string,
    now = new Date()
  ): Promise<{ expiredCount: number; cascadedCount: number }> {
    const conds = [
      eq(waitlistEntries.status, "OFFERED"),
      lte(waitlistEntries.offerExpiresAt, now),
    ];
    if (clinicId) {
      conds.push(eq(waitlistEntries.organizationId, clinicId));
    }

    const dueOffers = await db
      .select()
      .from(waitlistEntries)
      .where(and(...conds))
      .orderBy(asc(waitlistEntries.offerExpiresAt))
      .limit(100);

    let expiredCount = 0;
    let cascadedCount = 0;

    for (const offer of dueOffers) {
      const [marked] = await db
        .update(waitlistEntries)
        .set({ status: "EXPIRED", updatedAt: now })
        .where(
          and(
            eq(waitlistEntries.organizationId, offer.organizationId),
            eq(waitlistEntries.id, offer.id),
            eq(waitlistEntries.status, "OFFERED")
          )
        )
        .returning();

      if (!marked) continue;
      expiredCount++;

      const [expPat] = await db
        .select({ fullName: patients.fullName, phoneE164: patients.phoneE164 })
        .from(patients)
        .where(
          and(eq(patients.organizationId, marked.organizationId), eq(patients.id, marked.patientId))
        )
        .limit(1);

      const [expBranch] = await db
        .select({ name: branches.name, branchCode: branches.branchCode, phone: branches.phone })
        .from(branches)
        .where(
          and(eq(branches.organizationId, marked.organizationId), eq(branches.id, marked.branchId))
        )
        .limit(1);

      const bookingLink = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/appointments`;

      await enqueueWebhookEvent(db, {
        organizationId: marked.organizationId,
        eventType: "waitlist.offer_expired",
        payload: {
          waitlistEntryId: marked.id,
          branchId: marked.branchId,
          branchName: expBranch?.name ?? null,
          branchCode: expBranch?.branchCode ?? null,
          branchPhone: expBranch?.phone ?? null,
          patientId: marked.patientId,
          patientName: expPat?.fullName ?? null,
          recipientPhone: expPat?.phoneE164 ?? null,
          offeredAppointmentDate: marked.offeredAppointmentDate,
          offeredTimeSlot: marked.offeredTimeSlot,
          bookingLink,
        },
      });

      if (
        marked.offeredDoctorId &&
        marked.offeredAppointmentDate &&
        marked.offeredTimeSlot &&
        marked.offeredSlotStart &&
        marked.offeredSlotEnd
      ) {
        const nextOffer = await this.triggerCascadeForFreedSlot(db, marked.organizationId, {
          branchId: marked.branchId,
          doctorId: marked.offeredDoctorId,
          appointmentDate: marked.offeredAppointmentDate,
          timeSlot: marked.offeredTimeSlot,
          slotStart: marked.offeredSlotStart,
          slotEnd: marked.offeredSlotEnd,
          freedFromAppointmentId: marked.offeredFromAppointmentId,
          now,
        });
        if (nextOffer) cascadedCount++;
      }
    }

    return { expiredCount, cascadedCount };
  }
}
