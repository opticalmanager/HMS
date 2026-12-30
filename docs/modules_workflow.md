# Apex HMS — Clinical Modules Workflow Guide

## 0. Authentication, Clinic Registration & Multi-Tenant Onboarding

### User Registration & Instant Organization Provisioning
1. **Clinical Signup (`/signup`)**:
   - Clinical staff or hospital owner registers with **Full Legal Name**, **Official Email**, an optional **Clinic / Hospital Name**, **Password** (min 8 chars), and **Confirm Password**.
   - Features password visibility toggles (`Eye` / `EyeOff`) and real-time password matching validation.
   - When invited to an existing hospital via an invitation link (`?next=/accept-invitation/[id]`), the signup flow bypasses duplicate clinic creation and routes the newly registered staff member directly to their invitation acceptance page.
   - For standalone owners, the system automatically provisions the clinic organization (e.g., `"[Name]'s Clinic"` or custom name) with a unique slug, assigns the registering user the `owner` role, sets the organization active, and transitions directly to `/dashboard`.
   - If organization provisioning is deferred, the user is safely routed to `/onboarding`.
2. **Clinical Staff Login (`/login`) & Invitation Flow**:
   - Secure authentication via Better Auth email and password with `next` query parameter support.
   - Evaluates active organization memberships. If organizations exist, the primary clinic is activated and the user is redirected to `next` (or `/dashboard`).
   - If an invited staff member signs in with 0 active organizations, the system preserves their invitation target URL (`/accept-invitation/[id]`) rather than trapping them in `/onboarding`.
3. **Staff Invitation & Acceptance (`/accept-invitation/[id]`)**:
   - Dedicated invitation acceptance screen displaying hospital name, invited email, designated RBAC role badge, and role capability descriptions.
   - One-click acceptance (`acceptInvitation`) activates the clinic membership (`setActive`) and routes directly to `/dashboard`.
   - One-click decline (`rejectInvitation`) safely voids the invitation and returns to `/dashboard`.
4. **Team & RBAC Management (`/settings/team`)**:
   - Restricted to `owner` and `admin` roles.
   - Real-time role promotions/demotions with sole-owner protection (cannot demote or remove the sole owner).
   - Owner hierarchy enforcement: administrative staff cannot demote or remove hospital owners; only owners possess owner-level management privileges.
   - Copyable dev invitation acceptance links and invitation cancellation.
5. **Operational Settings Hub & Unified Navigation (`/settings`)**:
   - Comprehensive Settings Hub providing multi-channel operational management across dedicated panels:
     - **Clinic Profile (`/settings/clinic`)**: Timezone, slot duration, WABA ID, broadcast webhook, and AES-256-GCM encrypted API key.
     - **Branches & Operating Hours (`/settings/branches`)**: Primary and outstation clinic branches, WABA routing numbers, Mon–Sun operating hours, advance booking windows (e.g., 21d outstation), and monthly visit limits.
     - **Practitioners & Branch Matrix (`/settings/practitioners`)**: Clinician role titles, home branch, min advance notice (e.g., 48h), blocked appointment types, and per-branch staffing modes (`PRIMARY`, `ON_DEMAND`, `SCHEDULED_VISITS`, `ROSTERED_SUPPORT`, `OUTSTATION`, `UNAVAILABLE`).
     - **Appointment Types (`/settings/appointment-types`)**: Configurable clinical appointment types with exact durations, post-slot buffers, branch restrictions, practitioner rules, pre-reg flags, referral/existing/approval gates, and linked tariffs.
     - **Doctor Schedules, Visit Calendars & Holidays (`/settings/schedules`)**: Branch-scoped weekly doctor shift recurring hours, monthly visit calendars (`SCHEDULED_VISIT` & 2x/month `OUTSTATION` with 1st-of-month publish tracking and 30-min SLA visit cancellation alerts), national public holidays, planned (`>=7d`) & emergency (`30-min alert`) branch closures, and 2-step dry-run slot blocks.
     - **Master Catalog & Tariffs (`/settings/catalog`)**: Formularies for prescription drugs (`medicine_master`) with `pg_trgm` fuzzy matching, and clinic service tariffs (`service_tariffs`) with GST calculations.
     - **Clinic Staff & RBAC (`/settings/team`)**: Staff membership, invitation status, and 5-role (`owner`, `admin`, `branch_incharge`, `doctor`, `receptionist`) access management.
     - **Printout Templates (`/settings/printouts`)**: OPD, IPD, Billing & Thermal print layouts and field ordering.
     - **Notifications & WhatsApp (`/settings/notifications`)**: Editable clinic-wide WhatsApp templates (`notification_templates`) with variable chips and live preview, plus Smart Triggers (`notification_triggers`) governing bookings, updates, cancellations, Rx, billing, reminders, and waitlist.
   - All panels are unified via `components/shell/SettingsNav.tsx` (upper `← All Settings` navigation + breadcrumbs), accessed directly from `/settings` categorized Setting Cards, and indexed in the `Ctrl+K` Global Command Palette.
   - Topbar `BranchSwitcher` dynamically fetches active branches from `/api/crm/branches` for multi-branch tenant switching.
6. **Multi-Origin & Reverse Proxy Resilience**:
   - `lib/auth.ts` dynamically validates incoming request origins against trusted local patterns (`localhost:*`, `127.0.0.1:*`, private LAN subnets) and production domains, eliminating `Invalid origin` rejections across reverse proxies, Docker standalone environments, and local dev ports.

---

## 1. End-to-End Patient Journey

The hospital monolith coordinates patient care through a seamless multi-department pipeline:

```
[Patient Arrival] ──► [Reception / Registration] ──► [Token Generated]
                              │
                              ▼
                      [Nursing Triage] (BP, Pulse, SpO2, Temp, BMI)
                              │
                              ▼
                   [OPD Consultation Room]
           (Doctor Diagnosis: ICD-10 + e-Prescription)
                              │
            ┌─────────────────┴─────────────────┐
            │                                   │
            ▼                                   ▼
   [Outpatient Pathway]                [Inpatient Pathway (IPD)]
            │                                   │
            ▼                                   ▼
   [Pharmacy & Billing]                 [Bed & Ward Allocation]
  (Stock Dispense + POS Slip)           (Nurse Rounds + Care Plan)
            │                                   │
            ▼                                   ▼
 [WhatsApp Rx PDF Dispatched]          [Discharge Summary & Final Bill]
            │                                   │
            └─────────────────┬─────────────────┘
                              │
                              ▼
        [Longitudinal Patient Record & Follow-up]
```

---

## 2. Detailed Clinical & Financial Procedures

### Step 1: Reception, Intake, Enquiry Tickets, Waitlist & 14-Step Lifecycle
1. **Enquiry Ticket & Channel Rules**: Every inbound enquiry (WhatsApp, Phone/IVR, Website, Walk-in, Google/JustDial/Social Media) creates an `ENQ-YYYY-XXXXXX` ticket with 30-min missed-call callback SLA and after-hours auto-reply + 10:30 AM next-morning callback SLA. Direct bookings that omit an existing `enquiryTicketId` automatically create and link a `CONVERTED` `enquiry_tickets` record inside the same booking transaction so no booking exists outside the CRM. All outbound patient communications originate strictly from registered branch WABA numbers (personal staff/doctor numbers are blocked and reported to Administration).
2. **Patient Identification & Duplicate Governance**: Reception searches or enters the patient's mobile number (`+91` E.164 normalized). Returning patients auto-populate Name, Age Group (`PAEDIATRIC <18`, `ADULT 18–59`, `SENIOR 60+`), Gender, `Previous Visit Summary`, and any `Frequent Reschedule` tag (`>= 3` reschedules in 90 days) for verbal confirmation. Duplicate phone/identity matches trigger a merge alert (`POST /api/crm/patients/merge`).
3. **Referral & Consent Enforcement**: Intake captures required Referral Source (with conditional mandatory Referring Doctor Name when `Doctor Referral`), Special Requirements, and required WhatsApp/SMS/Email Communication Consent. Chief complaints drive deterministic SOP Appointment Type suggestions.
4. **Branch -> Visit Mode -> Appointment Type -> Eligible Practitioner -> Live Slots / Waitlist**: Staff selects Branch -> **Visit Mode** (`Consultation` single visit with 1 date & time slot vs. `Service / Care Plan` for regular therapy/rehab visits choosing weekday pattern/daily/alternate/custom dates, session count `2–30` with a visible cap warning beyond 30, preferred time slot, per-session live availability verification, and optional per-session practitioner/service overrides) -> Appointment Type / Service (fee defaults to the type's linked `service_tariffs` price, else the practitioner's consultation fee) -> Eligible Practitioner -> Verified Slots. The modal bootstraps from a single `GET /api/crm/appointments/booking-context` request (clinic-local default date, `canOverrideDuration`, `defaultFee`, and prefetched per-doctor slots), opens prefilled when launched from `/patients/[id]` or `/appointments?patientId=...&openBooking=1`, and auto-selects the requested/preferred doctor with open slots. Multi-slot range selection (adjacent AVAILABLE slots in the rendered matrix, excluding the single trailing buffer from the computed duration) and manual duration override are gated behind `canOverrideDuration` (`appointment: ["override_duration"]`); normal bookings omit `durationMinutes` so the backend uses the type default. New bookings (including Walk-Ins) always start as `"scheduled"` (or `"pending_approval"`) with server-generated sequential daily clinic token numbering (unique per `(organization_id, appointment_date, token_number)` under a date-scoped advisory lock) until explicitly checked in (`"arrived"`), and sync immediately across Calendar views, OPD Queue (`/opd`, defaulting to today's arrived patients), and Clinical Executive Dashboard (`/dashboard`). A recurring series creates one CRM enquiry ticket and one confirmation/doctor notification (sessions 2..N link silently), and the booking modal sends a stable `idempotencyKey` so double-submits replay instead of duplicating the series. When slots are unavailable or declined, staff adds the patient to the **Branch Waitlist** rather than turning them away; cancellations and 15-min no-shows immediately auto-cascade freed slots with a 2-hour `"reply YES"` confirmation window.
5. **Appointment Calendar, Token Slip & OPD Referral (`/appointments`)**: Supports deep links (`?date=`, `?doctorId=`, `?patientId=`, `?openBooking=1`, `?walkIn=1`, `?timeSlot=`) that prefill and open the booking modal, then clean the URL. Queue cards, the details popover, and the classic table expose **Refer to OPD**, which checks in today's scheduled appointment (`arrived`) and navigates to `/opd?patientId=...&appointmentId=...`; the OPD page resolves the deep link even when the appointment is older than the latest 200 rows (direct `GET /api/crm/appointments/:id` fallback) and switches its selected date to match. Token slips and day rosters use real clinic branding (`clinic:branding` SWR cache + clinic settings) with no hardcoded clinic name or phone fallbacks.
5. **14-Step Lifecycle & Continuity**: Automated sweeps handle `<2m` multi-channel confirmation (WhatsApp + SMS + Email), 24h pre-visit digital forms, 48h WhatsApp+SMS reminders, 2h WhatsApp-only reminders, `<5m` check-in SLA, mandatory consultation notes before closing (`completed`), Thank You + 24h feedback survey, 2-hour patient reschedule cutoff (late cancellation -> immediate waitlist release), and treating-practitioner continuity approval for Therapy/Rehabilitation rescheduling.
6. **Therapy Plans Tab (`/appointments?tab=therapy`) & Dedicated `/therapy-plans` Page**: `TherapySeriesPanel` lists recurring series summaries (patient, doctor, service, progress, next session, status) and opens a session detail dialog. Staff can **Extend Plan** (append sessions; numbering continues and `totalSessions` updates on every row), **Shift Upcoming** (move all upcoming sessions by N days, optionally changing time, with Therapy/Rehab continuity approval), and **Cancel Remaining** (preserve completed sessions, keep session numbers stable, free slots for waitlist cascade). Every session row shows `Session n/N` across queue cards, day/week/month/matrix views, the details popover, token slips, and the patient appointments tab; the popover exposes **View Therapy Plan** for series-linked appointments. The same panel powers the dedicated `/therapy-plans` page (discoverable from the Therapy Plans tab **Full Page** button and `Ctrl+K` Command Palette; route access maps to the `appointments` page key). The plan detail dialog includes a **Therapy Plan & Package Billing** card: plan name, diagnosis/notes, package price, paid amount, billing status, linked invoice (with **Open Invoice**), **Edit Plan** (metadata + package price), and **Create Package Invoice** (issues one invoice covering the full session bundle; idempotent once invoiced). Finalizing an OPD consultation with prescribed therapies auto-creates a `DRAFT` care plan (`source: OPD_CONSULTATION`) that reception can schedule via `POST /api/crm/appointments` with `carePlanId`. Multi-day schedules support `Every Day`, `Weekly (Same Weekday)`, `Alternate Days`, `Selected Weekdays`, and `Custom Dates` patterns, show a live summary (session count, date range, pattern) and mixed-time hint, and allow optional per-session notes (`appointments.session_notes`, migration `0013_appointment_session_notes.sql`) editable from the per-session customize panel and shown in the plan session list and appointment details popover. **Terminology:** user-facing UI uses **Therapy Plan**; the data-layer entity is `care_plans` (Care Plan).

### Step 2: Nursing Triage & Vitals
1. Triage nurse records vitals: Blood Pressure, Pulse, SpO2, Temperature, Weight, Height.
2. System calculates BMI automatically and evaluates vitals against adult clinical benchmarks.
3. Hypertensive Staging highlights normotensive, pre-hypertension, stage 1, or stage 2 hypertension.
4. Any critical vital elevates the patient's queue priority to `urgent` or `emergency`.

### Step 3: Doctor Consultation (OPD — Reason-Driven Workups)
1. Doctor opens `/opd` master-detail split workspace; selecting any patient from the left **Patient Queue Drawer** automatically minimizes the drawer into a slim vertical rail on desktop (`≥lg`, re-expandable anytime via the rail or header `Queue` button) to give the clinical form full canvas width. On tablet/mobile (`<lg`) the queue renders as an overlay slide-over so it never squeezes the form.
2. The OPD consultation workspace uses a compact single-row toolbar: an **Added Pages** tab strip (active sheet highlighted; saved ✓ / unsaved dot / finalized lock / close ✕ indicators, arrow-key navigable), a **`+ Add Page`** menu listing all 6 OPD medical sheets (its header also carries the `Booked:` appointment-type hint and the **OPD Cause** selector, which auto-infers the initial sheet from `AppointmentType`), and quick **Prescription** (`OpdPrescriptionModal` backed by `/api/crm/prescriptions` + formulary search) / **Bills** (`OpdBillingModal`) actions:
   - Doctors can add multiple medical pages for a single patient visit (e.g., `General OPD` + `Myopia Sheet`) and switch back and forth without clearing entered fields; unsaved drafts persist per patient/appointment (`utils/opd-workup-cache.ts`) even across queue patient switches and reloads.
   - **Orthoptics & Vision Therapy (`ORTHOPTICS_BV`)**: Chief complaints, Dist/Near BCVA, repeatable Retinoscopy optical cross, NPA/NPC, Accommodative & Vergence Facility, Fusion Vergence Range (NFV/PFV with Prism Bar), VTS (BI/BO), NRA/PRA, Spherical Adds.
   - **Myopia Case Sheet (`MYOPIA_CASE_SHEET`)**: Onset/spectacle/CL years, current & repeatable historical spectacle powers, anti-myopia strategy, family history, environmental/lifestyle conditions, repeatable Axial Length (mm), Relative Peripheral Refraction, and Thorington Lead/Lag & Phoria.
   - **Rigid Gas Permeable Lens (`RGP_LENS`)**: Repeatable Inserted CL parameters OD/OS, Dynamic/Static Fitting Assessment, Over-CL Refraction & Acceptance, Spherical Equivalence, Final RGP parameters, Care Regimen & Advice.
   - **Scleral Lens Fitting Assessment (`SCLERAL_LENS`)**: Wearing & care history, repeatable Scleral Lens parameters OD/OS, Vision & Over Acceptance, Fitting Assessment (Vault, Haptic, MHC, Edge Lift, Impingement, Lens Movement, Conjunctival Crowding, Debris), Cornea OD/OS Tool notes, Fit Impression & Final Adjustments.
   - **Soft Contact Lens (`SOFT_CONTACT_LENS`)**: Repeatable Inserted CL parameters OD/OS, Fitting Assessment (Coverage, Centration X/Y, Displacement, Movement, Lag, Tightness %, Fluting, Rotation R/L, Impression), Over-CL Refraction/Acceptance, Spherical Equivalence, Final CL parameters & Care Regimen.
   - **General OPD (`GENERAL_OPD`)**: Chief complaint, history tags, ocular examination, diagnosis summary, advice & follow-up.
   - Access follows the person's own **OPD** page tick in Staff Access: anyone who has it can open the forms and save drafts. Finalizing stays with those who may approve, and only they can change a finalized form.
   - Stored values that have no box on the form are listed under **Also Recorded**, and a red notice appears when saved forms could not be loaded.
3. The sticky bottom action bar merges the save-status badge, an inline **Staff Handoff** `@tag` input (notifies tagged staff on save/finalize), and the **Patient Detail** / **Save Draft** (or **Save All Drafts**, persisting each dirty workup sheet independently to `opd_consultations` via `POST /api/crm/opd/consultations`) / **Finalize & Complete** (`POST /api/crm/opd/consultations/:id/finalize`) actions, marking all visit sheets `FINALIZED` and the appointment completed.
4. **Per-Workup Printing & Clinical Labels**: Each added workup sheet prints independently from its own `opd_consultations` row (`appointmentId` + `workupReason`); printing from the active sheet never merges or substitutes another sheet's data. OPD Treatment (Rx) and OPD Case Paper render the active workup's `clinicalFindings` (nested objects and repeatable rows formatted with clinical labels such as `Distance BCVA`, `NPA`, `NPC`, `VTS`, `NRA`, `PRA`, `OD (cm)`, `PCR1`) and `workupSummary`, and the signature block uses the treating doctor's real name. Internal-only keys (`internalDictationTranscript`, `source`, `capturedAt`) are excluded from all patient-facing cards, modals, and printouts.

### Step 4: Pharmacy Dispensing & GRN Inward
1. Pharmacist opens `/inventory`.
2. Prescribed medications are checked for stock and expiry. Batches expiring within 30/60/90 days are flagged.
3. Inward supplier consignments are processed via Goods Received Notes (GRN) capturing supplier invoice, batch, expiry, purchase rate, and selling MRP, automatically updating stock levels.
4. Discrepancies and damages are resolved via the Stock Adjustment workflow.

### Step 5: IPD Admission, Bed Matrix & Nursing MAR
1. If patient requires admission, staff opens the live Bed Matrix (`/ipd`).
2. Admitting nurse selects an available bed across specialized wards: ICU (Intensive Care), CCU (Coronary Care), General Ward, or Deluxe Suite, and allocates it with admission diagnosis, primary consultant, and advance deposit.
3. Nursing Medication Administration Record (MAR) shift checklist tracks Morning (08:00), Afternoon (14:00), Evening (20:00), and Night (02:00) medication rounds with 1-click nurse sign-off.
4. Length of stay and room tariffs are calculated continuously.

### Step 6: Discharge Summary & Billing Settlement
1. Attending clinician generates the official Discharge Summary (provisional diagnosis, hospital course, discharge medications, follow-up advice).
2. Accountant reviews invoice, selects any registered patient via autocomplete or enters walk-in details, and can quick-populate charges from the Hospital Service Catalog.
3. Indian GST tax engine automatically calculates CGST + SGST (intra-state) or IGST (inter-state).
4. Invoice is settled via Cash, UPI (with dynamic QR code), Card, or Insurance.
5. 80mm ESC/POS thermal receipt or A4 itemized invoice is printed with strict chrome isolation.
6. Cashier shift drawer reconciliation balances opening float, collections, safe drops, and closing cash counts.

### Step 7: 16 Healthray Clinical & Financial Management Categories & Sub-Reports
Hospital administrators, accountants, and clinical heads access 16 operational report categories with dedicated sub-tabs in `/reports`:
1. **Bill / Receipt Report**: Bills, Bill Item Wise, Bill Receipt, Group Wise, Item Wise Tax, Doctor Share, Discount, Procedure, Operator Wise, Emergency Bills
2. **Collection Reports**: Total Collection (with formula summary: Current Period + Past Bill Collections = Net Collection), Operator Wise, Department Wise, Refund Report, Daily Cashier Shift Summary, Hospital Status
3. **Revenue Sharing**: Treating Doctor Share (40/60 split), Department Payout Split
4. **Referral Reports**: Doctor & Agent Referrals, Diagnostic Referrals
5. **Patient Report**: Ledger Report, Patient Directory & Visit History, Patient Due / Deposit
6. **Rx Report**: Drug Dispense & Prescription Frequency, Near-Expiry Stock Valuation
7. **Consultation Report**: OPD Daily Footfall, Speciality-wise Census, Wait Times
8. **Hospital Expenses**: Operational & Petty Cash Register, Vendor Purchase Register
9. **Custom Report**: Custom MIS Queries, Department Summary
10. **OPD Tracking**: Patient Turnaround & Queue Timers, Hourly Footfall Tracker
11. **Patient Deposit & Refund**: Advance Deposits, Reversals & Refunds
12. **Statutory GST Reports**: GSTR-1 Outward Supplies, GSTR-3B Tax Summary
13. **TAT Reports**: Turnaround Time (Registration to Consultation), Diagnostic Lab TAT
14. **Download History**: Export Audit Log, User Access Log
15. **Revenue Leakage Reports**: Concessions, Waivers & Discounts Audit, Cancelled Invoices Register
16. **Consent & Authorization**: Clinical Consent Forms, Patient Portal & Auth Logs

#### UI/UX Architecture & Ergonomics:
- **Left Collapsible Category Drawer (`w-56` / 224px)**: Real-time search filtering, active category badge counts, and `<` / `>` toggle button for maximizing tabular workspace.
- **Horizontal Sub-Tabs Ribbon**: Instant tab-switching across sub-reports with zero latency.
- **Multi-Field Filter Ribbon**: Duration selector (Today, Yesterday, Last 7/30 Days, This Month, Custom), Start/End date and time inputs, Doctor & Department selectors, Payment Mode filter, UHID/Patient search, OPD/IPD encounter radio buttons, and Due/Cancelled/Settled checkboxes.
- **Top KPI Statistical Summary Cards**: Formatted in Indian Lakh/Crore (`₹`), mint green badge card (`#e8f5e9`) for Total Paid, soft coral card (`#ffebee`) for Total Due, and math formula cards for Collections.
- **Enterprise High-Density Data Table**: Sticky headers and sticky left columns (`No.`, `UHID`, `Patient Name`, `Bill #`), status badges, and bottom Grand Total sums row.
- **Reports Export Engine**: One-click Excel/CSV export (`exportToCsv` with UTF-8 BOM) and official A4 Print Preview with hospital headers.

---

## 3. AI-Assisted Clinical Dictation & Transactional Outbox Workflows

### 1. Dedicated Doctor AI Copilot Workspace (`/dashboard/copilot`)
The **Doctor AI Copilot** is a high-density, multi-tenant clinical workspace designed to eliminate clinical charting fatigue while maintaining uncompromising patient safety and deterministic billing:

1. **Unified Conversational & Clinical Canvas (`CopilotWorkspace.tsx`)**:
   - **Modern AI Hero → Docked Active Workspace**: Starts with a clean greeting, active patient/walk-in status badge, elevated unified `Auto | Dictate | Ask` composer, and 2×2 quick-action cards. On first dictation or message, transitions smoothly into a split-pane clinical workspace (conversation stream + docked composer on the left, sliding Right Clinical Canvas `Patient Details | Prescription | Bill` on the right).
   - **Strict Zero-Dummy Dictation & Auto Case-Sheet Persistence (`dictation-orchestrator.ts`)**:
     - Extracts **strictly** what the doctor explicitly speaks or writes. Never injects unsolicited consultation fees/tariffs and never invents unmentioned medicine dosages, frequencies, or durations (missing fields stay empty/0 and are flagged `needsReview: true`).
     - Draft invoices are created **only** when billable services/charges are explicitly dictated.
     - On bound patient dictation, automatically persists a structured `DRAFT` Clinical Case Sheet / Medical Workup (`opd_consultations`) linked to the patient's record (promoted to `FINALIZED` upon approval).
     - **Formal Patient-Shareable Clinical Summary vs. Internal Dictation Separation**: The AI generates a separate, polished `clinicalSummary` in professional medical English strictly from doctor-stated facts (never verbatim Hinglish/conversational transcription). Only `clinicalSummary` (or a deterministic structured fallback) is saved to `opd_consultations.historyOfPresentIllness` and printed on OPD Treatment Rx / OPD Case Paper / Patient Document templates. The raw verbatim `rawTranscript` is stored strictly internally under `workupDataJson.internalDictationTranscript` and rendered only inside collapsed, `print:hidden` clinician drawers.
     - Follow-up dictations incrementally merge new symptoms, medicines, therapies, and billable items into the active draft without overwriting prior doctor edits.
   - **RBAC-Driven Full-CRM Tool Registry (`modules/ai/copilot/tool-registry.ts`)**:
     - Dynamically resolves permissions from `clinicRoles[actorRole]` in `lib/auth-permissions.ts` and enforces `organizationId` + `branchId` / `allowedBranchIds` scoping on every tool. Unauthorized tools are physically omitted from both the prompt and executor.
     - **Read tools:** `get_today_queue`, `list_appointments`, `search_patients`, `get_patient_full_record` (360° history, workups, Rx, invoices), `get_available_slots`, `search_catalog`, `list_enquiries`, `list_waitlist`, `list_patient_invoices`, `get_clinic_summary`, `list_staff_members`.
     - **Page actions (`EvaAssistantProvider.createActionRun`):** One dictated command runs as one ordered sequence. Each step waits for its page, patient and form to be ready, and the rest is held back if the patient is not certain. A run that left the OPD page returns to its patient for later OPD steps, and Undo or Overwrite only work while that patient is open. Bills always go to `/billing`; there is no billing modal on the OPD page.
     - **Live Draft Control (`patch_active_draft`):** Streams `draft_patch` events to conversationally add/update/remove medicines, therapies, symptoms, billable items, diagnosis, advice, or follow-up days on the open unapproved draft forms.
     - **HITL Confirmation Cards (`/api/crm/copilot/actions/confirm`):** All CRM writes (`BLOCK_SLOT`, `BOOK_FOLLOWUP`, `NOTIFY_STAFF`, `REGISTER_PATIENT`, `UPDATE_PATIENT`, `UPDATE_APPOINTMENT_STATUS`, `RESCHEDULE_APPOINTMENT`, `CREATE_ENQUIRY`) require explicit human confirmation on an interactive card before execution.
   - **Context Rail (Left Pane - `ContextRail.tsx`)**:
     - Compact `w-72` (288px) footprint with collapsible visibility state, separating **Active OPD Queue** from a collapsible **Completed & Cancelled** group.
     - Live, searchable OPD queue with status badges (`Waiting`, `In Consultation`, `Completed`).
     - Doctor selector with auto-selection of the authenticated doctor's profile.
     - Selected patient profile card displaying age, gender, UHID, and a prominent **Red Allergy Alert Pill** if confirmed allergies are on file.
     - 1-click patient switching with immediate context sync and draft reset.
   - **Clinical Voice Recorder & Real-Time Waveform Equalizer (`DictationWorkspace.tsx`)**:
     - Native tactile Mic button powered by browser `MediaRecorder` API.
     - **Industrial On-Demand Microphone Lifecycle & Instant Hardware Teardown**:
       - Strictly opens microphone hardware (`getUserMedia({ audio: true })`) ONLY when the doctor initiates recording. Never captures in the background or during idle states.
       - Immediate teardown on `stop`, `discard`, patient switch, or unmount: terminates all tracks (`track.stop()`, `track.enabled = false`), disconnects `MediaStreamAudioSourceNode` and `AnalyserNode`, and closes `AudioContext`, immediately extinguishing browser and OS microphone recording indicators.
       - Clean hidden mounting state during active consultations: recording console only renders while actively recording or processing, eliminating permanent gray clutter in the feed.
     - **Pristine Medical Soundwave Equalizer & Real-Time Decibel Meter**:
       - High-definition mirrored equalizer canvas (`AudioContext`, `AnalyserNode`) rendering 42 smooth rounded pill capsules (`roundRect`) inside a pristine clinical viewport (`bg-white border-slate-200` on `bg-slate-50/50`).
       - Gradient fill (`#2563EB` Royal Blue to `#60A5FA` Sky Blue) with soft glow.
       - Live Voice Activity RMS Meter with real-time status badge: green pulsating beacon for `Voice Detected (X%)` vs slate beacon for `Listening for doctor...`.
       - Secondary **Discard Note** button (`Trash2`) and primary **Done & Extract Record** button (`bg-[#2563EB]`).
   - **Draft Records View Switcher, Walk-In Patient Binding & Clinical Safeguards**:
      - Supports immediate voice or text dictation **even when no patient is pre-selected**: patient details (`fullName`, `phone`, `gender`, `age`) are extracted only if explicitly spoken/written in the dictation and otherwise remain cleanly blank.
      - Renders `PatientDraftDetailsCard.tsx` above the Prescription & Invoice draft cards whenever no patient is bound, enforcing required fields (`Full Name *`, `Mobile Number *` with E.164 normalization & live returning-patient lookup, `Gender *`), inline existing-patient linking, and Enter-as-Tab navigation before saving or approving via `POST /api/crm/copilot/bind-drafts`.
      - **2-Pane Right-Side Clinical Drafts & Sign-Off Panel**: When drafts are generated, `CopilotWorkspace` transitions into a clean side-by-side split (stream + composer on the left; `PatientDraftDetailsCard`, `DraftPrescriptionCard`, `DraftInvoiceCard`, and a non-overlapping right-aligned `StickyActionBar` footer on the right).
      - Top segmented section tabs (`[ ?? Patient Details ]`, `[ ?? Prescription (N) ]`, `[ ?? Bill (N) ]`) switch cleanly between one focused view at a time instead of stacking all cards vertically.
      - Critical **Drug Allergy Alert Banner** (`ClinicalSafetyBanner.tsx`) surfaced only when active drug-allergy conflicts exist, keeping prescriptions and invoices strictly in `DRAFT` status until explicit doctor sign-off.
     - Interactive `RxPrintModal.tsx` for clean A4 letterhead printing before or after sign-off.
     - **Sticky Action Bar** with role-aware buttons: Save Draft, Print/Preview Rx, and Finalize/Approve.

2. **Multimodal Audio / Transcript Ingestion Pipeline**:
   - Audio is transmitted as `multipart/form-data` (validated <= 10MB) to `/api/crm/copilot/dictate` or raw text via JSON.
   - Processed by `DictationOrchestrator` using the dual-tier LLM engine (routed to `gemini-3.5-flash-lite` by default for fast execution, with seamless automatic fallback on 503 high demand, 429, or timeouts).
   - Serverless API route configured with `export const maxDuration = 60` and 45s audio generation timeouts to prevent premature client aborts.
   - Structured JSON output conforms strictly to `DoctorDictationExtractionSchema` (`modules/ai/prompts/copilot-dictation.ts`).

3. **Deterministic Salt-Level Allergy Safety Cross-Check**:
   - Cross-checks prescribed medications against the patient's recorded allergies across 3 clinical levels:
     1. `spokenName` extracted by the model.
     2. `brandName` matched in the clinic's catalog.
     3. `genericName` (active pharmaceutical ingredient/salt) from `medicine_master`.
   - Utilizes standardized allergen group synonym mappings (e.g., `penicillin` matches `amoxicillin`, `ampicillin`; `nsaid` matches `aspirin`, `ibuprofen`, `diclofenac`).
   - When a match is detected, the draft prescription displays an unmistakable blocking red warning banner specifying the matched salt and allergen.

4. **Deterministic Catalog Grounding & HITL Prescription Safeguards**:
   - Parsed medications are grounded deterministically against `medicine_master` via `pg_trgm` fuzzy matching.
   - Low-confidence matches (<0.45 similarity) or uncataloged medications are visibly marked with yellow `needsReview` badges and remain fully editable.
   - Prescriptions are strictly created in `status: "DRAFT"`. AI can never directly approve, sign, or finalize a medical record.
   - Attending doctor reviews, edits fields inline, and clicks **Approve & Send to Desk** or **Approve & Finalize**.

5. **Deterministic Tariff Grounding & Role-Aware Invoice Approval**:
   - Billable services extracted from dictation are grounded against clinic `service_tariffs` via `fuzzyMatchTariffs`.
   - Official catalog prices and tax rates are always fetched from PostgreSQL; doctor custom amounts are explicitly labeled with `DOCTOR_OVERRIDE` badges.
   - If the clinician did not state a consultation fee, `DictationOrchestrator` automatically queries clinic tariffs for `"General Consultation"` or `"Consultation"` and adds it as a suggested line item.
   - **Role-Aware Approval Logic (`POST /api/crm/copilot/approve`)**:
     - When signed by a user with role `doctor`: prescription is approved (`APPROVED`), immutable approval lock is placed, outbox notification is queued, while the invoice is retained as `DRAFT` in the database and marked `invoiceStatus: "DRAFT_READY_FOR_DESK"` for front-desk collection.
     - When signed by a user with `billing:issue` authority (e.g. Owner or Admin) and `issueInvoiceNow: true`: the prescription is approved and the invoice is atomically finalized to `ISSUED`.

6. **Context-Aware Streaming Chat & Bounded Tool Loops**:
   - `ChatOrchestrator` executes up to 5 tool iterations filtered strictly by the user's RBAC role:
     - `get_today_queue`
     - `search_patients`
     - `get_available_slots`
     - `search_catalog`
     - `prepare_followup_booking`
     - `preview_block_doctor_slot`
   - **Mandatory 2-Step Safe Slot Blocking**:
     - `preview_block_doctor_slot` always executes `dryRun: true` conflict detection against `appointments`.
     - Displays an interactive `BLOCK_SLOT_CARD` in the chat thread showing affected patients.
     - Clicking **Confirm Slot Block** calls `POST /api/crm/copilot/actions/confirm` with `actionType: "CONFIRM_BLOCK_SLOT"`, executing `dryRun: false`, persisting the block in `doctor_slot_blocks`, and enqueuing patient reschedule notifications into `webhook_outbox`.

---

### 2. Transactional Outbox & WhatsApp Dispatch Architecture
1. **Zero Booking Coupling**:
   - All booking confirmations, cancellations, reschedules, prescription approvals, and invoice issuances enqueue an event into `webhook_outbox` inside the **same database transaction**.
   - Outage or latency in third-party WhatsApp providers (e.g. Broadcast Manager) never rolls back or fails appointment booking commits.
2. **Cron Dispatcher (`POST /api/internal/outbox/dispatch`)**:
   - Claim worker uses `FOR UPDATE SKIP LOCKED` to concurrently fetch pending and due retry events without race conditions.
   - Signs each outbound webhook with HMAC-SHA256 (`X-CRM-Signature`, `X-CRM-Event`, `X-CRM-Delivery-Id`) using the clinic's decrypted secret key (`lib/crypto.ts`).
   - Dispatches via HTTP POST with a 10-second timeout. On failure, schedules exponential backoff retries (`2^attempts` minutes) up to 3 attempts.

### 4. 2-Step Doctor Slot Blocking (Dry-Run Conflict Detection)
1. **Step 1: Conflict Preview (`dryRun: true`)**:
   - When a doctor or admin schedules a block/leave, `blockDoctorSlot` checks for active overlapping appointments (`scheduled`, `arrived`, `in_consultation`).
   - Returns `{ requiresConfirmation: true, conflictCount, conflicts: [...] }` without altering the database.
2. **Step 2: Execution (`dryRun: false`)**:
   - Doctor confirms block after reviewing conflicts.
   - Block is persisted in `doctor_slot_blocks`.
   - If `notifyAffectedPatients: true`, `appointment.reschedule_needed` events are enqueued in `webhook_outbox` for each impacted patient.

---

### 5. Healthray-Compatible Printout Templates & Dynamic Print Engine
1. **Dedicated Settings Studio (`/settings/printouts` or `/settings/print`)**:
   - Covers 11 clinical & financial templates:
     - `opd_treatment`: OPD Treatment (Prescription) with Vaccine table, Chief Complaints, Diagnosis, Clinical Workup & Findings (active workup's `clinicalFindings` + `workupSummary`), Rx table, Investigations, Follow-Up, Examination, and multi-branch footer.
     - `opd_case_paper`: Wide-banner clinical case record with patient demographics, vital signs, barcode, and authorized signatory.
     - `opd_consent_form`: Procedural medical consent form with patient/payer/kin details, editable declaration clauses, and signatory block.
     - `ipd_document`: 2-page IPD Case Paper & IPD Vaccination record with Operation Details and Mediclaim Details tables.
     - `ipd_treatment`: 2-column IPD inpatient treatment sheet with complaints, vitals, investigations, diagnosis, and numbered Rx orders.
     - `ipd_initial_assessment`: 2-column Initial Assessment with complaints, vital signs, investigations, diagnosis, and numbered Rx orders.
     - `lab_order`: Lab/Pharmacy Order requisition with admission metadata, report table, total price, and prepared-by footer.
     - `opd_billing`: A4 OPD Bill with shaded header banner, itemized charges, amount in words, operator timestamp, and barcode.
     - `opd_deposit`: A4 OPD Deposit Payment receipt with deposit particulars, payment mode, and received amount summary.
     - `opd_receipt`: A4 OPD Receipt linked to invoice with itemized rate/discount/tax breakdown, payment mode, and barcode.
     - `thermal_print`: 80mm thermal OPD Bill receipt layout for counter printers.
   - Live Page Setup Controls: Printer input, Margins (0 - 2.0 inches), single vs double column split with live Column Width slider, typography (8-15 pt font size, 0-15 pt line spacing, font family), header/footer image uploaders & heights, 18+ clinical display toggles, 27 Select Fields checkboxes, Print Order & Label Order modals, and inline template text & variable editing directly on the dark PDF studio canvas.
2. **In-App Integration Across Core Modules**:
   - **Doctor AI Copilot (`/dashboard/copilot`)**: Upgraded `RxPrintModal` supports 1-click switching between OPD Treatment (Rx) and OPD Case Paper with direct layout settings link and unconstrained print styles.
   - **OPD Clinical Console (`/opd`)**: Actions dropdown provides 1-click generation of OPD Treatment, OPD Case Paper, Consent Form, and Lab Requisition.
   - **IPD Wards (`/ipd`)**: Inpatient records toolbar allows 1-click generation of Discharge Summaries, Initial Nursing Assessments, and Medication Charts.
   - **Billing & POS (`/billing`)**: `ThermalReceiptModal` provides 1-click toggle between 80mm Thermal Receipt and A4 Tax Bill with dynamic totals calculation from line items.
   - **Print Isolation**: Strictly isolates document content via `print:hidden` on all workstation headers, sidebars, tabs, and zoom controls, while preserving custom margin padding and enforcing 1:1 print scaling with `print:transform-none`.


### Doctors & Staff Directory (`/staff` & `/staff/doctors/[id]`)
1. **Top-Level Section Switcher (`/staff`)**:
   - Displays two primary tabs: **Doctors** (backed by `GET /api/crm/doctors?includeAssignments=true` + today's appointment counts) and **Staff** (backed by `GET /api/crm/staff` Better Auth organization members & pending invitations), with zero hardcoded dummy data.
   - The **Staff** tab is only rendered for members holding `team:read` (owner / admin / branch incharge); the API returns `403` for other roles. The **New Staff** button and the **Manage Team** shortcut require `team:update_role` (owner / admin).
   - The staff table shows each member's role badge, enabled module count, branch-scope chips (`allowedBranchNames`, or `All Branches`), and login status. Pending invitation emails are only returned to owner/admin.
   - **3-Step New Staff Wizard** (`New Staff`): (1) **Identity** — name, phone, designation, department, employee code, joining date; (2) **Role & Branch Scope** — role cards from `STAFF_ROLE_CATALOG` (Admin is owner-only) plus `ALL_BRANCHES` / `ASSIGNED_BRANCHES` with a branch picker; (3) **Permissions & Login** — module matrix from `STAFF_PAGE_CATALOG`, operational controls from `STAFF_CONTROL_CATALOG` (`canManageStaff` is owner-only), and login credentials. Selecting a role preloads that role's default page list and controls.
   - Includes quick navigation to **Schedule Rules** (`/settings/schedules`), **Configure Doctors** (`/settings/practitioners`), and **Manage Team** (`/settings/team`).
2. **Staff Member Control Panel (`/staff/[memberId]`)**:
   - Tabs: **Personal Details**, **Access & Controls**, **Login Credentials**, backed by `GET/PATCH/DELETE /api/crm/staff/[memberId]`.
   - Read-only banner explains why editing is locked (self-escalation guard for non-owner self-edit, owner-account protection, or missing `team:update_role`).
   - Role selector hides `Admin`/`Owner` options for non-owner viewers; `canManageStaff` is locked to "Owner only" for non-owners; at least one module page must remain enabled.
3. **Dedicated Doctor Control Center (`/staff/doctors/[id]`)**:
   - Central single-source-of-truth workspace for each practitioner backed by `GET/PATCH /api/crm/doctors/[id]` (`no-store`), `GET /api/crm/doctors/[id]/slots`, `/api/crm/schedules`, `/api/crm/schedules/blocks`, `/api/crm/doctors/assignments`, and `/api/crm/doctors/[id]/agent`.
   - Header shows identity + live KPIs (`Today`, `Upcoming`, `Open Today`, `Shifts`) with quick actions (`All Doctors`, `Sync`, `OPD Queue`, `Book Appointment`). Section tabs are URL-synced via `?tab=` (`overview`, `availability`, `schedule`, `profile`) so deep links from `/staff/doctors/[id]/availability` and other pages land on the right section.
     - **Overview** (`?tab=overview`): Today's slot snapshot (available/booked/blocked chips), weekly schedule snapshot, blocked slots with one-click unblock, and booked/upcoming appointments (filter: `upcoming` / `completed` / `all`) with 1-click links to `/copilot` and `/patients/[id]`.
     - **Availability** (`?tab=availability`): Shared `DoctorAvailabilityWorkspace` showing interactive date-wise slots (`Available`, `Booked`, `Not Available`, `Past`), multi-slot selection blocking, range/full-day blocking with dry-run conflict warnings, and one-click unblock.
     - **Weekly Schedule** (`?tab=schedule`): Shared `DoctorWeeklyScheduleEditor` to add, pause/activate, or delete recurring shifts (`Mon–Sun`, branch, start/end time, slot duration) with live generated slot previews.
     - **Settings & Access** (`?tab=profile`): Personal/clinical details (`PATCH /api/crm/doctors/[id]`), appointment type coverage/exclusions (`coveredAppointmentTypeCodes` / `blockedAppointmentTypeCodes`), branch assignments (mode, min notice, allowed appointment types, notes; `POST`/`DELETE /api/crm/doctors/assignments`), and Hermes WhatsApp Agent settings + bearer token rotation (`PATCH`/`POST /api/crm/doctors/[id]/agent`). Admin-only sections are gated by role (`owner`/`admin`).
   - All mutations invalidate server and client SWR caches (`appts:`, `doctors:`, `doctor:`, `slots:`, `staff:`) and dispatch `hms-doctor-schedule-updated`, so updates reflect immediately across Appointment Booking, CRM pages, and Hermes WhatsApp Agent (plus automatic refresh on window focus).

4. **Doctor Time Slots & Availability Studio (`/staff/doctors/[id]/availability`)**:
   - Standalone deep-link route powered by the same `DoctorAvailabilityWorkspace` component with quick links back to the Doctor Control Center, Weekly Slots, Edit Profile, and Appointment Booking.


### Patient Detail & Post-Finalize OPD Print Flow (`/patients/[id]` & `/opd`)
- **OPD Consultation Finalize (`/opd`)**: Clicking **Finalize & Complete** saves dirty workup sheets, finalizes via `POST /api/crm/opd/consultations/:id/finalize` (with timeout safeguard), displays the **Patient Records Added Successfully** completion dialog, offers 1-click **Print Finalized Case Paper** (`opd_case_paper`), **Print Finalized Rx** (`opd_treatment`), and **Print Finalized Bill** (`opd_billing`) rendered via `UniversalPrintModal` using the clinic's saved Print Settings, and provides direct navigation to `/patients/[id]`. The page-header **Print Treatment Rx** / **Print OPD Case Paper** menu also passes the currently active workup reason. **Print Finalized Rx** and **Print Finalized Case Paper** print the currently active workup sheet (matched by `appointmentId` + `workupReason`), so multiple workups on one visit print independently without merging. Printout headers prefer the clinic's real branding (from the `clinic:branding` SWR cache) and never fall back to sample/dummy clinic or patient data when real record data is supplied.
- **Patient Detail & Clinical Record (`/patients/[id]`)**: Displays demographics, allergies, OPD medical workups, finalized prescriptions, bills/invoices, and appointments, with template-driven print actions (`opd_treatment`, `opd_case_paper`, `opd_billing`, `opd_receipt`, `thermal_print`).


### Billing & Invoice Printout Flow (`/billing` & `/billing/invoices/[id]`)
- **Invoice Builder (`/billing`)**: Includes typable **Place of Supply** (36 Indian States/UTs), **GST Mode** (`Exclude`, `Include`, `Exempt`), per-row editable **Qty**, **Unit Rate**, **Discount (₹)**, and **GST (%)**, plus **Full / Partial / Unpaid** settlement options with remembered preferences.
- **Bill inside another page**: `InvoiceBuilder` takes `embedded` (stay on the page after issuing), `active` (its keyboard shortcuts are off while it is hidden), `draft` (continue a saved draft, read by `lib/billing/draft-bill.ts`) and `onDraftSaved`. One form saves to one draft: the first save creates it (`POST`), later saves update it (`PUT /api/crm/invoices/:id`).
- **Invoice View & Printout (`/billing/invoices/[id]`)**: Displays live payment status (`PAID`, `PARTIALLY PAID`, `UNPAID`), allows collecting remaining balance / marking fully paid (`POST /api/crm/invoices/:id/payments`), and renders the clinic's saved Print Settings template (`opd_billing`, `opd_receipt`, `thermal_print`).


### Patients Directory & Clinical Record Hub (`/patients` & `/patients/[id]`)
- **Left Navigation Entry (`/patients`)**: Displays KPI cards, live search (name/UHID/phone/city), multi-criteria filters (Gender, Age Group, Source, Allergies, Pending Balance, Active Centre), an industry-grade Patient Table with **WhatsApp Send** (`Prescription`, `Invoice`, `Medical Record`), **OPD**, **Book Appointment**, **Billing**, **AI Copilot**, and **View Profile** shortcuts.
- **Patient Detail (`/patients/[id]`)**: Includes **Edit Profile** (`PATCH /api/crm/patients/:id`), **Send WhatsApp**, **Create Bill**, **AI Copilot**, **Book Appointment**, and template-driven printouts (`PrintoutEngine`).


### Optical Stock & Store Inventory (`/inventory`)
- **Branch-Isolated Optical Stock**: Powered by PostgreSQL (`inventory_items`, `inventory_batches`, `stock_movements`) via `GET /api/crm/inventory`. Selecting a store in the topbar `BranchSwitcher` filters stock strictly to that branch (`NOIDA`, `JAMSHEDPUR`, `PATNA`, etc.); selecting **All Centres** shows combined stock across permitted centres with store badges.
- **Inward GRN & Stock Adjustments**: Staff with `{ billing: ["issue"] }` and the **Manage Pharmacy Stock** tick (`canManageInventory`) can receive new optical shipments for the active store (`POST /api/crm/inventory` via `GrnModal`) or adjust individual frame/batch quantities (`POST /api/crm/inventory/adjust` via `StockAdjustmentModal`) with an audit trail in `stock_movements`.
- **Store Stock Seeding (`db/seed-optical-stock.ts`)**: Idempotently imports Noida, Jamshedpur, and Patna optical frame stock from `db/optical-stock-data.json` into their respective store branches without cross-store leakage.
