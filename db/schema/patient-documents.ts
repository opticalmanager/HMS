import {
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { appointments } from "./appointments";
import { branches } from "./branches";
import { organizations } from "./organizations";
import { patients } from "./patients";
import type { PatientDocumentCategory } from "@/lib/patient-documents";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/** Reports, scans and outside prescriptions attached to a patient. The file is in its own table. */
export const patientDocuments = pgTable(
  "patient_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    category: text("category").$type<PatientDocumentCategory>().notNull(),
    notes: text("notes"),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    uploadedByName: text("uploaded_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    /** Removed documents stay in the database, because they are part of the medical record. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedByUserId: uuid("removed_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("patient_documents_org_patient_idx").on(
      table.organizationId,
      table.patientId,
      table.createdAt
    ),
  ]
);

/** Separate from `patient_documents`, so that listing documents never reads the files. */
export const patientDocumentFiles = pgTable("patient_document_files", {
  documentId: uuid("document_id")
    .primaryKey()
    .references(() => patientDocuments.id, { onDelete: "cascade" }),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  content: bytea("content").notNull(),
});

/** The prescription being written for a visit, before it is saved. One per appointment. */
export const opdRxDrafts = pgTable(
  "opd_rx_drafts",
  {
    appointmentId: uuid("appointment_id")
      .primaryKey()
      .references(() => appointments.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    draftJson: jsonb("draft_json").$type<Record<string, unknown>>().notNull(),
    updatedByUserId: uuid("updated_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("opd_rx_drafts_org_idx").on(table.organizationId)]
);

export type PatientDocumentEntity = typeof patientDocuments.$inferSelect;
