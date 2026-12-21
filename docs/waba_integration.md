# Clinic CRM — WhatsApp (Meta WABA & Hermes Outbox) Integration Guide

## 1. Overview

The Clinic CRM dispatches all patient and doctor WhatsApp notifications using a **Hermes-primary, Meta-WABA-fallback** strategy (preventing duplicate messages):
1. **Primary — Transactional Webhook Outbox (`webhook_outbox`) → Hermes Dispatcher:** When `clinic_profiles.broadcast_webhook_url` is configured, all appointment confirmations, walk-in/doctor alerts, reschedules, cancellations, check-ins, digital prescriptions, invoices, payment receipts, waitlist offers, reminders, and slot-block notices dispatch through Hermes.
2. **Fallback — Direct Meta WhatsApp Cloud API (`lib/whatsapp/waba-client.ts`):** Used for appointment approval/confirmation alerts **only** when Hermes is not configured (`hasHermesWebhookConfigured()` returns `false`), plus status webhook ingestion (`GET/POST /api/webhooks/whatsapp` → `whatsapp_messages`).

All outbound notifications are governed at runtime by **Notification Templates** (`notification_templates`) and **Smart Triggers** (`notification_triggers`) configured per clinic at `/settings/notifications` (labeled **WhatsApp Notifications**).

### Patient + Doctor Appointment Triggers
- **Booking / Confirmation:** `appointment.confirmed` (Patient) + `appointment.doctor_notified` (Doctor)
- **Reschedule / Update:** `appointment.rescheduled` (Patient) + `appointment.doctor_rescheduled` (Doctor)
- **Cancellation:** `appointment.cancelled` (Patient) + `appointment.doctor_cancelled` (Doctor)
- **Check-In / Arrival:** `appointment.patient_arrived` (includes `recipientPhone`, `branchName`, `doctorName`, `tokenNumber`)

Appointment mutation routes (`POST /api/crm/appointments`, `POST /api/crm/appointments/[id]/approve`, `POST /api/crm/appointments/[id]/approve-reschedule`, `PATCH /api/crm/appointments/[id]`, `DELETE /api/crm/appointments/[id]`) trigger non-blocking outbox dispatch immediately after DB commit.

---

## 2. Runtime Governance (`NotificationConfigService` & `enqueueWebhookEvent`)

Every call to `enqueueWebhookEvent(executor, input)` in `services/domain/notification-service.ts`:
1. Calls `NotificationConfigService.resolveEventRuntimeConfig(organizationId, eventType)`.
2. **Trigger Gate:** If the event's trigger in `notification_triggers` is toggled **OFF** (`isEnabled === false`) and `payload.forceSend !== true`, the enqueue is cleanly skipped (`status: "FAILED_PERMANENT"`, `payloadJson.skippedByTrigger = true`) without breaking the surrounding database transaction or reporting a fake `SENT` status.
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
  - `/api/crm/whatsapp/outbox`: View recent outbox dispatches, retry failed events, dispatch pending events, or send manual appointment updates (`send_appointment_update` now notifies both patient and doctor when enabled and surfaces trigger-disabled conflicts accurately).
  - `/api/crm/settings/notifications/test`: Send a live test WhatsApp message (`forceSend: true`) directly from the Template Studio at `/settings/notifications`.
