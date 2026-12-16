# AGENTS.md — Clinic CRM Core Engineering & Safety Laws

Multi-tenant healthcare Clinic CRM (**clinical, financial & patient-privacy critical**). Correctness, tenant isolation, and clinical safety override speed.

## 1. Execution & Token-Efficient Inspection
1. **Targeted Inspection First:** Before editing, inspect `package.json`, relevant Drizzle schema (`db/schema/*`), or target routes/components using focused searches and line-range reads. Do **not** read `docs/architecture.md` or unrelated large files unless the task modifies system architecture, schemas, or phase boundaries.
2. **Plan Multi-File Tasks:** For changes touching >2 files or DB schemas, output a concise file-by-file plan and wait for confirmation before editing.
3. **Stay In Scope & Phase:** Do not scaffold unrequested future phases or refactor unrelated UI/packages.
4. **On-Demand Specialized Rules (`.agents/rules/`):** Detailed guidelines load automatically when relevant—[`backend-db-and-concurrency.md`](.agents/rules/backend-db-and-concurrency.md), [`ai-clinical-safety-and-mcp.md`](.agents/rules/ai-clinical-safety-and-mcp.md), [`clinical-ui-ergonomics.md`](.agents/rules/clinical-ui-ergonomics.md), [`docs-sync.md`](.agents/rules/docs-sync.md).

## 2. Non-Negotiable Multi-Tenancy, Auth & Security Laws
1. **Better Auth Only:** Use Better Auth (`lib/auth.ts`) with `organization` plugin (`1 organization = 1 clinic`), `@better-auth/drizzle-adapter`, and `nextCookies()` from `better-auth/next-js` as the **last** plugin. Never build hand-rolled JWT web auth.
2. **Zero Client Trust:** NEVER trust `clinicId`, `organizationId`, `userId`, or `role` from client bodies, query params, or LLM tool args. Derive them server-side via `requireClinicSession()` (`lib/auth-guard.ts`) or verified API-key resolution.
3. **Mandatory Tenant Scoping:** EVERY PostgreSQL `SELECT`, `INSERT`, `UPDATE`, `DELETE`, and `pgvector` query MUST filter by `organizationId` (`clinicId`).
4. **RBAC in Code Only:** Enforce permissions (`lib/auth-permissions.ts` `createAccessControl`) in server guards and domain services, never system prompts.
5. **Server Boundaries, Env & Zero PII Logs:** Keep DB clients, Better Auth, LLM keys, and webhook secrets in `import "server-only"` modules; drive URLs/secrets via validated `lib/env.ts` (never hardcode `localhost` or Vercel-only APIs; support `output: "standalone"`). Never `console.log` transcripts, phone numbers, prescriptions, tokens, or secrets. Use strict TypeScript (`no any` in domain/auth/MCP code).

## 3. Local Machine Safeguard (Zero Local Docker)
- Laptop: **i3-7020U, 8 GB RAM, ~10 GB free on `C:`**.
- **NEVER install or run Docker Desktop or WSL2 locally.** Use lightweight `npm run dev` (Next.js Turbopack); containerized DB/Dograh workloads run only on the VPS.

## 4. Pre-Completion Verification, Documentation Sync & Hygiene
- **Mandatory Docs Synchronization:** Whenever a feature is added/updated or a DB schema, API route, RBAC permission, or user workflow changes, you **MUST** update the corresponding file(s) in `docs/` (`docs/database_schema.md`, `docs/api_contract.md`, `docs/user_workflows.md`, `docs/rbac_matrix.md`, `docs/modules_workflow.md`, `docs/waba_integration.md`, `docs/overview.md`, `docs/architecture.md`, `docs/README.md`) before marking the task complete.
- Verify tenant scoping, `requireClinicSession()` + RBAC, Zod validation, `npm run typecheck` (`tsc --noEmit`), and relevant `docs/` updates before finishing.
- Delete all temporary/scratch scripts or dumps from the workspace and verify `git status` is clean before finishing.
