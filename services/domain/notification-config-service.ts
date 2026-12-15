import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  notificationTemplates,
  notificationTriggers,
  type NotificationCategory,
} from "@/db/schema/notifications";
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  DEFAULT_NOTIFICATION_TRIGGERS,
} from "@/lib/whatsapp/default-notification-catalog";
import { getOrSetCache, invalidateCachePrefix } from "@/lib/server-cache";

export interface MergedNotificationTemplate {
  templateKey: string;
  category: NotificationCategory;
  label: string;
  description: string;
  recipientType: "PATIENT" | "DOCTOR" | "STAFF";
  metaTemplateName: string;
  language: string;
  headerText: string | null;
  bodyTemplate: string;
  footerText: string | null;
  availableVariables: string[];
  sampleValues: Record<string, string>;
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

export interface MergedNotificationTrigger {
  eventType: string;
  category: NotificationCategory;
  label: string;
  description: string;
  isEnabled: boolean;
  isCore: boolean;
  channels: string[];
  recipientRole: "PATIENT" | "DOCTOR" | "BOTH";
  delayMinutes: number;
  respectQuietHours: boolean;
  templateKey: string;
  updatedAt: string | null;
}

export interface ClinicNotificationConfig {
  templates: MergedNotificationTemplate[];
  triggers: MergedNotificationTrigger[];
}

const NOTIF_CONFIG_TTL_MS = 30_000;

export class NotificationConfigService {
  static invalidateClinicCache(organizationId: string) {
    invalidateCachePrefix(`clinic:${organizationId}:notif_config`);
  }

  static async getClinicNotificationConfig(
    organizationId: string
  ): Promise<ClinicNotificationConfig> {
    return getOrSetCache(
      `clinic:${organizationId}:notif_config:all`,
      NOTIF_CONFIG_TTL_MS,
      async () => {
        const [dbTemplates, dbTriggers] = await Promise.all([
          db
            .select()
            .from(notificationTemplates)
            .where(eq(notificationTemplates.organizationId, organizationId)),
          db
            .select()
            .from(notificationTriggers)
            .where(eq(notificationTriggers.organizationId, organizationId)),
        ]);

        const tplByKey = new Map(dbTemplates.map((t) => [t.templateKey, t]));
        const trigByEvent = new Map(dbTriggers.map((t) => [t.eventType, t]));

        const templates: MergedNotificationTemplate[] =
          DEFAULT_NOTIFICATION_TEMPLATES.map((def) => {
            const custom = tplByKey.get(def.templateKey);
            return {
              templateKey: def.templateKey,
              category: def.category,
              label: custom?.label || def.label,
              description: custom?.description || def.description,
              recipientType:
                (custom?.recipientType as "PATIENT" | "DOCTOR" | "STAFF") ||
                def.recipientType,
              metaTemplateName: custom?.metaTemplateName || def.metaTemplateName,
              language: custom?.language || def.language,
              headerText: custom ? custom.headerText : def.headerText,
              bodyTemplate: custom?.bodyTemplate || def.bodyTemplate,
              footerText: custom ? custom.footerText : def.footerText,
              availableVariables: def.availableVariables,
              sampleValues: def.sampleValues,
              isActive: custom ? custom.isActive : true,
              isCustomized: Boolean(custom),
              updatedAt: custom?.updatedAt ? custom.updatedAt.toISOString() : null,
            };
          });

        // Also include any custom templates added beyond defaults
        for (const custom of dbTemplates) {
          if (!DEFAULT_NOTIFICATION_TEMPLATES.some((d) => d.templateKey === custom.templateKey)) {
            templates.push({
              templateKey: custom.templateKey,
              category: custom.category,
              label: custom.label,
              description: custom.description,
              recipientType: custom.recipientType,
              metaTemplateName: custom.metaTemplateName,
              language: custom.language,
              headerText: custom.headerText,
              bodyTemplate: custom.bodyTemplate,
              footerText: custom.footerText,
              availableVariables: Array.isArray(custom.availableVariables)
                ? custom.availableVariables
                : [],
              sampleValues: {},
              isActive: custom.isActive,
              isCustomized: true,
              updatedAt: custom.updatedAt ? custom.updatedAt.toISOString() : null,
            });
          }
        }

        const triggers: MergedNotificationTrigger[] =
          DEFAULT_NOTIFICATION_TRIGGERS.map((def) => {
            const custom = trigByEvent.get(def.eventType);
            return {
              eventType: def.eventType,
              category: def.category,
              label: custom?.label || def.label,
              description: custom?.description || def.description,
              isEnabled: custom ? custom.isEnabled : def.defaultEnabled,
              isCore: def.isCore,
              channels:
                custom && Array.isArray(custom.channels) && custom.channels.length > 0
                  ? custom.channels
                  : ["WHATSAPP"],
              recipientRole:
                (custom?.recipientRole as "PATIENT" | "DOCTOR" | "BOTH") ||
                def.recipientRole,
              delayMinutes: custom?.delayMinutes ?? def.delayMinutes,
              respectQuietHours: custom
                ? custom.respectQuietHours
                : def.respectQuietHours,
              templateKey: custom?.templateKey || def.templateKey,
              updatedAt: custom?.updatedAt ? custom.updatedAt.toISOString() : null,
            };
          });

        return { templates, triggers };
      }
    );
  }

  static async resolveEventRuntimeConfig(
    organizationId: string,
    eventType: string
  ): Promise<{
    isEnabled: boolean;
    trigger: MergedNotificationTrigger | null;
    template: MergedNotificationTemplate | null;
  }> {
    const config = await this.getClinicNotificationConfig(organizationId);
    const trigger = config.triggers.find((t) => t.eventType === eventType) ?? null;
    const isEnabled = trigger ? trigger.isEnabled : true;
    const targetTemplateKey = trigger?.templateKey || eventType;
    const template =
      config.templates.find((t) => t.templateKey === targetTemplateKey) ??
      config.templates.find((t) => t.templateKey === eventType) ??
      null;

    return { isEnabled, trigger, template };
  }

  static async upsertTemplate(
    organizationId: string,
    userId: string,
    input: {
      templateKey: string;
      metaTemplateName: string;
      headerText?: string | null;
      bodyTemplate: string;
      footerText?: string | null;
      isActive?: boolean;
      label?: string;
    }
  ): Promise<void> {
    const def = DEFAULT_NOTIFICATION_TEMPLATES.find(
      (d) => d.templateKey === input.templateKey
    );
    const now = new Date();

    await db
      .insert(notificationTemplates)
      .values({
        organizationId,
        templateKey: input.templateKey,
        category: def?.category || "APPOINTMENT",
        label: input.label || def?.label || input.templateKey,
        description: def?.description || "Custom clinic WhatsApp template",
        recipientType: def?.recipientType || "PATIENT",
        metaTemplateName: input.metaTemplateName.trim(),
        language: def?.language || "en",
        headerText: input.headerText?.trim() || null,
        bodyTemplate: input.bodyTemplate.trim(),
        footerText: input.footerText?.trim() || null,
        availableVariables: def?.availableVariables || [],
        isActive: input.isActive ?? true,
        updatedBy: userId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [notificationTemplates.organizationId, notificationTemplates.templateKey],
        set: {
          metaTemplateName: input.metaTemplateName.trim(),
          headerText: input.headerText?.trim() || null,
          bodyTemplate: input.bodyTemplate.trim(),
          footerText: input.footerText?.trim() || null,
          isActive: input.isActive ?? true,
          ...(input.label ? { label: input.label } : {}),
          updatedBy: userId,
          updatedAt: now,
        },
      });

    this.invalidateClinicCache(organizationId);
  }

  static async resetTemplateToDefault(
    organizationId: string,
    templateKey: string
  ): Promise<void> {
    await db
      .delete(notificationTemplates)
      .where(
        and(
          eq(notificationTemplates.organizationId, organizationId),
          eq(notificationTemplates.templateKey, templateKey)
        )
      );
    this.invalidateClinicCache(organizationId);
  }

  static async upsertTrigger(
    organizationId: string,
    userId: string,
    input: {
      eventType: string;
      isEnabled: boolean;
      delayMinutes?: number;
      respectQuietHours?: boolean;
      templateKey?: string;
      channels?: string[];
    }
  ): Promise<void> {
    const def = DEFAULT_NOTIFICATION_TRIGGERS.find(
      (d) => d.eventType === input.eventType
    );
    const now = new Date();

    await db
      .insert(notificationTriggers)
      .values({
        organizationId,
        eventType: input.eventType,
        category: def?.category || "APPOINTMENT",
        label: def?.label || input.eventType,
        description: def?.description || "Clinic notification trigger",
        isEnabled: input.isEnabled,
        isCore: def?.isCore ?? false,
        channels: input.channels?.length ? input.channels : ["WHATSAPP"],
        recipientRole: def?.recipientRole || "PATIENT",
        delayMinutes: input.delayMinutes ?? def?.delayMinutes ?? 0,
        respectQuietHours:
          input.respectQuietHours ?? def?.respectQuietHours ?? false,
        templateKey: input.templateKey || def?.templateKey || input.eventType,
        updatedBy: userId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [notificationTriggers.organizationId, notificationTriggers.eventType],
        set: {
          isEnabled: input.isEnabled,
          ...(input.delayMinutes !== undefined
            ? { delayMinutes: input.delayMinutes }
            : {}),
          ...(input.respectQuietHours !== undefined
            ? { respectQuietHours: input.respectQuietHours }
            : {}),
          ...(input.templateKey ? { templateKey: input.templateKey } : {}),
          ...(input.channels?.length ? { channels: input.channels } : {}),
          updatedBy: userId,
          updatedAt: now,
        },
      });

    this.invalidateClinicCache(organizationId);
  }
}
