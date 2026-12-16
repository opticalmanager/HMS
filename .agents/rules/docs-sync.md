---
trigger: model_decision
description: "Apply when completing a feature, schema change, API route change, RBAC change, or workflow update that requires synchronizing docs/*.md."
---

# HMS Synchronized Documentation (`docs/`) Maintenance

Whenever implementing, updating, or refactoring features, schemas, routes, RBAC, or architecture, update the matching `docs/` file(s) before completing:

- **Database schema/migrations (`db/schema/*`):** `docs/database_schema.md`
- **API routes & Server Actions (`app/api/*`, `services/domain/*`):** `docs/api_contract.md`
- **Roles, permissions, auth guards, branch/page scoping (`lib/auth*`, `lib/staff-access.ts`):** `docs/rbac_matrix.md`
- **End-to-end user & role workflows (UI screens, Copilot, OPD forms, Billing, Printouts):** `docs/user_workflows.md` and `docs/modules_workflow.md`
- **WhatsApp, Hermes outbox, Notification Templates & Smart Triggers:** `docs/waba_integration.md`
- **UI/UX & clinical layout conventions:** `docs/clinical_ergonomics.md`
- **Core architecture, external integrations, stack:** `docs/architecture.md`, `docs/tech_stack.md`
- **Overall project status, doc index & module completion:** `docs/overview.md`, `docs/README.md`

Only read and edit the specific `docs/*.md` file(s) impacted by your change.
