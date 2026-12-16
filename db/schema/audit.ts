import { pgTable, text, timestamp, uuid, jsonb, index } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { branches } from "./branches";
import { profiles } from "./profiles";
import { doctors } from "./doctors";
import { user } from "./auth";

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "set null" }),
    actorUserId: uuid("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    userEmail: text("user_email").notNull(),
    userRole: text("user_role").notNull(),
    action: text("action").notNull(), // e.g. "VIEW_PHI", "PRESCRIBE_MEDICATION", "DISCOUNT_OVERRIDE", "DISCHARGE_PATIENT"
    module: text("module").notNull(), // e.g. "opd", "ipd", "billing", "patients", "pharmacy"
    entityType: text("entity_type").notNull(), // e.g. "patient", "consultation", "invoice", "prescription"
    entityId: text("entity_id").notNull(),
    oldData: jsonb("old_data"),
    newData: jsonb("newData"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    timestamp: timestamp("timestamp", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("audit_logs_organization_id_idx").on(table.organizationId),
    index("audit_logs_org_branch_idx").on(table.organizationId, table.branchId),
  ]
);

export type AuditLogEntity = typeof auditLogs.$inferSelect;
export type NewAuditLogEntity = typeof auditLogs.$inferInsert;

export const agentAuditLog = pgTable(
  "agent_audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    doctorId: uuid("doctor_id").references(() => doctors.id, {
      onDelete: "cascade",
    }),
    action: text("action").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>(),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("agent_audit_log_doctor_created_idx").on(table.doctorId, table.createdAt),
    index("agent_audit_log_org_created_idx").on(table.organizationId, table.createdAt),
  ]
);

export type AgentAuditLogEntity = typeof agentAuditLog.$inferSelect;
export type NewAgentAuditLogEntity = typeof agentAuditLog.$inferInsert;
