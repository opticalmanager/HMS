import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  numeric,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { patients } from "./patients";
import { doctors } from "./doctors";
import { appointmentTypes } from "./appointment-types";
import { user } from "./auth";
import type { PrescriptionTherapyItem } from "./prescriptions";

/**
 * First-class Care Plan (multi-session therapy / rehabilitation / follow-up plan).
 *
 * For scheduled plans, `care_plans.id` equals `appointments.series_id` so every session row
 * links back to its plan. Plans created from an OPD consultation start as `DRAFT` with zero
 * sessions until reception schedules them.
 */
export const carePlans = pgTable(
  "care_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    appointmentTypeId: uuid("appointment_type_id").references(() => appointmentTypes.id, {
      onDelete: "set null",
    }),
    department: text("department").notNull(),
    planName: text("plan_name").notNull(),
    diagnosis: text("diagnosis"),
    notes: text("notes"),
    status: text("status", {
      enum: ["DRAFT", "ACTIVE", "COMPLETED", "CANCELLED"],
    })
      .default("DRAFT")
      .notNull(),
    totalSessions: integer("total_sessions").default(0).notNull(),
    completedSessions: integer("completed_sessions").default(0).notNull(),
    cancelledSessions: integer("cancelled_sessions").default(0).notNull(),
    startDate: text("start_date"), // YYYY-MM-DD
    endDate: text("end_date"), // YYYY-MM-DD
    recurrencePattern: text("recurrence_pattern", {
      enum: ["DAILY", "WEEKLY", "WEEKDAYS", "ALTERNATE", "CUSTOM_DATES"],
    }),
    // Package billing (single invoice covering the full session bundle)
    packagePrice: numeric("package_price", { precision: 12, scale: 2 }).default("0.00").notNull(),
    amountPaid: numeric("amount_paid", { precision: 12, scale: 2 }).default("0.00").notNull(),
    billingStatus: text("billing_status", {
      enum: ["NOT_BILLED", "INVOICED", "PARTIALLY_PAID", "PAID", "VOID"],
    })
      .default("NOT_BILLED")
      .notNull(),
    invoiceId: uuid("invoice_id"),
    // Clinical source linkage
    source: text("source", {
      enum: ["DIRECT", "OPD_PRESCRIPTION", "OPD_CONSULTATION"],
    })
      .default("DIRECT")
      .notNull(),
    prescriptionId: uuid("prescription_id"),
    opdConsultationId: uuid("opd_consultation_id"),
    enquiryTicketId: uuid("enquiry_ticket_id"),
    therapiesJson: jsonb("therapies_json").$type<PrescriptionTherapyItem[]>().default([]).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("care_plans_org_idx").on(table.organizationId),
    index("care_plans_org_branch_idx").on(table.organizationId, table.branchId),
    index("care_plans_org_patient_idx").on(table.organizationId, table.patientId),
    index("care_plans_org_doctor_idx").on(table.organizationId, table.doctorId),
    index("care_plans_org_status_idx").on(table.organizationId, table.status),
    index("care_plans_org_invoice_idx").on(table.organizationId, table.invoiceId),
  ]
);

export type CarePlanEntity = typeof carePlans.$inferSelect;
export type NewCarePlanEntity = typeof carePlans.$inferInsert;
