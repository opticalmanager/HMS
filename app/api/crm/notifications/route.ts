import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/drizzle";
import { member } from "@/db/schema/auth";
import { staffNotifications } from "@/db/schema/notifications";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { TestOrderService } from "@/services/domain/test-order-service";
import { publishStaffNotification } from "@/lib/realtime/notification-bus";

const createNotificationSchema = z.object({
  recipientUserIds: z
    .array(z.string().min(1))
    .min(1, "At least one recipient staff member is required")
    .max(20),
  message: z.string().trim().min(1, "Notification message is required").max(2000),
  sourcePage: z.string().trim().min(1).max(80),
  sourcePath: z.string().trim().min(1).max(300),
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
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    const { searchParams } = new URL(request.url);
    const filter = searchParams.get("filter") || "all";
    const rawLimit = Number(searchParams.get("limit"));
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 100) : 50;

    const baseCondition = and(
      eq(staffNotifications.organizationId, clinicId),
      eq(staffNotifications.recipientUserId, user.id)
    );

    const listCondition =
      filter === "unread"
        ? and(baseCondition, eq(staffNotifications.isRead, false))
        : filter === "pending"
        ? and(baseCondition, eq(staffNotifications.isActioned, false))
        : baseCondition;

    const [rows, unreadCountRows] = await Promise.all([
      db
        .select()
        .from(staffNotifications)
        .where(listCondition)
        .orderBy(desc(staffNotifications.createdAt))
        .limit(limit),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(staffNotifications)
        .where(and(baseCondition, eq(staffNotifications.isRead, false))),
    ]);

    return NextResponse.json({
      success: true,
      unreadCount: unreadCountRows[0]?.count ?? 0,
      notifications: await TestOrderService.withTestStatus(clinicId, rows),
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = createNotificationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const uniqueRequestedIds = Array.from(new Set(input.recipientUserIds));

    // Verify all recipients are valid members of the same clinic organization
    const validMembers = await db
      .select({ userId: member.userId })
      .from(member)
      .where(
        and(
          eq(member.organizationId, clinicId),
          inArray(member.userId, uniqueRequestedIds)
        )
      );

    const validIds = validMembers.map((m) => m.userId);
    if (validIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "No valid staff recipients found in this clinic" },
        { status: 400 }
      );
    }

    const now = new Date();
    const valuesToInsert = validIds.map((recipientUserId) => ({
      organizationId: clinicId,
      recipientUserId,
      senderUserId: user.id,
      senderName: user.name || user.email || "Clinic Staff",
      senderRole: role,
      message: input.message,
      sourcePage: input.sourcePage,
      sourcePath: input.sourcePath,
      patientId: input.patientId ?? null,
      patientName: input.patientName ?? null,
      patientUhid: input.patientUhid ?? null,
      patientPhone: input.patientPhone ?? null,
      appointmentId: input.appointmentId ?? null,
      branchId: input.branchId ?? null,
      metadataJson: input.metadataJson ?? {},
      isRead: false,
      isActioned: false,
      createdAt: now,
    }));

    const inserted = await db
      .insert(staffNotifications)
      .values(valuesToInsert)
      .returning();

    for (const row of inserted) {
      publishStaffNotification(row);
    }

    return NextResponse.json(
      {
        success: true,
        count: inserted.length,
        notifications: inserted,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { clinicId, user } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    const now = new Date();
    await db
      .update(staffNotifications)
      .set({ isRead: true, readAt: now })
      .where(
        and(
          eq(staffNotifications.organizationId, clinicId),
          eq(staffNotifications.recipientUserId, user.id),
          eq(staffNotifications.isRead, false)
        )
      );

    return NextResponse.json({
      success: true,
      message: "All notifications marked as read",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
