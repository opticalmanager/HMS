import { NextResponse, type NextRequest } from "next/server";
import { eq, and, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { doctors } from "@/db/schema/doctors";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { member } from "@/db/schema/auth";
import { staffProfiles } from "@/db/schema/staff";
import { staffNotifications } from "@/db/schema/notifications";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import { addAllergies } from "@/lib/allergies";
import { normalizePhoneE164 } from "@/lib/phone";
import {
  requireApiAccess,
  handleAuthError,
  ForbiddenError,
  getStaffAccessContext,
  getEffectiveBranchScope,
  assertBranchInScope,
} from "@/lib/auth-guard";
import { ScheduleService } from "@/services/domain/schedule-service";
import {
  AppointmentDomainService,
  SchedulingRuleError,
  SlotBlockedError,
  SlotConflictError,
} from "@/services/domain/appointment-service";
import { PatientDomainService } from "@/services/domain/patient-service";
import { EnquiryService } from "@/services/domain/enquiry-service";
import { canUseEvaTool } from "@/modules/ai/copilot/access-policy";
import { confirmActionSchema } from "@/modules/ai/copilot/confirm-contract";

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canUseAiCopilot" }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON body" },
        { status: 400 }
      );
    }

    const parsed = confirmActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const [staffAccess, branchScope] = await Promise.all([
      getStaffAccessContext(clinicId, user.id, role),
      getEffectiveBranchScope(clinicId, user.id, role),
    ]);
    const accessCheck = canUseEvaTool(parsed.data.action, {
      role,
      ...staffAccess,
    });
    if (!accessCheck.allowed) {
      throw new ForbiddenError(accessCheck.reason || "Action not permitted by your Staff Access settings.");
    }

    if (parsed.data.action === "CONFIRM_BLOCK_SLOT") {
      // Doctor ownership check when doctor role blocks own slot
      if (role === "doctor") {
        const [doctorProfile] = await db
          .select({ id: doctors.id, userId: doctors.userId })
          .from(doctors)
          .where(
            and(
              eq(doctors.organizationId, clinicId),
              eq(doctors.id, parsed.data.doctorId)
            )
          )
          .limit(1);

        if (!doctorProfile || doctorProfile.userId !== user.id) {
          throw new ForbiddenError("Doctor ownership mismatch: You can only block slots for your own doctor profile.");
        }
      }

      // Step 2 of 2-Step Destructive Action: dryRun = false
      const result = await ScheduleService.blockDoctorSlot(clinicId, {
        doctorId: parsed.data.doctorId,
        startAt: new Date(parsed.data.startAt),
        endAt: new Date(parsed.data.endAt),
        reason: parsed.data.reason || "Doctor schedule blocked via Copilot",
        createdByUserId: user.id,
        createdVia: "WEB",
        notifyAffectedPatients: parsed.data.notifyAffectedPatients ?? true,
        dryRun: false,
      });

      return NextResponse.json({
        success: true,
        action: "CONFIRM_BLOCK_SLOT",
        result,
      });
    }

    if (parsed.data.action === "CONFIRM_BOOK_FOLLOWUP") {
      if (branchScope.isRestricted) {
        assertBranchInScope(branchScope, parsed.data.branchId ?? null);
      }

      const appointment = await AppointmentDomainService.createAppointment(clinicId, {
        patientId: parsed.data.patientId,
        doctorId: parsed.data.doctorId,
        branchId: parsed.data.branchId || undefined,
        department: parsed.data.department,
        appointmentDate: parsed.data.appointmentDate,
        timeSlot: parsed.data.timeSlot,
        chiefComplaints: parsed.data.chiefComplaints || "Follow-up consultation",
        source: "WEB",
      });

      return NextResponse.json({
        success: true,
        action: "CONFIRM_BOOK_FOLLOWUP",
        appointment,
      });
    }

    if (parsed.data.action === "CONFIRM_REGISTER_PATIENT") {
      if (branchScope.isRestricted) {
        assertBranchInScope(branchScope, parsed.data.branchId ?? null);
      }

      const created = await PatientDomainService.intakePatient(
        clinicId,
        {
          fullName: parsed.data.fullName,
          phone: parsed.data.phone,
          gender: parsed.data.gender,
          age: parsed.data.age ?? null,
          city: parsed.data.city ?? null,
          allergies: parsed.data.allergies,
          chronicConditions: parsed.data.chronicConditions,
          branchId: parsed.data.branchId ?? null,
          source: "AI_COPILOT",
        },
        { userId: user.id, role, userEmail: user.email }
      );

      return NextResponse.json({
        success: true,
        action: "CONFIRM_REGISTER_PATIENT",
        patient: created.patient,
        isExisting: created.isExisting,
      });
    }

    if (parsed.data.action === "CONFIRM_UPDATE_PATIENT") {
      if (
        role !== "owner" &&
        staffAccess.canAccessAllClinicPatients === false &&
        branchScope.isRestricted
      ) {
        const [patScope] = await db
          .select({ branchId: patients.branchId })
          .from(patients)
          .where(and(eq(patients.organizationId, clinicId), eq(patients.id, parsed.data.patientId)))
          .limit(1);
        if (!patScope) {
          return NextResponse.json({ success: false, error: "Patient not found" }, { status: 404 });
        }
        assertBranchInScope(branchScope, patScope.branchId);
      }

      const updateFields: Record<string, unknown> = { updatedAt: new Date() };
      const u = parsed.data.updates;
      if (u.phone) {
        updateFields.phone = u.phone;
        const e164 = normalizePhoneE164(u.phone);
        if (e164) updateFields.phoneE164 = e164;
      }
      if (u.city !== undefined) updateFields.city = u.city;
      if (u.address !== undefined) updateFields.address = u.address;
      if (u.allergies !== undefined || u.chronicConditions !== undefined) {
        // The card can be older than the record, so its lists are added and never replace.
        const [current] = await db
          .select({
            allergies: patients.allergies,
            chronicConditions: patients.chronicConditions,
          })
          .from(patients)
          .where(and(eq(patients.organizationId, clinicId), eq(patients.id, parsed.data.patientId)))
          .limit(1);
        if (u.allergies) {
          updateFields.allergies = addAllergies(current?.allergies ?? [], u.allergies);
        }
        if (u.chronicConditions) {
          updateFields.chronicConditions = Array.from(
            new Set([...(current?.chronicConditions ?? []), ...u.chronicConditions])
          );
        }
      }

      const [updated] = await db
        .update(patients)
        .set(updateFields)
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, parsed.data.patientId)))
        .returning();

      if (!updated) {
        return NextResponse.json({ success: false, error: "Patient not found" }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        action: "CONFIRM_UPDATE_PATIENT",
        patient: updated,
      });
    }

    if (
      parsed.data.action === "CONFIRM_APPOINTMENT_STATUS" ||
      parsed.data.action === "CONFIRM_RESCHEDULE_APPOINTMENT"
    ) {
      if (branchScope.isRestricted) {
        const [apptScope] = await db
          .select({ branchId: appointments.branchId })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, clinicId),
              eq(appointments.id, parsed.data.appointmentId)
            )
          )
          .limit(1);
        if (!apptScope) {
          return NextResponse.json({ success: false, error: "Appointment not found" }, { status: 404 });
        }
        assertBranchInScope(branchScope, apptScope.branchId);
      }

      // The same service as the Appointments page, so its rules, messages and waitlist
      // steps also apply here.
      const change = parsed.data;
      try {
        const updated = await AppointmentDomainService.updateAppointment(
          clinicId,
          change.appointmentId,
          change.action === "CONFIRM_RESCHEDULE_APPOINTMENT"
            ? {
                appointmentDate: change.appointmentDate,
                timeSlot: change.timeSlot,
              }
            : {
                status: change.nextStatus,
                ...(change.nextStatus === "cancelled" && change.reason
                  ? { cancellationReason: change.reason }
                  : {}),
              },
          { userId: user.id, role, userEmail: user.email }
        );
        if (!updated) {
          return NextResponse.json({ success: false, error: "Appointment not found" }, { status: 404 });
        }
        return NextResponse.json({ success: true, action: change.action, appointment: updated });
      } catch (err) {
        if (err instanceof SlotConflictError || err instanceof SlotBlockedError) {
          return NextResponse.json(
            { success: false, error: err.message, code: err.code, suggestedSlots: err.suggestedSlots },
            { status: 409 }
          );
        }
        if (err instanceof SchedulingRuleError) {
          return NextResponse.json(
            { success: false, error: err.message, code: err.code },
            { status: err.status }
          );
        }
        throw err;
      }
    }

    if (parsed.data.action === "CONFIRM_CREATE_ENQUIRY") {
      if (branchScope.isRestricted) {
        assertBranchInScope(branchScope, parsed.data.branchId ?? null);
      }

      const ticket = await EnquiryService.createEnquiryTicket(
        clinicId,
        {
          branchId: parsed.data.branchId ?? null,
          channel: parsed.data.channel,
          patientName: parsed.data.patientName,
          phone: parsed.data.phone,
          chiefComplaint: parsed.data.chiefComplaint ?? null,
          preferredDate: parsed.data.preferredDate ?? null,
          notes: parsed.data.notes ?? null,
        },
        { userId: user.id, role, userEmail: user.email }
      );

      return NextResponse.json({
        success: true,
        action: "CONFIRM_CREATE_ENQUIRY",
        ticket,
      });
    }

    if (parsed.data.action === "CONFIRM_NOTIFY_STAFF") {
      const notifyData = parsed.data;
      const uniqueRequestedIds = Array.from(new Set(notifyData.recipientUserIds));
      const [senderProfileRows, validMembers] = await Promise.all([
        db
          .select({ fullName: staffProfiles.fullName })
          .from(staffProfiles)
          .where(
            and(
              eq(staffProfiles.organizationId, clinicId),
              eq(staffProfiles.userId, user.id)
            )
          )
          .limit(1),
        db
          .select({ userId: member.userId })
          .from(member)
          .where(
            and(
              eq(member.organizationId, clinicId),
              inArray(member.userId, uniqueRequestedIds)
            )
          ),
      ]);

      const validIds = validMembers.map((m) => m.userId);
      if (validIds.length === 0) {
        return NextResponse.json(
          { success: false, error: "No valid staff recipients found in this clinic" },
          { status: 400 }
        );
      }

      const senderDisplayName =
        senderProfileRows[0]?.fullName || user.name || user.email || "Clinic Staff";
      const safeSourcePath = notifyData.sourcePath.startsWith("/")
        ? notifyData.sourcePath
        : "/dashboard/copilot";

      const now = new Date();
      const inserted = await db
        .insert(staffNotifications)
        .values(
          validIds.map((recipientUserId) => ({
            organizationId: clinicId,
            recipientUserId,
            senderUserId: user.id,
            senderName: senderDisplayName,
            senderRole: role,
            message: notifyData.message,
            sourcePage: notifyData.sourcePage,
            sourcePath: safeSourcePath,
            patientId: notifyData.patientId ?? null,
            patientName: notifyData.patientName ?? null,
            patientUhid: notifyData.patientUhid ?? null,
            patientPhone: notifyData.patientPhone ?? null,
            appointmentId: notifyData.appointmentId ?? null,
            branchId: notifyData.branchId ?? null,
            metadataJson: notifyData.metadataJson ?? {},
            isRead: false,
            isActioned: false,
            createdAt: now,
          }))
        )
        .returning();

      for (const row of inserted) {
        publishStaffNotification(row);
      }

      return NextResponse.json({
        success: true,
        action: "CONFIRM_NOTIFY_STAFF",
        count: inserted.length,
        notifications: inserted,
      });
    }

    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  } catch (error) {
    return handleAuthError(error);
  }
}
