import { NextResponse, type NextRequest } from "next/server";
import { eq, and, sql, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope } from "@/lib/auth-guard";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { clinicProfiles } from "@/db/schema/clinic-profiles";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canUseAiCopilot" }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId") || undefined;
    const requestedDoctorId = searchParams.get("doctorId") || undefined;
    const appointmentId = searchParams.get("appointmentId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const dateParam = searchParams.get("date") || undefined;

    // 1. Resolve clinic timezone and today's date
    const [profile] = await db
      .select({ timezone: clinicProfiles.timezone })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, clinicId))
      .limit(1);

    const timezone = profile?.timezone || "Asia/Kolkata";
    const todayDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    const targetDate = dateParam || todayDateStr;

    // 2. Resolve linked doctor for the current user (if user is doctor or staff)
    const [linkedDoc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, clinicId), eq(doctors.userId, user.id)))
      .limit(1);

    const linkedDoctorId = linkedDoc?.id || null;

    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    // Doctor filter logic:
    // - If requestedDoctorId === "all", show all doctors' queues (no filter)
    // - If requestedDoctorId is a specific doctor UUID, filter by it
    // - If not provided and user is a doctor with a linked doctor row, default to their own queue
    // - If not provided and user is owner/admin/staff, show all appointments so nothing is hidden
    let effectiveDoctorFilter: string | undefined = undefined;
    if (requestedDoctorId && requestedDoctorId !== "all" && UUID_REGEX.test(requestedDoctorId)) {
      effectiveDoctorFilter = requestedDoctorId;
    } else if (!requestedDoctorId && role === "doctor" && linkedDoctorId) {
      effectiveDoctorFilter = linkedDoctorId;
    }

    // 3. Today's OPD Queue
    const queueConditions = [
      eq(appointments.organizationId, clinicId),
      eq(appointments.appointmentDate, targetDate),
    ];
    if (effectiveDoctorFilter) {
      queueConditions.push(eq(appointments.doctorId, effectiveDoctorFilter));
    }
    if (scope.isRestricted) {
      if (scope.allowedBranchIds.length === 0) {
        queueConditions.push(sql`1 = 0`);
      } else {
        queueConditions.push(inArray(appointments.branchId, scope.allowedBranchIds));
      }
    }
    if (branchId && UUID_REGEX.test(branchId)) {
      if (scope.isRestricted && !scope.allowedBranchIds.includes(branchId)) {
        queueConditions.push(sql`1 = 0`);
      } else {
        queueConditions.push(eq(appointments.branchId, branchId));
      }
    }

    const todayQueue = await db
      .select({
        id: appointments.id,
        tokenNumber: appointments.tokenNumber,
        status: appointments.status,
        timeSlot: appointments.timeSlot,
        priority: appointments.priority,
        chiefComplaints: appointments.chiefComplaints,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientUhid: patients.uhid,
        patientPhone: patients.phone,
        patientAge: patients.age,
        patientGender: patients.gender,
        patientAllergies: patients.allergies,
        doctorId: appointments.doctorId,
        doctorName: doctors.fullName,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .where(and(...queueConditions))
      .orderBy(appointments.tokenNumber)
      .limit(50);

    // 4. Active Doctors List
    const activeDoctors = await db
      .select({
        id: doctors.id,
        fullName: doctors.fullName,
        specialty: doctors.specialty,
        consultationFee: doctors.consultationFee,
        phoneE164: doctors.phoneE164,
        userId: doctors.userId,
      })
      .from(doctors)
      .where(and(eq(doctors.organizationId, clinicId), eq(doctors.isActive, true)))
      .orderBy(doctors.fullName);

    // 5. Selected Patient (if provided or deduced from appointment)
    let targetPatientId = patientId;
    if (!targetPatientId && appointmentId && UUID_REGEX.test(appointmentId)) {
      const [appt] = await db
        .select({ patientId: appointments.patientId })
        .from(appointments)
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, appointmentId)))
        .limit(1);
      if (appt) targetPatientId = appt.patientId;
    }

    let selectedPatient = null;
    if (targetPatientId) {
      if (UUID_REGEX.test(targetPatientId)) {
        const [p] = await db
          .select()
          .from(patients)
          .where(and(eq(patients.organizationId, clinicId), eq(patients.id, targetPatientId)))
          .limit(1);
        selectedPatient = p || null;
      } else {
        // Resilient fallback: lookup by UHID or phone if non-UUID is passed
        const [p] = await db
          .select()
          .from(patients)
          .where(
            and(
              eq(patients.organizationId, clinicId),
              sql`(${patients.uhid} = ${targetPatientId} OR ${patients.phone} = ${targetPatientId})`
            )
          )
          .limit(1);
        selectedPatient = p || null;
      }
    }

    // 6. Role Capabilities
    const capabilities = {
      canPrescribeDraft: role === "owner" || role === "admin" || role === "doctor",
      canApprovePrescription: role === "owner" || role === "doctor",
      canIssueInvoice:
        role === "owner" || role === "admin" || role === "branch_incharge" || role === "receptionist",
      canBlockSlots:
        role === "owner" || role === "admin" || role === "branch_incharge" || role === "doctor",
      isDoctorUser: role === "doctor",
      role,
    };

    return NextResponse.json({
      success: true,
      todayDateStr,
      timezone,
      linkedDoctorId,
      doctors: activeDoctors,
      todayQueue,
      selectedPatient,
      capabilities,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
