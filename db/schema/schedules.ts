import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  integer,
  smallint,
  jsonb,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { doctors } from "./doctors";
import { branches } from "./branches";
import { user } from "./auth";

export type MonthlyVisitDateEntry = {
  date: string; // YYYY-MM-DD
  startTime?: string; // HH:mm (24h)
  endTime?: string; // HH:mm (24h)
  slotDurationMins?: number;
  shifts?: Array<{
    startTime: string;
    endTime: string;
    slotDurationMins?: number;
  }>;
  status: "ACTIVE" | "CANCELLED";
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  notes?: string | null;
};

export const doctorSchedules = pgTable(
  "doctor_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    dayOfWeek: smallint("day_of_week").notNull(), // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    startTime: text("start_time").notNull(), // HH:mm (24h)
    endTime: text("end_time").notNull(), // HH:mm (24h)
    slotDurationMins: integer("slot_duration_mins").default(15).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("doctor_schedules_org_id_idx").on(table.organizationId),
    index("doctor_schedules_org_doctor_idx").on(table.organizationId, table.doctorId),
    index("doctor_schedules_org_doc_branch_idx").on(table.organizationId, table.doctorId, table.branchId),
    check("doctor_schedules_start_before_end", sql`start_time < end_time`),
  ]
);

export const doctorSlotBlocks = pgTable(
  "doctor_slot_blocks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    doctorId: uuid("doctor_id")
      .notNull()
      .references(() => doctors.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    reason: text("reason"),
    createdVia: text("created_via", { enum: ["WEB", "WHATSAPP"] }).default("WEB").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("doctor_slot_blocks_org_id_idx").on(table.organizationId),
    index("doctor_slot_blocks_org_doc_range_idx").on(
      table.organizationId,
      table.doctorId,
      table.startAt,
      table.endAt
    ),
    index("doctor_slot_blocks_org_doc_branch_idx").on(
      table.organizationId,
      table.doctorId,
      table.branchId
    ),
  ]
);

export const monthlyVisitCalendars = pgTable(
  "monthly_visit_calendars",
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
    calendarMonth: text("calendar_month").notNull(), // YYYY-MM
    visitType: text("visit_type", { enum: ["SCHEDULED_VISIT", "OUTSTATION"] }).notNull(),
    visitDatesJson: jsonb("visit_dates_json")
      .$type<MonthlyVisitDateEntry[]>()
      .default([])
      .notNull(),
    status: text("status", { enum: ["DRAFT", "PUBLISHED", "CANCELLED"] })
      .default("DRAFT")
      .notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedByUserId: uuid("published_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    cancellationReason: text("cancellation_reason"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("monthly_visit_calendars_org_id_idx").on(table.organizationId),
    index("monthly_visit_calendars_org_month_idx").on(table.organizationId, table.calendarMonth),
    uniqueIndex("monthly_visit_calendars_org_doc_branch_month_uidx").on(
      table.organizationId,
      table.doctorId,
      table.branchId,
      table.calendarMonth
    ),
  ]
);

export const clinicHolidays = pgTable(
  "clinic_holidays",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "cascade" }), // null = all branches (National Public Holiday)
    holidayDate: text("holiday_date").notNull(), // YYYY-MM-DD
    name: text("name").notNull(),
    holidayType: text("holiday_type", {
      enum: ["NATIONAL_PUBLIC", "BRANCH_CLOSURE", "EMERGENCY_CLOSURE"],
    })
      .default("BRANCH_CLOSURE")
      .notNull(),
    isEmergency: boolean("is_emergency").default(false).notNull(),
    reason: text("reason"),
    isActive: boolean("is_active").default(true).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("clinic_holidays_org_id_idx").on(table.organizationId),
    index("clinic_holidays_org_date_idx").on(table.organizationId, table.holidayDate),
    uniqueIndex("clinic_holidays_org_global_date_uidx")
      .on(table.organizationId, table.holidayDate)
      .where(sql`branch_id IS NULL AND is_active = true`),
    uniqueIndex("clinic_holidays_org_branch_date_uidx")
      .on(table.organizationId, table.branchId, table.holidayDate)
      .where(sql`branch_id IS NOT NULL AND is_active = true`),
  ]
);

export type DoctorScheduleEntity = typeof doctorSchedules.$inferSelect;
export type NewDoctorScheduleEntity = typeof doctorSchedules.$inferInsert;
export type DoctorSlotBlockEntity = typeof doctorSlotBlocks.$inferSelect;
export type NewDoctorSlotBlockEntity = typeof doctorSlotBlocks.$inferInsert;
export type MonthlyVisitCalendarEntity = typeof monthlyVisitCalendars.$inferSelect;
export type NewMonthlyVisitCalendarEntity = typeof monthlyVisitCalendars.$inferInsert;
export type ClinicHolidayEntity = typeof clinicHolidays.$inferSelect;
export type NewClinicHolidayEntity = typeof clinicHolidays.$inferInsert;
