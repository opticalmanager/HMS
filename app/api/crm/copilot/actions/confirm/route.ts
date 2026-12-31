import { NextResponse, type NextRequest } from "next/server";
import { eq, and, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { member } from "@/db/schema/auth";
import { staffProfiles } from "@/db/schema/staff";
import { staffNotifications } from "@/db/schema/notifications";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";
import {
  requireApiAccess,
  handleAuthError,
  ForbiddenError,
  getStaffAccessContext,
  getEffectiveBranchScope,
  assertBranchInScope,
} from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  SchedulingRuleError,
  SlotBlockedError,
  SlotConflictError,
} from "@/services/domain/appointment-service";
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

    if (parsed.data.action === "CONFIRM_APPOINTMENT_STATUS") {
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
          {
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
