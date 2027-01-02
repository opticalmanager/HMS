import { z } from "zod";
import { normalizePhoneE164 } from "@/lib/phone";

export const referralSources = [
  "WALK_IN",
  "INSTAGRAM",
  "FACEBOOK",
  "YOUTUBE",
  "CHATGPT",
  "WHATSAPP",
  "PHONE",
  "WEBSITE",
  "GOOGLE",
  "JUSTDIAL",
  "DOCTOR_REFERRAL",
] as const;

export function isDoctorReferralSourceValue(value?: string | null): boolean {
  const normalized = (value || "").trim().toLowerCase();
  return normalized === "doctor_referral" || normalized === "doctor referral";
}

export const bookingChannels = [
  "WEB",
  "WHATSAPP",
  "PHONE_IVR",
  "WEBSITE",
  "WALK_IN",
  "GOOGLE",
  "JUSTDIAL",
  "SOCIAL_MEDIA",
  "VOICE_DOGRAH",
] as const;

export const ageGroups = ["PAEDIATRIC", "ADULT", "SENIOR"] as const;

export const waitlistTimeWindows = ["ANY", "MORNING", "AFTERNOON", "EVENING"] as const;

export const waitlistStatuses = [
  "WAITING",
  "OFFERED",
  "CONFIRMED",
  "EXPIRED",
  "CANCELLED",
] as const;

export const enquiryStatuses = [
  "OPEN",
  "CALLBACK_DUE",
  "IN_PROGRESS",
  "CONVERTED",
  "WAITLISTED",
  "CLOSED_LOST",
] as const;

export const patientLookupSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(7, "Phone number is required")
    .refine((v) => normalizePhoneE164(v) !== null, {
      message: "Invalid Indian/E.164 mobile number",
    }),
  fullName: z.string().trim().optional(),
  dateOfBirth: z.string().trim().optional(),
});

export const patientIntakeSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
    gender: z.enum(["male", "female", "other"]).default("male"),
    phone: z
      .string()
      .trim()
      .min(10, "Phone number must be at least 10 digits")
      .refine((v) => normalizePhoneE164(v) !== null, {
        message: "Valid 10-digit Indian or E.164 mobile number required",
      }),
    branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
    uhid: z.string().trim().optional(),
    dateOfBirth: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "DOB format: YYYY-MM-DD")
      .optional()
      .or(z.literal("")),
    age: z.coerce.number().int().min(0).max(120).optional(),
    email: z.string().trim().email("Invalid email").optional().or(z.literal("")),
    address: z.string().trim().optional(),
    permanentAddress: z.string().trim().optional(),
    city: z.string().trim().optional(),
    pincode: z.string().trim().optional(),
    bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).optional(),
    emergencyContactName: z.string().trim().optional(),
    emergencyContactPhone: z.string().trim().optional(),
    emergencyContactRelation: z.string().trim().optional(),
    abhaId: z.string().trim().optional(),
    allergies: z.array(z.string()).optional(),
    chronicConditions: z.array(z.string()).optional(),
    referralSource: z.string().trim().max(120).optional(),
    referringDoctorName: z.string().trim().nullable().optional(),
    referringClinicName: z.string().trim().nullable().optional(),
    specialRequirements: z.string().trim().nullable().optional(),
    communicationConsent: z.boolean().optional(),
    requireConsent: z.boolean().default(false),
    onDuplicate: z
      .enum(["RETURN_EXISTING", "REJECT_WITH_MERGE_ALERT", "CREATE_NEW_WITH_SHARED_PHONE"])
      .default("RETURN_EXISTING"),
  })
  .superRefine((data, ctx) => {
    if (isDoctorReferralSourceValue(data.referralSource) && !data.referringDoctorName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Referring Doctor Name is mandatory when Referral Source is Doctor Referral",
        path: ["referringDoctorName"],
      });
    }
    if (data.requireConsent && data.communicationConsent !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Patient communication consent (WhatsApp/SMS/Email opt-in) is required",
        path: ["communicationConsent"],
      });
    }
  });

export const patientMergeSchema = z
  .object({
    primaryPatientId: z.string().uuid("Invalid primary patient UUID"),
    duplicatePatientId: z.string().uuid("Invalid duplicate patient UUID"),
    notes: z.string().trim().optional(),
  })
  .refine((d) => d.primaryPatientId !== d.duplicatePatientId, {
    message: "Primary and duplicate patient IDs must be distinct",
    path: ["duplicatePatientId"],
  });

export const createEnquiryTicketSchema = z
  .object({
    branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
    channel: z.enum([
      "WHATSAPP",
      "PHONE_IVR",
      "WEBSITE",
      "WALK_IN",
      "GOOGLE",
      "JUSTDIAL",
      "SOCIAL_MEDIA",
      "VOICE_DOGRAH",
    ]),
    patientId: z.string().uuid("Invalid patient UUID").nullable().optional(),
    patientName: z.string().trim().min(2, "Patient or caller name is required"),
    phone: z
      .string()
      .trim()
      .min(7, "Phone number is required")
      .refine((v) => normalizePhoneE164(v) !== null, {
        message: "Valid mobile number required",
      }),
    preferredAppointmentTypeId: z.string().uuid().nullable().optional(),
    preferredDoctorId: z.string().uuid().nullable().optional(),
    preferredDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
      .nullable()
      .optional(),
    chiefComplaint: z.string().trim().nullable().optional(),
    referralSource: z.string().trim().max(120).nullable().optional(),
    referringDoctorName: z.string().trim().nullable().optional(),
    isMissedCall: z.boolean().default(false),
    notes: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (isDoctorReferralSourceValue(data.referralSource) && !data.referringDoctorName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Referring Doctor Name is required when Referral Source is Doctor Referral",
        path: ["referringDoctorName"],
      });
    }
  });

export const updateEnquiryTicketSchema = z.object({
  status: z.enum(enquiryStatuses).optional(),
  branchId: z.string().uuid().nullable().optional(),
  preferredAppointmentTypeId: z.string().uuid().nullable().optional(),
  preferredDoctorId: z.string().uuid().nullable().optional(),
  preferredDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  chiefComplaint: z.string().trim().nullable().optional(),
  markCallbackCompleted: z.boolean().optional(),
  appointmentId: z.string().uuid().nullable().optional(),
  waitlistEntryId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});

export const createWaitlistEntrySchema = z
  .object({
    branchId: z.string().uuid("Valid branch UUID is required"),
    patientId: z.string().uuid("Valid patient UUID is required"),
    appointmentTypeId: z.string().uuid().nullable().optional(),
    preferredDoctorId: z.string().uuid().nullable().optional(),
    preferredDateStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD"),
    preferredDateEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD"),
    preferredTimeWindow: z.enum(waitlistTimeWindows).default("ANY"),
    priority: z.enum(["normal", "urgent", "emergency"]).default("normal"),
    channel: z.enum(bookingChannels).default("WEB"),
    enquiryTicketId: z.string().uuid().nullable().optional(),
    hasReferral: z.boolean().default(false),
    referralSource: z.string().trim().max(120).nullable().optional(),
    referringDoctorName: z.string().trim().nullable().optional(),
    chiefComplaints: z.string().trim().nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .refine((d) => d.preferredDateStart <= d.preferredDateEnd, {
    message: "preferredDateStart must be on or before preferredDateEnd",
    path: ["preferredDateEnd"],
  })
  .superRefine((data, ctx) => {
    if (isDoctorReferralSourceValue(data.referralSource) && !data.referringDoctorName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Referring Doctor Name is required when Referral Source is Doctor Referral",
        path: ["referringDoctorName"],
      });
    }
  });

export const confirmWaitlistOfferSchema = z.object({
  replyCode: z.string().trim().default("YES"),
  idempotencyKey: z.string().trim().optional(),
});

export const preVisitFormSubmissionSchema = z.object({
  token: z.string().trim().optional(),
  symptomsDuration: z.string().trim().optional(),
  currentMedications: z.string().trim().optional(),
  ocularHistory: z.string().trim().optional(),
  allergiesConfirmed: z.string().trim().optional(),
  priorGlassesOrLensDetails: z.string().trim().optional(),
  additionalNotes: z.string().trim().optional(),
});

export const approveRescheduleSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  notes: z.string().trim().optional().nullable(),
});
