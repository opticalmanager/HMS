import { z } from "zod";

/**
 * Medicine item extracted from doctor-patient clinical encounter.
 */
export const ExtractedMedicineSchema = z.object({
  spokenName: z
    .string()
    .describe("Spoken name of the medicine, brand name, or salt (e.g. Paracetamol, Augmentin 625, Refresh Tears)"),
  dosage: z
    .string()
    .nullish()
    .default("")
    .describe("Dosage strength or form ONLY if explicitly spoken by doctor (e.g. 500mg, 1 drop, 5ml). Return empty string if not stated — NEVER guess."),
  frequency: z
    .string()
    .nullish()
    .default("")
    .describe("Dosing frequency notation ONLY if explicitly spoken (e.g. 1-0-1, OD, BD, TDS, QID, SOS, HS). Return empty string if not stated — NEVER guess."),
  durationDays: z
    .number()
    .int()
    .min(0)
    .nullish()
    .default(0)
    .describe("Duration of treatment in days ONLY if explicitly spoken (e.g. 5 for 5 days, 7 for 1 week). Return 0 or null if not stated — NEVER invent a default duration."),
  instructions: z
    .string()
    .nullish()
    .default("")
    .describe("Specific administration instructions ONLY if explicitly spoken (e.g. After food, At bedtime). Return empty string if not stated."),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .default(0.9)
    .describe("Extraction confidence score between 0.0 and 1.0"),
});

export type ExtractedMedicine = z.infer<typeof ExtractedMedicineSchema>;

/**
 * Billable clinical service or procedure item extracted from visit.
 */
export const ExtractedBillableItemSchema = z.object({
  spokenServiceName: z
    .string()
    .describe("Name of procedure, lab investigation, consultation or tariff spoken (e.g. General OPD Consultation, ECG, CBC, Dressing)"),
  quantity: z
    .number()
    .int()
    .min(1)
    .describe("Quantity of service or test, typically 1"),
  customAmountIfStated: z
    .number()
    .nullable()
    .describe("Custom monetary price if explicitly dictated by the doctor, or null if standard clinic tariff applies"),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe("Extraction confidence score between 0.0 and 1.0"),
});

export type ExtractedBillableItem = z.infer<typeof ExtractedBillableItemSchema>;

/**
 * Non-pharmacological therapy, exercise, or procedure item extracted from clinical encounter.
 */
export const ExtractedTherapySchema = z.object({
  itemType: z
    .enum(["therapy", "test"])
    .optional()
    .describe("Use 'test' for diagnostic investigations/tests, or 'therapy' for therapies, exercises, or procedures"),
  therapyName: z
    .string()
    .describe("Name of therapy, vision exercise, patching, diagnostic test, or clinical procedure (e.g. Vision Therapy, Pencil Push-ups, Occlusion Patching, OCT Macula)"),
  frequency: z
    .string()
    .nullish()
    .default("")
    .describe("Schedule or frequency ONLY if dictated (e.g. Twice daily, 2 hours/day, Weekly), otherwise empty string"),
  duration: z
    .string()
    .nullish()
    .default("")
    .describe("Duration ONLY if dictated (e.g. 4 weeks, 15 days), otherwise empty string"),
  instructions: z
    .string()
    .nullish()
    .default("")
    .describe("Specific therapy instructions ONLY if dictated, otherwise empty string"),
  fromOpd: z.boolean().optional().describe("Set by the app only. Leave it out."),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .default(0.9)
    .describe("Extraction confidence score between 0.0 and 1.0"),
});

export type ExtractedTherapy = z.infer<typeof ExtractedTherapySchema>;

/**
 * Optional billing preferences extracted ONLY if explicitly stated in dictation.
 */
export const ExtractedBillingHintsSchema = z.object({
  paymentMode: z
    .enum(["cash", "upi", "card", "netbanking", "insurance"])
    .nullable()
    .optional()
    .describe("Payment mode ONLY if explicitly dictated (e.g. 'paid via UPI'), otherwise null"),
  discountAmount: z
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe("Discount amount in INR ONLY if explicitly dictated, otherwise null"),
  notes: z
    .string()
    .nullable()
    .optional()
    .describe("Billing note or reference ONLY if dictated, otherwise null"),
});

export type ExtractedBillingHints = z.infer<typeof ExtractedBillingHintsSchema>;

/**
 * Optional patient identity/demographics extracted ONLY when explicitly stated in dictation.
 */
export const ExtractedPatientDetailsSchema = z.object({
  fullName: z
    .string()
    .nullable()
    .describe(
      "Patient full name ONLY if explicitly stated in the dictation, otherwise null. Never guess or invent a name."
    ),
  phone: z
    .string()
    .nullable()
    .describe(
      "Patient mobile/phone number ONLY if explicitly spoken or written in the dictation, otherwise null."
    ),
  age: z
    .number()
    .int()
    .min(0)
    .max(120)
    .nullable()
    .describe("Patient age in years ONLY if explicitly stated in the dictation, otherwise null."),
  gender: z
    .enum(["male", "female", "other"])
    .nullable()
    .describe(
      "Patient gender ('male', 'female', or 'other') ONLY if explicitly stated in the dictation (e.g. '42M', 'female', 'ladki'), otherwise null."
    ),
  dateOfBirth: z
    .string()
    .nullable()
    .optional()
    .describe("Date of birth in YYYY-MM-DD ONLY if explicitly stated, otherwise null."),
  email: z
    .string()
    .nullable()
    .optional()
    .describe("Email address ONLY if explicitly stated, otherwise null."),
  bloodGroup: z
    .enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"])
    .nullable()
    .optional()
    .describe("Blood group ONLY if explicitly stated, otherwise null."),
  address: z
    .string()
    .nullable()
    .optional()
    .describe("Street/locality address ONLY if explicitly stated, otherwise null."),
  city: z
    .string()
    .nullable()
    .optional()
    .describe("City ONLY if explicitly stated, otherwise null."),
  pincode: z
    .string()
    .nullable()
    .optional()
    .describe("PIN code ONLY if explicitly stated, otherwise null."),
  allergies: z
    .array(z.string())
    .optional()
    .describe("Drug/food allergies ONLY if explicitly stated (e.g. 'allergic to penicillin'), otherwise []."),
  chronicConditions: z
    .array(z.string())
    .optional()
    .describe("Chronic medical conditions ONLY if explicitly stated (e.g. 'diabetic', 'hypertensive'), otherwise []."),
  emergencyContactName: z
    .string()
    .nullable()
    .optional()
    .describe("Emergency contact / guardian name ONLY if explicitly stated, otherwise null."),
  emergencyContactPhone: z
    .string()
    .nullable()
    .optional()
    .describe("Emergency contact / guardian phone ONLY if explicitly stated, otherwise null."),
  referralSource: z
    .enum([
      "WALK_IN",
      "WHATSAPP",
      "PHONE",
      "WEBSITE",
      "GOOGLE",
      "JUSTDIAL",
      "DOCTOR_REFERRAL",
      "SOCIAL_MEDIA",
    ])
    .nullable()
    .optional()
    .describe("Referral source ONLY if explicitly stated, otherwise null."),
  referringDoctorName: z
    .string()
    .nullable()
    .optional()
    .describe("Referring doctor name ONLY if explicitly stated, otherwise null."),
});

export type ExtractedPatientDetails = z.infer<typeof ExtractedPatientDetailsSchema>;

/**
 * Gemini-friendly Structured Visit Extraction Schema.
 * Kept flat with clear .describe() hints to maximize native JSON output accuracy.
 */
export const VisitExtractionSchema = z.object({
  transcript: z
    .string()
    .describe("Cleaned verbatim transcript of the clinical consultation in English or Hinglish (internal doctor reference only, never printed on patient documents)"),
  clinicalSummary: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Formal, professional, patient-shareable clinical consultation summary written in crisp third-person medical English (2-4 sentences summarizing presenting complaints, clinical assessment/diagnosis, treatment/therapy plan, and follow-up ONLY from what the doctor stated). NEVER copy colloquial Hinglish or raw spoken dictation verbatim."
    ),
  patientDetails: ExtractedPatientDetailsSchema
    .nullish()
    .describe(
      "Patient details ONLY if explicitly stated in the dictation. Set each unmentioned field to null or []."
    ),
  chiefComplaint: z
    .string()
    .nullable()
    .describe("Primary symptom, complaint, or reason for clinic visit (e.g. High grade fever with chills for 3 days)"),
  symptoms: z
    .array(z.string())
    .describe("List of individual clinical symptoms reported by patient or observed by doctor"),
  diagnosis: z
    .string()
    .nullable()
    .describe("Clinical diagnosis or provisional assessment formulated by the physician (e.g. Acute Viral Bronchitis, Type 2 Diabetes)"),
  medicines: z
    .array(ExtractedMedicineSchema)
    .describe("Prescribed pharmaceuticals including strength, frequency, and duration"),
  therapies: z
    .array(ExtractedTherapySchema)
    .optional()
    .describe("Prescribed non-pharmacological therapies, vision exercises, patching, or clinical procedures ONLY if stated"),
  billableItems: z
    .array(ExtractedBillableItemSchema)
    .describe("Billable clinical procedures, consultations, investigations, or charges ONLY if explicitly mentioned by the doctor. Return [] if no billable services or fees were stated — NEVER invent a consultation fee."),
  followUpDays: z
    .number()
    .int()
    .nullable()
    .describe("Recommended follow-up visit duration in days, or null if not stated"),
  followUpInstructions: z
    .string()
    .nullish()
    .describe("Specific follow-up instructions or red-flag return criteria ONLY if dictated, otherwise null"),
  clinicalAdvice: z
    .string()
    .nullish()
    .describe("General lifestyle/clinical advice (e.g. 'reduce screen time', 'drink plenty of fluids') ONLY if dictated, otherwise null"),
  billingHints: ExtractedBillingHintsSchema
    .nullish()
    .describe("Billing hints (paymentMode, discountAmount, notes) ONLY if explicitly dictated, otherwise null"),
  missingInfoWarnings: z
    .array(z.string())
    .describe("Clinical alerts for missing crucial details, such as unspecified dosage, missing duration, or unclear instructions"),
});

export type VisitExtraction = z.infer<typeof VisitExtractionSchema>;
