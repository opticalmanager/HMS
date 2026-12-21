import "server-only";
import crypto from "node:crypto";
import { eq, and, sql, inArray, desc } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { webhookOutbox, type WebhookOutboxEntity } from "@/db/schema/outbox";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { whatsappMessages } from "@/db/schema/whatsapp";
import { auditLogs } from "@/db/schema/audit";
import { MetaWabaClient } from "@/lib/whatsapp/waba-client";
import { buildNotificationTemplatePayload } from "@/lib/whatsapp/notification-templates";
import { NotificationConfigService } from "@/services/domain/notification-config-service";
import { decryptBroadcastApiKey } from "@/lib/crypto";
import { normalizeClinicPhoneE164, normalizePhoneE164 } from "@/lib/phone";
import { env } from "@/lib/env";

export class ChannelPolicyError extends Error {
  code: string;
  status: number;
  constructor(message: string, status = 403, code = "PERSONAL_NUMBER_PROHIBITED") {
    super(message);
    this.name = "ChannelPolicyError";
    this.status = status;
    this.code = code;
  }
}

export interface BranchWabaSender {
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
  senderWabaPhone: string | null;
}

/**
 * Resolves the registered branch WhatsApp Business sender number for a clinic/branch.
 * Enforces the SOP "No Personal Numbers" channel rule.
 */
export async function resolveBranchWabaSender(
  executor: typeof db | any,
  organizationId: string,
  branchId?: string | null
): Promise<BranchWabaSender> {
  const client = executor || db;
  if (branchId) {
    const [br] = await client
      .select({
        id: branches.id,
        branchCode: branches.branchCode,
        name: branches.name,
        wabaPhoneNumber: branches.wabaPhoneNumber,
        phone: branches.phone,
      })
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)))
      .limit(1);

    if (br) {
      return {
        branchId: br.id,
        branchCode: br.branchCode,
        branchName: br.name,
        senderWabaPhone: br.wabaPhoneNumber || br.phone || null,
      };
    }
  }

  const [primary] = await client
    .select({
      id: branches.id,
      branchCode: branches.branchCode,
      name: branches.name,
      wabaPhoneNumber: branches.wabaPhoneNumber,
      phone: branches.phone,
    })
    .from(branches)
    .where(and(eq(branches.organizationId, organizationId), eq(branches.isActive, true)))
    .limit(1);

  if (primary) {
    return {
      branchId: primary.id,
      branchCode: primary.branchCode,
      branchName: primary.name,
      senderWabaPhone: primary.wabaPhoneNumber || primary.phone || null,
    };
  }

  return {
    branchId: branchId ?? null,
    branchCode: null,
    branchName: null,
    senderWabaPhone: null,
  };
}

/**
 * Validates that an explicitly requested outbound sender phone is a registered clinic branch WABA/office number
 * and NOT a staff/practitioner personal mobile number. Logs a governance violation in audit_logs if violated.
 */
export async function validateOutboundSenderNumber(
  organizationId: string,
  options: {
    requestedSenderPhone: string;
    branchId?: string | null;
    actorUserId?: string | null;
    actorEmail?: string | null;
    actorRole?: string | null;
  }
): Promise<BranchWabaSender> {
  const normalizedRequested =
    normalizeClinicPhoneE164(options.requestedSenderPhone) ||
    normalizePhoneE164(options.requestedSenderPhone);

  const clinicBranches = await db
    .select({
      id: branches.id,
      branchCode: branches.branchCode,
      name: branches.name,
      wabaPhoneNumber: branches.wabaPhoneNumber,
      phone: branches.phone,
    })
    .from(branches)
    .where(and(eq(branches.organizationId, organizationId), eq(branches.isActive, true)));

  const matchedBranch = clinicBranches.find((b) => {
    const wabaNorm = normalizeClinicPhoneE164(b.wabaPhoneNumber);
    const phoneNorm = normalizeClinicPhoneE164(b.phone);
    return (
      normalizedRequested !== null &&
      (normalizedRequested === wabaNorm || normalizedRequested === phoneNorm)
    );
  });

  if (matchedBranch) {
    return {
      branchId: matchedBranch.id,
      branchCode: matchedBranch.branchCode,
      branchName: matchedBranch.name,
      senderWabaPhone: matchedBranch.wabaPhoneNumber || matchedBranch.phone,
    };
  }

  // Check if it matches a practitioner personal phone for explicit reporting
  const docPhones = await db
    .select({ id: doctors.id, phoneE164: doctors.phoneE164 })
    .from(doctors)
    .where(eq(doctors.organizationId, organizationId));

  const isDoctorPersonal = docPhones.some(
    (d) => d.phoneE164 && normalizedRequested && d.phoneE164 === normalizedRequested
  );

  await db.insert(auditLogs).values({
    organizationId,
    branchId: options.branchId || null,
    actorUserId: options.actorUserId || null,
    userEmail: options.actorEmail || "system@clinic.local",
    userRole: options.actorRole || "system",
    action: "PERSONAL_NUMBER_COMMUNICATION_BLOCKED",
    module: "whatsapp",
    entityType: "channel_policy",
    entityId: options.branchId || organizationId,
    newData: {
      violationType: isDoctorPersonal ? "PRACTITIONER_PERSONAL_MOBILE" : "UNREGISTERED_SENDER_NUMBER",
      branchId: options.branchId || null,
    },
  });

  throw new ChannelPolicyError(
    "Channel rule violation: All patient communications must originate from registered branch WhatsApp Business numbers only. Personal mobile numbers are prohibited and the attempt has been reported to Administration.",
    403,
    "PERSONAL_NUMBER_PROHIBITED"
  );
}

export interface EnqueueWebhookEventInput {
  organizationId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export interface DispatchOutboxResult {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  permanentFailed: number;
}

/**
 * Computes HMAC-SHA256 hex digest over exact bytes/UTF-8 string.
 */
export function generateOutboxSignature(
  payload: string | Buffer | Uint8Array,
  secretKey: string
): string {
  return crypto.createHmac("sha256", secretKey).update(payload).digest("hex");
}

/**
 * Transaction-safe helper writing an event row into webhook_outbox.
 * Supports executing inside an ongoing Drizzle transaction (tx) or standalone db client.
 */
export async function enqueueWebhookEvent(
  executor: typeof db | any,
  input: EnqueueWebhookEventInput
): Promise<WebhookOutboxEntity> {
  const client = executor || db;
  const forceSend = input.payload.forceSend === true;

  const runtimeConfig = await NotificationConfigService.resolveEventRuntimeConfig(
    input.organizationId,
    input.eventType
  ).catch(() => null);

  if (
    runtimeConfig &&
    (!runtimeConfig.isEnabled || runtimeConfig.template?.isActive === false) &&
    !forceSend
  ) {
    const now = new Date();
    return {
      id: `skipped-${crypto.randomUUID()}`,
      organizationId: input.organizationId,
      branchId: null,
      eventType: input.eventType,
      payloadJson: {
        ...input.payload,
        skippedByTrigger: true,
      },
      status: "FAILED_PERMANENT",
      attempts: 0,
      maxAttempts: 0,
      nextRetryAt: null,
      lastError: "Skipped: trigger disabled in clinic WhatsApp Notification Settings",
      externalMessageId: null,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  let enrichedPayload = input.payload;
  const payloadBranchId =
    typeof input.payload.branchId === "string" ? input.payload.branchId : null;

  let resolvedBranchId: string | null =
    payloadBranchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payloadBranchId)
      ? payloadBranchId
      : null;

  if (!input.payload.senderWabaPhone) {
    try {
      const sender = await resolveBranchWabaSender(
        client,
        input.organizationId,
        payloadBranchId
      );
      if (!resolvedBranchId && sender.branchId) {
        resolvedBranchId = sender.branchId;
      }
      if (sender.senderWabaPhone || sender.branchName) {
        enrichedPayload = {
          ...input.payload,
          ...(sender.senderWabaPhone ? { senderWabaPhone: sender.senderWabaPhone } : {}),
          ...(sender.branchCode ? { senderBranchCode: sender.branchCode } : {}),
          ...(!input.payload.branchName && sender.branchName
            ? { branchName: sender.branchName }
            : {}),
        };
      }
    } catch {
      // Never fail transactional outbox write if branch lookup fails
    }
  }

  enrichedPayload = buildNotificationTemplatePayload(
    input.eventType,
    enrichedPayload,
    runtimeConfig?.template
  );

  const delayMinutes = !forceSend ? runtimeConfig?.trigger?.delayMinutes ?? 0 : 0;
  const nextRetryAt =
    delayMinutes > 0 ? new Date(Date.now() + delayMinutes * 60_000) : new Date();

  const [row] = await client
    .insert(webhookOutbox)
    .values({
      organizationId: input.organizationId,
      branchId: resolvedBranchId,
      eventType: input.eventType,
      payloadJson: enrichedPayload,
      status: "PENDING",
      attempts: 0,
      maxAttempts: 5,
      nextRetryAt,
    })
    .returning();

  return row;
}

export class NotificationDomainService {
  /**
   * Helper to enqueue an event using the default db client.
   */
  static async enqueueEvent(input: EnqueueWebhookEventInput): Promise<WebhookOutboxEntity> {
    return enqueueWebhookEvent(db, input);
  }

  /**
   * Lists recent outbox notification dispatches for a clinic organization.
   */
  static async listOutboxEvents(
    organizationId: string,
    limit = 50,
    options: { branchId?: string; allowedBranchIds?: string[] } = {}
  ): Promise<WebhookOutboxEntity[]> {
    if (options.allowedBranchIds && options.allowedBranchIds.length === 0) {
      return [];
    }
    const safeLimit = Math.max(1, Math.min(100, limit));
    const conditions = [eq(webhookOutbox.organizationId, organizationId)];
    if (options.allowedBranchIds) {
      conditions.push(inArray(webhookOutbox.branchId, options.allowedBranchIds));
    }
    if (options.branchId) {
      if (options.allowedBranchIds && !options.allowedBranchIds.includes(options.branchId)) {
        return [];
      }
      conditions.push(eq(webhookOutbox.branchId, options.branchId));
    }
    return db
      .select()
      .from(webhookOutbox)
      .where(and(...conditions))
      .orderBy(desc(webhookOutbox.createdAt))
      .limit(safeLimit);
  }

  /**
   * Fetches a single outbox row scoped to a clinic organization.
   */
  static async getOutboxEventById(
    organizationId: string,
    outboxId: string
  ): Promise<WebhookOutboxEntity | null> {
    const [row] = await db
      .select()
      .from(webhookOutbox)
      .where(
        and(eq(webhookOutbox.organizationId, organizationId), eq(webhookOutbox.id, outboxId))
      )
      .limit(1);
    return row || null;
  }

  /**
   * Resets a failed/pending outbox event for immediate retry and dispatches it to Hermes.
   */
  static async retryOutboxEvent(
    organizationId: string,
    outboxId: string
  ): Promise<{ event: WebhookOutboxEntity | null; dispatch: DispatchOutboxResult }> {
    const [existing] = await db
      .update(webhookOutbox)
      .set({
        status: "PENDING",
        attempts: 0,
        nextRetryAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(webhookOutbox.organizationId, organizationId), eq(webhookOutbox.id, outboxId))
      )
      .returning();

    if (!existing) {
      return {
        event: null,
        dispatch: { claimed: 0, sent: 0, failed: 0, skipped: 0, permanentFailed: 0 },
      };
    }

    const dispatch = await this.dispatchPendingOutboxEvents({
      organizationId,
      outboxId: existing.id,
      batchSize: 1,
    });

    const updated = await this.getOutboxEventById(organizationId, existing.id);
    return { event: updated ?? existing, dispatch };
  }

  /**
   * Dispatches pending outbox events using a 2-phase claim pattern:
   * Phase 1: Claims due rows (FOR UPDATE SKIP LOCKED) and sets status to 'PROCESSING' in a fast transaction.
   * Phase 2: Performs HTTP delivery outside transaction with a strict 10s AbortController timeout.
   */
  static async dispatchPendingOutboxEvents(options: {
    batchSize?: number;
    fetchFn?: typeof fetch;
    organizationId?: string;
    outboxId?: string;
  } = {}): Promise<DispatchOutboxResult> {
    const batchSize = Math.max(1, Math.min(100, options.batchSize || 20));
    const activeFetch = options.fetchFn || fetch;

    // Phase 1: Claim due rows atomically in a quick transaction
    const claimedRows = await db.transaction(async (tx) => {
      const orgFilter = options.organizationId
        ? sql`AND organization_id = ${options.organizationId}::uuid`
        : sql``;
      const idFilter = options.outboxId
        ? sql`AND id = ${options.outboxId}::uuid`
        : sql``;
      const candidates = await tx.execute<WebhookOutboxEntity>(sql`
        SELECT
          id,
          organization_id as "organizationId",
          event_type as "eventType",
          payload_json as "payloadJson",
          status,
          attempts,
          max_attempts as "maxAttempts",
          next_retry_at as "nextRetryAt",
          last_error as "lastError",
          external_message_id as "externalMessageId",
          sent_at as "sentAt",
          created_at as "createdAt",
          updated_at as "updatedAt"
        FROM webhook_outbox
        WHERE ((status IN ('PENDING', 'FAILED') AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
            OR (status = 'PROCESSING' AND updated_at < NOW() - INTERVAL '5 minutes'))
          AND attempts < max_attempts
          ${orgFilter}
          ${idFilter}
        ORDER BY CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END ASC, created_at DESC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      `);

      const rows = candidates as unknown as WebhookOutboxEntity[];
      if (!rows || rows.length === 0) {
        return [];
      }

      const claimedIds = rows.map((r) => r.id);
      await tx
        .update(webhookOutbox)
        .set({
          status: "PROCESSING",
          updatedAt: new Date(),
        })
        .where(inArray(webhookOutbox.id, claimedIds));

      return rows;
    });

    if (claimedRows.length === 0) {
      return { claimed: 0, sent: 0, failed: 0, skipped: 0, permanentFailed: 0 };
    }

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let permanentFailed = 0;

    // Phase 2: Deliver HTTP requests outside of the DB transaction
    for (const row of claimedRows) {
      try {
        // Fetch clinic profile for webhook URL and encrypted API key
        const [profile] = await db
          .select({
            broadcastWebhookUrl: clinicProfiles.broadcastWebhookUrl,
            broadcastApiKeyEnc: clinicProfiles.broadcastApiKeyEnc,
          })
          .from(clinicProfiles)
          .where(eq(clinicProfiles.organizationId, row.organizationId))
          .limit(1);

        if (!profile || !profile.broadcastWebhookUrl || !profile.broadcastWebhookUrl.trim()) {
          // Webhook not configured: mark cleanly without breaking app
          await db
            .update(webhookOutbox)
            .set({
              status: "FAILED",
              lastError: "WEBHOOK_NOT_CONFIGURED",
              updatedAt: new Date(),
            })
            .where(eq(webhookOutbox.id, row.id));

          skipped++;
          continue;
        }

        // Decrypt API key for signature if present
        let apiKey = env.BETTER_AUTH_SECRET || "default_hmac_secret";
        if (profile.broadcastApiKeyEnc) {
          try {
            apiKey = decryptBroadcastApiKey(profile.broadcastApiKeyEnc);
          } catch {
            apiKey = env.BETTER_AUTH_SECRET || "default_hmac_secret";
          }
        }

        // Enrich legacy/raw outbox payloads with formatted WhatsApp message & clinic template overrides
        const dispatchRuntimeConfig = await NotificationConfigService.resolveEventRuntimeConfig(
          row.organizationId,
          row.eventType
        ).catch(() => null);
        const formattedPayload = buildNotificationTemplatePayload(
          row.eventType,
          (row.payloadJson ?? {}) as Record<string, unknown>,
          dispatchRuntimeConfig?.template
        );

        // Serialize once into a byte buffer, sign exact bytes, and send that exact string
        const rawBodyString = JSON.stringify({
          eventType: row.eventType,
          payload: formattedPayload,
        });
        const rawBodyBytes = Buffer.from(rawBodyString, "utf8");
        const signature = generateOutboxSignature(rawBodyBytes, apiKey);

        // Strict 10-second timeout guard
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        try {
          const res = await activeFetch(profile.broadcastWebhookUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CRM-Signature": signature,
              "X-CRM-Event": row.eventType,
              "X-CRM-Delivery-Id": row.id,
            },
            body: rawBodyString,
            signal: controller.signal,
          });

          clearTimeout(timeoutId);

          if (res.ok) {
            let responseJson: Record<string, unknown> | null = null;
            if (typeof res.json === "function") {
              try {
                responseJson = (await res.json()) as Record<string, unknown>;
              } catch {
                responseJson = null;
              }
            }

            if (responseJson?.skipped === "no_phone") {
              await db
                .update(webhookOutbox)
                .set({
                  status: "FAILED_PERMANENT",
                  attempts: row.attempts + 1,
                  nextRetryAt: null,
                  lastError: "SKIPPED_NO_PHONE",
                  updatedAt: new Date(),
                })
                .where(eq(webhookOutbox.id, row.id));

              skipped++;
              permanentFailed++;
            } else {
              const messageId =
                typeof responseJson?.messageId === "string"
                  ? responseJson.messageId
                  : row.externalMessageId ?? null;

              await db
                .update(webhookOutbox)
                .set({
                  status: "SENT",
                  sentAt: new Date(),
                  externalMessageId: messageId,
                  nextRetryAt: null,
                  lastError: null,
                  updatedAt: new Date(),
                })
                .where(eq(webhookOutbox.id, row.id));

              sent++;
            }
          } else if (res.status === 401) {
            await db
              .update(webhookOutbox)
              .set({
                status: "FAILED_PERMANENT",
                attempts: row.attempts + 1,
                nextRetryAt: null,
                lastError: "HTTP 401: Hermes signature mismatch",
                updatedAt: new Date(),
              })
              .where(eq(webhookOutbox.id, row.id));

            console.error("[HERMES_OUTBOX_SIGNATURE_MISMATCH]", {
              organizationId: row.organizationId,
              deliveryId: row.id,
              eventType: row.eventType,
            });

            failed++;
            permanentFailed++;
          } else {
            const nextAttempts = row.attempts + 1;
            const isExhausted = nextAttempts >= row.maxAttempts;
            const backoffMinutes = Math.pow(2, nextAttempts);
            const nextRetry = isExhausted
              ? null
              : new Date(Date.now() + backoffMinutes * 60 * 1000);

            let errorText = `HTTP ${res.status}: ${res.statusText}`;
            if (res.status === 404) {
              try {
                const parsedUrl = new URL(profile.broadcastWebhookUrl);
                errorText = `Hermes webhook returned HTTP 404 Not Found at ${parsedUrl.host}${parsedUrl.pathname} — check the Hermes VPS service route or update Broadcast Webhook URL in Settings -> Clinic Profile.`;
              } catch {
                errorText =
                  "Hermes webhook returned HTTP 404 Not Found — verify Broadcast Webhook URL in Settings -> Clinic Profile.";
              }
            }

            await db
              .update(webhookOutbox)
              .set({
                status: "FAILED",
                attempts: nextAttempts,
                nextRetryAt: nextRetry,
                lastError: errorText,
                updatedAt: new Date(),
              })
              .where(eq(webhookOutbox.id, row.id));

            failed++;
          }
        } catch (fetchErr: any) {
          clearTimeout(timeoutId);
          const nextAttempts = row.attempts + 1;
          const isExhausted = nextAttempts >= row.maxAttempts;
          const backoffMinutes = Math.pow(2, nextAttempts);
          const nextRetry = isExhausted
            ? null
            : new Date(Date.now() + backoffMinutes * 60 * 1000);

          await db
            .update(webhookOutbox)
            .set({
              status: "FAILED",
              attempts: nextAttempts,
              nextRetryAt: nextRetry,
              lastError: fetchErr?.name === "AbortError" ? "Request timeout after 10000ms" : String(fetchErr?.message || fetchErr),
              updatedAt: new Date(),
            })
            .where(eq(webhookOutbox.id, row.id));

          failed++;
        }
      } catch (err: any) {
        failed++;
        await db
          .update(webhookOutbox)
          .set({
            status: "FAILED",
            lastError: String(err?.message || err),
            updatedAt: new Date(),
          })
          .where(eq(webhookOutbox.id, row.id));
      }
    }

    return {
      claimed: claimedRows.length,
      sent,
      failed,
      skipped,
      permanentFailed,
    };
  }

  /**
   * Returns true when the clinic has a Hermes broadcast webhook URL configured.
   * Used to enforce Hermes-primary / Meta-WABA-fallback without duplicate sends.
   */
  static async hasHermesWebhookConfigured(organizationId: string): Promise<boolean> {
    const [profile] = await db
      .select({ broadcastWebhookUrl: clinicProfiles.broadcastWebhookUrl })
      .from(clinicProfiles)
      .where(eq(clinicProfiles.organizationId, organizationId))
      .limit(1);

    return Boolean(profile?.broadcastWebhookUrl && profile.broadcastWebhookUrl.trim().length > 0);
  }

  /**
   * Sends WhatsApp approval/confirmation notifications to BOTH the patient and the assigned doctor
   * with full appointment details, and logs each dispatch into whatsapp_messages.
   * Skips automatically when Hermes webhook is configured unless `forceMetaFallback` is true.
   */
  static async sendAppointmentApprovalWhatsAppNotifications(options: {
    organizationId: string;
    appointmentId: string;
    forceMetaFallback?: boolean;
  }): Promise<{
    patientSent: boolean;
    doctorSent: boolean;
    skippedReason?: string;
  }> {
    const { organizationId, appointmentId, forceMetaFallback } = options;

    if (!forceMetaFallback) {
      const hasHermes = await this.hasHermesWebhookConfigured(organizationId).catch(() => false);
      if (hasHermes) {
        return {
          patientSent: false,
          doctorSent: false,
          skippedReason: "HERMES_PRIMARY_CONFIGURED",
        };
      }
    }

    const [row] = await db
      .select({
        appointmentId: appointments.id,
        branchId: appointments.branchId,
        patientId: appointments.patientId,
        doctorId: appointments.doctorId,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        tokenNumber: appointments.tokenNumber,
        department: appointments.department,
        chiefComplaints: appointments.chiefComplaints,
        bookingChannel: appointments.bookingChannel,
        approvalStatus: appointments.approvalStatus,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        patientUhid: patients.uhid,
        doctorName: doctors.fullName,
        doctorWhatsappPhone: doctors.whatsappPhone,
        doctorPhone: doctors.phoneE164,
        branchName: branches.name,
        branchCode: branches.branchCode,
        branchAddress: branches.addressLine1,
        branchCity: branches.city,
        branchWabaPhoneNumberId: branches.wabaPhoneNumberId,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(branches, eq(appointments.branchId, branches.id))
      .where(
        and(
          eq(appointments.organizationId, organizationId),
          eq(appointments.id, appointmentId)
        )
      )
      .limit(1);

    if (!row || row.approvalStatus !== "APPROVED") {
      return { patientSent: false, doctorSent: false };
    }

    const [patientRuntime, doctorRuntime] = await Promise.all([
      NotificationConfigService.resolveEventRuntimeConfig(
        organizationId,
        "appointment.confirmed"
      ).catch(() => null),
      NotificationConfigService.resolveEventRuntimeConfig(
        organizationId,
        "appointment.doctor_notified"
      ).catch(() => null),
    ]);

    const patientTriggerEnabled = patientRuntime ? patientRuntime.isEnabled : true;
    const doctorTriggerEnabled = doctorRuntime ? doctorRuntime.isEnabled : true;
    const patientMetaTpl =
      patientRuntime?.template?.isActive !== false &&
      patientRuntime?.template?.metaTemplateName
        ? patientRuntime.template.metaTemplateName
        : "appointment_confirmed";
    const doctorMetaTpl =
      doctorRuntime?.template?.isActive !== false &&
      doctorRuntime?.template?.metaTemplateName
        ? doctorRuntime.template.metaTemplateName
        : "doctor_appointment_approved";

    const waba = new MetaWabaClient(row.branchWabaPhoneNumberId || undefined);
    const branchDisplay = row.branchName
      ? [row.branchName, row.branchAddress, row.branchCity].filter(Boolean).join(", ")
      : "Main Clinic";
    const tokenDisplay = row.tokenNumber ? `#${row.tokenNumber}` : "Assigned at Desk";

    let patientSent = false;
    let doctorSent = false;

    const normalizedPatientPhone =
      normalizePhoneE164(row.patientPhone) || row.patientPhone;
    if (normalizedPatientPhone && patientTriggerEnabled) {
      const patientPayload = {
        messaging_product: "whatsapp" as const,
        recipient_type: "individual" as const,
        to: normalizedPatientPhone.replace(/^\+/, ""),
        type: "template" as const,
        template: {
          name: patientMetaTpl,
          language: { code: "en" },
          components: [
            {
              type: "body" as const,
              parameters: [
                { type: "text" as const, text: row.patientName },
                { type: "text" as const, text: row.doctorName },
                { type: "text" as const, text: row.appointmentDate },
                { type: "text" as const, text: `${row.timeSlot} (Token ${tokenDisplay})` },
                { type: "text" as const, text: branchDisplay },
              ],
            },
          ],
        },
      };

      const res = await waba.sendTemplateMessage(patientPayload);
      patientSent = res.success;
      await db.insert(whatsappMessages).values({
        organizationId,
        branchId: row.branchId ?? null,
        patientId: row.patientId,
        recipientPhone: normalizedPatientPhone,
        wabaMessageId: res.data?.messages?.[0]?.id ?? null,
        templateName: patientMetaTpl,
        messageType: "template",
        payloadSent: {
          recipientRole: "PATIENT",
          appointmentId: row.appointmentId,
          patientName: row.patientName,
          doctorName: row.doctorName,
          appointmentDate: row.appointmentDate,
          timeSlot: row.timeSlot,
          tokenNumber: row.tokenNumber,
          branch: branchDisplay,
          department: row.department,
          isWalkIn: row.bookingChannel === "WALK_IN",
          ...patientPayload,
        },
        status: res.success ? "sent" : "failed",
        errorMessage: res.error ?? null,
        sentAt: res.success ? new Date() : null,
      });
    }

    const rawDoctorPhone = row.doctorWhatsappPhone || row.doctorPhone;
    const normalizedDoctorPhone = rawDoctorPhone
      ? normalizePhoneE164(rawDoctorPhone) || rawDoctorPhone
      : null;
    if (normalizedDoctorPhone && doctorTriggerEnabled) {
      const doctorPayload = {
        messaging_product: "whatsapp" as const,
        recipient_type: "individual" as const,
        to: normalizedDoctorPhone.replace(/^\+/, ""),
        type: "template" as const,
        template: {
          name: doctorMetaTpl,
          language: { code: "en" },
          components: [
            {
              type: "body" as const,
              parameters: [
                { type: "text" as const, text: row.doctorName },
                { type: "text" as const, text: `${row.patientName} (${row.patientUhid})` },
                { type: "text" as const, text: `${row.appointmentDate} at ${row.timeSlot}` },
                { type: "text" as const, text: `Token ${tokenDisplay} • ${row.department}` },
                { type: "text" as const, text: branchDisplay },
              ],
            },
          ],
        },
      };

      const res = await waba.sendTemplateMessage(doctorPayload);
      doctorSent = res.success;
      await db.insert(whatsappMessages).values({
        organizationId,
        branchId: row.branchId ?? null,
        patientId: row.patientId,
        recipientPhone: normalizedDoctorPhone,
        wabaMessageId: res.data?.messages?.[0]?.id ?? null,
        templateName: doctorMetaTpl,
        messageType: "template",
        payloadSent: {
          recipientRole: "DOCTOR",
          appointmentId: row.appointmentId,
          doctorId: row.doctorId,
          doctorName: row.doctorName,
          patientName: row.patientName,
          patientPhone: normalizedPatientPhone,
          patientUhid: row.patientUhid,
          appointmentDate: row.appointmentDate,
          timeSlot: row.timeSlot,
          tokenNumber: row.tokenNumber,
          branch: branchDisplay,
          department: row.department,
          chiefComplaints: row.chiefComplaints,
          isWalkIn: row.bookingChannel === "WALK_IN",
          ...doctorPayload,
        },
        status: res.success ? "sent" : "failed",
        errorMessage: res.error ?? null,
        sentAt: res.success ? new Date() : null,
      });
    }

    return { patientSent, doctorSent };
  }
}
