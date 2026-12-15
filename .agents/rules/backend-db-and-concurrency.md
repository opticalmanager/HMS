---
trigger: glob
globs: "services/domain/**/*.ts, app/api/**/*.ts, db/**/*.ts, lib/**/*.ts"
description: "Apply when creating or editing HMS backend domain services, Drizzle schemas, migrations, or Next.js API routes."
---

# HMS Backend, DB & Concurrency Laws

1. **Single Domain Service Layer:** Never put raw Drizzle queries or core business logic directly inside Next.js API routes, Server Actions, Copilot orchestrators, or MCP tool handlers. All channels MUST call `services/domain/*`.
2. **Atomic Booking Concurrency:** Appointment creation runs inside `db.transaction` with `pg_advisory_xact_lock`, checks `doctor_slot_blocks` and active overlap windows, and relies on partial unique index `(organization_id, doctor_id, slot_start) WHERE status IN ('pending_approval', 'scheduled', 'arrived', 'in_consultation') AND slot_start IS NOT NULL`. Handle `23505` gracefully by returning alternative open slots.
3. **Idempotency on External Writes:** External booking endpoints and `book_appointment` tools MUST support `idempotencyKey` so retries never create duplicate appointments or duplicate WhatsApp messages.
4. **Timezone Discipline:** Store timestamps in PostgreSQL as `TIMESTAMPTZ` (UTC). Convert to the clinic/branch timezone (`clinic_profiles.timezone`, default `Asia/Kolkata`) only for slot evaluation/display and AI prompt formatting.
5. **Parameterized Queries Only:** Always use Drizzle query builders or parameterized `sql` queries (especially for `pgvector` and `pg_trgm`).
6. **Transactional Outbox:** Never couple DB commits directly to synchronous third-party WhatsApp HTTP calls. Enqueue events inside `webhook_outbox` (`enqueueWebhookEvent`) and dispatch asynchronously post-commit.
7. **Server-Side Zod Validation:** Validate all external inputs and request payloads with strict Zod schemas. Read `docs/database_schema.md` or `docs/api_contract.md` only when modifying schemas or endpoints.
8. **Strict Branch Isolation & Schema Hygiene:**
   - Every branch-aware list, directory, ledger, or KPI endpoint MUST accept & filter by `branchId` (when not `"all"`) AND enforce `getEffectiveBranchScope()` when restricted.
   - Never fall back `isNull(branchId)` to the primary branch if the record already has appointments, OPD consultations, or invoices in another branch (`notExists(...)`).
   - Always pass and persist `branchId` on patient intake, appointment booking, OPD consultation, and invoice creation (and backfill `patients.branchId` when null on first branch-scoped appointment).
   - After modifying any Drizzle schema (`db/schema/*.ts`), verify the live PostgreSQL tables, columns, and indexes match.
