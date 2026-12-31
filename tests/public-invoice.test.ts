import { describe, it } from "node:test";
import assert from "node:assert";
import {
  buildPublicInvoiceUrl,
  createPublicInvoiceToken,
  verifyPublicInvoiceToken,
} from "../lib/public-invoice-token";
import { buildNotificationTemplatePayload } from "../lib/whatsapp/notification-templates";

describe("Public Invoice Link, WhatsApp Bill No", () => {
  const orgId = "163cdcc5-667f-4845-94f5-e47c5b504eec";
  const invoiceId = "a1c14812-6eb2-46ae-8fdc-4af4768bf014";

  it("signs and verifies public invoice tokens and rejects tampered tokens", () => {
    const token = createPublicInvoiceToken(orgId, invoiceId);
    const verified = verifyPublicInvoiceToken(token);
    assert.deepStrictEqual(verified, { organizationId: orgId, invoiceId });

    const url = buildPublicInvoiceUrl("https://clinix.techmanager.in/", orgId, invoiceId);
    assert.strictEqual(url, `https://clinix.techmanager.in/invoice/${token}`);

    assert.strictEqual(verifyPublicInvoiceToken(`${token}tamper`), null);
    assert.strictEqual(verifyPublicInvoiceToken("invalid-token"), null);
  });

  it("includes Bill No and View Invoice link in invoice WhatsApp payloads", () => {
    const url = buildPublicInvoiceUrl("https://clinix.techmanager.in", orgId, invoiceId);
    const formatted = buildNotificationTemplatePayload("payment.received", {
      patientName: "Manish",
      branchName: "Visual Eyez — Noida",
      invoiceNumber: "RV-2026-0001",
      receiptNumber: "RCPT-2026-0001",
      amountPaid: "500.00",
      receiptUrl: url,
    });

    const msg = String(formatted.whatsappText);
    assert.ok(msg.includes("*Bill No:* RV-2026-0001"));
    assert.ok(msg.includes("*Receipt No:* RCPT-2026-0001"));
    assert.ok(msg.includes(`*View Invoice:* ${url}`));
  });
});
