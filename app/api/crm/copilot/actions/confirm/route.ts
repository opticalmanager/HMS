import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq, and, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { doctors } from "@/db/schema/doctors";
import { patients } from "@/db/schema/patients";
import { appointments } from "@/db/schema/appointments";
import { member } from "@/db/schema/auth";
import { staffProfiles } from "@/db/schema/staff";
import { staffNotifications } from "@/db/schema/notifications";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import { normalizePhoneE164 } from "@/lib/phone";
import { requireApiAccess, handleAuthError, ForbiddenError } from "@/lib/auth-guard";
import { ScheduleService } from "@/services/domain/schedule-service";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { PatientDomainService } from "@/services/domain/patient-service";
import { EnquiryService } from "@/services/domain/enquiry-service";
import { hasRolePermission } from "@/modules/ai/copilot/tool-registry";

const confirmBlockSlotSchema = z.object({
  action: z.literal("CONFIRM_BLOCK_SLOT"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  startAt: z.string(),
  endAt: z.string(),
  reason: z.string().optional().nullable(),
  notifyAffectedPatients: z.boolean().optional().default(true),
});

const confirmBookFollowupSchema = z.object({
  action: z.literal("CONFIRM_BOOK_FOLLOWUP"),
  patientId: z.string().uuid("Invalid patient UUID"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid().optional().nullable(),
  department: z.string().default("General Medicine"),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format must be YYYY-MM-DD"),
  timeSlot: z.string().regex(/^\d{1,2}:\d{2}$/, "Format must be HH:mm"),
  chiefComplaints: z.string().optional().nullable(),
});

const confirmRegisterPatientSchema = z.object({
  action: z.literal("CONFIRM_REGISTER_PATIENT"),
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(32),
  gender: z.enum(["male", "female", "other"]),
  age: z.number().int().min(0).max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  allergies: z.array(z.string()).optional().default([]),
  chronicConditions: z.array(z.string()).optional().default([]),
  branchId: z.string().uuid().optional().nullable(),
});

const confirmUpdatePatientSchema = z.object({
  action: z.literal("CONFIRM_UPDATE_PATIENT"),
  patientId: z.string().uuid("Invalid patient UUID"),
  updates: z.object({
    phone: z.string().trim().min(7).max(32).optional(),
    city: z.string().trim().max(120).optional(),
    address: z.string().trim().max(300).optional(),
    allergies: z.array(z.string()).optional(),
    chronicConditions: z.array(z.string()).optional(),
  }),
});

const confirmAppointmentStatusSchema = z.object({
  action: z.literal("CONFIRM_APPOINTMENT_STATUS"),
  appointmentId: z.string().uuid("Invalid appointment UUID"),
  nextStatus: z.enum(["arrived", "in_consultation", "completed", "cancelled"]),
  reason: z.string().trim().max(300).optional().nullable(),
});

const confirmCreateEnquirySchema = z.object({
  action: z.literal("CONFIRM_CREATE_ENQUIRY"),
  patientName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(32),
  chiefComplaint: z.string().trim().max(500).optional().nullable(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  channel: z
    .enum(["WALK_IN", "WHATSAPP", "PHONE_IVR", "WEBSITE", "GOOGLE", "JUSTDIAL", "SOCIAL_MEDIA"])
    .optional()
    .default("WALK_IN"),
  notes: z.string().trim().max(1000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
});

const confirmNotifyStaffSchema = z.object({
  action: z.literal("CONFIRM_NOTIFY_STAFF"),
  recipientUserIds: z.array(z.string().min(1)).min(1).max(20),
  message: z.string().trim().min(1, "Notification message is required").max(2000),
  sourcePage: z.string().trim().min(1).max(80).default("Doctor AI Copilot"),
  sourcePath: z.string().trim().min(1).max(300).default("/dashboard/copilot"),
  patientId: z.string().uuid().optional().nullable(),
  patientName: z.string().trim().max(160).optional().nullable(),
  patientUhid: z.string().trim().max(64).optional().nullable(),
  patientPhone: z.string().trim().max(32).optional().nullable(),
  appointmentId: z.string().uuid().optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  metadataJson: z
    .object({
      doctorName: z.string().nullable().optional(),
      department: z.string().nullable().optional(),
      tokenNumber: z.number().int().nullable().optional(),
      appointmentDate: z.string().nullable().optional(),
      timeSlot: z.string().nullable().optional(),
      extraNote: z.string().nullable().optional(),
    })
    .optional()
    .nullable(),
});

const confirmActionSchema = z.discriminatedUnion("action", [
  confirmBlockSlotSchema,
  confirmBookFollowupSchema,
  confirmNotifyStaffSchema,
  confirmRegisterPatientSchema,
  confirmUpdatePatientSchema,
  confirmAppointmentStatusSchema,
  confirmCreateEnquirySchema,
]);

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

    if (parsed.data.action === "CONFIRM_BLOCK_SLOT") {
      // Role check: Only owner, admin, or doctor can block slots
      if (role !== "owner" && role !== "admin" && role !== "doctor") {
        throw new ForbiddenError("Insufficient permission to block doctor slots.");
      }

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
      if (!hasRolePermission(role, "appointment", "create")) {
        throw new ForbiddenError("Insufficient permission to book appointments.");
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
      if (!hasRolePermission(role, "patient", "create")) {
        throw new ForbiddenError("Insufficient permission to register patients.");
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
      if (!hasRolePermission(role, "patient", "update")) {
        throw new ForbiddenError("Insufficient permission to update patient records.");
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
      if (u.allergies !== undefined) updateFields.allergies = u.allergies;
      if (u.chronicConditions !== undefined) updateFields.chronicConditions = u.chronicConditions;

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

    if (parsed.data.action === "CONFIRM_APPOINTMENT_STATUS") {
      const neededPerm = parsed.data.nextStatus === "cancelled" ? "cancel" : "update";
      if (!hasRolePermission(role, "appointment", neededPerm)) {
        throw new ForbiddenError(`Insufficient permission to set appointment status to ${parsed.data.nextStatus}.`);
      }

      const now = new Date();
      const [updated] = await db
        .update(appointments)
        .set({
          status: parsed.data.nextStatus,
          ...(parsed.data.nextStatus === "cancelled" && parsed.data.reason
            ? { cancellationReason: parsed.data.reason }
            : {}),
          ...(parsed.data.nextStatus === "arrived" ? { checkedInAt: now } : {}),
          ...(parsed.data.nextStatus === "completed" ? { completedAt: now } : {}),
          updatedAt: now,
        })
        .where(and(eq(appointments.organizationId, clinicId), eq(appointments.id, parsed.data.appointmentId)))
        .returning();

      if (!updated) {
        return NextResponse.json({ success: false, error: "Appointment not found" }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        action: "CONFIRM_APPOINTMENT_STATUS",
        appointment: updated,
      });
    }

    if (parsed.data.action === "CONFIRM_CREATE_ENQUIRY") {
      if (!hasRolePermission(role, "enquiry", "create")) {
        throw new ForbiddenError("Insufficient permission to create enquiries.");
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
