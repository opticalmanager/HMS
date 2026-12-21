import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/drizzle";
import { staffNotifications } from "@/db/schema/notifications";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";

const patchSchema = z.object({
  isRead: z.boolean().optional(),
  isActioned: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid notification ID" },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed" },
        { status: 400 }
      );
    }

    const now = new Date();
    const updates: Record<string, unknown> = {};
    if (parsed.data.isRead !== undefined) {
      updates.isRead = parsed.data.isRead;
      updates.readAt = parsed.data.isRead ? now : null;
    }
    if (parsed.data.isActioned !== undefined) {
      updates.isActioned = parsed.data.isActioned;
      updates.actionedAt = parsed.data.isActioned ? now : null;
      if (parsed.data.isActioned) {
        updates.isRead = true;
        updates.readAt = now;
      }
    }

    const [updated] = await db
      .update(staffNotifications)
      .set(updates)
      .where(
        and(
          eq(staffNotifications.id, id),
          eq(staffNotifications.organizationId, clinicId),
          eq(staffNotifications.recipientUserId, user.id)
        )
      )
      .returning();

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Notification not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      notification: updated,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
