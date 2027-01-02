import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { doctors } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import { opdConsultations } from "@/db/schema/clinical";
import { prescriptions } from "@/db/schema/prescriptions";
import { invoices } from "@/db/schema/billing";
import { requireApiAccess, handleAuthError, getStaffAccessContext, roleHasPermission } from "@/lib/auth-guard";
import { PatientCareService } from "@/services/domain/patient-care-service";
import { normalizePhoneE164 } from "@/lib/phone";

const updatePatientSchema = z.object({
  fullName: z.string().min(2).optional(),
  gender: z.enum(["male", "female", "other"]).optional(),
  phone: z.string().min(10).optional(),
  dateOfBirth: z.string().optional(),
  age: z.number().int().positive().optional(),
  email: z.string().email().optional(),
  address: z.string().nullable().optional(),
  permanentAddress: z.string().nullable().optional(),
  city: z.string().trim().max(120).optional(),
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).optional(),
  allergies: z.array(z.string()).optional(),
  chronicConditions: z.array(z.string()).optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  emergencyContactRelation: z.string().optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { patient: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const staffAccess = await getStaffAccessContext(clinicId, user.id, role);

    // IDOR Protection: Strict compound filter scoping by clinicId and id
    const [patient] = await db
      .select()
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, id)))
      .limit(1);

    if (!patient) {
      return NextResponse.json(
        {
          success: false,
          error: "Patient not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }

    if (
      !staffAccess.canAccessAllClinicPatients &&
      staffAccess.dataScopeMode === "ASSIGNED_BRANCHES"
    ) {
      const allowedSet = new Set(staffAccess.allowedBranchIds);
      const directMatch = Boolean(patient.branchId && allowedSet.has(patient.branchId));
      if (!directMatch) {
        if (staffAccess.allowedBranchIds.length === 0) {
          return NextResponse.json(
            { success: false, error: "Forbidden: No branch access assigned" },
            { status: 403 }
          );
        }
        const [apptMatch] = await db
          .select({ id: appointments.id })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, clinicId),
              eq(appointments.patientId, id)
            )
          )
          .limit(20);
        // Check if any appointment belongs to an allowed branch
        const allowedAppt = apptMatch
          ? await db
              .select({ branchId: appointments.branchId })
              .from(appointments)
              .where(
                and(
                  eq(appointments.organizationId, clinicId),
                  eq(appointments.patientId, id)
                )
              )
              .limit(50)
          : [];
        const hasAllowedVisit = allowedAppt.some((a) => a.branchId && allowedSet.has(a.branchId));
        if (!hasAllowedVisit) {
          return NextResponse.json(
            { success: false, error: "Forbidden: Patient belongs to another branch" },
            { status: 403 }
          );
        }
      }
    }

    const { searchParams } = new URL(request.url);
    const includeRecords = searchParams.get("include") === "records";

    if (!includeRecords) {
      return NextResponse.json({
        success: true,
        clinicId,
        role,
        patient,
      });
    }

    const canViewBilling = roleHasPermission(role, { billing: ["read"] });
    const [patientAppointments, patientWorkups, patientPrescriptions, patientInvoices, care] =
      await Promise.all([
        db
          .select({
            id: appointments.id,
            appointmentDate: appointments.appointmentDate,
            timeSlot: appointments.timeSlot,
            status: appointments.status,
            priority: appointments.priority,
            tokenNumber: appointments.tokenNumber,
            department: appointments.department,
            chiefComplaints: appointments.chiefComplaints,
            consultationFee: appointments.consultationFee,
            consultationNotes: appointments.consultationNotes,
            diagnosisSummary: appointments.diagnosisSummary,
            treatmentPlan: appointments.treatmentPlan,
            isPaid: appointments.isPaid,
            doctorId: appointments.doctorId,
            doctorName: doctors.fullName,
            branchId: appointments.branchId,
            branchName: branches.name,
            branchCode: branches.branchCode,
            seriesId: appointments.seriesId,
            sessionNumber: appointments.sessionNumber,
            totalSessions: appointments.totalSessions,
          })
          .from(appointments)
          .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
          .leftJoin(branches, eq(appointments.branchId, branches.id))
          .where(
            and(
              eq(appointments.organizationId, clinicId),
              eq(appointments.patientId, id)
            )
          )
          .orderBy(desc(appointments.appointmentDate), desc(appointments.createdAt))
          .limit(50),
        db
          .select({
            id: opdConsultations.id,
            consultationNumber: opdConsultations.consultationNumber,
            appointmentId: opdConsultations.appointmentId,
            doctorRecordId: opdConsultations.doctorRecordId,
            doctorName: doctors.fullName,
            consultationDate: opdConsultations.consultationDate,
            workupReason: opdConsultations.workupReason,
            workupDataJson: opdConsultations.workupDataJson,
            status: opdConsultations.status,
            finalizedAt: opdConsultations.finalizedAt,
            systolicBp: opdConsultations.systolicBp,
            diastolicBp: opdConsultations.diastolicBp,
            pulseRate: opdConsultations.pulseRate,
            temperature: opdConsultations.temperature,
            respiratoryRate: opdConsultations.respiratoryRate,
            spo2: opdConsultations.spo2,
            heightCm: opdConsultations.heightCm,
            weightKg: opdConsultations.weightKg,
            bmi: opdConsultations.bmi,
            bloodSugarRandom: opdConsultations.bloodSugarRandom,
            chiefComplaints: opdConsultations.chiefComplaints,
            historyOfPresentIllness: opdConsultations.historyOfPresentIllness,
            physicalExamination: opdConsultations.physicalExamination,
            diagnoses: opdConsultations.diagnoses,
            prescriptions: opdConsultations.prescriptions,
            labInvestigations: opdConsultations.labInvestigations,
            advice: opdConsultations.advice,
            followUpDate: opdConsultations.followUpDate,
            createdAt: opdConsultations.createdAt,
            updatedAt: opdConsultations.updatedAt,
          })
          .from(opdConsultations)
          .leftJoin(doctors, eq(opdConsultations.doctorRecordId, doctors.id))
          .where(
            and(
              eq(opdConsultations.organizationId, clinicId),
              eq(opdConsultations.patientId, id)
            )
          )
          .orderBy(desc(opdConsultations.updatedAt))
          .limit(50),
        db
          .select({
            id: prescriptions.id,
            appointmentId: prescriptions.appointmentId,
            doctorId: prescriptions.doctorId,
            doctorName: doctors.fullName,
            status: prescriptions.status,
            chiefComplaint: prescriptions.chiefComplaint,
            diagnosis: prescriptions.diagnosis,
            itemsJson: prescriptions.itemsJson,
            therapiesJson: prescriptions.therapiesJson,
            advice: prescriptions.advice,
            followUpInstructions: prescriptions.followUpInstructions,
            followUpDate: prescriptions.followUpDate,
            approvedAt: prescriptions.approvedAt,
            createdAt: prescriptions.createdAt,
            updatedAt: prescriptions.updatedAt,
          })
          .from(prescriptions)
          .leftJoin(doctors, eq(prescriptions.doctorId, doctors.id))
          .where(
            and(
              eq(prescriptions.organizationId, clinicId),
              eq(prescriptions.patientId, id)
            )
          )
          .orderBy(desc(prescriptions.createdAt))
          .limit(50),
        canViewBilling
          ? db
              .select()
              .from(invoices)
              .where(and(eq(invoices.organizationId, clinicId), eq(invoices.patientId, id)))
              .orderBy(desc(invoices.createdAt))
              .limit(50)
          : [],
        PatientCareService.getSummary(clinicId, id, { canViewBilling }),
      ]);

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      patient,
      appointments: patientAppointments,
      opdConsultations: patientWorkups,
      prescriptions: patientPrescriptions,
      invoices: patientInvoices,
      care,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId } = await requireApiAccess(
      { patient: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canEditPatients" }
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

    const parsed = updatePatientSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updateValues: Record<string, unknown> = {
      ...parsed.data,
      updatedAt: new Date(),
    };
    if (parsed.data.phone) {
      const e164 = normalizePhoneE164(parsed.data.phone);
      if (e164) {
        updateValues.phoneE164 = e164;
      }
    }

    // IDOR Protection: Update strictly where organizationId == clinicId AND id == id
    const [updatedPatient] = await db
      .update(patients)
      .set(updateValues)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, id)))
      .returning();

    if (!updatedPatient) {
      return NextResponse.json(
        {
          success: false,
          error: "Patient not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      patient: updatedPatient,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId } = await requireApiAccess(
      { patient: ["delete"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canDeletePatients" }
    );

    // IDOR Protection: Delete strictly scoped by clinicId and id
    const [deletedPatient] = await db
      .delete(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, id)))
      .returning();

    if (!deletedPatient) {
      return NextResponse.json(
        {
          success: false,
          error: "Patient not found or belongs to another clinic organization",
          code: "NOT_FOUND",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Patient record successfully deleted",
      patient: deletedPatient,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
