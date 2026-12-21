# Visual Eyez Clinic CRM & EMR — Documentation Index

This directory is the living source of truth for the Clinic CRM architecture, database schema, API contracts, role-based access control, clinical workflows, and WhatsApp/AI integrations.

> [!IMPORTANT]
> Per `AGENTS.md` and `.agents/rules/docs-sync.md`, every feature update, schema migration, API route addition, RBAC change, or workflow update must synchronize the corresponding `docs/*.md` file(s) before completion.

---

## Quick Navigation

| Document | Audience | Contents |
| :--- | :--- | :--- |
| [**overview.md**](./overview.md) | Product, Leads, Engineers | System vision, multi-tenant clinic SaaS model, and module completion status |
| [**architecture.md**](./architecture.md) | System Architects, Backend | Layered monolith architecture, domain services, AI orchestration, and outbox pattern |
| [**tech_stack.md**](./tech_stack.md) | All Engineers | Verified frameworks, Drizzle ORM, Neon PostgreSQL, Better Auth, Gemini SDK, Meta WABA |
| [**database_schema.md**](./database_schema.md) | Backend, DBAs | All 27 Drizzle schema modules (`db/schema/*`), foreign keys, indexes, and tenant isolation |
| [**api_contract.md**](./api_contract.md) | Backend, Frontend, Agents | Complete `/api/crm/*`, `/api/agent/*`, `/api/internal/*`, and `/api/webhooks/*` reference |
| [**rbac_matrix.md**](./rbac_matrix.md) | Security, Auth, Admins | Better Auth roles (`owner`, `admin`, `doctor`, `receptionist`), `staff_access_controls`, page & branch scoping |
| [**user_workflows.md**](./user_workflows.md) | Product, QA, Clinical Ops | End-to-end user journeys: Login, Appointments, AI Copilot, OPD Forms, Billing, Printouts, Notifications |
| [**modules_workflow.md**](./modules_workflow.md) | Engineers, Ops | Module-by-module state machines, queue transitions, and cross-module data flow |
| [**waba_integration.md**](./waba_integration.md) | Integrations, Messaging | Meta WhatsApp Cloud API, Hermes outbox dispatcher, `notification_templates`, and `notification_triggers` |
| [**clinical_ergonomics.md**](./clinical_ergonomics.md) | Frontend, UI/UX | Sticky shell ergonomics, zero-scroll clinical forms, tabular numbers, and print layout standards |
| [**infrastructure_and_deployment.md**](./infrastructure_and_deployment.md) | DevOps, SRE | Standalone Next.js deployment, Neon PostgreSQL, environment variables, and cron/outbox dispatch |
