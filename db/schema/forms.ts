import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { patients } from "./patients";
import { appointments } from "./appointments";
import { branches } from "./branches";

export type FormCategory = "CONSENT" | "FOLLOW_UP";

export type FormSectionType =
  | "acknowledgement_list"
  | "checkbox_group"
  | "rating_scale_1_5"
  | "text_fields"
  | "radio_choice"
  | "document_checklist"
  | "prose";

export interface FormFieldOption {
  id: string;
  label: string;
  required?: boolean;
}

export interface FormTextFieldDef {
  id: string;
  label: string;
  placeholder?: string;
  type?: "text" | "textarea" | "date" | "number";
  required?: boolean;
}

export interface FormSectionDef {
  id: string;
  title: string;
  description?: string;
  type: FormSectionType;
  required?: boolean;
  /** Used by prose / acknowledgement_list / checkbox_group / document_checklist / rating_scale_1_5 / radio_choice */
  paragraphs?: string[];
  items?: FormFieldOption[];
  /** Used by text_fields */
  fields?: FormTextFieldDef[];
}

export interface FormResponsesPayload {
  /** Keyed by `${sectionId}.${itemId}` -> boolean (checked) */
  checks?: Record<string, boolean>;
  /** Keyed by `${sectionId}.${itemId}` -> number 1..5 */
  ratings?: Record<string, number>;
  /** Keyed by `${sectionId}.${fieldId}` -> string */
  texts?: Record<string, string>;
  /** Keyed by `${sectionId}` -> selected option id */
  radios?: Record<string, string>;
}

export const clinicalFormTemplates = pgTable(
  "clinical_form_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    category: text("category", { enum: ["CONSENT", "FOLLOW_UP"] }).notNull(),
    conditionKey: text("condition_key").notNull(),
    title: text("title").notNull(),
    shortTitle: text("short_title").notNull(),
    version: text("version").default("1.0").notNull(),
    description: text("description").default("").notNull(),
    sectionsJson: jsonb("sections_json").$type<FormSectionDef[]>().notNull(),
    linkedAppointmentTypeCodes: jsonb("linked_appointment_type_codes")
      .$type<string[]>()
      .default([])
      .notNull(),
    requiresSignature: boolean("requires_signature").default(true).notNull(),
    requiresGuardianIfMinor: boolean("requires_guardian_if_minor").default(true).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("clinical_form_templates_org_idx").on(table.organizationId),
    index("clinical_form_templates_org_cat_idx").on(table.organizationId, table.category),
    uniqueIndex("clinical_form_templates_org_slug_uidx").on(table.organizationId, table.slug),
  ]
);

export const patientFormSubmissions = pgTable(
  "patient_form_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => clinicalFormTemplates.id, { onDelete: "restrict" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, {
      onDelete: "set null",
    }),
    branchId: uuid("branch_id").references(() => branches.id, {
      onDelete: "set null",
    }),
    seriesId: uuid("series_id"),
    sentByUserId: text("sent_by_user_id"),
    status: text("status", {
      enum: ["PENDING", "SUBMITTED", "EXPIRED", "REVOKED"],
    })
      .default("PENDING")
      .notNull(),
    /** SHA-256 hex digest of the raw CSPRNG public URL token (never store raw token) */
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Locked immutable snapshot at signing time so future template edits never alter legal records */
    templateVersion: text("template_version").notNull(),
    templateSnapshotJson: jsonb("template_snapshot_json").$type<{
      title: string;
      shortTitle: string;
      category: FormCategory;
      conditionKey: string;
      version: string;
      sections: FormSectionDef[];
    }>(),
    responsesJson: jsonb("responses_json").$type<FormResponsesPayload>(),
    assistanceMode: text("assistance_mode", { enum: ["SELF", "ASSISTED"] })
      .default("SELF")
      .notNull(),
    helperName: text("helper_name"),
    helperRelation: text("helper_relation"),
    signerName: text("signer_name"),
    signerRelation: text("signer_relation", {
      enum: ["SELF", "PARENT", "GUARDIAN"],
    }),
    isMinorAtSigning: boolean("is_minor_at_signing").default(false).notNull(),
    guideName: text("guide_name"),
    guideRole: text("guide_role"),
    guideSignedAt: timestamp("guide_signed_at", { withTimezone: true }),
    /** Strictly sanitized SVG output from Kokonut SignaturePad */
    signatureSvg: text("signature_svg"),
    contentHashSha256: text("content_hash_sha256"),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    submittedIp: text("submitted_ip"),
    submittedUserAgent: text("submitted_user_agent"),
    whatsappOutboxId: uuid("whatsapp_outbox_id"),
    sendOnApproval: boolean("send_on_approval").default(false).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("patient_form_sub_org_patient_idx").on(
      table.organizationId,
      table.patientId,
      table.templateId,
      table.status
    ),
    index("patient_form_sub_org_appt_idx").on(table.organizationId, table.appointmentId),
    uniqueIndex("patient_form_sub_token_hash_uidx").on(table.tokenHash),
  ]
);

export type ClinicalFormTemplateEntity = typeof clinicalFormTemplates.$inferSelect;
export type NewClinicalFormTemplateEntity = typeof clinicalFormTemplates.$inferInsert;
export type PatientFormSubmissionEntity = typeof patientFormSubmissions.$inferSelect;
export type NewPatientFormSubmissionEntity = typeof patientFormSubmissions.$inferInsert;
