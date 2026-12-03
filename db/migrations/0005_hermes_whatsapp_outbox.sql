-- 0005_hermes_whatsapp_outbox.sql
-- Hermes WhatsApp Delivery Integration: Store provider message ID and support permanent failures without retries

ALTER TABLE "webhook_outbox" ADD COLUMN IF NOT EXISTS "external_message_id" text;
