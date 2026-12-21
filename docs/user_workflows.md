# Clinic CRM — End-to-End User & Clinical Workflows

This guide documents the live operational workflows across all clinic roles (`owner`, `admin`, `doctor`, `receptionist`) and automated patient touchpoints.

---

## 1. Authentication, Multi-Clinic Activation & RBAC Landing

```mermaid
flowchart LR
    Login["/login or /"] -->|signIn.email| Orgs["GET /api/crm/me/organizations"]
    Orgs -->|"ORDER BY loginEnabled DESC,\nupdatedAt DESC NULLS LAST,\njoinedAt DESC"| Active["authClient.organization.setActive"]
    Active --> Access["GET /api/crm/me/access"]
    Access -->|403 loginEnabled=false| SignOut["Sign out & show disabled error"]
    Access -->|allowedPages| Landing["Redirect to /dashboard or first allowed module"]
```

1. **Multi-Clinic Staff Resolution (`/login` & `/`):**
   - Clears any previous user's `hms_swr_v1:*` entries from `sessionStorage`.
   - Calls `GET /api/crm/me/organizations` (using `NULLS LAST` on `staff_access_controls.updated_at`) so newly configured clinic memberships (e.g., Visual Eyez) always activate ahead of older/empty organizations.
2. **Page & Branch Enforcement (`DashboardShell` + `BranchSwitcher` + API Guards):**
   - Sidebar navigation (`AppSidebar.tsx`) and route guard (`DashboardShell.tsx`) render and permit only the user's `allowedPages`.
   - Staff with `dataScopeMode === "ASSIGNED_BRANCHES"` are locked to their `allowedBranchIds` across Appointments, Patients, Invoices, Doctors, and `BranchSwitcher` (the `"All Centres"` option is hidden).
   - `AppTopbar.tsx` displays the clinic-specific `staffProfiles.fullName` (`displayName`) alongside the user's session email.

---

## 2. Front Desk & Appointment Scheduling (`/appointments`)

1. **Booking Modes (`AppointmentBookingModal.tsx`):**
   - **Consultancy (Single Date):** Select branch, patient (search by UHID/phone/name or register inline), medical reason, doctor, date, and verified open slot.
   - **Service / Follow-ups (Multi-Day Schedule):** Select `From Date`, `To Date`, `Day Pattern` (`Every Day`, `Alternate Days`, `Weekdays`, `Custom`), and optional `Same Time Each Day`.
   - **Instant Batch Slot Engine:** `RecurringSessionScheduler` seeds `startDate` from the modal cache, fetches all remaining uncached dates in **1 single HTTP request** (`/api/crm/appointments/slots?dates=...&includeMatrix=true`), and evaluates `Same Time Each Day` changes instantaneously in memory.
2. **Walk-In Token & Waitlist Cascade:**
   - **Instant Walk-In Token:** Assigns next branch/date token number and queues `appointment.confirmed` + `appointment.doctor_notified`.
   - **Waitlist Cascade:** Cancelling an appointment evaluates matching `waitlist` entries and triggers `waitlist.slot_offered` via `webhook_outbox`.
3. **Doctor Control Center & Cross-Centre Availability (`/staff/doctors/[id]`, `/staff/doctors/[id]/availability`):**
   - Central tabbed control center per doctor (`Overview & Appointments`, `Availability & Time Slots`, `Weekly Slot Setup`, `Edit Details, Branches & Agent`) backed by `GET/PATCH /api/crm/doctors/[id]`, `/api/crm/schedules`, `/api/crm/schedules/blocks`, `/api/crm/doctors/assignments`, and `/api/crm/doctors/[id]/agent`.
   - Displays date-wise slot matrix (`AVAILABLE`, `BOOKED`, `BLOCKED`, `PAST`) with single-slot, multi-slot selection, custom range, and full-day leave blocking (with dry-run appointment conflict check and WhatsApp notification option), plus a weekly shift builder with live generated slot previews.
   - All changes invalidate server and client SWR caches immediately and reflect across Appointment Booking, OPD, CRM, and Hermes WhatsApp Agent (with automatic focus-sync on return).

---

## 3. Doctor Consultation Workflows

### Mode A: Dedicated Doctor AI Copilot (`/dashboard/copilot`)
1. **Context Rail:** Shows clinic/doctor selector (locked to own profile for `doctor`), today's OPD queue, and active patient snapshot with red **Allergy Alert** badge.
2. **Voice / Text Dictation (`POST /api/crm/copilot/dictate`):**
   - Supports browser `MediaRecorder` audio (`audio/webm` / `audio/mp4`) OR typed/pasted Hinglish/English notes.
   - Extracts chief complaints, symptoms, diagnosis, follow-up instructions, medicines (grounded via `pg_trgm` against `medicine_master` with `needsReview` flags), therapies/exercises, clinical advice, and billable items (`service_tariffs`).
   - Runs deterministic allergy cross-checking against `patients.allergies`.
   - Optionally saves structured summary to `opd_consultations` (`/api/crm/copilot/workup-summary`).
3. **Human-in-the-Loop (HITL) Draft Review & Approval:**
   - Doctor edits medicines, therapies, advice, or tariff items inline (`PATCH /api/crm/copilot/drafts`).
   - Clicking **Approve** (`POST /api/crm/copilot/approve`):
     - Approves & locks the prescription and enqueues `prescription.approved`.
     - Role-aware billing: `owner` issues invoice + enqueues `invoice.issued`; `doctor` leaves finalized `DRAFT` invoice ready for the billing desk.
   - **Print / Preview Rx (`RxPrintModal.tsx`):** Opens `PrintoutEngine` for **OPD Treatment** or **OPD Case Paper** populated with allergies, complaints, diagnosis, AI dictation summary, medicines, therapies table, advice, and follow-up.

### Mode B: Cause-Driven OPD Clinic (`/opd`)
1. **Queue Selection:** Selecting a patient automatically minimizes the left queue drawer for maximum clinical workspace.
2. **Cause-Driven Workup Forms:** Select or auto-load from appointment medical reason (`Orthoptics / BV`, `Myopia Sheet`, `RGP Lens`, `Scleral Lens`, `Soft Lens`, `General OPD`), fill structured clinical parameters, prescribe medicines, finalize consultation (`/api/crm/opd/consultations/[id]/finalize`), and launch `UniversalPrintModal` (OPD Treatment, OPD Case Paper, OPD Bill A4, 80mm Thermal). Each workup sheet prints independently from its own `opd_consultations` row (`appointmentId` + `workupReason`); the page-header **Print Treatment Rx** / **Print OPD Case Paper** menu and the post-finalize **Print Finalized Case Paper** / **Print Finalized Rx** actions all pass the active workup reason. OPD Treatment and OPD Case Paper include the active workup's **Clinical Workup & Findings** (nested fields and repeatable rows rendered with clinical labels) and the treating doctor's real name.

---

## 4. Billing, Invoice Register & Cashier (`/billing`)

1. **New Invoice:** Place of supply (all Indian states searchable/typeable), GST mode (`Include`, `Exclude`, `Exempt`), per-row GST rate & discount, persisted user preferences, and Full / Partial payment collection.
2. **Invoice Register & Collections Ledger:** Real PostgreSQL invoices with search, status filters (`All`, `Paid`, `Partial`, `Unpaid`), **Update Payment** modal (amount + date picker), **View/Print** (`/billing/invoices/[id]`), and **WhatsApp Share** (Rx / Invoice / Medical summary).

---

## 5. Settings Hub, Printout Studio & Notification Governance (`/settings`)

- **Settings Hub (`/settings`):** Clean categorized cards with live search filter (`Clinic & Infrastructure`, `Clinical Operations`, `Catalog & Access`) and `← All Settings` upper navigation (`SettingsNav.tsx`).
- **Printout Studio (`/settings/printouts`):** Configure OPD Treatment, OPD Case Paper, OPD Consent Form, IPD templates, Lab/Pharmacy Order, OPD Billing, and 80mm Thermal formats (margins, header/footer, font size, print section order, live preview).
- **Notifications & WhatsApp (`/settings/notifications` & `SendPatientWhatsAppModal`):**
  - **WhatsApp Templates:** Customize all 21+ clinic WhatsApp templates with `{{variable}}` insertion chips, active/paused toggle, live WhatsApp chat bubble preview, Reset to Default, and Send Test WhatsApp.
  - **Smart Triggers:** Toggle event triggers (`Appointment Booked` Core ON by default, `Appointment Rescheduled`, `Appointment Cancelled`, `Checked In`, `Doctor Alerts`, `Prescription Approved`, `Invoice Issued`, `Payment Received`, `24h/48h & 2h Reminders`, `Pre-Visit Form`, `Post-Visit Thank You`, `Waitlist Slot Offered`), configure delay minutes, quiet hours, and bulk presets.
  - **Patient Document WhatsApp Share (`/patients` & `/patients/[id]`):** Opens `SendPatientWhatsAppModal`, which inspects the patient's real PostgreSQL records (`prescriptions`, `invoices`, `opd_consultations`, `appointments`), marks missing documents as **Not Created** (disabled), lets staff select a specific available record, previews the live WhatsApp message rendered from the clinic's saved Notification Settings template, and dispatches via `POST /api/crm/whatsapp/outbox` (`action: "send_patient_document"`).
