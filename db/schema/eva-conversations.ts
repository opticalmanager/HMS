import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { appointments } from "./appointments";
import { organizations } from "./organizations";
import { patients } from "./patients";
import type { EvaConversationContent } from "@/lib/validations/eva-conversation";

/**
 * What one person said to Eva and what she filled in, for one patient at most. Forms,
 * prescriptions and bills are not in here: only which of them were touched.
 */
export const evaConversations = pgTable(
  "eva_conversations",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    patientId: uuid("patient_id").references(() => patients.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    contentJson: jsonb("content_json").$type<EvaConversationContent>().notNull(),
    messageCount: integer("message_count").default(0).notNull(),
    hasUnsavedBill: boolean("has_unsaved_bill").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("eva_conversations_owner_idx").on(table.organizationId, table.userId, table.updatedAt),
  ]
);

export type EvaConversationEntity = typeof evaConversations.$inferSelect;
