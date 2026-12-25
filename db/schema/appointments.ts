import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  boolean,
  numeric,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { patients } from "./patients";
import { doctors } from "./doctors";
import { appointmentTypes } from "./appointment-types";
import { user } from "./auth";

export type PendingReschedulePayload = {
  appointmentDate: string;
  timeSlot: string;
  slotStart: string | null;
  slotEnd: string | null;
  requestedByUserId: string | null;
  requestedAt: string;
  reason?: string | null;
};

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    appointmentTypeId: uuid("appointment_type_id").references(() => appointmentTypes.id, {
      onDelete: "set null",
    }),
    durationMinutes: integer("duration_minutes"),
    bufferMinutes: integer("buffer_minutes").default(0).notNull(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    department: text("department").notNull(),
    tokenNumber: integer("token_number").notNull(),
    appointmentDate: text("appointment_date").notNull(), // YYYY-MM-DD
    timeSlot: text("time_slot").notNull(), // HH:mm
    slotStart: timestamp("slot_start", { withTimezone: true }),
    slotEnd: timestamp("slot_end", { withTimezone: true }),
    source: text("source", { enum: ["WEB", "WHATSAPP", "VOICE_DOGRAH"] }).default("WEB").notNull(),
    visitType: text("visit_type", {
      enum: ["ON_CENTRE", "TELECOMMUNICATION"],
    })
      .default("ON_CENTRE")
      .notNull(),
    bookingChannel: text("booking_channel", {
      enum: [
        "WEB",
        "WHATSAPP",
        "PHONE_IVR",
        "WEBSITE",
        "WALK_IN",
        "GOOGLE",
        "JUSTDIAL",
        "SOCIAL_MEDIA",
        "VOICE_DOGRAH",
      ],
    })
      .default("WEB")
      .notNull(),
    enquiryTicketId: uuid("enquiry_ticket_id"),
    waitlistEntryId: uuid("waitlist_entry_id"),
    idempotencyKey: text("idempotency_key"),
    status: text("status", {
      enum: [
        "pending_approval",
        "scheduled",
        "arrived",
        "in_consultation",
        "completed",
        "cancelled",
        "no_show",
      ],
    })
      .default("scheduled")
      .notNull(),
    approvalStatus: text("approval_status", {
      enum: ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED"],
    })
      .default("NOT_REQUIRED")
      .notNull(),
    approvedByUserId: uuid("approved_by_user_id").references(() => user.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvalNotes: text("approval_notes"),
    cancellationReason: text("cancellation_reason"),
    isLateCancellation: boolean("is_late_cancellation").default(false).notNull(),
    durationOverrideMinutes: integer("duration_override_minutes"),
    durationOverrideByUserId: uuid("duration_override_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    durationOverrideReason: text("duration_override_reason"),
    // Phase 4: Therapy Stations (S1..S6+) & Follow-up/Remarks
    therapyStationNumber: integer("therapy_station_number"),
    therapySlotEndTime: text("therapy_slot_end_time"), // HH:mm snapshot
    therapyFollowUpDate: text("therapy_follow_up_date"), // YYYY-MM-DD
    therapyRemarks: text("therapy_remarks"),
    // Phase 3: Referral & Consent Snapshot
    hasReferral: boolean("has_referral").default(false).notNull(),
    referralSource: text("referral_source"),
    referringDoctorName: text("referring_doctor_name"),
    referringClinicName: text("referring_clinic_name"),
    referralNotes: text("referral_notes"),
    communicationConsent: boolean("communication_consent").default(true).notNull(),
    // Phase 3: 14-Step Lifecycle & SLA Timestamps
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    confirmationSentAt: timestamp("confirmation_sent_at", { withTimezone: true }),
    confirmationChannelsJson: jsonb("confirmation_channels_json").$type<string[]>().default([]).notNull(),
    preVisitFormStatus: text("pre_visit_form_status", {
      enum: ["NOT_REQUIRED", "PENDING", "SENT", "SUBMITTED"],
    })
      .default("NOT_REQUIRED")
      .notNull(),
    preVisitFormToken: text("pre_visit_form_token"),
    preVisitFormSentAt: timestamp("pre_visit_form_sent_at", { withTimezone: true }),
    preVisitFormSubmittedAt: timestamp("pre_visit_form_submitted_at", { withTimezone: true }),
    preVisitFormDataJson: jsonb("pre_visit_form_data_json").$type<Record<string, unknown>>(),
    reminder48hSentAt: timestamp("reminder_48h_sent_at", { withTimezone: true }),
    reminder2hSentAt: timestamp("reminder_2h_sent_at", { withTimezone: true }),
    arrivalRecordedAt: timestamp("arrival_recorded_at", { withTimezone: true }),
    checkInCompletedAt: timestamp("check_in_completed_at", { withTimezone: true }),
    checkInWaitMinutes: integer("check_in_wait_minutes"),
    consultationNotes: text("consultation_notes"),
    diagnosisSummary: text("diagnosis_summary"),
    treatmentPlan: text("treatment_plan"),
    recommendedFollowUpDate: text("recommended_follow_up_date"),
    recommendedFollowUpTypeCode: text("recommended_follow_up_type_code"),
    followUpAppointmentId: uuid("follow_up_appointment_id"),
    thankYouSentAt: timestamp("thank_you_sent_at", { withTimezone: true }),
    feedbackSurveyDueAt: timestamp("feedback_survey_due_at", { withTimezone: true }),
    feedbackSurveySentAt: timestamp("feedback_survey_sent_at", { withTimezone: true }),
    noShowFlaggedAt: timestamp("no_show_flagged_at", { withTimezone: true }),
    noShowOutreachSentAt: timestamp("no_show_outreach_sent_at", { withTimezone: true }),
    // Phase 3: Reschedule Governance
    rescheduleCount: integer("reschedule_count").default(0).notNull(),
    rescheduleApprovalStatus: text("reschedule_approval_status", {
      enum: ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED"],
    })
      .default("NOT_REQUIRED")
      .notNull(),
    pendingRescheduleJson: jsonb("pending_reschedule_json").$type<PendingReschedulePayload | null>(),
    rescheduleApprovedByUserId: uuid("reschedule_approved_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    rescheduleApprovedAt: timestamp("reschedule_approved_at", { withTimezone: true }),
    priority: text("priority", {
      enum: ["normal", "urgent", "emergency"],
    })
      .default("normal")
      .notNull(),
    chiefComplaints: text("chief_complaints"),
    consultationFee: numeric("consultation_fee", { precision: 10, scale: 2 }).default("0.00").notNull(),
    isPaid: boolean("is_paid").default(false).notNull(),
    seriesId: uuid("series_id"),
    sessionNumber: integer("session_number"),
    totalSessions: integer("total_sessions"),
    sessionNotes: text("session_notes"),
    calledAt: timestamp("called_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("appointments_organization_id_idx").on(table.organizationId),
    index("appointments_org_series_idx").on(table.organizationId, table.seriesId),
    index("appointments_org_date_branch_idx").on(
      table.organizationId,
      table.appointmentDate,
      table.branchId
    ),
    index("appointments_org_created_idx").on(table.organizationId, table.createdAt),
    index("appointments_org_status_slot_idx").on(
      table.organizationId,
      table.status,
      table.slotStart
    ),
    index("appointments_org_visit_type_idx").on(
      table.organizationId,
      table.visitType,
      table.appointmentDate
    ),
    uniqueIndex("appointments_doctor_slot_concurrency_idx")
      .on(table.organizationId, table.doctorId, table.slotStart)
      .where(
        sql`status IN ('pending_approval', 'scheduled', 'arrived', 'in_consultation') AND slot_start IS NOT NULL AND therapy_station_number IS NULL`
      ),
    uniqueIndex("appointments_therapy_station_concurrency_uidx")
      .on(
        table.organizationId,
        table.branchId,
        table.appointmentDate,
        table.timeSlot,
        table.therapyStationNumber
      )
      .where(
        sql`status IN ('pending_approval', 'scheduled', 'arrived', 'in_consultation') AND therapy_station_number IS NOT NULL AND branch_id IS NOT NULL`
      ),
    index("appointments_org_branch_therapy_slot_idx")
      .on(
        table.organizationId,
        table.branchId,
        table.appointmentDate,
        table.timeSlot,
        table.therapyStationNumber
      )
      .where(sql`therapy_station_number IS NOT NULL`),
    uniqueIndex("appointments_idempotency_key_idx")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`idempotency_key IS NOT NULL`),
    uniqueIndex("appointments_org_date_token_uidx").on(
      table.organizationId,
      table.appointmentDate,
      table.tokenNumber
    ),
  ]
);

export const appointmentReschedules = pgTable(
  "appointment_reschedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    oldDate: text("old_date").notNull(),
    oldTimeSlot: text("old_time_slot").notNull(),
    newDate: text("new_date").notNull(),
    newTimeSlot: text("new_time_slot").notNull(),
    isLateReschedule: boolean("is_late_reschedule").default(false).notNull(),
    requiresPractitionerApproval: boolean("requires_practitioner_approval").default(false).notNull(),
    approvedByUserId: uuid("approved_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    initiatedByUserId: uuid("initiated_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("appointment_reschedules_org_patient_idx").on(
      table.organizationId,
      table.patientId,
      table.createdAt
    ),
    index("appointment_reschedules_appt_idx").on(table.appointmentId),
  ]
);

export type AppointmentEntity = typeof appointments.$inferSelect;
export type NewAppointmentEntity = typeof appointments.$inferInsert;
export type AppointmentRescheduleEntity = typeof appointmentReschedules.$inferSelect;
export type NewAppointmentRescheduleEntity = typeof appointmentReschedules.$inferInsert;
