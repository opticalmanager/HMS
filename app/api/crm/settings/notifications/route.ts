import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { NotificationConfigService } from "@/services/domain/notification-config-service";
import { db } from "@/lib/drizzle";
import { auditLogs } from "@/db/schema/audit";

const putSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_template"),
    templateKey: z.string().trim().min(2).max(100),
    metaTemplateName: z.string().trim().min(2).max(120),
    headerText: z.string().trim().max(120).optional().nullable(),
    bodyTemplate: z.string().trim().min(5, "Message body cannot be empty").max(4000),
    footerText: z.string().trim().max(120).optional().nullable(),
    isActive: z.boolean().optional(),
    label: z.string().trim().min(2).max(120).optional(),
  }),
  z.object({
    action: z.literal("reset_template"),
    templateKey: z.string().trim().min(2).max(100),
  }),
  z.object({
    action: z.literal("update_trigger"),
    eventType: z.string().trim().min(2).max(100),
    isEnabled: z.boolean(),
    delayMinutes: z.number().int().min(0).max(1440).optional(),
    respectQuietHours: z.boolean().optional(),
    templateKey: z.string().trim().min(2).max(100).optional(),
    channels: z.array(z.string().trim().min(1)).optional(),
  }),
  z.object({
    action: z.literal("bulk_update_triggers"),
    updates: z
      .array(
        z.object({
          eventType: z.string().trim().min(2).max(100),
          isEnabled: z.boolean(),
        })
      )
      .min(1)
      .max(50),
  }),
]);

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const config = await NotificationConfigService.getClinicNotificationConfig(clinicId);
    const enabledTriggerCount = config.triggers.filter((t) => t.isEnabled).length;
    const customizedTemplateCount = config.templates.filter((t) => t.isCustomized).length;

    return NextResponse.json(
      {
        success: true,
        templates: config.templates,
        triggers: config.triggers,
        summary: {
          totalTemplates: config.templates.length,
          customizedTemplates: customizedTemplateCount,
          totalTriggers: config.triggers.length,
          enabledTriggers: enabledTriggerCount,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const body = await request.json().catch(() => null);
    const parsed = putSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid notification settings payload",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    if (input.action === "update_template") {
      await NotificationConfigService.upsertTemplate(clinicId, user.id, input);
    } else if (input.action === "reset_template") {
      await NotificationConfigService.resetTemplateToDefault(clinicId, input.templateKey);
    } else if (input.action === "update_trigger") {
      await NotificationConfigService.upsertTrigger(clinicId, user.id, input);
    } else if (input.action === "bulk_update_triggers") {
      for (const item of input.updates) {
        await NotificationConfigService.upsertTrigger(clinicId, user.id, item);
      }
    }

    await db.insert(auditLogs).values({
      organizationId: clinicId,
      actorUserId: user.id,
      userEmail: user.email || "staff@clinic.local",
      userRole: role,
      action: `NOTIFICATION_${input.action.toUpperCase()}`,
      module: "settings",
      entityType: "notification_settings",
      entityId:
        "templateKey" in input && input.templateKey
          ? input.templateKey
          : "eventType" in input && input.eventType
          ? input.eventType
          : "bulk",
      newData: input as unknown as Record<string, unknown>,
    });

    const config = await NotificationConfigService.getClinicNotificationConfig(clinicId);
    return NextResponse.json({
      success: true,
      templates: config.templates,
      triggers: config.triggers,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
