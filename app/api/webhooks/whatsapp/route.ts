import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { branches, clinicProfiles, whatsappMessages } from "@/db/schema";
import type { WabaWebhookPayload } from "@/types/waba";

/**
 * Meta WhatsApp Cloud API Webhook Handler
 * - Verifies webhook handshake strictly against env.WHATSAPP_WEBHOOK_VERIFY_TOKEN (no hardcoded fallback)
 * - Verifies Meta X-Hub-Signature-256 HMAC-SHA256 signature
 * - Resolves tenant (organizationId / branchId) from metadata.phone_number_id
 * - Zero PII logging (no phone numbers, message bodies, or patient identifiers)
 */

function verifyMetaSignature(rawBody: string, signatureHeader: string | null, appSecret: string): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const providedHex = signatureHeader.slice("sha256=".length).trim();
  const expectedHex = crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const providedBuf = Buffer.from(providedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

// 1. Webhook Verification handshake (GET)
export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!expectedToken) {
    return new Response("Webhook verification token is not configured", { status: 503 });
  }

  if (mode === "subscribe" && token && token === expectedToken) {
    return new Response(challenge ?? "", { status: 200 });
  }

  return new Response("Forbidden: Invalid verification token", { status: 403 });
}

// 2. Event Ingestion (POST)
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const appSecret = process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET;

    if (appSecret) {
      const sig = req.headers.get("x-hub-signature-256");
      if (!verifyMetaSignature(rawBody, sig, appSecret)) {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
      }
    } else if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Webhook app secret not configured" }, { status: 503 });
    }

    const body = JSON.parse(rawBody) as WabaWebhookPayload;

    if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        for (const change of entry.changes ?? []) {
          const value = change.value;
          const phoneNumberId = value?.metadata?.phone_number_id;
          if (!phoneNumberId) continue;

          // Resolve tenant strictly from verified Meta phone_number_id
          let organizationId: string | null = null;
          const [branchRow] = await db
            .select({ organizationId: branches.organizationId })
            .from(branches)
            .where(eq(branches.wabaPhoneNumberId, phoneNumberId))
            .limit(1);

          if (branchRow) {
            organizationId = branchRow.organizationId;
          } else if (entry.id) {
            const [profileRow] = await db
              .select({ organizationId: clinicProfiles.organizationId })
              .from(clinicProfiles)
              .where(eq(clinicProfiles.wabaId, entry.id))
              .limit(1);
            organizationId = profileRow?.organizationId ?? null;
          }

          if (!organizationId) continue;

          // Tenant-scoped delivery status updates (sent, delivered, read, failed)
          if (Array.isArray(value.statuses) && value.statuses.length > 0) {
            for (const status of value.statuses) {
              const mappedStatus =
                status.status === "sent" ||
                status.status === "delivered" ||
                status.status === "read" ||
                status.status === "failed"
                  ? status.status
                  : null;
              if (!mappedStatus || !status.id) continue;

              const now = new Date();
              await db
                .update(whatsappMessages)
                .set({
                  status: mappedStatus,
                  ...(mappedStatus === "delivered" ? { deliveredAt: now } : {}),
                  ...(mappedStatus === "read" ? { readAt: now } : {}),
                })
                .where(
                  and(
                    eq(whatsappMessages.organizationId, organizationId),
                    eq(whatsappMessages.wabaMessageId, status.id)
                  )
                );
            }
          }
        }
      }
    }

    return NextResponse.json({ status: "success" }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Webhook ingestion error" }, { status: 400 });
  }
}
