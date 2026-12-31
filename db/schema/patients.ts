import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { branches } from "./branches";

export const patients = pgTable(
  "patients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    uhid: text("uhid").notNull(), // e.g. "VE-NOI-26-48219" (MRD number, unique per clinic)
    fullName: text("full_name").notNull(),
    gender: text("gender", { enum: ["male", "female", "other"] }).notNull(),
    dateOfBirth: text("date_of_birth"), // YYYY-MM-DD
    age: integer("age"),
    ageGroup: text("age_group", { enum: ["PAEDIATRIC", "ADULT", "SENIOR"] }),
    phone: text("phone").notNull(),
    phoneE164: text("phone_e164"),
    email: text("email"),
    address: text("address"),
    permanentAddress: text("permanent_address"),
    city: text("city"),
    pincode: text("pincode"),
    stateCode: text("state_code").default("27"),
    bloodGroup: text("blood_group", {
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
    }),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),
    emergencyContactRelation: text("emergency_contact_relation"),
    // Phase 3: SOP Intake, Referral Governance, Consent & Reschedule Flagging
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
    referringClinicName: text("referring_clinic_name"),
    specialRequirements: text("special_requirements"),
    communicationConsent: boolean("communication_consent"),
    communicationConsentAt: timestamp("communication_consent_at", { withTimezone: true }),
    isFrequentRescheduler: boolean("is_frequent_rescheduler").default(false).notNull(),
    rescheduleCount90d: integer("reschedule_count_90d").default(0).notNull(),
    frequentRescheduleFlaggedAt: timestamp("frequent_reschedule_flagged_at", { withTimezone: true }),
    mergedIntoPatientId: uuid("merged_into_patient_id"),
    source: text("source").default("web").notNull(),
    // ABDM Ayushman Bharat Health Account identifiers
    abhaId: text("abha_id"), // 14-digit ABHA Number (e.g. 91-1234-5678-9012)
    abhaAddress: text("abha_address"), // e.g. "patient@abdm"
    abhaVerifiedAt: timestamp("abha_verified_at", { withTimezone: true }),
    allergies: jsonb("allergies").$type<string[]>().default([]),
    chronicConditions: jsonb("chronic_conditions").$type<string[]>().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("patients_organization_id_idx").on(table.organizationId),
    index("patients_org_branch_idx").on(table.organizationId, table.branchId),
    uniqueIndex("patients_org_uhid_uidx").on(table.organizationId, table.uhid),
    index("patients_org_merged_idx").on(table.organizationId, table.mergedIntoPatientId),
    index("patients_org_merged_created_idx").on(
      table.organizationId,
      table.mergedIntoPatientId,
      table.createdAt
    ),
    index("patients_org_phone_e164_idx").on(table.organizationId, table.phoneE164),
    uniqueIndex("patients_org_phone_name_uidx")
      .on(table.organizationId, table.phoneE164, sql`lower(trim(${table.fullName}))`)
      .where(sql`phone_e164 IS NOT NULL AND merged_into_patient_id IS NULL`),
  ]
);

export type PatientEntity = typeof patients.$inferSelect;
export type NewPatientEntity = typeof patients.$inferInsert;
