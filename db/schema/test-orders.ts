import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { patients } from "./patients";
import { doctors } from "./doctors";
import { appointments } from "./appointments";
import { opdConsultations } from "./clinical";
import { invoices } from "./billing";
import { user } from "./auth";

export const TEST_ORDER_STATUSES = ["ORDERED", "BILLED", "CANCELLED"] as const;
export type TestOrderStatus = (typeof TEST_ORDER_STATUSES)[number];

/** A test that the doctor ticked on the OPD form. One row for each test of a visit. */
export const testOrders = pgTable(
  "test_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    consultationId: uuid("consultation_id").references(() => opdConsultations.id, {
      onDelete: "set null",
    }),
    doctorId: uuid("doctor_id").references(() => doctors.id, { onDelete: "set null" }),
    testName: text("test_name").notNull(),
    /** The name without differences in case or spacing, see `testKey`. */
    testKey: text("test_key").notNull(),
    status: text("status", { enum: TEST_ORDER_STATUSES }).default("ORDERED").notNull(),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    orderedByUserId: uuid("ordered_by_user_id").references(() => user.id, { onDelete: "set null" }),
    orderedAt: timestamp("ordered_at", { withTimezone: true }).defaultNow().notNull(),
    billedAt: timestamp("billed_at", { withTimezone: true }),
    /** Set when the doctor took the test back. A billed test keeps its status. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("test_orders_org_appt_test_uidx").on(
      table.organizationId,
      table.appointmentId,
      table.testKey
    ),
    index("test_orders_org_branch_status_idx").on(
      table.organizationId,
      table.branchId,
      table.status,
      table.orderedAt
    ),
    index("test_orders_org_patient_idx").on(table.organizationId, table.patientId),
    index("test_orders_org_invoice_idx").on(table.organizationId, table.invoiceId),
  ]
);

export type TestOrderEntity = typeof testOrders.$inferSelect;
