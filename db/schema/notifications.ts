import {
  pgTable,
  uuid,
  text,
  boolean,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { user } from "./auth";
import { patients } from "./patients";
import { appointments } from "./appointments";

export interface StaffNotificationMetadata {
  doctorName?: string | null;
  department?: string | null;
  tokenNumber?: number | null;
  appointmentDate?: string | null;
  timeSlot?: string | null;
  extraNote?: string | null;
}

/**
 * Per-User Clinic Staff Notifications (@Mention & Patient Handoff Inbox)
 * Strictly scoped by (organizationId, recipientUserId) so every staff member
 * sees only notifications addressed to them.
 */
export const staffNotifications = pgTable(
  "staff_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    recipientUserId: text("recipient_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    senderUserId: text("sender_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    senderName: text("sender_name").notNull(),
    senderRole: text("sender_role").notNull().default("staff"),
    message: text("message").notNull(),
    sourcePage: text("source_page").notNull(),
    sourcePath: text("source_path").notNull(),
    patientId: uuid("patient_id").references(() => patients.id, {
      onDelete: "set null",
    }),
    patientName: text("patient_name"),
    patientUhid: text("patient_uhid"),
    patientPhone: text("patient_phone"),
    appointmentId: uuid("appointment_id").references(() => appointments.id, {
      onDelete: "set null",
    }),
    branchId: uuid("branch_id"),
    metadataJson: jsonb("metadata_json")
      .$type<StaffNotificationMetadata>()
      .default({}),
    isRead: boolean("is_read").default(false).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    isActioned: boolean("is_actioned").default(false).notNull(),
    actionedAt: timestamp("actioned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("staff_notifications_org_recipient_created_idx").on(
      table.organizationId,
      table.recipientUserId,
      table.createdAt
    ),
    index("staff_notifications_org_recipient_unread_idx").on(
      table.organizationId,
      table.recipientUserId,
      table.isRead
    ),
  ]
);

export type StaffNotificationEntity = typeof staffNotifications.$inferSelect;
export type NewStaffNotificationEntity = typeof staffNotifications.$inferInsert;
