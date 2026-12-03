import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  numeric,
  integer,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { user } from "./auth";
import { branches } from "./branches";

export const doctors = pgTable(
  "doctors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    primaryBranchId: uuid("primary_branch_id").references(() => branches.id, { onDelete: "set null" }),
    fullName: text("full_name").notNull(),
    roleTitle: text("role_title"), // e.g. "Lead Optometrist & Director", "Optometrist - Specialty"
    specialty: text("specialty").notNull(),
    phoneE164: text("phone_e164"),
    consultationFee: numeric("consultation_fee", { precision: 10, scale: 2 }).default("500.00").notNull(),
    minAdvanceNoticeHours: integer("min_advance_notice_hours").default(0).notNull(),
    isVisitingConsultant: boolean("is_visiting_consultant").default(false).notNull(),
    coveredAppointmentTypeCodes: jsonb("covered_appointment_type_codes").$type<string[]>().default([]).notNull(),
    blockedAppointmentTypeCodes: jsonb("blocked_appointment_type_codes").$type<string[]>().default([]).notNull(),
    notes: text("notes"),
    isActive: boolean("is_active").default(true).notNull(),
    agentToken: text("agent_token").unique(),
    agentTokenCreatedAt: timestamp("agent_token_created_at", { withTimezone: true }),
    agentEnabled: boolean("agent_enabled").default(false).notNull(),
    whatsappPhone: text("whatsapp_phone"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("doctors_organization_id_idx").on(table.organizationId),
    index("doctors_org_phone_idx").on(table.organizationId, table.phoneE164),
    index("doctors_org_whatsapp_phone_idx").on(table.organizationId, table.whatsappPhone),
    index("doctors_org_primary_branch_idx").on(table.organizationId, table.primaryBranchId),
    uniqueIndex("doctors_agent_token_uidx")
      .on(table.agentToken)
      .where(sql`agent_token IS NOT NULL`),
    uniqueIndex("doctors_org_user_unique_idx")
      .on(table.organizationId, table.userId)
      .where(sql`user_id IS NOT NULL`),
  ]
);

export const doctorBranchAssignments = pgTable(
  "doctor_branch_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    assignmentMode: text("assignment_mode", {
      enum: ["PRIMARY", "ON_DEMAND", "SCHEDULED_VISITS", "ROSTERED_SUPPORT", "OUTSTATION", "UNAVAILABLE"],
    })
      .default("PRIMARY")
      .notNull(),
    allowedAppointmentTypeCodes: jsonb("allowed_appointment_type_codes").$type<string[]>().default([]).notNull(),
    minNoticeHours: integer("min_notice_hours").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("doctor_branch_assignments_org_id_idx").on(table.organizationId),
    index("doctor_branch_assignments_org_branch_idx").on(table.organizationId, table.branchId),
    uniqueIndex("doctor_branch_assignments_org_doc_branch_uidx").on(
      table.organizationId,
      table.doctorId,
      table.branchId
    ),
  ]
);

export type DoctorEntity = typeof doctors.$inferSelect;
export type NewDoctorEntity = typeof doctors.$inferInsert;
export type DoctorBranchAssignmentEntity = typeof doctorBranchAssignments.$inferSelect;
export type NewDoctorBranchAssignmentEntity = typeof doctorBranchAssignments.$inferInsert;
