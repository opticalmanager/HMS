import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  jsonb,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";

export type OperatingHoursDay = {
  start: string;
  end: string;
  enabled: boolean;
};

export type OperatingHoursMap = Record<string, OperatingHoursDay>;

export const branches = pgTable(
  "branches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    branchCode: text("branch_code").notNull(), // e.g. "NOIDA", "LAJPAT", "PATNA", "JAMSHEDPUR"
    branchType: text("branch_type", { enum: ["PRIMARY", "OUTSTATION"] })
      .default("PRIMARY")
      .notNull(),
    isPrimary: boolean("is_primary").default(false).notNull(),
    gstin: text("gstin"),
    stateCode: text("state_code").default("27"),
    addressLine1: text("address_line1").notNull(),
    addressLine2: text("address_line2"),
    city: text("city").notNull(),
    pincode: text("pincode").notNull(),
    phone: text("phone").notNull(),
    wabaPhoneNumber: text("waba_phone_number"),
    wabaPhoneNumberId: text("waba_phone_number_id"),
    email: text("email"),
    timezone: text("timezone").default("Asia/Kolkata").notNull(),
    operatingHoursJson: jsonb("operating_hours_json").$type<OperatingHoursMap>(),
    advanceBookingWindowDays: integer("advance_booking_window_days").default(30).notNull(),
    visitsPerMonth: integer("visits_per_month"), // e.g. 2 for Outstation branches
    printHeaderConfig: jsonb("print_header_config").$type<{
      hospitalName: string;
      tagline?: string;
      regNumber?: string;
      phone: string;
      email?: string;
      address: string;
      logoBase64?: string;
    }>(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("branches_organization_id_idx").on(table.organizationId),
    uniqueIndex("branches_org_code_unique_idx").on(table.organizationId, table.branchCode),
    index("branches_org_waba_phone_idx").on(table.organizationId, table.wabaPhoneNumber),
  ]
);

export type Branch = typeof branches.$inferSelect;
export type NewBranch = typeof branches.$inferInsert;
