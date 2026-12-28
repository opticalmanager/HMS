import "server-only";
import crypto from "node:crypto";
import { env } from "./env";

function getSigningSecret(): Buffer {
  const secret =
    env.BETTER_AUTH_SECRET ||
    env.INTERNAL_CRON_SECRET ||
    "clinix-public-invoice-fallback-signing-key";
  return crypto.createHash("sha256").update(`public-invoice:${secret}`, "utf8").digest();
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(b64u: string): Buffer {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4);
  return Buffer.from(padded, "base64");
}

/**
 * Creates a tamper-proof HMAC-SHA256 token authorizing unauthenticated patient read
 * access to a single invoice receipt at `/invoice/<token>`.
 */
export function createPublicInvoiceToken(organizationId: string, invoiceId: string): string {
  const payload = JSON.stringify({ o: organizationId, i: invoiceId });
  const payloadB64 = toBase64Url(payload);
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(payloadB64).digest();
  return `${payloadB64}.${toBase64Url(sig)}`;
}

export function verifyPublicInvoiceToken(
  token: string
): { organizationId: string; invoiceId: string } | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(payloadB64)
      .digest();
    const providedSig = fromBase64Url(sigB64);
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const decoded = JSON.parse(fromBase64Url(payloadB64).toString("utf8")) as {
      o?: unknown;
      i?: unknown;
    };
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      typeof decoded.o === "string" &&
      typeof decoded.i === "string" &&
      uuidRe.test(decoded.o) &&
      uuidRe.test(decoded.i)
    ) {
      return { organizationId: decoded.o, invoiceId: decoded.i };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildPublicInvoiceUrl(
  appBaseUrl: string,
  organizationId: string,
  invoiceId: string
): string {
  const base = appBaseUrl.replace(/\/$/, "");
  const token = createPublicInvoiceToken(organizationId, invoiceId);
  return `${base}/invoice/${token}`;
}
