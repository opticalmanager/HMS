import { pgTable, text, timestamp, uuid, integer, numeric, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { patients } from "./patients";
import { profiles } from "./profiles";
import { doctors } from "./doctors";
import { appointments } from "./appointments";
import type { PrescriptionItem, DiagnosisEntry } from "@/types/hms";
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";

export const opdConsultations = pgTable(
  "opd_consultations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    consultationNumber: text("consultation_number").notNull(), // e.g. "OPD-2026-000001" (unique per clinic)
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    doctorId: uuid("doctor_id").references(() => profiles.id, { onDelete: "set null" }),
    doctorRecordId: uuid("doctor_record_id").references(() => doctors.id, { onDelete: "set null" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, { onDelete: "set null" }),
    consultationDate: text("consultation_date").notNull(), // YYYY-MM-DD
    workupReason: text("workup_reason").$type<OpdWorkupReason>().default("GENERAL_OPD").notNull(),
    workupDataJson: jsonb("workup_data_json").$type<Record<string, unknown>>().default({}).notNull(),
    status: text("status", { enum: ["DRAFT", "FINALIZED"] }).default("DRAFT").notNull(),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    // Vitals recorded during triage or OPD
    systolicBp: integer("systolic_bp"),
    diastolicBp: integer("diastolic_bp"),
    pulseRate: integer("pulse_rate"),
    temperature: numeric("temperature", { precision: 4, scale: 1 }),
    respiratoryRate: integer("respiratory_rate"),
    spo2: integer("spo2"),
    heightCm: numeric("height_cm", { precision: 5, scale: 1 }),
    weightKg: numeric("weight_kg", { precision: 5, scale: 2 }),
    bmi: numeric("bmi", { precision: 4, scale: 1 }),
    bloodSugarRandom: integer("blood_sugar_random"),
    // Clinical encounter notes
    chiefComplaints: jsonb("chief_complaints").$type<string[]>().default([]).notNull(),
    historyOfPresentIllness: text("history_of_present_illness"),
    physicalExamination: text("physical_examination"),
    // Structured Diagnoses & Prescriptions
    diagnoses: jsonb("diagnoses").$type<DiagnosisEntry[]>().default([]).notNull(),
    prescriptions: jsonb("prescriptions").$type<PrescriptionItem[]>().default([]).notNull(),
    labInvestigations: jsonb("lab_investigations").$type<string[]>().default([]).notNull(),
    advice: text("advice"),
    followUpDate: text("follow_up_date"), // YYYY-MM-DD
    // ABDM Care Context link status
    isAbdmLinked: text("is_abdm_linked").default("false"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("opd_consultations_organization_id_idx").on(table.organizationId),
    index("opd_consultations_org_branch_idx").on(table.organizationId, table.branchId),
    uniqueIndex("opd_consultations_org_number_uidx").on(table.organizationId, table.consultationNumber),
    index("opd_consultations_org_appt_idx").on(table.organizationId, table.appointmentId),
    index("opd_consultations_org_patient_idx").on(table.organizationId, table.patientId),
  ]
);

export type OpdConsultationEntity = typeof opdConsultations.$inferSelect;
export type NewOpdConsultationEntity = typeof opdConsultations.$inferInsert;
