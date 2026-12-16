# Clinic CRM — WhatsApp (Meta WABA & Hermes Outbox) Integration Guide

## 1. Overview

The Clinic CRM dispatches all patient and doctor WhatsApp notifications through two coordinated, clinic-configurable channels:
1. **Transactional Webhook Outbox (`webhook_outbox`) → Hermes Dispatcher:** Handles appointment confirmations, walk-in/doctor alerts, reschedules, cancellations, check-ins, digital prescriptions, invoices, payment receipts, waitlist offers, reminders, and slot-block notices.
2. **Direct Meta WhatsApp Cloud API (`lib/whatsapp/waba-client.ts`):** Graph API v20+ template messaging and status webhook ingestion (`GET/POST /api/webhooks/whatsapp` → `whatsapp_messages`).

All outbound notifications are governed at runtime by **Notification Templates** (`notification_templates`) and **Smart Triggers** (`notification_triggers`) configured per clinic at `/settings/notifications`.

---

## 2. Runtime Governance (`NotificationConfigService` & `enqueueWebhookEvent`)

Every call to `enqueueWebhookEvent(executor, input)` in `services/domain/notification-service.ts`:
1. Calls `NotificationConfigService.resolveEventRuntimeConfig(organizationId, eventType)`.
2. **Trigger Gate:** If the event's trigger in `notification_triggers` is toggled **OFF** (`isEnabled === false`) and `payload.forceSend !== true`, the enqueue is cleanly skipped without breaking the surrounding database transaction.
3. **Delay Scheduling:** Applies `trigger.delayMinutes` to `nextRetryAt` when configured (unless `forceSend === true`).
4. **Dynamic Template Rendering (`lib/whatsapp/notification-templates.ts`):** Resolves any clinic-customized `bodyTemplate`, `headerText`, `footerText`, and `metaTemplateName` from `notification_templates` (falling back to `DEFAULT_NOTIFICATION_CATALOG` in `lib/whatsapp/default-notification-catalog.ts`) and interpolates variables (`{{patientName}}`, `{{doctorName}}`, `{{branchName}}`, `{{date}}`, `{{time}}`, `{{tokenNumber}}`, `{{invoiceNumber}}`, `{{amount}}`, etc.).
5. **Channel Policy Guard (`resolveBranchWabaSender` / `validateOutboundSenderNumber`):** Ensures patient communications originate only from registered clinic branch WhatsApp Business numbers—never practitioner personal numbers.

---

## 3. Environment Configuration

```env
# Official Meta Developer Portal Credentials (optional per-branch overrides in branches table)
WHATSAPP_PHONE_NUMBER_ID="100000000000001"
WHATSAPP_BUSINESS_ACCOUNT_ID="200000000000002"
WHATSAPP_ACCESS_TOKEN="EAAG..."
WHATSAPP_WEBHOOK_VERIFY_TOKEN="hms-waba-webhook-secret-token"

# Hermes Outbox Webhook Target & HMAC Signing
HERMES_WEBHOOK_URL="https://hermes.example.com/webhook"
HERMES_WEBHOOK_SECRET="hmac-signing-secret"
```

---

## 4. Webhook Handshake & Delivery Status (`GET/POST /api/webhooks/whatsapp`)

- **`GET /api/webhooks/whatsapp`:** Verifies `hub.mode === "subscribe"` and `hub.verify_token` against `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
- **`POST /api/webhooks/whatsapp`:** Ingests asynchronous Meta delivery status updates (`sent`, `delivered`, `read`, `failed`) into `whatsapp_messages`.
- **Manual & Test Dispatch:**
  - `/api/crm/whatsapp/outbox`: View recent outbox dispatches, retry failed events, or dispatch pending events.
  - `/api/crm/settings/notifications/test`: Send a live test WhatsApp message (`forceSend: true`) directly from the Template Studio at `/settings/notifications`.
