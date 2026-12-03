import {
  pgTable,
  text,
  timestamp,
  uuid,
  boolean,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { patients } from "./patients";
import { doctors } from "./doctors";
import { appointmentTypes } from "./appointment-types";
import { user } from "./auth";

export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    appointmentTypeId: uuid("appointment_type_id").references(() => appointmentTypes.id, {
      onDelete: "set null",
    }),
    preferredDoctorId: uuid("preferred_doctor_id").references(() => doctors.id, {
      onDelete: "set null",
    }),
    preferredDateStart: text("preferred_date_start").notNull(), // YYYY-MM-DD
    preferredDateEnd: text("preferred_date_end").notNull(), // YYYY-MM-DD
    preferredTimeWindow: text("preferred_time_window", {
      enum: ["ANY", "MORNING", "AFTERNOON", "EVENING"],
    })
      .default("ANY")
      .notNull(),
    priority: text("priority", {
      enum: ["normal", "urgent", "emergency"],
    })
      .default("normal")
      .notNull(),
    channel: text("channel", {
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
    hasReferral: boolean("has_referral").default(false).notNull(),
    referralSource: text("referral_source"),
    referringDoctorName: text("referring_doctor_name"),
    chiefComplaints: text("chief_complaints"),
    notes: text("notes"),
    status: text("status", {
      enum: ["WAITING", "OFFERED", "CONFIRMED", "EXPIRED", "CANCELLED"],
    })
      .default("WAITING")
      .notNull(),
    // Active 2-hour offer fields
    offeredAppointmentDate: text("offered_appointment_date"),
    offeredTimeSlot: text("offered_time_slot"),
    offeredSlotStart: timestamp("offered_slot_start", { withTimezone: true }),
    offeredSlotEnd: timestamp("offered_slot_end", { withTimezone: true }),
    offeredDoctorId: uuid("offered_doctor_id").references(() => doctors.id, {
      onDelete: "set null",
    }),
    offeredFromAppointmentId: uuid("offered_from_appointment_id"),
    offerSentAt: timestamp("offer_sent_at", { withTimezone: true }),
    offerExpiresAt: timestamp("offer_expires_at", { withTimezone: true }),
    offerReplyCode: text("offer_reply_code"),
    confirmedAppointmentId: uuid("confirmed_appointment_id"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cascadeAttemptCount: integer("cascade_attempt_count").default(0).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("waitlist_entries_org_id_idx").on(table.organizationId),
    index("waitlist_entries_org_branch_status_idx").on(
      table.organizationId,
      table.branchId,
      table.status
    ),
    index("waitlist_entries_offer_expiry_idx")
      .on(table.status, table.offerExpiresAt)
      .where(sql`status = 'OFFERED'`),
  ]
);

export type WaitlistEntryEntity = typeof waitlistEntries.$inferSelect;
export type NewWaitlistEntryEntity = typeof waitlistEntries.$inferInsert;
