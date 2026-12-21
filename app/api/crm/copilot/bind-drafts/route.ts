import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { doctors } from "@/db/schema/doctors";
import { patients, type PatientEntity } from "@/db/schema/patients";
import { prescriptions, type PrescriptionItem } from "@/db/schema/prescriptions";
import { requireApiAccess, handleAuthError, ForbiddenError } from "@/lib/auth-guard";
import { normalizePhoneE164 } from "@/lib/phone";
import { PatientDomainService, PatientDomainError } from "@/services/domain/patient-service";
import {
  PrescriptionDomainService,
  type GroundedPrescriptionItem,
} from "@/services/domain/prescription-service";
import {
  BillingDomainService,
  type GroundedInvoiceItem,
} from "@/services/domain/billing-service";
import { DictationOrchestrator } from "@/modules/ai/copilot/dictation-orchestrator";
import { OpdDomainService } from "@/services/domain/opd-service";

const bindPatientDetailsSchema = z.object({
  fullName: z.string().trim().min(2, "Patient full name must be at least 2 characters"),
  phone: z
    .string()
    .trim()
    .min(10, "Mobile number must be at least 10 digits")
    .refine((v) => normalizePhoneE164(v) !== null, {
      message: "Enter a valid 10-digit Indian or E.164 mobile number",
    }),
  gender: z.enum(["male", "female", "other"], {
    errorMap: () => ({ message: "Patient gender is required" }),
  }),
  age: z.coerce.number().int().min(0).max(120).nullable().optional(),
  dateOfBirth: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  bloodGroup: z
    .enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"])
    .nullable()
    .optional(),
  address: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().nullable().optional(),
  allergies: z.array(z.string()).optional().default([]),
  chronicConditions: z.array(z.string()).optional().default([]),
  emergencyContactName: z.string().nullable().optional(),
  emergencyContactPhone: z.string().nullable().optional(),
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
    .optional(),
  referringDoctorName: z.string().nullable().optional(),
});

const bindDraftsSchema = z
  .object({
    doctorId: z.string().uuid("Invalid doctor UUID"),
    existingPatientId: z.string().uuid("Invalid patient UUID").optional().nullable(),
    patientDetails: bindPatientDetailsSchema.optional().nullable(),
    appointmentId: z.string().uuid("Invalid appointment UUID").optional().nullable(),
    rawTranscript: z.string().nullable().optional(),
    chiefComplaint: z.string().nullable().optional(),
    symptoms: z.array(z.string()).optional().default([]),
    diagnosis: z.string().nullable().optional(),
    followUpDate: z.string().nullable().optional(),
    followUpInstructions: z.string().nullable().optional(),
    clinicalAdvice: z.string().nullable().optional(),
    prescriptionItems: z.array(z.any()).default([]),
    therapies: z
      .array(
        z.object({
          therapyName: z.string().min(1),
          frequency: z.string().optional(),
          duration: z.string().optional(),
          instructions: z.string().optional(),
        })
      )
      .optional()
      .default([]),
    invoiceItems: z.array(z.any()).default([]),
    invoiceNotes: z.string().nullable().optional(),
    saveSummaryToWorkup: z.boolean().optional().default(true),
    workupId: z.string().uuid().optional().nullable(),
  })
  .refine((d) => Boolean(d.existingPatientId || d.patientDetails), {
    message: "Either existingPatientId or complete patientDetails is required.",
  });

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { prescription: ["draft"], patient: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canUseAiCopilot" }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = bindDraftsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Doctor ownership law: if user is "doctor", ensure they only bind to their own doctor profile
    if (role === "doctor") {
      const [doctorProfile] = await db
        .select({ id: doctors.id, userId: doctors.userId })
        .from(doctors)
        .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, data.doctorId)))
        .limit(1);

      if (!doctorProfile || doctorProfile.userId !== user.id) {
        throw new ForbiddenError(
          "Doctor ownership mismatch: You can only bind prescriptions for your own doctor profile."
        );
      }
    }

    // 1. Resolve existing patient or intake walk-in patient
    let patient: PatientEntity | null = null;
    let isNewPatient = false;

    if (data.existingPatientId) {
      const [found] = await db
        .select()
        .from(patients)
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, data.existingPatientId)))
        .limit(1);

      if (!found) {
        return NextResponse.json(
          { success: false, error: "Selected patient not found in this clinic", code: "PATIENT_NOT_FOUND" },
          { status: 404 }
        );
      }
      patient = found;
    } else if (data.patientDetails) {
      try {
        const intake = await PatientDomainService.intakePatient(
          clinicId,
          {
            fullName: data.patientDetails.fullName,
            phone: data.patientDetails.phone,
            gender: data.patientDetails.gender,
            age: data.patientDetails.age ?? null,
            dateOfBirth: data.patientDetails.dateOfBirth || null,
            email: data.patientDetails.email || null,
            bloodGroup: data.patientDetails.bloodGroup || null,
            address: data.patientDetails.address || null,
            city: data.patientDetails.city || null,
            pincode: data.patientDetails.pincode || null,
            allergies: data.patientDetails.allergies || [],
            chronicConditions: data.patientDetails.chronicConditions || [],
            emergencyContactName: data.patientDetails.emergencyContactName || null,
            emergencyContactPhone: data.patientDetails.emergencyContactPhone || null,
            referralSource: data.patientDetails.referralSource || "WALK_IN",
            referringDoctorName: data.patientDetails.referringDoctorName || null,
            communicationConsent: true,
            onDuplicate: "RETURN_EXISTING",
          },
          { userId: user.id, role, userEmail: user.email }
        );
        patient = intake.patient;
        isNewPatient = !intake.isExisting;
      } catch (err) {
        if (err instanceof PatientDomainError) {
          return NextResponse.json(
            { success: false, error: err.message, code: err.code },
            { status: err.status }
          );
        }
        throw err;
      }
    }

    if (!patient) {
      return NextResponse.json(
        { success: false, error: "Could not resolve patient record" },
        { status: 400 }
      );
    }

    // 2. Persist DRAFT Prescription with current reviewed items + deterministic allergy check
    const groundedMedicines = (data.prescriptionItems || []) as GroundedPrescriptionItem[];
    const allergyAlerts = DictationOrchestrator.checkAllergies(
      (patient.allergies as string[]) || [],
      groundedMedicines
    );

    const parsedFollowUpDate =
      data.followUpDate && !Number.isNaN(Date.parse(data.followUpDate))
        ? new Date(data.followUpDate)
        : null;

    const prescription = await PrescriptionDomainService.createDraftPrescription({
      organizationId: clinicId,
      doctorId: data.doctorId,
      patientId: patient.id,
      appointmentId: data.appointmentId || null,
      rawTranscript: data.rawTranscript || null,
      groundedItems: groundedMedicines,
      followUpDate: parsedFollowUpDate,
      extraction: {
        transcript: data.rawTranscript || "",
        chiefComplaint: data.chiefComplaint || null,
        symptoms: data.symptoms || [],
        diagnosis: data.diagnosis || null,
        medicines: [],
        therapies: (data.therapies || []).map((t) => ({
          therapyName: t.therapyName,
          frequency: t.frequency || "",
          duration: t.duration || "",
          instructions: t.instructions || "",
          confidence: 1,
        })),
        billableItems: [],
        followUpDays: null,
        followUpInstructions: data.followUpInstructions || null,
        clinicalAdvice: data.clinicalAdvice || null,
        missingInfoWarnings: [],
      },
    });

    if (allergyAlerts.length > 0) {
      await db
        .update(prescriptions)
        .set({ itemsJson: groundedMedicines as unknown as PrescriptionItem[], updatedAt: new Date() })
        .where(
          and(
            eq(prescriptions.organizationId, clinicId),
            eq(prescriptions.id, prescription.id)
          )
        );
    }

    // 3. Persist DRAFT Invoice if items exist (or default consultation item)
    const groundedBillableItems = (data.invoiceItems || []) as GroundedInvoiceItem[];
    const invoice =
      groundedBillableItems.length > 0
        ? await BillingDomainService.createDraftInvoiceFromGroundedItems({
            organizationId: clinicId,
            patientId: patient.id,
            appointmentId: data.appointmentId || null,
            groundedItems: groundedBillableItems,
            billerUserId: user.id,
            invoiceType: "opd",
            notes: data.invoiceNotes ?? null,
          })
        : null;

    // 4. Persist Medical Workup summary if ticked ON (default true)
    const workup =
      data.saveSummaryToWorkup !== false
        ? await OpdDomainService.saveCopilotDictationWorkup(clinicId, {
            workupId: data.workupId || null,
            patientId: patient.id,
            doctorId: data.doctorId,
            appointmentId: data.appointmentId || null,
            chiefComplaint: data.chiefComplaint || null,
            symptoms: data.symptoms || [],
            diagnosis: data.diagnosis || null,
            rawTranscript: data.rawTranscript || null,
            clinicalAdvice: data.clinicalAdvice || null,
            followUpInstructions: data.followUpInstructions || null,
            followUpDate: parsedFollowUpDate
              ? parsedFollowUpDate.toISOString().slice(0, 10)
              : null,
            medicines: groundedMedicines,
            therapies: data.therapies || [],
            billableItems: groundedBillableItems.map((b) => ({
              description: b.description || "Clinic Service",
              quantity: b.quantity,
              amount: b.amount,
            })),
            status: "DRAFT",
          })
        : null;

    return NextResponse.json({
      success: true,
      patient,
      isNewPatient,
      prescription,
      invoice,
      workup,
      allergyAlerts,
      groundedMedicines,
      groundedBillableItems,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
