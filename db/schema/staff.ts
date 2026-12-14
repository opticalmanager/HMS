import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { member, user } from "./auth";

export interface StaffOperationalControls {
  canCreatePatients: boolean;
  canEditPatients: boolean;
  canDeletePatients: boolean;
  canExportData: boolean;
  canManageAppointments: boolean;
  canViewFinancials: boolean;
  canIssueInvoices: boolean;
  canVoidOrRefundBills: boolean;
  canGiveDiscounts: boolean;
  canApprovePrescriptions: boolean;
  canManageInventory: boolean;
  canManageStaff: boolean;
  canUseAiCopilot: boolean;
  canSendWhatsapp: boolean;
}

export const staffProfiles = pgTable(
  "staff_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    employeeCode: text("employee_code"),
    fullName: text("full_name").notNull(),
    designation: text("designation"),
    department: text("department"),
    phone: text("phone"),
    alternatePhone: text("alternate_phone"),
    gender: text("gender", {
      enum: ["male", "female", "other", "prefer_not_to_say"],
    }),
    dateOfBirth: text("date_of_birth"),
    joiningDate: text("joining_date"),
    address: text("address"),
    city: text("city"),
    state: text("state"),
    pincode: text("pincode"),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),
    qualification: text("qualification"),
    registrationNumber: text("registration_number"),
    notes: text("notes"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("staff_profiles_org_id_idx").on(table.organizationId),
    uniqueIndex("staff_profiles_member_uidx").on(table.memberId),
    index("staff_profiles_org_user_idx").on(table.organizationId, table.userId),
  ]
);

export const staffAccessControls = pgTable(
  "staff_access_controls",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    allowedPages: jsonb("allowed_pages").$type<string[]>().default([]).notNull(),
    dataScopeMode: text("data_scope_mode", {
      enum: ["ALL_BRANCHES", "ASSIGNED_BRANCHES"],
    })
      .default("ALL_BRANCHES")
      .notNull(),
    allowedBranchIds: jsonb("allowed_branch_ids").$type<string[]>().default([]).notNull(),
    canAccessAllClinicPatients: boolean("can_access_all_clinic_patients").default(true).notNull(),
    controls: jsonb("controls").$type<StaffOperationalControls>().notNull(),
    loginEnabled: boolean("login_enabled").default(true).notNull(),
    updatedBy: uuid("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("staff_access_controls_org_id_idx").on(table.organizationId),
    uniqueIndex("staff_access_controls_member_uidx").on(table.memberId),
    index("staff_access_controls_org_user_idx").on(table.organizationId, table.userId),
  ]
);

export type StaffProfile = typeof staffProfiles.$inferSelect;
export type NewStaffProfile = typeof staffProfiles.$inferInsert;
export type StaffAccessControl = typeof staffAccessControls.$inferSelect;
export type NewStaffAccessControl = typeof staffAccessControls.$inferInsert;
