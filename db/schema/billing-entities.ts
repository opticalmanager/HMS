import {
  pgTable,
  text,
  timestamp,
  uuid,
  boolean,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";

export const BILLING_ENTITY_GST_MODES = ["exempt", "exclude", "include"] as const;
export type BillingEntityGstMode = (typeof BILLING_ENTITY_GST_MODES)[number];

export interface BillingEntitySnapshot {
  id: string;
  name: string;
  legalName: string | null;
  code: string;
  invoicePrefix: string;
  logoUrl: string | null;
  isGstEnabled: boolean;
  defaultGstMode: BillingEntityGstMode;
  gstin: string | null;
  stateCode: string;
  address: string;
  phone: string | null;
  email: string | null;
  bannerTitle: string | null;
}

export const billingEntities = pgTable(
  "billing_entities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    code: text("code").notNull(),
    invoicePrefix: text("invoice_prefix").notNull(),
    nextInvoiceSeq: integer("next_invoice_seq").default(1).notNull(),
    logoUrl: text("logo_url"),
    isGstEnabled: boolean("is_gst_enabled").default(false).notNull(),
    defaultGstMode: text("default_gst_mode", { enum: BILLING_ENTITY_GST_MODES })
      .default("exempt")
      .notNull(),
    gstin: text("gstin"),
    stateCode: text("state_code").default("09").notNull(),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    pincode: text("pincode"),
    phone: text("phone"),
    email: text("email"),
    bannerTitle: text("banner_title"),
    isDefault: boolean("is_default").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("billing_entities_org_code_uidx").on(table.organizationId, table.code),
    uniqueIndex("billing_entities_org_default_uidx")
      .on(table.organizationId)
      .where(sql`${table.isDefault} = true AND ${table.isActive} = true`),
    index("billing_entities_org_active_idx").on(table.organizationId, table.isActive),
  ]
);

export type BillingEntityRecord = typeof billingEntities.$inferSelect;
export type NewBillingEntityRecord = typeof billingEntities.$inferInsert;
