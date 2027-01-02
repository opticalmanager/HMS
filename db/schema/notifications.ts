import {
  pgTable,
  text,
  timestamp,
  uuid,
  boolean,
  integer,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { user } from "./auth";
import { patients } from "./patients";
import { appointments } from "./appointments";

export const NOTIFICATION_CATEGORIES = [
  "APPOINTMENT",
  "DOCTOR_ALERT",
  "CLINICAL_RX",
  "BILLING",
  "REMINDER_FOLLOWUP",
  "WAITLIST_ENQUIRY",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const notificationTemplates = pgTable(
  "notification_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    templateKey: text("template_key").notNull(),
    category: text("category", { enum: NOTIFICATION_CATEGORIES }).notNull(),
    label: text("label").notNull(),
    description: text("description").notNull(),
    recipientType: text("recipient_type", {
      enum: ["PATIENT", "DOCTOR", "STAFF"],
    })
      .default("PATIENT")
      .notNull(),
    metaTemplateName: text("meta_template_name").notNull(),
    language: text("language").default("en").notNull(),
    headerText: text("header_text"),
    bodyTemplate: text("body_template").notNull(),
    footerText: text("footer_text"),
    availableVariables: jsonb("available_variables")
      .$type<string[]>()
      .default([])
      .notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("notification_templates_org_key_uidx").on(
      table.organizationId,
      table.templateKey
    ),
    index("notification_templates_org_id_idx").on(table.organizationId),
  ]
);

export const notificationTriggers = pgTable(
  "notification_triggers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    category: text("category", { enum: NOTIFICATION_CATEGORIES }).notNull(),
    label: text("label").notNull(),
    description: text("description").notNull(),
    isEnabled: boolean("is_enabled").default(true).notNull(),
    isCore: boolean("is_core").default(false).notNull(),
    channels: jsonb("channels")
      .$type<string[]>()
      .default(["WHATSAPP"])
      .notNull(),
    recipientRole: text("recipient_role", {
      enum: ["PATIENT", "DOCTOR", "BOTH"],
    })
      .default("PATIENT")
      .notNull(),
    delayMinutes: integer("delay_minutes").default(0).notNull(),
    respectQuietHours: boolean("respect_quiet_hours").default(false).notNull(),
    templateKey: text("template_key").notNull(),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("notification_triggers_org_event_uidx").on(
      table.organizationId,
      table.eventType
    ),
    index("notification_triggers_org_id_idx").on(table.organizationId),
  ]
);

export type NotificationTemplateEntity = typeof notificationTemplates.$inferSelect;
export type NotificationTriggerEntity = typeof notificationTriggers.$inferSelect;

export interface StaffNotificationMetadata {
  /** Set on notifications that the system wrote, such as "TEST_ORDER". */
  kind?: string | null;
  /** The test orders that a "TEST_ORDER" notification is about. */
  testOrderIds?: string[];
  /** The therapy plans that a "THERAPY_ORDER" notification is about. */
  carePlanIds?: string[];
  doctorName?: string | null;
  department?: string | null;
  tokenNumber?: number | null;
  appointmentDate?: string | null;
  timeSlot?: string | null;
  extraNote?: string | null;
}

export const staffNotifications = pgTable(
  "staff_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    senderUserId: uuid("sender_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    senderName: text("sender_name").notNull(),
    senderRole: text("sender_role").default("staff").notNull(),
    message: text("message").notNull(),
    sourcePage: text("source_page").notNull(),
    sourcePath: text("source_path").notNull(),
    patientId: uuid("patient_id").references(() => patients.id, { onDelete: "set null" }),
    patientName: text("patient_name"),
    patientUhid: text("patient_uhid"),
    patientPhone: text("patient_phone"),
    appointmentId: uuid("appointment_id").references(() => appointments.id, { onDelete: "set null" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    metadataJson: jsonb("metadata_json").$type<StaffNotificationMetadata | null>(),
    isRead: boolean("is_read").default(false).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    isActioned: boolean("is_actioned").default(false).notNull(),
    actionedAt: timestamp("actioned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("staff_notifications_org_branch_idx").on(table.organizationId, table.branchId),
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
