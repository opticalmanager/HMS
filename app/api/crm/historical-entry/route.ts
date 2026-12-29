import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { opdConsultations } from "@/db/schema/clinical";
import { prescriptions } from "@/db/schema/prescriptions";
import { auditLogs } from "@/db/schema/audit";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import { normalizePhoneE164 } from "@/lib/phone";
import { generateUniqueMrdNumber } from "@/lib/mrd";
import { classifyAgeGroup } from "@/services/domain/patient-service";
import {
  opdWorkupReasonSchema,
  validateWorkupData,
  type CaseSheetData,
  type GeneralOpdData,
  type OpdWorkupReason,
  type OrthopticsBvData,
  type RefractionData,
} from "@/lib/validations/opd-workup";

const historicalSaveSchema = z.object({
  patientMode: z.enum(["existing", "new"]).default("new"),
  existingPatientId: z.string().uuid().optional().nullable(),
  patient: z.object({
    fullName: z.string().trim().min(2, "Patient full name is required"),
    gender: z.enum(["male", "female", "other"]).default("male"),
    phone: z.string().trim().default(""),
    phoneUnavailable: z.boolean().default(false),
    age: z.coerce.number().int().min(0).max(125).optional().nullable(),
    dateOfBirth: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "DOB must be YYYY-MM-DD")
      .optional()
      .nullable()
      .or(z.literal("")),
    city: z.string().trim().optional().nullable(),
    address: z.string().trim().optional().nullable(),
    referredBy: z.string().trim().optional().nullable(),
  }),
  visit: z.object({
    branchId: z.string().uuid("Valid branch is required"),
    doctorId: z.string().uuid("Valid doctor is required"),
    appointmentDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Visit date must be YYYY-MM-DD"),
    timeSlot: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "Time slot must be HH:mm")
      .default("10:00"),
    appointmentTypeCode: z.string().trim().optional().nullable(),
    chiefComplaint: z.string().trim().optional().nullable(),
    diagnosisSummary: z.string().trim().optional().nullable(),
    treatmentPlan: z.string().trim().optional().nullable(),
    consultationNotes: z.string().trim().optional().nullable(),
  }),
  consultations: z
    .array(
      z.object({
        workupReason: opdWorkupReasonSchema,
        workupData: z.record(z.string(), z.unknown()),
      })
    )
    .min(1, "At least one OPD workup form is required"),
  prescription: z
    .object({
      diagnosis: z.string().trim().optional().nullable(),
      clinicalAdvice: z.string().trim().optional().nullable(),
      followUpDays: z.string().trim().optional().nullable(),
      followUpInstructions: z.string().trim().optional().nullable(),
      items: z
        .array(
          z.object({
            brandName: z.string().trim().min(1),
            dosage: z.string().trim().default("As directed"),
            frequency: z.string().trim().default("1-0-1"),
            durationDays: z.coerce.number().int().min(1).max(365).default(5),
            instructions: z.string().trim().optional(),
          })
        )
        .default([]),
      therapies: z
        .array(
          z.object({
            therapyName: z.string().trim().min(1),
            frequency: z.string().trim().optional(),
            duration: z.string().trim().optional(),
            instructions: z.string().trim().optional(),
          })
        )
        .default([]),
    })
    .optional(),
});

function extractClinicalSummaryFields(
  reason: OpdWorkupReason,
  data: Record<string, unknown>
): {
  chiefComplaints: string[];
  advice: string | null;
  followUpDate: string | null;
  physicalExamination: string | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  heightCm: string | null;
  weightKg: string | null;
  bmi: string | null;
} {
  const complaints: string[] = [];
  let advice: string | null = null;
  let followUpDate: string | null = null;
  let physicalExamination: string | null = null;
  let systolicBp: number | null = null;
  let diastolicBp: number | null = null;
  let heightCm: string | null = null;
  let weightKg: string | null = null;
  let bmi: string | null = null;

  if (reason === "GENERAL_OPD") {
    const g = data as unknown as GeneralOpdData;
    if (g.chiefComplaint?.trim()) complaints.push(g.chiefComplaint.trim());
    if (g.advice?.trim()) advice = g.advice.trim();
    if (g.followUpDate?.trim()) followUpDate = g.followUpDate.trim();
    if (g.ocularExamination?.trim()) physicalExamination = g.ocularExamination.trim();
  } else if (reason === "CASE_SHEET") {
    const cs = data as unknown as CaseSheetData;
    for (const c of cs.chiefComplaints || []) {
      if (c.complaint?.trim()) {
        const suffix = [c.eye, c.durationValue ? `${c.durationValue} ${c.durationUnit}` : ""]
          .filter(Boolean)
          .join(", ");
        complaints.push(suffix ? `${c.complaint.trim()} (${suffix})` : c.complaint.trim());
      }
    }
    if (cs.chiefComplaintsNotes?.trim() && complaints.length === 0) {
      complaints.push(cs.chiefComplaintsNotes.trim());
    }
    const sys = Number(cs.bpSystolic);
    const dia = Number(cs.bpDiastolic);
    if (Number.isFinite(sys) && sys > 0) systolicBp = Math.round(sys);
    if (Number.isFinite(dia) && dia > 0) diastolicBp = Math.round(dia);
    const h = parseFloat(cs.heightCms);
    const w = parseFloat(cs.weightKgs);
    if (Number.isFinite(h) && h > 0) heightCm = h.toFixed(1);
    if (Number.isFinite(w) && w > 0) weightKg = w.toFixed(2);
    const computedBmi =
      Number.isFinite(h) && Number.isFinite(w) && h > 0 && w > 0
        ? (w / Math.pow(h / 100, 2)).toFixed(1)
        : cs.bmi?.trim()
        ? Number(cs.bmi).toFixed(1)
        : null;
    if (computedBmi && computedBmi !== "NaN") bmi = computedBmi;
    const examParts = [cs.generalExamination, cs.systemicExamination].filter((x) => x?.trim());
    if (examParts.length > 0) physicalExamination = examParts.join(" | ");
  } else if (reason === "ORTHOPTICS_BV") {
    const o = data as unknown as OrthopticsBvData;
    if (o.chiefComplaints?.trim()) complaints.push(o.chiefComplaints.trim());
    if (o.otherComments?.trim()) advice = o.otherComments.trim();
  } else if (reason === "REFRACTION") {
    const r = data as unknown as RefractionData;
    if (r.dispensingRemarks?.trim()) advice = r.dispensingRemarks.trim();
  }

  return {
    chiefComplaints: complaints,
    advice,
    followUpDate,
    physicalExamination,
    systolicBp,
    diastolicBp,
    heightCm,
    weightKg,
    bmi,
  };
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { patient: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = historicalSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    if (scope.isRestricted && !scope.allowedBranchIds.includes(payload.visit.branchId)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this branch" },
        { status: 403 }
      );
    }

    const validatedConsultations: Array<{
      workupReason: OpdWorkupReason;
      workupData: Record<string, unknown>;
    }> = [];
    for (const entry of payload.consultations) {
      const check = validateWorkupData(entry.workupReason, entry.workupData);
      if (!check.success) {
        return NextResponse.json(
          {
            success: false,
            error: `Invalid ${entry.workupReason} data: ${check.error.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; ")}`,
          },
          { status: 400 }
        );
      }
      validatedConsultations.push({
        workupReason: entry.workupReason,
        workupData: check.data as Record<string, unknown>,
      });
    }

    // Validate phone unless explicitly marked unavailable on old paper file
    let phoneE164: string | null = null;
    let storedPhone = "0000000000";
    if (!payload.patient.phoneUnavailable && payload.patient.phone.trim()) {
      phoneE164 = normalizePhoneE164(payload.patient.phone);
      if (!phoneE164) {
        return NextResponse.json(
          {
            success: false,
            error: "Enter a valid 10-digit mobile number or check 'No phone on file'.",
          },
          { status: 400 }
        );
      }
      const digits = payload.patient.phone.replace(/\D/g, "");
      storedPhone = digits.length >= 10 ? digits.slice(-10) : digits;
    } else if (!payload.patient.phoneUnavailable && !payload.patient.phone.trim() && payload.patientMode === "new") {
      return NextResponse.json(
        {
          success: false,
          error: "Patient phone number is required unless 'No phone on file' is checked.",
        },
        { status: 400 }
      );
    }

    const now = new Date();

    const result = await db.transaction(async (tx) => {
      // 1. Verify branch & doctor belong to clinic
      const [branch] = await tx
        .select({ id: branches.id, name: branches.name, branchCode: branches.branchCode })
        .from(branches)
        .where(and(eq(branches.id, payload.visit.branchId), eq(branches.organizationId, clinicId)))
        .limit(1);
      if (!branch) {
        throw new Error("Selected branch not found in this clinic.");
      }

      const [doctor] = await tx
        .select({ id: doctors.id, fullName: doctors.fullName, specialty: doctors.specialty })
        .from(doctors)
        .where(and(eq(doctors.id, payload.visit.doctorId), eq(doctors.organizationId, clinicId)))
        .limit(1);
      if (!doctor) {
        throw new Error("Selected doctor not found in this clinic.");
      }

      // Optional AppointmentType lookup
      let appointmentTypeId: string | null = null;
      if (payload.visit.appointmentTypeCode) {
        const [atype] = await tx
          .select({ id: appointmentTypes.id })
          .from(appointmentTypes)
          .where(
            and(
              eq(appointmentTypes.organizationId, clinicId),
              eq(appointmentTypes.code, payload.visit.appointmentTypeCode)
            )
          )
          .limit(1);
        appointmentTypeId = atype?.id ?? null;
      }

      // 2. Resolve or create Patient
      let patientRow = null as (typeof patients.$inferSelect) | null;

      if (payload.patientMode === "existing" && payload.existingPatientId) {
        const [found] = await tx
          .select()
          .from(patients)
          .where(
            and(
              eq(patients.id, payload.existingPatientId),
              eq(patients.organizationId, clinicId),
              isNull(patients.mergedIntoPatientId)
            )
          )
          .limit(1);
        if (!found) {
          throw new Error("Selected existing patient was not found.");
        }
        patientRow = found;
      }

      if (!patientRow && phoneE164) {
        const normalizedName = payload.patient.fullName.trim().toLowerCase();
        const [sameNamePhone] = await tx
          .select()
          .from(patients)
          .where(
            and(
              eq(patients.organizationId, clinicId),
              eq(patients.phoneE164, phoneE164),
              isNull(patients.mergedIntoPatientId),
              sql`lower(trim(${patients.fullName})) = ${normalizedName}`
            )
          )
          .limit(1);
        if (sameNamePhone) {
          patientRow = sameNamePhone;
        }
      }

      if (!patientRow) {
        const { age, ageGroup } = classifyAgeGroup({
          dateOfBirth: payload.patient.dateOfBirth || null,
          age: payload.patient.age ?? null,
          now,
        });
        const uhid = await generateUniqueMrdNumber(tx, clinicId, {
          branchId: branch.id,
          branchCode: branch.branchCode,
          branchName: branch.name,
          dateOrYear: payload.visit.appointmentDate || now,
        });

        const [createdPat] = await tx
          .insert(patients)
          .values({
            organizationId: clinicId,
            branchId: branch.id,
            uhid,
            fullName: payload.patient.fullName.trim(),
            gender: payload.patient.gender,
            dateOfBirth: payload.patient.dateOfBirth || null,
            age,
            ageGroup,
            phone: storedPhone,
            phoneE164,
            city: payload.patient.city?.trim() || null,
            address: payload.patient.address?.trim() || null,
            referringDoctorName: payload.patient.referredBy?.trim() || null,
            referralSource: payload.patient.referredBy?.trim() ? "DOCTOR_REFERRAL" : "WALK_IN",
            communicationConsent: false,
            source: "historical_entry",
          })
          .returning();

        patientRow = createdPat;
      }

      // 3. Create Completed Historical Appointment (NO notifications, safe token assignment)
      const [maxTokenRow] = await tx
        .select({
          maxToken: sql<number>`coalesce(max(${appointments.tokenNumber}), 0)::int`,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            eq(appointments.appointmentDate, payload.visit.appointmentDate)
          )
        );
      const nextToken = (maxTokenRow?.maxToken ?? 0) + 1;

      const historicalSlotIso = `${payload.visit.appointmentDate}T${payload.visit.timeSlot}:00+05:30`;
      const slotStart = new Date(historicalSlotIso);
      const validSlotStart = Number.isNaN(slotStart.getTime()) ? now : slotStart;
      const validSlotEnd = new Date(validSlotStart.getTime() + 20 * 60 * 1000);

      const primaryExtracted = extractClinicalSummaryFields(
        validatedConsultations[0].workupReason,
        validatedConsultations[0].workupData
      );
      const resolvedChiefComplaint =
        payload.visit.chiefComplaint?.trim() ||
        primaryExtracted.chiefComplaints.join("; ") ||
        null;

      const [createdAppt] = await tx
        .insert(appointments)
        .values({
          organizationId: clinicId,
          branchId: branch.id,
          appointmentTypeId,
          durationMinutes: 20,
          bufferMinutes: 0,
          patientId: patientRow.id,
          doctorId: doctor.id,
          department: doctor.specialty || "Ophthalmology",
          tokenNumber: nextToken,
          appointmentDate: payload.visit.appointmentDate,
          timeSlot: payload.visit.timeSlot,
          slotStart: validSlotStart,
          slotEnd: validSlotEnd,
          source: "WEB",
          visitType: "ON_CENTRE",
          bookingChannel: "WALK_IN",
          status: "completed",
          approvalStatus: "NOT_REQUIRED",
          hasReferral: Boolean(payload.patient.referredBy?.trim()),
          referralSource: payload.patient.referredBy?.trim() ? "DOCTOR_REFERRAL" : "WALK_IN",
          referringDoctorName: payload.patient.referredBy?.trim() || null,
          communicationConsent: false,
          chiefComplaints: resolvedChiefComplaint,
          diagnosisSummary: payload.visit.diagnosisSummary?.trim() || null,
          treatmentPlan: payload.visit.treatmentPlan?.trim() || null,
          consultationNotes:
            payload.visit.consultationNotes?.trim() ||
            "Entered via Historical Entry digitization",
          completedAt: validSlotEnd,
        })
        .returning();

      // 4. Create Finalized OPD Consultations for all submitted workup forms
      const createdConsultations = [];
      for (const workup of validatedConsultations) {
        const extracted = extractClinicalSummaryFields(
          workup.workupReason,
          workup.workupData
        );
        const year = payload.visit.appointmentDate.slice(0, 4) || String(now.getFullYear());
        const consultNum = `OPD-${year}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

        const [consult] = await tx
          .insert(opdConsultations)
          .values({
            consultationNumber: consultNum,
            organizationId: clinicId,
            branchId: branch.id,
            patientId: patientRow.id,
            doctorRecordId: doctor.id,
            appointmentId: createdAppt.id,
            consultationDate: payload.visit.appointmentDate,
            workupReason: workup.workupReason,
            workupDataJson: workup.workupData,
            status: "FINALIZED",
            finalizedAt: now,
            systolicBp: extracted.systolicBp,
            diastolicBp: extracted.diastolicBp,
            heightCm: extracted.heightCm,
            weightKg: extracted.weightKg,
            bmi: extracted.bmi,
            chiefComplaints:
              extracted.chiefComplaints.length > 0
                ? extracted.chiefComplaints
                : resolvedChiefComplaint
                ? [resolvedChiefComplaint]
                : [],
            physicalExamination: extracted.physicalExamination,
            advice: extracted.advice || payload.visit.treatmentPlan?.trim() || null,
            followUpDate: extracted.followUpDate,
          })
          .returning();

        createdConsultations.push(consult);
      }

      // 5. Optional Prescription
      let createdPrescription = null;
      const rx = payload.prescription;
      const hasRx =
        rx &&
        (rx.items.length > 0 ||
          rx.therapies.length > 0 ||
          Boolean(rx.diagnosis?.trim()) ||
          Boolean(rx.clinicalAdvice?.trim()));

      if (hasRx && rx) {
        const [rxRow] = await tx
          .insert(prescriptions)
          .values({
            organizationId: clinicId,
            branchId: branch.id,
            appointmentId: createdAppt.id,
            doctorId: doctor.id,
            patientId: patientRow.id,
            status: "APPROVED",
            chiefComplaint: resolvedChiefComplaint,
            diagnosis: rx.diagnosis?.trim() || payload.visit.diagnosisSummary?.trim() || null,
            itemsJson: rx.items.map((item) => ({
              brandName: item.brandName,
              dosage: item.dosage,
              frequency: item.frequency,
              durationDays: item.durationDays,
              instructions: item.instructions,
            })),
            therapiesJson: rx.therapies.map((t) => ({
              therapyName: t.therapyName,
              frequency: t.frequency,
              duration: t.duration,
              instructions: t.instructions,
            })),
            advice: rx.clinicalAdvice?.trim() || null,
            followUpInstructions: rx.followUpInstructions?.trim() || null,
            approvedByUserId: user.id,
            approvedAt: now,
          })
          .returning();
        createdPrescription = rxRow;
      }

      // 6. Audit Log
      await tx.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: branch.id,
        actorUserId: user.id,
        userEmail: user.email || "staff@clinix.local",
        userRole: role,
        action: "HISTORICAL_RECORD_IMPORTED",
        module: "historical_entry",
        entityType: "appointment",
        entityId: createdAppt.id,
        newData: {
          patientId: patientRow.id,
          uhid: patientRow.uhid,
          visitDate: payload.visit.appointmentDate,
          workupReasons: validatedConsultations.map((w) => w.workupReason),
          hasPrescription: Boolean(createdPrescription),
        },
      });

      return {
        patient: patientRow,
        appointment: createdAppt,
        consultations: createdConsultations,
        prescription: createdPrescription,
      };
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("not found")) {
      return NextResponse.json({ success: false, error: err.message }, { status: 404 });
    }
    return handleAuthError(err);
  }
}
