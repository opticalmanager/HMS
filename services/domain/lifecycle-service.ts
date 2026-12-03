import "server-only";
import crypto from "node:crypto";
import { eq, and, lte, gt, isNull } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import { enqueueWebhookEvent } from "./notification-service";
import { WaitlistService } from "./waitlist-service";
import { env } from "@/lib/env";

export interface LifecycleSweepResult {
  preVisitFormsSent: number;
  reminders48hSent: number;
  reminders2hSent: number;
  noShowsFlagged: number;
  waitlistCascadedFromNoShow: number;
  feedbackSurveysSent: number;
  waitlistOffersExpired: number;
  waitlistOffersCascaded: number;
}

export class LifecycleService {
  /**
   * Executes all automated SOP 14-step lifecycle timers idempotently:
   *  - Step 9:  24h pre-visit form link via WhatsApp
   *  - Step 10: 48h reminder (WhatsApp + SMS fallback)
   *  - Step 11: 2h reminder (WhatsApp ONLY, no SMS)
   *  - SOP Pg7: 15m No-Show auto-flag + waitlist cascade + 1h reschedule outreach
   *  - Step 14: 24h post-visit feedback survey
   *  - SOP Pg7: 2h Waitlist offer expiry & cascade to next waiting patient
   */
  static async runLifecycleSweep(
    options: { clinicId?: string; now?: Date } = {}
  ): Promise<LifecycleSweepResult> {
    const now = options.now ?? new Date();
    const result: LifecycleSweepResult = {
      preVisitFormsSent: 0,
      reminders48hSent: 0,
      reminders2hSent: 0,
      noShowsFlagged: 0,
      waitlistCascadedFromNoShow: 0,
      feedbackSurveysSent: 0,
      waitlistOffersExpired: 0,
      waitlistOffersCascaded: 0,
    };

    const in24h = new Date(now.getTime() + 24 * 3_600_000);
    const in48h = new Date(now.getTime() + 48 * 3_600_000);
    const in2h = new Date(now.getTime() + 2 * 3_600_000);
    const minus15m = new Date(now.getTime() - 15 * 60_000);

    const appBaseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const bookingLink = `${appBaseUrl}/appointments`;

    // 1. Step 9: 24-Hr Pre-Visit Form
    const preVisitConds = [
      eq(appointments.status, "scheduled"),
      eq(appointments.communicationConsent, true),
      eq(appointments.preVisitFormStatus, "PENDING"),
      gt(appointments.slotStart, now),
      lte(appointments.slotStart, in24h),
    ];
    if (options.clinicId) preVisitConds.push(eq(appointments.organizationId, options.clinicId));

    const duePreVisit = await db
      .select({
        apt: appointments,
        patientName: patients.fullName,
        phoneE164: patients.phoneE164,
        doctorName: doctors.fullName,
        branchName: branches.name,
        branchCode: branches.branchCode,
        branchPhone: branches.phone,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(and(...preVisitConds))
      .limit(100);

    for (const row of duePreVisit) {
      const token = row.apt.preVisitFormToken || crypto.randomUUID();
      const [updated] = await db
        .update(appointments)
        .set({
          preVisitFormStatus: "SENT",
          preVisitFormToken: token,
          preVisitFormSentAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(appointments.organizationId, row.apt.organizationId),
            eq(appointments.id, row.apt.id),
            eq(appointments.preVisitFormStatus, "PENDING")
          )
        )
        .returning();
      if (!updated) continue;

      const formLink = `${appBaseUrl}/appointments?preVisitAppointmentId=${row.apt.id}&token=${encodeURIComponent(token)}`;

      await enqueueWebhookEvent(db, {
        organizationId: row.apt.organizationId,
        eventType: "appointment.pre_visit_form_sent",
        payload: {
          appointmentId: row.apt.id,
          branchId: row.apt.branchId,
          branchCode: row.branchCode,
          branchName: row.branchName,
          branchPhone: row.branchPhone,
          doctorId: row.apt.doctorId,
          doctorName: row.doctorName,
          patientId: row.apt.patientId,
          patientName: row.patientName,
          recipientPhone: row.phoneE164,
          appointmentDate: row.apt.appointmentDate,
          timeSlot: row.apt.timeSlot,
          preVisitFormToken: token,
          formLink,
          channels: ["WHATSAPP"],
        },
      });
      result.preVisitFormsSent++;
    }

    // 2. Step 10: 48-Hr Reminder (WhatsApp + SMS with immediate SMS fallback)
    const r48Conds = [
      eq(appointments.status, "scheduled"),
      eq(appointments.communicationConsent, true),
      isNull(appointments.reminder48hSentAt),
      gt(appointments.slotStart, in2h),
      lte(appointments.slotStart, in48h),
    ];
    if (options.clinicId) r48Conds.push(eq(appointments.organizationId, options.clinicId));

    const due48h = await db
      .select({
        apt: appointments,
        patientName: patients.fullName,
        phoneE164: patients.phoneE164,
        doctorName: doctors.fullName,
        branchName: branches.name,
        branchCode: branches.branchCode,
        branchAddressLine1: branches.addressLine1,
        branchAddressLine2: branches.addressLine2,
        branchCity: branches.city,
        branchPincode: branches.pincode,
        branchPhone: branches.phone,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(and(...r48Conds))
      .limit(100);

    for (const row of due48h) {
      const [updated] = await db
        .update(appointments)
        .set({
          reminder48hSentAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(appointments.organizationId, row.apt.organizationId),
            eq(appointments.id, row.apt.id),
            isNull(appointments.reminder48hSentAt)
          )
        )
        .returning();
      if (!updated) continue;

      const branchAddress = [row.branchAddressLine1, row.branchCity].filter(Boolean).join(", ");
      const branchMapLink = branchAddress
        ? `https://maps.google.com/?q=${encodeURIComponent(branchAddress)}`
        : null;
      const formLink = row.apt.preVisitFormToken
        ? `${appBaseUrl}/appointments?preVisitAppointmentId=${row.apt.id}&token=${encodeURIComponent(row.apt.preVisitFormToken)}`
        : null;

      await enqueueWebhookEvent(db, {
        organizationId: row.apt.organizationId,
        eventType: "appointment.reminder_48h",
        payload: {
          appointmentId: row.apt.id,
          branchId: row.apt.branchId,
          branchCode: row.branchCode,
          branchName: row.branchName,
          addressLine1: row.branchAddressLine1 ?? null,
          addressLine2: row.branchAddressLine2 ?? null,
          city: row.branchCity ?? null,
          pincode: row.branchPincode ?? null,
          branchAddress: branchAddress || null,
          branchMapLink,
          mapsLink: branchMapLink,
          branchContactPhone: row.branchPhone ?? null,
          branchPhone: row.branchPhone ?? null,
          doctorId: row.apt.doctorId,
          doctorName: row.doctorName,
          patientId: row.apt.patientId,
          patientName: row.patientName,
          recipientPhone: row.phoneE164,
          appointmentDate: row.apt.appointmentDate,
          timeSlot: row.apt.timeSlot,
          tokenNumber: row.apt.tokenNumber,
          formLink,
          preVisitFormStatus: row.apt.preVisitFormStatus,
          preVisitChecklist: [
            "Carry previous spectacle/contact lens prescription & prior medical reports",
            ...(row.apt.preVisitFormStatus === "PENDING" || row.apt.preVisitFormStatus === "SENT"
              ? ["Complete pre-visit history form prior to arrival"]
              : []),
            "Arrive 10 minutes before scheduled slot",
          ],
          channels: ["WHATSAPP", "SMS"],
          smsFallbackOnWhatsAppFailure: true,
        },
      });
      result.reminders48hSent++;
    }

    // 3. Step 11: 2-Hr Reminder (WhatsApp ONLY - no SMS to avoid communication fatigue)
    const r2Conds = [
      eq(appointments.status, "scheduled"),
      eq(appointments.communicationConsent, true),
      isNull(appointments.reminder2hSentAt),
      gt(appointments.slotStart, now),
      lte(appointments.slotStart, in2h),
    ];
    if (options.clinicId) r2Conds.push(eq(appointments.organizationId, options.clinicId));

    const due2h = await db
      .select({
        apt: appointments,
        patientName: patients.fullName,
        phoneE164: patients.phoneE164,
        branchName: branches.name,
        branchCode: branches.branchCode,
        branchPhone: branches.phone,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(and(...r2Conds))
      .limit(100);

    for (const row of due2h) {
      const [updated] = await db
        .update(appointments)
        .set({
          reminder2hSentAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(appointments.organizationId, row.apt.organizationId),
            eq(appointments.id, row.apt.id),
            isNull(appointments.reminder2hSentAt)
          )
        )
        .returning();
      if (!updated) continue;

      await enqueueWebhookEvent(db, {
        organizationId: row.apt.organizationId,
        eventType: "appointment.reminder_2h",
        payload: {
          appointmentId: row.apt.id,
          branchId: row.apt.branchId,
          branchCode: row.branchCode,
          branchName: row.branchName,
          branchContactPhone: row.branchPhone,
          patientId: row.apt.patientId,
          patientName: row.patientName,
          recipientPhone: row.phoneE164,
          appointmentDate: row.apt.appointmentDate,
          timeSlot: row.apt.timeSlot,
          channels: ["WHATSAPP"],
          noSms: true,
        },
      });
      result.reminders2hSent++;
    }

    // 4. SOP Page 7 & 8: 15-Min No-Show Auto-Flag + Waitlist Release + Reschedule Outreach
    const noShowConds = [
      eq(appointments.status, "scheduled"),
      lte(appointments.slotStart, minus15m),
    ];
    if (options.clinicId) noShowConds.push(eq(appointments.organizationId, options.clinicId));

    const dueNoShows = await db
      .select({
        apt: appointments,
        patientName: patients.fullName,
        phoneE164: patients.phoneE164,
        branchCode: branches.branchCode,
        branchName: branches.name,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(and(...noShowConds))
      .limit(100);

    for (const row of dueNoShows) {
      const apt = row.apt;
      await db.transaction(async (tx) => {
        const [flagged] = await tx
          .update(appointments)
          .set({
            status: "no_show",
            noShowFlaggedAt: now,
            noShowOutreachSentAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(appointments.organizationId, apt.organizationId),
              eq(appointments.id, apt.id),
              eq(appointments.status, "scheduled")
            )
          )
          .returning();

        if (!flagged) return;
        result.noShowsFlagged++;

        await enqueueWebhookEvent(tx, {
          organizationId: flagged.organizationId,
          eventType: "appointment.no_show_reschedule_offer",
          payload: {
            appointmentId: flagged.id,
            branchId: flagged.branchId,
            branchCode: row.branchCode,
            branchName: row.branchName,
            doctorId: flagged.doctorId,
            patientId: flagged.patientId,
            patientName: row.patientName,
            recipientPhone: row.phoneE164,
            appointmentDate: flagged.appointmentDate,
            timeSlot: flagged.timeSlot,
            channels: ["WHATSAPP"],
          },
        });

        if (flagged.branchId && flagged.slotStart && flagged.slotEnd) {
          const offered = await WaitlistService.triggerCascadeForFreedSlot(
            tx,
            flagged.organizationId,
            {
              branchId: flagged.branchId,
              doctorId: flagged.doctorId,
              appointmentDate: flagged.appointmentDate,
              timeSlot: flagged.timeSlot,
              slotStart: flagged.slotStart,
              slotEnd: flagged.slotEnd,
              freedFromAppointmentId: flagged.id,
              now,
            }
          );
          if (offered) result.waitlistCascadedFromNoShow++;
        }
      });
    }

    // 5. Step 14: 24-Hr Post-Visit Feedback Survey
    const surveyConds = [
      eq(appointments.status, "completed"),
      eq(appointments.communicationConsent, true),
      isNull(appointments.feedbackSurveySentAt),
      lte(appointments.feedbackSurveyDueAt, now),
    ];
    if (options.clinicId) surveyConds.push(eq(appointments.organizationId, options.clinicId));

    const dueSurveys = await db
      .select({
        apt: appointments,
        patientName: patients.fullName,
        phoneE164: patients.phoneE164,
        doctorName: doctors.fullName,
        branchName: branches.name,
        branchCode: branches.branchCode,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(and(...surveyConds))
      .limit(100);

    for (const row of dueSurveys) {
      const [updated] = await db
        .update(appointments)
        .set({
          feedbackSurveySentAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(appointments.organizationId, row.apt.organizationId),
            eq(appointments.id, row.apt.id),
            isNull(appointments.feedbackSurveySentAt)
          )
        )
        .returning();
      if (!updated) continue;

      const feedbackLink = `${appBaseUrl}/appointments?feedbackAppointmentId=${row.apt.id}`;

      await enqueueWebhookEvent(db, {
        organizationId: row.apt.organizationId,
        eventType: "appointment.feedback_survey",
        payload: {
          appointmentId: row.apt.id,
          branchId: row.apt.branchId,
          branchCode: row.branchCode,
          branchName: row.branchName,
          doctorId: row.apt.doctorId,
          doctorName: row.doctorName,
          patientId: row.apt.patientId,
          patientName: row.patientName,
          recipientPhone: row.phoneE164,
          appointmentDate: row.apt.appointmentDate,
          feedbackLink,
          bookingLink,
          channels: ["WHATSAPP"],
        },
      });
      result.feedbackSurveysSent++;
    }

    // 6. 2-Hr Waitlist Offer Expiry & Cascade
    const wlRes = await WaitlistService.processExpiredWaitlistOffers(options.clinicId, now);
    result.waitlistOffersExpired = wlRes.expiredCount;
    result.waitlistOffersCascaded = wlRes.cascadedCount;

    return result;
  }
}
