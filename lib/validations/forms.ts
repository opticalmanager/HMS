import { z } from "zod";

export const updateFormTemplateSchema = z.object({
  id: z.string().uuid("Invalid template UUID"),
  isActive: z.boolean().optional(),
  linkedAppointmentTypeCodes: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().max(500).optional(),
});

export const createFormSubmissionSchema = z.object({
  templateId: z.string().uuid("Invalid template UUID"),
  patientId: z.string().uuid("Invalid patient UUID"),
  appointmentId: z.string().uuid("Invalid appointment UUID").nullable().optional(),
  branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
  seriesId: z.string().uuid("Invalid series UUID").nullable().optional(),
  sendWhatsapp: z.boolean().default(true),
  sendOnApproval: z.boolean().default(false),
  recipientPhone: z.string().trim().min(8).max(20).optional(),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

export const publicFormSubmitSchema = z.object({
  responses: z.object({
    checks: z.record(z.string(), z.boolean()).optional(),
    ratings: z.record(z.string(), z.number().int().min(1).max(5)).optional(),
    texts: z.record(z.string(), z.string().max(4000)).optional(),
    radios: z.record(z.string(), z.string().max(120)).optional(),
  }),
  assistanceMode: z.enum(["SELF", "ASSISTED"]).default("SELF"),
  helperName: z.string().trim().max(160).nullable().optional(),
  helperRelation: z.string().trim().max(120).nullable().optional(),
  signerName: z.string().trim().min(2, "Signer name is required").max(160),
  signerRelation: z.enum(["SELF", "PARENT", "GUARDIAN"]).default("SELF"),
  guideName: z.string().trim().max(160).nullable().optional(),
  guideRole: z.string().trim().max(120).nullable().optional(),
  signatureSvg: z.string().min(20, "Signature is required").max(150_000),
});
