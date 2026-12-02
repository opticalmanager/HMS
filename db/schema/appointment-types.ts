import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  integer,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { doctors } from "./doctors";
import { serviceTariffs } from "./catalog";

export const appointmentTypes = pgTable(
  "appointment_types",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    category: text("category", {
      enum: [
        "CONSULTATION",
        "THERAPY",
        "REHABILITATION",
        "PROSTHESIS",
        "DIAGNOSTIC",
        "FOLLOW_UP",
        "OUTSTATION",
        "WALK_IN",
      ],
    })
      .default("CONSULTATION")
      .notNull(),
    durationMinutes: integer("duration_minutes").default(30).notNull(),
    durationMaxMinutes: integer("duration_max_minutes"),
    bufferAfterMinutes: integer("buffer_after_minutes").default(0).notNull(),
    allowedBranchIds: jsonb("allowed_branch_ids").$type<string[]>().default([]).notNull(),
    practitionerRule: text("practitioner_rule", {
      enum: ["ANY_AVAILABLE", "PREFERRED", "REQUIRED", "SPECIFIC_LIST"],
    })
      .default("ANY_AVAILABLE")
      .notNull(),
    allowedDoctorIds: jsonb("allowed_doctor_ids").$type<string[]>().default([]).notNull(),
    preferredDoctorId: uuid("preferred_doctor_id").references(() => doctors.id, { onDelete: "set null" }),
    preRegMode: text("pre_reg_mode", {
      enum: ["NONE", "REQUIRED", "AUTO"],
    })
      .default("NONE")
      .notNull(),
    requiresReferral: boolean("requires_referral").default(false).notNull(),
    requiresExistingPatient: boolean("requires_existing_patient").default(false).notNull(),
    allowExistingOrReferral: boolean("allow_existing_or_referral").default(false).notNull(),
    requiresDoctorApproval: boolean("requires_doctor_approval").default(false).notNull(),
    defaultTariffId: uuid("default_tariff_id").references(() => serviceTariffs.id, { onDelete: "set null" }),
    notes: text("notes"),
    displayOrder: integer("display_order").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("appointment_types_org_id_idx").on(table.organizationId),
    uniqueIndex("appointment_types_org_code_uidx").on(table.organizationId, table.code),
  ]
);

export type AppointmentTypeEntity = typeof appointmentTypes.$inferSelect;
export type NewAppointmentTypeEntity = typeof appointmentTypes.$inferInsert;
