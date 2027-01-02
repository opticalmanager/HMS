import { pgTable, text, timestamp, uuid, jsonb, index } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { doctors } from "./doctors";
import { patients } from "./patients";
import { appointments } from "./appointments";
import { user } from "./auth";

export interface PrescriptionItem {
  medicineId?: string;
  brandName: string;
  genericName?: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions?: string;
}

export interface PrescriptionTherapyItem {
  itemType?: "therapy" | "test";
  therapyName: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
  /** Written by the OPD form and not edited since, so the form may still change it. */
  fromOpd?: boolean;
}

export const prescriptions = pgTable(
  "prescriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, { onDelete: "set null" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["DRAFT", "APPROVED"] }).default("DRAFT").notNull(),
    rawTranscript: text("raw_transcript"),
    chiefComplaint: text("chief_complaint"),
    symptomsJson: jsonb("symptoms_json").$type<string[]>().default([]).notNull(),
    diagnosis: text("diagnosis"),
    itemsJson: jsonb("items_json").$type<PrescriptionItem[]>().default([]).notNull(),
    therapiesJson: jsonb("therapies_json").$type<PrescriptionTherapyItem[]>().default([]).notNull(),
    advice: text("advice"),
    followUpDate: timestamp("follow_up_date", { withTimezone: true }),
    followUpInstructions: text("follow_up_instructions"),
    approvedByUserId: uuid("approved_by_user_id").references(() => user.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("prescriptions_organization_id_idx").on(table.organizationId),
    index("prescriptions_org_branch_idx").on(table.organizationId, table.branchId),
    index("prescriptions_patient_id_idx").on(table.patientId),
    index("prescriptions_doctor_id_idx").on(table.doctorId),
  ]
);

export type PrescriptionEntity = typeof prescriptions.$inferSelect;
export type NewPrescriptionEntity = typeof prescriptions.$inferInsert;
