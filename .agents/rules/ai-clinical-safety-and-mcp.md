---
trigger: model_decision
description: "Apply when working on Doctor AI Copilot, LLM extraction/dictation, RAG, voice/WhatsApp AI agents, prompt guardrails, semantic caching, or MCP server tools."
---

# HMS Clinical AI Safety, Guardrails & MCP Laws

## 1. Clinical Safety & AI Engineering
1. **Mandatory Human-in-the-Loop (HITL):** AI voice dictation MUST ONLY create `DRAFT` prescriptions and `DRAFT` invoices. An LLM must NEVER directly finalize a prescription, alter an approved medical record, or issue a final bill without explicit doctor/staff confirmation.
2. **Deterministic Grounding for Drugs & Prices:** Never trust LLM-generated medicine spellings or prices blindly. Fuzzy-match extracted items against `medicine_master` and `service_tariffs` (`organizationId`-scoped), pull official clinic prices from DB, and mark low-confidence matches `needsReview: true`.
3. **Structured Outputs with Zod:** Every LLM call returning structured JSON (extraction, routing, classification) MUST validate with a strict Zod schema with controlled retry/fallback.
4. **Anti-Hallucination & Patient Medical Boundaries:**
   - Instruct RAG and tool-backed prompts to answer strictly from provided context/tool results and state when information is missing.
   - Patient-facing AI (WhatsApp & Voice) must NEVER diagnose conditions, prescribe medicines, or alter dosages; emergency symptoms must immediately direct the patient to emergency services / a hospital.
5. **Timeouts & Loop Caps:** Set explicit HTTP timeouts, bounded retries, and a hard max tool-call loop limit (default: 5 iterations) on LLM/STT calls.

## 2. MCP Server & Multi-Channel Boundaries
1. **Hard Tool Segregation:** Physically omit staff/doctor tools from the tool list for `patient` sessions.
2. **Typed Contracts & Graceful Errors:** Define strict Zod schemas on every MCP tool; return `{ isError: true, content: [...] }` with actionable next steps for expected business failures (slot unavailable, clinic closed, not found).
3. **Two-Step Destructive Actions:** Tools like `block_doctor_slot` MUST require `dryRun: true` conflict checking first when overlapping appointments exist before executing `dryRun: false`.
4. **Voice-Friendly & Decoupled:** Voice tools (`get_available_slots`, `list_doctors`) must return compact payloads (max 3-5 items). Voice agents (Dograh) must never call WhatsApp Broadcast Manager directly; confirmations flow through CRM outbox events.

## 3. Guardrails & Caching
1. **Sanitize & Separate Untrusted Data:** Run length/injection checks on LLM inputs; keep system instructions separated from DB/patient/document text to defend against indirect prompt injection.
2. **Safe Semantic Caching Only:** Only cache stateless `PUBLIC_CLINIC_FAQ` queries namespaced by `clinicId` and `knowledgeVersion`. Never cache personalized queries (appointments, schedules, bills, prescriptions, patient lookups).
