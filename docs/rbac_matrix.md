# Apex HMS — Role-Based Access Control (RBAC) Matrix

## 1. Better Auth Multi-Tenant Clinic Roles (Phase 1 Multi-Branch Architecture)

Better Auth manages clinic multi-tenancy (`1 Organization = 1 Clinic`) with custom role access control built using `createAccessControl` (`lib/auth-permissions.ts`). Five core clinic roles govern staff access across web panels, multi-branch operations, REST APIs, and AI copilot tools:

### 1. `owner` (Clinic Director / Primary Physician)
- **Authority**: Full, unrestricted administrative, financial, clinical, multi-branch, and tenant authority.
- **Allowed Statements**: Full permissions on `organization`, `member`, `invitation`, `clinic`, `branch`, `appointmentType`, `team`, `patient` (`read`, `create`, `update`, `delete`, `merge`), `appointment` (`read`, `create`, `update`, `cancel`, `approve`, `override_duration`), `enquiry`, `waitlist`, `schedule`, `prescription`, `billing`, `knowledge`, `aiSettings`.
- **Special Capabilities**: Can delete organization (`organization:delete`), delete clinic profile (`clinic:delete`), approve prescriptions (`prescription:approve`), issue and void invoices, manage team members, manage branches/appointment types, and manage all doctor schedules.

### 2. `admin` (Practice Manager / Clinic Operations)
- **Authority**: Comprehensive clinic operations, multi-branch setup, team invitations, and billing management.
- **Allowed Statements**: `organization:update`, `clinic:read/update`, `branch:read/manage`, `appointmentType:read/manage`, `team:*`, `patient:*` (including `merge`), `appointment:read/create/update/cancel/override_duration`, `enquiry:*`, `waitlist:*`, `schedule:*`, `prescription:read/draft`, `billing:*`, `knowledge:*`, `aiSettings:*`.
- **Strict Boundaries**: Cannot delete organization (`organization:delete`), cannot delete clinic (`clinic:delete`), and **CANNOT approve electronic prescriptions** (`prescription:approve`).

### 3. `branch_incharge` (Branch Operations & Load Supervisor)
- **Authority**: Monitors daily branch load, resolves scheduling conflicts, manages practitioner branch rosters, approves slot duration overrides (`appointment:override_duration`), merges duplicate patients (`patient:merge`), and configures branch/appointment type capacities.
- **Allowed Statements**: `clinic:read`, `branch:read/manage`, `appointmentType:read/manage`, `team:read`, `patient:read/create/update/merge`, `appointment:read/create/update/cancel/override_duration`, `enquiry:*`, `waitlist:*`, `schedule:read/manage_own/manage_all`, `prescription:read`, `billing:read/draft/issue`, `knowledge:read/manage`.
- **Strict Boundaries**: Cannot invite/remove team members or modify org roles (`team:invite/update_role/remove`), cannot void invoices (`billing:void`), **CANNOT create or approve prescriptions** (`prescription:draft/approve`), **CANNOT perform clinical doctor approval** (`appointment:approve`), cannot delete clinic/organization, and cannot alter global AI settings.

### 4. `doctor` (Consultant / Attending Clinician)
- **Authority**: Outpatient consultations, clinical diagnoses, vital signs, prescription authorization, and explicit appointment approval (`appointment:approve` for own complex procedures like Custom Made Ocular Prosthesis and Therapy/Rehab reschedule continuity).
- **Allowed Statements**: `clinic:read`, `branch:read`, `appointmentType:read`, `patient:read/create/update`, `appointment:read/create/update/cancel/approve`, `enquiry:read`, `waitlist:read`, `schedule:read/manage_own`, `prescription:read/draft/approve`, `billing:read/draft/issue`, `knowledge:read`. Issuing a bill also needs the Billing page and the **Issue Bills & Collect Payments** tick in that doctor's Staff Access.
- **Strict Boundaries**: Cannot manage team members, cannot manage branches or appointment types, cannot delete clinic/organization, cannot void bills (`billing:void`), cannot modify global AI settings, cannot override supervised slot durations (`appointment:override_duration`), **CANNOT modify another doctor's schedule or slot blocks** (strictly restricted to `manage_own`).

### 5. `receptionist` (Front Desk / Cashier)
- **Authority**: Patient registration, omnichannel enquiry ticket intake, waitlist management, queue token generation, appointment booking, and bill receipt collection.
- **Allowed Statements**: `clinic:read`, `branch:read`, `appointmentType:read`, `patient:read/create/update`, `appointment:read/create/update/cancel`, `enquiry:*`, `waitlist:*`, `schedule:read`, `billing:read/draft/issue`, `knowledge:read`.
- **Strict Boundaries**: **CANNOT create or approve prescriptions** (`prescription:*`), cannot manage team members (`team:*`), **CANNOT manage branches or appointment types** (`branch:manage`, `appointmentType:manage`), **CANNOT create or modify doctor schedules, holidays, or slot blocks** (`schedule:manage_*` -> HTTP 403 Forbidden), **CANNOT approve doctor-gated appointments or override slot durations** (`appointment:approve`, `appointment:override_duration` -> HTTP 403 Forbidden), **CANNOT create or update service tariffs** (`billing:void` -> HTTP 403 Forbidden).

---

## 2. Resource Statements & Permission Matrix

| Resource | Available Actions | `owner` | `admin` | `branch_incharge` | `doctor` | `receptionist` |
|---|---|:---:|:---:|:---:|:---:|:---:|
| `organization` | `update`, `delete` | All | `update` | — | — | — |
| `member` | `create`, `update`, `delete` | All | All | — | — | — |
| `invitation` | `create`, `cancel` | All | All | — | — | — |
| `clinic` | `read`, `update`, `delete` | All | `read`, `update` | `read` | `read` | `read` |
| `branch` | `read`, `manage` | All | All | All | `read` | `read` |
| `appointmentType` | `read`, `manage` | All | All | All | `read` | `read` |
| `team` | `read`, `invite`, `update_role`, `remove` | All | All | `read` | — | — |
| `patient` | `read`, `create`, `update`, `delete`, `merge` | All | All | `read`, `create`, `update`, `merge` | `read`, `create`, `update` | `read`, `create`, `update` |
| `appointment` | `read`, `create`, `update`, `cancel`, `approve`, `override_duration` | All | `read/create/update/cancel/override_duration` | `read/create/update/cancel/override_duration` | `read/create/update/cancel/approve` | `read/create/update/cancel` |
| `enquiry` | `read`, `create`, `manage` | All | All | All | `read` | All |
| `waitlist` | `read`, `create`, `manage` | All | All | All | `read` | All |
| `schedule` | `read`, `manage_own`, `manage_all` | All | All | All | `read`, `manage_own` | `read` |
| `prescription` | `read`, `draft`, `approve` | All | `read`, `draft` | `read` | All | — |
| `billing` | `read`, `draft`, `issue`, `void` | All | All | `read`, `draft`, `issue` | `read`, `draft`, `issue` | `read`, `draft`, `issue` |
| `knowledge` | `read`, `manage` | All | All | All | `read` | `read` |
| `aiSettings` | `read`, `manage` | All | All | — | — | — |

> **Therapy Plan Series Endpoints** (`/api/crm/appointments/series*`) reuse the existing `appointment` statement: `GET` requires `appointment:read`, cancel requires `appointment:cancel`, reschedule requires `appointment:update`, and extend requires `appointment:create`. All series routes are tenant-scoped by `requireClinicSession()` and branch-scoped via `getEffectiveBranchScope()`.
>
> **Care Plan Endpoints** (`/api/crm/care-plans*`): `GET` requires `appointment:read`, `POST` requires `appointment:create`, `PATCH` requires `appointment:update`, and `POST /:carePlanId/invoice` requires `billing:issue` (owner, admin, branch_incharge, receptionist; doctors cannot issue package invoices). The `/therapy-plans` page requires `appointment:read` and maps to the `appointments` page key for `allowedPages` enforcement. All care plan routes are tenant-scoped by `requireClinicSession()` and branch-scoped via `getEffectiveBranchScope()`.

---

## 3. High-Risk Clinical & Financial Invariants

1. **Mandatory Human-in-the-Loop (HITL) for Prescriptions**: AI models, nurses, administrators and any other staff member with the OPD page can only create `draft` prescriptions. Only credentialed doctors and clinic owners (`prescription:approve`) can authorize electronic medical prescriptions.
2. **Doctor Schedule Boundary Enforcement**: Clinicians authenticated as `doctor` can only create, update, or block their own clinical slots. Modifying another doctor's schedule throws an explicit `ForbiddenError` (HTTP 403).
3. **Master Catalog Protection**: Only owners and administrators possess the permissions to alter service tariff pricing or medicine formulary masters. Front desk receptionists attempting writes receive HTTP 403 Forbidden.
4. **Sole Owner Protection**: A clinic must retain at least one active `owner`. The team management panel strictly prevents demoting or removing the last remaining owner.
5. **No Client Trust for Tenancy**: Neither `clinicId`, `organizationId`, nor user `role` is ever accepted from client HTTP request bodies, URL params, or AI tool calls. All permissions are verified server-side via `requireClinicSession()`.
6. **IDOR Hardening**: All individual entity queries (appointments, patients, schedules, blocks) combine `organization_id` equality with entity `id` equality to physically isolate data across tenants.

---

## 4. Per-Staff Page Access, Branch Data Scope & Multi-Clinic Resolution

In addition to role-level RBAC (`lib/auth-permissions.ts`), each staff member has a clinic-scoped `staff_access_controls` and `staff_profiles` record (`db/schema/staff.ts`):

1. **Page-Level Access (`allowedPages`) — enforced client AND server:**
   - Controls visible sidebar navigation items (`AppSidebar.tsx`) and route access (`DashboardShell.tsx`).
   - **Server-side enforcement:** every tenant API route calls `requireApiAccess()` (`lib/auth-guard.ts`), which resolves the request path to its governing module keys via `resolvePageKeysForApiPath()` (`STAFF_API_PAGE_KEYS` in `lib/staff-access.ts`) and returns `403` when the caller holds none of them. Owners are never page-restricted.
   - **"Any of" semantics:** clinic APIs are shared across modules (the patient directory feeds Appointments, Billing, OPD and Copilot; print templates feed Billing and OPD; the drug formulary feeds OPD prescribing), so each prefix maps to the set of pages that legitimately consume it and the caller needs **at least one**. Matching is longest-prefix-first, so narrow overrides win over their broader parent.
   - **RBAC-only endpoints (no page gate):** `/api/crm/branches`, `/api/crm/doctors*`, `/api/crm/me/*`, `/api/crm/notifications*` (always-on inbox — mirrors `AppSidebar`/`DashboardShell`), `/api/crm/settings/clinic*` (shell branding read by `AppSidebar` on every page), `/api/crm/staff/mentions` (@mention picker used from any page), and `/api/internal/*` cron routes.
   - **Fail-closed resolution:** `resolveEffectiveAllowedPages()` treats an explicitly stored `allowedPages` array as authoritative **even when empty** — revoking every page locks the account out instead of silently restoring role defaults. `POST`/`PATCH /api/crm/staff*` reject an empty page list with `400`.
   - On login (`/login` and `/`), non-owners without `"dashboard"` in `allowedPages` are automatically routed to their first permitted module in `STAFF_PAGE_CATALOG`.
2. **Operational Controls (`controls`) — enforced server-side:**
   - The 14 toggles are checked with `assertControl()` / `requireApiAccess({ control })`. Fail-closed: a control that is missing or not explicitly `true` is denied. `STAFF_CONTROL_PERMISSION_MAP` documents the RBAC statement each control can only narrow, never widen.
   - Enforced call sites:

     | Control | Endpoints |
     |---|---|
     | `canCreatePatients` | `POST /api/crm/patients` |
     | `canEditPatients` | `PATCH /api/crm/patients/:id` |
     | `canDeletePatients` | `DELETE /api/crm/patients/:id`, `POST /api/crm/patients/merge` |
     | `canManageAppointments` | `POST /api/crm/appointments`, `PATCH`/`DELETE /api/crm/appointments/:id`, `POST /api/crm/appointments/:id/approve`, `/approve-reschedule`, `/complete` |
     | `canApprovePrescriptions` | `POST /api/crm/prescriptions/:id/approve`, `POST /api/crm/opd/consultations/:id/finalize` |
     | `canIssueInvoices` | `POST /api/crm/invoices` when it issues the bill or records a payment, `POST /api/crm/invoices/:id/issue`, `POST /api/crm/invoices/:id/payments`, `POST /api/crm/care-plans/:carePlanId/invoice` |
     | `canGiveDiscounts` | `POST /api/crm/invoices` and `PATCH /api/crm/invoices/:id` when any line item carries a discount |
     | `canManageInventory` | `POST`/`PATCH /api/crm/catalog/medicines`, `POST /api/crm/inventory`, `POST /api/crm/inventory/adjust` |
     | `canUseAiCopilot` | every `/api/crm/copilot/*` route |
     | `canSendWhatsapp` | `POST /api/crm/whatsapp/outbox` |
     | `canViewFinancials` | `GET /api/crm/reports` for the billing, collection and GST reports |
     | `canManageStaff` | `POST /api/crm/staff`, `PATCH`/`DELETE /api/crm/staff/:memberId` |

   - `canManageStaff` is owner-grantable only.
   - **OPD page tick (`requireOpdAccess()` in `lib/auth-guard.ts`):** opening and saving OPD forms and draft prescriptions (`GET`/`POST /api/crm/opd/consultations`, `PATCH /api/crm/opd/consultations/:id`, `GET`/`POST /api/crm/prescriptions`, `GET`/`PATCH /api/crm/prescriptions/:id`, `/api/crm/opd/allergies`) is allowed for every staff member whose `allowedPages` include `opd`, whatever their designation. A branch-restricted person let in by the tick only reaches records of their own branches. Finalizing and approving still need `prescription:approve` and `canApprovePrescriptions`, and a person who cannot approve gets `409` when changing a finalized form.
   - **EVA AI** needs both `canUseAiCopilot` and the `copilot` page. The floating icon is hidden without them. What EVA may do is decided by that person's own pages and toggles (`modules/ai/copilot/access-policy.ts`), never by designation: bill tools need the `billing` page, OPD tools the `opd` page, discounts `canGiveDiscounts`. `fill_screen_fields` is refused on a page the person does not have, and always on Staff Access. Questions follow the same rule: appointments need the `appointments`, `opd` or `dashboard` page, a patient's record the `patients`, `opd`, `appointments` or `billing` page. Staff limited to some branches only get records and names of those branches, and an empty branch list shows nothing. The name hints for live dictation follow the same limits. On EVA's page the OPD forms, the prescription and the patient tools need `opd`, and the Bill tab needs `billing`. Blocking time and logging an enquiry need the `appointments` page. Booking and rescheduling need `appointments` or `opd`. These are the pages that the built-in forms themselves need.
   - **EVA conversations** (`/api/crm/copilot/conversations`) belong to the person who had them. Nobody else can list or open them, also not an owner. Staff Access is checked again when one is opened, so a patient of a branch that was taken away is no longer shown. The chat history gives the state of a form only when the person has its page.
   - **Test order alerts** go to the receptionists of the visit's branch who can log in and see Notifications. Without one they go to the branch in-charge, then the owner. `pickTestOrderRecipients()` in `lib/opd/test-orders.ts` is the only place that decides this, so a test department head role is added to `ALERT_ROLES` there. `GET /api/crm/test-orders` needs the `billing` page.
   - **Therapy order alerts** go to the same people by the same rule, so a therapy department head role is added in the same place. `GET /api/crm/therapy-orders` needs the `billing` or `appointments` page.
   - **Medicine billing**: `GET /api/crm/medicine-orders` needs the `billing` page. On the patient profile, "Bill medicines", "Continue draft" and "Collect payment" are shown only with the `billing` page. Bills and amounts are left out of `GET /api/crm/patients/:id?include=records` without `billing: read`.
   - **Documents and prescription drafts** (`/api/crm/opd/documents`, `/api/crm/opd/rx-drafts`) follow the same OPD page tick. Only the uploader or a person who may approve can remove a document.
   - **Reports** need the `reports` page, and money reports also `canViewFinancials`. **Audit Logs** need the `audit-logs` page. Both are limited to the person's branches.
   - `canVoidOrRefundBills` and `canExportData` have no dedicated endpoint yet (no invoice-void or export routes exist); they remain stored preferences until those routes ship.
3. **Branch Data Scope (`dataScopeMode` & `allowedBranchIds`):**
   - `ALL_BRANCHES`: Staff can switch across all active clinic centres (`BranchSwitcher.tsx` shows `"All Centres"`).
   - `ASSIGNED_BRANCHES`: Server guards (`getEffectiveBranchScope` / `getStaffAccessContext` in `lib/auth-guard.ts`) restrict Appointments, Patients, Invoices, Doctors, and Branches to `allowedBranchIds`, and `BranchSwitcher.tsx` hides `"All Centres"`. `assertBranchInScope()` rejects single-record operations targeting a branch outside the scope, and rejects a missing branch (fail-closed).
   - `allowedBranchIds` is validated to belong to the caller's clinic on `POST`/`PATCH /api/crm/staff*`; a branch-restricted manager can only grant **new** branches inside their own scope. Branch IDs the target already holds (e.g. assigned earlier by a clinic owner) are preserved verbatim on `PATCH`, so round-tripping the existing access matrix from `/staff/[memberId]` never fails; the branch picker only renders the viewer's own branches and shows a notice for the hidden pre-assigned ones.
4. **Login Kill-Switch (`loginEnabled`):**
   - `requireClinicSession()` and `/api/crm/me/access` return `403` when `loginEnabled === false` for non-owners, immediately signing out blocked staff on login.
5. **Staff Directory & PII Exposure:**
   - `GET /api/crm/staff` requires `team: ["read"]` (owner / admin / branch incharge). Pending invitation emails are only returned to `team: ["update_role"]` (owner / admin).
   - `GET /api/crm/staff/:memberId` allows self-read or `team: ["read"]`; anything else returns `403`.
6. **Privilege-Escalation Guards (`PATCH /api/crm/staff/:memberId`):**
   - A non-owner can never modify their own `accessControls` or role (self-escalation guard).
   - Admins cannot modify or remove other administrators, and cannot promote anyone to `admin`/`owner`.
   - The `owner` role cannot be changed or removed (sole-owner protection).
7. **Multi-Clinic Ordering on Login (`/api/crm/me/organizations`):**
   - Orders a user's clinic memberships by `COALESCE(login_enabled, true) DESC`, `staff_access_controls.updated_at DESC NULLS LAST`, `member.created_at DESC` so newly configured staff memberships always activate ahead of older/empty organizations.
8. **Clinic Display Name (`staffProfiles.fullName`):**
   - `app/(dashboard)/layout.tsx` loads `staffProfiles.fullName` for the active clinic and passes `displayName` to `AppTopbar.tsx`, ensuring the topbar reflects the staff name saved in Staff Settings.
