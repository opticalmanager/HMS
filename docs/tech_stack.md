# Clinic CRM & EMR — Technology Stack

## 1. Full-Stack Framework & Core Libraries

| Technology | Version | Operational Purpose | Architecture Rationale |
|---|---|---|---|
| **Next.js** | `16.2.4` | App Router Full-Stack Framework | Turbopack compilation, React Server Components (RSC), standalone output support, API route handlers. |
| **React** | `19.2.4` | Core UI Rendering Engine | Seamless hydration, server/client split boundaries, and streaming responses. |
| **TypeScript** | `^5.0.0` | End-to-End Type Safety | Unified type contracts across Drizzle schemas, Zod validators, API routes, and UI components. |
| **Drizzle ORM** | `^0.40.1` | Relational Database ORM | Zero-overhead SQL generation, strict TypeScript type inference, and transactional integrity. |
| **Drizzle Kit** | `^0.31.1` | Schema Migration CLI | Declarative schema synchronization against Neon/PostgreSQL (`DATABASE_URL`). |
| **PostgreSQL (`postgres`)** | `^3.4.5` | Relational Database + `pg_trgm` | ACID-compliant transactional database (Neon serverless Postgres / VPS Postgres) with GIN trigram indexes for medicine & tariff matching. |
| **Better Auth** | `^1.x` | Multi-Tenant Auth & RBAC | `organization` plugin (`1 organization = 1 clinic`), `apiKey` plugin (Doctor Agent bearer tokens), `nextCookies()`, and `createAccessControl`. |
| **Google GenAI SDK (`@google/genai`)** | Latest | Doctor AI Copilot | Multimodal audio dictation + structured clinical extraction (`TIER_REASONING`) and fast chat/tool loops (`TIER_FAST`) via `modules/ai/`. Optional env: `AI_MODEL_BACKUP` (used when the fast model is busy, default `gemini-3.1-flash-lite`) and `AI_MODEL_LIVE_SPEECH` (live dictation, default `gemini-transcribe-live-1`). |
| **Zod** | Latest | Schema & Input Validation | Runtime request validation across every API route and structured LLM output schema. |
| **Tailwind CSS** | `^4.0.0` | Styling & Design System | High-density clinical utility styling with zero-runtime overhead. |
| **Lucide React** | `^0.487.0` | Clinical & System Icons | Consistent lightweight vector icon suite across navigation, copilot, printouts, and settings. |

---

## 2. Infrastructure & External Services

- **Database:** Neon Serverless PostgreSQL (with `pg_trgm` extension) or self-hosted PostgreSQL 16 on VPS.
- **Meta WhatsApp Cloud API (WABA v20+) & Hermes Outbox:** Official Graph API + transactional `webhook_outbox` with HMAC-SHA256 signing, governed by `notification_templates` and `notification_triggers` (`/settings/notifications`).
- **Voice AI (Dograh):** Real-time WebRTC/telephony integration running on VPS.
