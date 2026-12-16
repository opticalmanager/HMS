import {
  pgTable,
  text,
  timestamp,
  uuid,
  boolean,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { patients } from "./patients";
import { doctors } from "./doctors";
import { appointmentTypes } from "./appointment-types";
import { user } from "./auth";

export const enquiryTickets = pgTable(
  "enquiry_tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    ticketNumber: text("ticket_number").notNull(), // e.g. "ENQ-2026-000001"
    channel: text("channel", {
      enum: [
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
      .default("WALK_IN")
      .notNull(),
    patientId: uuid("patient_id").references(() => patients.id, { onDelete: "set null" }),
    patientName: text("patient_name").notNull(),
    phone: text("phone").notNull(),
    phoneE164: text("phone_e164"),
    preferredAppointmentTypeId: uuid("preferred_appointment_type_id").references(
      () => appointmentTypes.id,
      { onDelete: "set null" }
    ),
    preferredDoctorId: uuid("preferred_doctor_id").references(() => doctors.id, {
      onDelete: "set null",
    }),
    preferredDate: text("preferred_date"), // YYYY-MM-DD
    chiefComplaint: text("chief_complaint"),
    referralSource: text("referral_source", {
      enum: [
        "WALK_IN",
        "WHATSAPP",
        "PHONE",
        "WEBSITE",
        "GOOGLE",
        "JUSTDIAL",
        "DOCTOR_REFERRAL",
        "SOCIAL_MEDIA",
      ],
    }),
    referringDoctorName: text("referring_doctor_name"),
    status: text("status", {
      enum: ["OPEN", "CALLBACK_DUE", "IN_PROGRESS", "CONVERTED", "WAITLISTED", "CLOSED_LOST"],
    })
      .default("OPEN")
      .notNull(),
    isAfterHours: boolean("is_after_hours").default(false).notNull(),
    isMissedCall: boolean("is_missed_call").default(false).notNull(),
    slaCallbackDueAt: timestamp("sla_callback_due_at", { withTimezone: true }),
    callbackCompletedAt: timestamp("callback_completed_at", { withTimezone: true }),
    appointmentId: uuid("appointment_id"),
    waitlistEntryId: uuid("waitlist_entry_id"),
    assignedToUserId: uuid("assigned_to_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("enquiry_tickets_org_id_idx").on(table.organizationId),
    index("enquiry_tickets_org_branch_idx").on(table.organizationId, table.branchId),
    index("enquiry_tickets_org_status_idx").on(table.organizationId, table.status),
    index("enquiry_tickets_org_phone_idx").on(table.organizationId, table.phoneE164),
    uniqueIndex("enquiry_tickets_org_number_uidx").on(table.organizationId, table.ticketNumber),
  ]
);

export type EnquiryTicketEntity = typeof enquiryTickets.$inferSelect;
export type NewEnquiryTicketEntity = typeof enquiryTickets.$inferInsert;
