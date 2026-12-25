import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { branches } from "./branches";

/**
 * Per-branch (or org-wide default when branchId is NULL) Therapy Slot & Station configuration.
 * Powers the Time × S1..S6+ interactive Therapy Slots matrix inside /appointments.
 */
export const therapySlotConfigs = pgTable(
  "therapy_slot_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "cascade" }),
    startTime: text("start_time").default("09:40").notNull(), // HH:mm (24h)
    closingTime: text("closing_time").default("18:45").notNull(), // HH:mm (24h)
    slotDurationMinutes: integer("slot_duration_minutes").default(45).notNull(),
    stationCount: integer("station_count").default(6).notNull(), // S1..S6 (expandable up to 24)
    stationLabelsJson: jsonb("station_labels_json").$type<string[]>().default([]).notNull(),
    activeDaysJson: jsonb("active_days_json")
      .$type<number[]>()
      .default([0, 1, 2, 3, 4, 5, 6])
      .notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("therapy_slot_configs_org_idx").on(table.organizationId),
    uniqueIndex("therapy_slot_configs_org_branch_uidx")
      .on(table.organizationId, table.branchId)
      .where(sql`branch_id IS NOT NULL`),
    uniqueIndex("therapy_slot_configs_org_default_uidx")
      .on(table.organizationId)
      .where(sql`branch_id IS NULL`),
  ]
);

export type TherapySlotConfigEntity = typeof therapySlotConfigs.$inferSelect;
export type NewTherapySlotConfigEntity = typeof therapySlotConfigs.$inferInsert;
