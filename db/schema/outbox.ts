import { pgTable, text, timestamp, uuid, integer, jsonb, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { branches } from "./branches";

export const webhookOutbox = pgTable(
  "webhook_outbox",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull(),
    status: text("status", {
      enum: ["PENDING", "PROCESSING", "SENT", "FAILED", "FAILED_PERMANENT"],
    })
      .default("PENDING")
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(5).notNull(),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    lastError: text("last_error"),
    externalMessageId: text("external_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("webhook_outbox_org_id_idx").on(table.organizationId),
    index("webhook_outbox_org_branch_idx").on(table.organizationId, table.branchId),
    index("webhook_outbox_status_retry_idx")
      .on(table.status, table.nextRetryAt)
      .where(sql`status IN ('PENDING', 'FAILED')`),
  ]
);

export type WebhookOutboxEntity = typeof webhookOutbox.$inferSelect;
export type NewWebhookOutboxEntity = typeof webhookOutbox.$inferInsert;
