---
trigger: model_decision
description: "Apply when completing a feature, schema change, API route change, RBAC change, or workflow update that requires synchronizing docs/*.md."
---

# HMS Synchronized Documentation (`docs/`) Maintenance

Whenever implementing, updating, or refactoring features, schemas, routes, RBAC, or architecture, update the matching `docs/` file(s) before completing:

- **Database schema/migrations (`db/schema/*`):** `docs/database_schema.md`
- **API routes & Server Actions (`app/api/*`, `services/domain/*`):** `docs/api_contract.md`
- **Roles, permissions, auth guards (`lib/auth*`):** `docs/rbac_matrix.md`
- **User flows, modules, UI screens:** `docs/modules_workflow.md`
- **Core architecture, external integrations, stack:** `docs/architecture.md`, `docs/tech_stack.md`
- **Overall project status & module completion:** `docs/overview.md`

Only read and edit the specific `docs/*.md` file(s) impacted by your change.
