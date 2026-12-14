import "server-only";
import crypto from "node:crypto";
import { eq, and, sql, inArray, desc } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { webhookOutbox, type WebhookOutboxEntity } from "@/db/schema/outbox";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { auditLogs } from "@/db/schema/audit";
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

  let enrichedPayload = input.payload;
  const payloadBranchId =
    typeof input.payload.branchId === "string" ? input.payload.branchId : null;

  if (!input.payload.senderWabaPhone) {
    try {
      const sender = await resolveBranchWabaSender(
        client,
        input.organizationId,
        payloadBranchId
      );
      if (sender.senderWabaPhone) {
        enrichedPayload = {
          ...input.payload,
          senderWabaPhone: sender.senderWabaPhone,
          senderBranchCode: sender.branchCode,
        };
      }
    } catch {
      // Never fail transactional outbox write if branch lookup fails
    }
  }

  const [row] = await client
    .insert(webhookOutbox)
    .values({
      organizationId: input.organizationId,
      eventType: input.eventType,
      payloadJson: enrichedPayload,
      status: "PENDING",
      attempts: 0,
      maxAttempts: 5,
      nextRetryAt: new Date(),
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
    limit = 50
  ): Promise<WebhookOutboxEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    return db
      .select()
      .from(webhookOutbox)
      .where(eq(webhookOutbox.organizationId, organizationId))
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

        // Serialize once into a byte buffer, sign exact bytes, and send that exact string
        const rawBodyString = JSON.stringify({
          eventType: row.eventType,
          payload: row.payloadJson,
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

            await db
              .update(webhookOutbox)
              .set({
                status: "FAILED",
                attempts: nextAttempts,
                nextRetryAt: nextRetry,
                lastError: `HTTP ${res.status}: ${res.statusText}`,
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
}
