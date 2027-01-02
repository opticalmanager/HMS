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
   - **Server-side parity:** every tenant API route calls `requireApiAccess()` (`lib/auth-guard.ts`), which resolves the request path to its governing module keys via `resolvePageKeysForApiPath()` and returns `403` when the caller holds none of them. Because clinic APIs are shared across modules, each prefix maps to the set of pages that legitimately consume it and the caller needs **at least one** ("any of" semantics). Operational controls are enforced with `assertControl()` / `requireApiAccess({ control })` (fail-closed). `allowedPages` resolution is fail-closed — an explicitly empty list locks the account out instead of restoring role defaults. Shared lookups (`/api/crm/branches`, `/api/crm/doctors*`, `/api/crm/me/*`), the always-on notification inbox, the shell branding read and the @mention picker stay RBAC-only.
   - Staff with `dataScopeMode === "ASSIGNED_BRANCHES"` are locked to their `allowedBranchIds` across Appointments, Patients, Invoices, Doctors, and `BranchSwitcher` (the `"All Centres"` option is hidden). `assertBranchInScope()` rejects single-record operations targeting a branch outside the scope.
   - `AppTopbar.tsx` displays the clinic-specific `staffProfiles.fullName` (`displayName`) alongside the user's session email.
3. **Staff Creation & Access Management (`/staff?tab=staff` → `/staff/[memberId]`):**
   - Owner/Admin open **New Staff** and complete the 3-step wizard (Identity → Role & Branch Scope → Permissions & Login). Choosing a role preloads that role's default module list and operational controls; the wizard requires at least one module page and, for `ASSIGNED_BRANCHES`, at least one branch.
   - On the staff member's control panel, Owner/Admin adjust personal details, role, module access, operational controls, branch scope, and login credentials. Non-owners cannot edit their own role/access matrix, admins cannot modify other admins, and the owner role cannot be changed or removed.

---

## 2. Front Desk & Appointment Scheduling (`/appointments`)

1. **Booking Modes (`AppointmentBookingModal.tsx`):**
   - **Consultancy (Single Date):** Select branch, visit mode, appointment type/service, patient (search by UHID/phone/name or register inline), doctor, date, and verified open slot. The modal bootstraps from `GET /api/crm/appointments/booking-context` (clinic-local default date, `canOverrideDuration`, `defaultFee` from linked `service_tariffs`, prefetched per-doctor slots) and auto-selects the requested/preferred practitioner with open slots.
   - **Service / Follow-ups (Multi-Day Schedule):** Select `From Date`, `To Date`, `Day Pattern` (`Every Day`, `Weekly (Same Weekday)`, `Alternate Days`, `Weekdays`, `Custom`), and optional `Same Time Each Day`. Up to 30 sessions are allowed; if the date range generates more, a visible warning explains that only the first 30 are shown. A summary line shows the session count, date range, and pattern, and a hint appears when sessions have mixed times. Each session row can optionally override the practitioner, service, or add a per-session note via the per-session customize control.
   - **Multi-Slot Range Selection:** Users with `appointment: ["override_duration"]` (Branch Incharge, Admin, Owner) can click adjacent AVAILABLE slots to extend a contiguous range; the bookable duration excludes the single trailing buffer already included in each slot's `slotEnd`. Users without the permission get single-slot selection and a standard-duration notice.
   - **Instant Batch Slot Engine:** `RecurringSessionScheduler` seeds `startDate` from the modal cache, fetches all remaining uncached dates in **1 single HTTP request per unique `(doctorId, appointmentTypeId, durationMinutes)` combo** (`/api/crm/appointments/slots?dates=...&includeMatrix=true`), and evaluates `Same Time Each Day` changes instantaneously in memory.
   - **Idempotent Series Booking:** The modal sends a stable `idempotencyKey` per booking attempt so double-submits replay instead of duplicating the series; only the first session creates the CRM enquiry ticket and confirmation/doctor notification.
   - **Therapy Plans Tab (`/appointments?tab=therapy`):** Lists recurring plans with progress, next session, and status. Open a plan to **Add Sessions**, **Move Sessions** or **Cancel Remaining**, or click any session to open the standard appointment details popover (reschedule, status, Refer to OPD). `Session n/N` badges appear across calendar views, queue cards, token slips, and the patient appointments tab.
   - **Dedicated Therapy Plans Page (`/therapy-plans`):** Full-page therapy plan workspace (linked from the Therapy Plans tab **Full Page** button and `Ctrl+K` Command Palette). Plan cards show a payment chip (**Not billed**, **Draft bill**, **Unpaid**, **Part paid**, **Paid in full**, **Bill cancelled**) and can be filtered by it. The plan popup shows a per-session progress bar, then a **Payment** card (total, paid, balance): **Create Bill** (asks for the price if none is set) then **Collect Payment** (amount, mode, reference) without leaving the popup, plus a link to the bill. Billing actions need the issue-invoices control. Buttons above the session list: **Edit Plan**, **Add Sessions**, **Move Sessions**, **Consent Form**, **Refresh**, **Cancel Remaining**. Package price locks once the invoice is issued. OPD consultations finalized with prescribed therapies automatically create a `DRAFT` care plan ready for scheduling. **Terminology:** user-facing screens call these **Therapy Plans**; the underlying data entity is `care_plans` (Care Plan) in the API/DB layer.
   - **Deep Links & Prefill:** `/patients/[id]` opens the booking modal inline prefilled with the patient; `/appointments?patientId=...&date=...&doctorId=...&openBooking=1&walkIn=1` prefills and opens the modal, then cleans the URL.
   - **Refer to OPD:** Queue cards, the appointment details popover, and the classic table provide **Refer to OPD** (blocked for `pending_approval`, `cancelled`, `no_show`), checking in today's scheduled appointment and deep-linking to `/opd?patientId=...&appointmentId=...`.
   - **Calendar Workspace & Unified Status Colors:** The `/appointments` workspace opens with a `Calendar` / `Enquiries & Intake` / `Waitlist` / `Therapy Plans` tab strip (`role="tablist"`) directly under the page header; the calendar toolbar (selected date, month navigator + **Today**, doctor filter, view switcher) renders only on the **Calendar** tab, and the queue drawer is toggled from the toolbar chevron (the page header no longer carries a duplicate **Patient Queue** button). Three view modes are exposed — **Matrix** (`AppointmentMatrixGrid`, month grid with per-day status-distribution bar, legend, and keyboard-selectable day buttons), **Day** (`AppointmentDayView`, 30-min rows 08:00 AM–07:30 PM), and **Week** (`AppointmentWeekView`, 1-hour rows 09:00 AM–07:00 PM). `AppointmentMonthView` is a thin alias that delegates to `AppointmentMatrixGrid` (so the two month surfaces can never diverge) and is kept renderable for the `CalendarViewType` `"month"` value, but it is no longer exposed as a separate switcher button because it would duplicate the Matrix grid. Day/Week row buckets come from `DAY_VIEW_SLOT_BUCKETS` / `WEEK_VIEW_HOUR_BUCKETS` (`utils/appointment-time.ts`). Per-status counts are intentionally **not** duplicated as a KPI strip — the queue drawer already carries the day's status counters. Every surface — calendar blocks, queue drawer cards, the details popover, and the classic table (including its status `<select>`, whose options are generated from the same map) — renders status from the single source of truth `APPOINTMENT_STATUS_META` / `getAppointmentStatusMeta()` (`utils/appointment-status.ts`), which returns `label`, `dot`, `chip`, and `block` class tokens so a status always carries the same color everywhere. The optional **Classic Schedule Ledger** table (toggled from the ⋮ More menu) is day-scoped, so it shows a single **Slot** column instead of repeating the date on every row, and renders an empty state when the selected date has no bookings.
2. **Walk-In Token & Waitlist Cascade:**
   - **Instant Walk-In Token:** Assigns next branch/date token number and queues `appointment.confirmed` + `appointment.doctor_notified`.
   - **Waitlist Cascade:** Cancelling an appointment evaluates matching `waitlist` entries and triggers `waitlist.slot_offered` via `webhook_outbox`.
3. **Doctor Control Center & Cross-Centre Availability (`/staff/doctors/[id]`, `/staff/doctors/[id]/availability`):**
   - Central tabbed control center per doctor (`Overview`, `Availability`, `Weekly Schedule`, `Settings & Access`) with URL-synced `?tab=` deep links, backed by `GET/PATCH /api/crm/doctors/[id]`, `/api/crm/schedules`, `/api/crm/schedules/blocks`, `/api/crm/doctors/assignments`, and `/api/crm/doctors/[id]/agent`.
   - Displays date-wise slot matrix (`AVAILABLE`, `BOOKED`, `BLOCKED`, `PAST`) with single-slot, multi-slot selection, custom range, and full-day leave blocking (with dry-run appointment conflict check and WhatsApp notification option), plus a weekly shift builder with live generated slot previews.
   - All changes invalidate server and client SWR caches immediately and reflect across Appointment Booking, OPD, CRM, and Hermes WhatsApp Agent (with automatic focus-sync on return).

---

## 3. Doctor Consultation Workflows

### Mode A: EVA's page (`/dashboard/copilot`)
1. **Start screen:** EVA's logo and the chat box are in the middle and today's queue is on the left. The person picks a patient, or dictates straight away.
2. **Choosing the patient:** A patient is opened by a tap in the queue, by a spoken name, MRD number, phone number or token, or by "next patient". EVA never picks one by itself. When nobody was named, it asks "Which patient is this for?", keeps the whole dictation, and fills it in after the answer.
3. **Patient without a visit today:** EVA offers **Book a walk-in visit**, and **Register** for an unknown name. Both open the built-in forms. Once the visit is booked, the waiting dictation is filled in. Closing the form fills nothing.
4. **Forms as tabs:** The open patient's OPD forms, the **Prescription** and the **Bill** are tabs at the top. They are the same forms as on the OPD, Prescription and Billing pages, with the same drafts, checks and buttons. On a phone the tabs scroll sideways.
5. **Which form a finding goes into:** the form that was named, else the open form, else the form of the appointment type, else the only form with a field for it. When this does not settle it, EVA asks once. One dictation can fill several forms, the prescription and the bill.
6. **Dictating more:** The microphone bar stays at the bottom. Words appear while speaking, **Auto-send** runs the command after a pause, and the conversation is next to the forms on wide screens. "Make it 10 days" changes the prescription. Values already on a form are kept unless the person says to change them.
7. **Switching patients:** Every patient has their own conversation. Forms and prescriptions are saved as drafts. A bill that is not saved stays with the conversation as **Not saved** and becomes a draft bill only with **Save Draft**.
   - **Coming back:** Someone who left EVA's page, closed the sticky icon or signed in again is asked **Continue** or **New conversation**, with the patient, the forms and their state. **Continue** brings back the same patient, tab, chat and entries. Speaking or typing without an answer starts a new conversation, and the earlier one stays in the chat history. No question comes after a refresh in the middle of the work, while the icon stays open from page to page, or when a patient is opened on purpose. When the last conversation is finalized, **New conversation** is the suggested answer.
   - **New conversation:** The blue button is in the top corner of EVA's page and at the top of **Chat history**, also in the sticky icon. The earlier conversation stays in the chat history.
   - **Chat history:** A dropdown in the top right corner. Each conversation shows its patient, time, **Finalized** or **Not finalized** with the number of forms left, and the forms EVA changed with what went in and their state. It can show only the ones that are not finalized. **Continue** or **View** brings back the chat and its forms. After 12 hours EVA starts clean, and the earlier ones are in the list.
   - **Cards:** Each form that EVA filled is a card in the chat with its patient, what was filled and where it stands now: Not saved, Draft, Saved, Finalized, Approved, Issued or Cancelled. A tap opens the form.
   - **Privacy:** Conversations are visible only to the person who had them. Deleting one never deletes a form, prescription or saved bill.
8. **Access:** The OPD forms, the prescription and the patient tools need the OPD page. The Bill tab needs the Billing page. Someone with only one of them sees only that part.
9. **Other forms:** "Register Sunita, 42, from Pune", "book Asha on 5 January at 11", "move her appointment to Friday", "change his city", "Dr Mehta is on leave tomorrow" and "log an enquiry" open the clinic's own form, already filled in. This works on every page, from the sticky icon and in the chat. Missing details stay empty and required ones are yellow. The person can type them or dictate more into the open form. When several forms were asked for, the next one opens after the first is saved or closed. If the asked time is not open, the form says so and no other time is chosen.
10. **Always a person's click:** finalizing a form, approving a prescription, issuing a bill, and saving a patient, a booking, blocked time or an enquiry.

### Mode B: Cause-Driven OPD Clinic (`/opd`)
1. **Queue Selection:** Selecting a patient automatically minimizes the left queue drawer for maximum clinical workspace.
2. **Cause-Driven Workup Forms:** Select or auto-load from appointment medical reason (`Orthoptics / BV`, `Myopia Sheet`, `RGP Lens`, `Scleral Lens`, `Soft Lens`, `General OPD`), fill structured clinical parameters (eye measurements are typed into OD / OS tables; Enter moves to the next box and keeps what was typed, and a suggestion is picked with the arrow keys or the mouse), prescribe medicines, finalize consultation (`/api/crm/opd/consultations/[id]/finalize`), and launch `UniversalPrintModal` (OPD Treatment, OPD Case Paper, OPD Bill A4, 80mm Thermal). Each workup sheet prints independently from its own `opd_consultations` row (`appointmentId` + `workupReason`); the page-header **Print Treatment Rx** / **Print OPD Case Paper** menu and the post-finalize **Print Finalized Case Paper** / **Print Finalized Rx** actions all pass the active workup reason. OPD Treatment and OPD Case Paper include the active workup's **Clinical Workup & Findings** (nested fields and repeatable rows rendered with clinical labels) and the treating doctor's real name.
3. **Saving while typing:** Every change is kept in the browser at once and sent to the clinic about 3 seconds after the last key. The badge at the bottom says whether it is saved. Without a connection the work stays on that computer and is sent when it returns.
4. **Two computers on one patient:** Edits to different fields are joined. When both changed the same field, the later save keeps its own value and shows what the other person had written. When the form was finalized elsewhere, the page shows the finalized form and lists the entries that were not saved.
5. **Prescription:** The prescription that is being written works the same way and is written on one form only: `/opd/prescription`. The Prescription button on OPD and EVA both open it. Symptoms, medicines, therapies, advice, follow-up and a note to staff can all be edited there, and an approved prescription can be sent on WhatsApp from the list of earlier prescriptions. A medicine without dosage, frequency or days is marked, and approving asks for it.
6. **Documents:** **Upload Document / Scan** saves reports and photos to the patient's record. They are also on the **Documents** tab of the patient page.

---

### Ordering tests and billing them
1. **Order:** On General OPD, click an Investigations row, pick or type a test, and press Enter for the next row. There is always one empty row, and the same test cannot be added twice.
2. **Save or Finalize:** The ticked tests appear in the Tests section of the prescription. Details entered there (eye, timing, notes) are kept. An approved prescription is not changed, and the doctor is told so. Autosave sends nothing.
3. **Alert:** The receptionists of that branch get one notification with the patient, doctor and tests. A later save alerts them only about tests that were added or taken back.
4. **Bill:** **Bill tests** on the notification opens Billing with the patient and the tests still to be billed. Prices come from the price list, and a test without a price is flagged. When the bill is issued the tests show as Billed for every receptionist and the alert is done.

Tests added directly on the prescription page do not alert reception.

## 4. Billing, Invoice Register & Cashier (`/billing`)

1. **New Invoice:** Place of supply (all Indian states searchable/typeable), GST mode (`Include`, `Exclude`, `Exempt`), per-row GST rate & discount, persisted user preferences, and Full / Partial payment collection.
2. **Invoice Register & Collections Ledger:** Real PostgreSQL invoices with search, status filters (`All`, `Paid`, `Partial`, `Unpaid`, `Drafts`), **Update Payment** modal (amount + date picker), **View/Print** (`/billing/invoices/[id]`), and **WhatsApp Share** (Rx / Invoice / Medical summary).
   - **Draft bills:** **Save Draft** on the New Invoice form keeps the bill without issuing it. The register lists it under `Drafts`, and **Continue** opens it in the same form (`/billing?draft=<id>`) to change, save again or issue. A draft adds nothing to dues or totals and cannot be paid, printed or sent on WhatsApp. Staff without **Issue Bills** can only save drafts. Entries on the form stay while the register is open.

---

## Therapies from the General OPD Form (Plan & Management)

1. **Prescribe:** Click a Plan & Management row, pick or type a therapy or home care, and press Enter to go on to eye, how often, sessions or time, notes, and the next row. **Clinic** or **Home** is filled in by the name and changes with a click. Follow-up date and other advice are below.
2. **Save or Finalize:** The whole plan goes to the prescription's Therapies. Clinic therapies also go to reception as one alert. Autosave sends nothing. An approved prescription is not changed, and the doctor is told what is missing on it.
3. **Bill:** **Create bill** in the alert opens the bill with the therapies (one unit for each session) and any unbilled tests of the visit. Reception checks the prices.
4. **Book:** **Book therapy** opens the booking form with the patient and the therapy chosen. The therapy board offers the prescribed therapies too, once a patient is chosen. Sessions can be booked in parts and count towards the same plan.
5. **Changes:** When the doctor changes or removes a therapy that is already billed or booked, reception gets a new alert. Nothing is cancelled by itself.

## Notification Inbox (bell panel and `/notifications`)

1. **Open:** The bell in the top bar shows the unread count and opens a side panel (full screen on a phone). **Open full page** goes to `/notifications`, which adds search, type filters and a list beside the detail view.
2. **Read:** Each notification is marked by type (test order, therapy, patient arrived, call to cabin, appointment, billing, consultation, mention). Opening one marks it read and shows why it was sent, the patient and visit, its tests or prescribed therapies, and the next steps.
3. **Take over:** **Book appointment** and **Book therapy** open the booking form on the current screen with the patient (and the visit's doctor) filled in. **Bill tests**, **Create bill**, **Open in OPD**, **Patient chart** and **Open <source>** go to that screen. Only steps the person's Staff Access allows are shown.
4. **Finish:** A notification is marked done when a booking from it succeeds or when someone presses **Mark done** (it can be reopened). Test orders are done when billed. Therapy orders are done when each therapy is billed and has a session booked. Opening a screen does not mark it done.

## 5. Settings Hub, Printout Studio & Notification Governance (`/settings`)

- **Settings Hub (`/settings`):** Clean categorized cards with live search filter (`Clinic & Infrastructure`, `Clinical Operations`, `Catalog & Access`) and `← All Settings` upper navigation (`SettingsNav.tsx`).
- **Printout Studio (`/settings/printouts`):** Configure OPD Treatment, OPD Case Paper, OPD Consent Form, IPD templates, Lab/Pharmacy Order, OPD Billing, and 80mm Thermal formats (margins, header/footer, font size, print section order, live preview).
- **Notifications & WhatsApp (`/settings/notifications` & `SendPatientWhatsAppModal`):**
  - **WhatsApp Templates:** Customize all 21+ clinic WhatsApp templates with `{{variable}}` insertion chips, active/paused toggle, live WhatsApp chat bubble preview, Reset to Default, and Send Test WhatsApp.
  - **Smart Triggers:** Toggle event triggers (`Appointment Booked` Core ON by default, `Appointment Rescheduled`, `Appointment Cancelled`, `Checked In`, `Doctor Alerts`, `Prescription Approved`, `Invoice Issued`, `Payment Received`, `24h/48h & 2h Reminders`, `Pre-Visit Form`, `Post-Visit Thank You`, `Waitlist Slot Offered`), configure delay minutes, quiet hours, and bulk presets.
  - **Patient Document WhatsApp Share (`/patients` & `/patients/[id]`):** Opens `SendPatientWhatsAppModal`, which inspects the patient's real PostgreSQL records (`prescriptions`, `invoices`, `opd_consultations`, `appointments`), marks missing documents as **Not Created** (disabled), lets staff select a specific available record, previews the live WhatsApp message rendered from the clinic's saved Notification Settings template, and dispatches via `POST /api/crm/whatsapp/outbox` (`action: "send_patient_document"`).


---

## Patient Profile Workflow (`/patients/[id]`)

1. **Top of the page**: name, MRD number, age and phone, allergies and conditions, **Book** and **Create bill**, other actions under **More**. Five tiles (Current medicines, Not billed, Balance due, Next visit, Consent form) open the matching tab.
2. **Overview**: what needs attention, current medicines, and the latest visit as Seen → Prescribed → Billed → Paid.
3. **Visits**: workup, prescription, tests, therapies and bill of each visit together.
4. **Medicines**: dose, days left, quantity where it can be counted, and the bill status of every medicine. **Bill medicines** opens the bill form with the unbilled ones. Staff check the quantity and price, because a price is filled in only when the catalogue name matches exactly.
5. **Bills**: billed, paid and due. Drafts are separate, and **Continue draft** opens the draft in the bill form, which is the only place where bills are edited.
6. **Documents** lists the files first, with **Add document** on top. **Forms** is described below.
7. Medicines prescribed before 2 January 2027 show **Not linked**, because older bills did not record which medicine they charged.

The open tab is kept in the address (`?tab=medicines`).

## Digital Consent & Follow-Up Forms Workflow

1. **Template Management (`Settings → Consent & Follow-Up Forms`)**: Browse 7 Consent + 6 Follow-Up templates, preview forms live, toggle active status, and edit `Appointment Type` codes.
2. **Sending Forms**: Staff send a consent form or survey from the patient profile, or from the consent chip and therapy screens. The patient signs through a 14-day link on WhatsApp, or on the clinic tablet.
3. **Follow-Up Surveys (`/forms/[token]`)**: Post-visit Follow-Up & Satisfaction Surveys can be sent via WhatsApp (`Send Follow-Up Survey` from Patient Profile) with mobile-first ratings and **Kokonut UI `SignaturePad`**.
4. **OPD & Patient Profile**:
   - **OPD** displays a read-only **`Consent Form: Already Filled`** (green, opens signed viewer) or **`Consent Form: Not Filled`** indicator.
   - **Patient Profile → Forms** groups forms as Waiting for the patient, Signed, and Expired or cancelled. "Send again" opens the send popup with the same form selected. Cancelling a link asks a second time.
   - **Send popup**: pick the kind of form, search, and select one form. Nothing is selected by itself, and the chosen form is named beside the Send button.

### Therapy Slots & Stations Workflow (`S1–S6+`)
1. **Configure (`/settings/therapy-slots`):** Choose Org Default or a specific branch, set start time (`09:40 AM`), closing time (`06:45 PM`), slot duration (`45`–`60` min default, `30`–`120` supported), active days, and parallel stations (`S1..S6+`) with optional custom room labels.
2. **View & Manage (`/appointments` → `Therapy Slots (S1–S6+)` tab):** Browse the live `Time × Station` grid for the selected branch and date. Click `+` on the table header to expand station capacity (`S7`, `S8`, ...). Same-day multi-slot patients display a repeat indicator badge.
3. **Book & Track:** Click any empty cell (or **Book Therapy**) to assign a patient (auto-assign first open station or pick `S1..Sn`), supervising doctor, optional Follow-up Date, and Remarks. Click any filled cell to mark Arrived, Complete, or Cancel. Any bookings outside updated slot boundaries appear safely in the overflow tray.

### EVA AI Dictation Workflow (floating icon and EVA's page, `Alt+E`)
The floating icon opens a menu with two large buttons, **Dictate** and **Chat**, and a link to EVA's full page. The arrow keys move through it and `Esc` closes it. The icon can be dragged anywhere, and the menu always opens inside the screen.

1. **Dictate or type one command** from any page, for example "Priya has arrived, open her, fill General OPD: headache since 4 months, right eye 6/12". Eva opens the right page and patient, then the form, and fills the spoken fields. The words appear while the person speaks, and the steps start about a second after **Stop & Run**. All 8 OPD forms are covered, including fields recorded without a box, which appear under **Also Recorded**.
2. **Which patient:** EVA only opens a patient who was named. When two fit, it shows both with MRD number and time, and finishes the command after one is chosen.
3. **Corrections:** Values already on the form are kept and listed for checking. Saying "change" or "correct" replaces them, and "clear" or "remove" empties them. "Save this form" saves a draft.
4. **Prescription:** Spoken medicines are added to the draft on the prescription form. "Change the drops to 10 days" and "remove the tablet" edit it. A dosage, frequency or duration that was not spoken is highlighted and must be entered before approval.
5. **Bill:** Items open in **Billing → New Invoice**, or in the Bill tab on EVA's page. Prices come from the clinic's price list, and anything without a price is flagged.
6. **Right fields:** Each value goes into the field it belongs to. Notes only hold what has no field of its own. "Myopia for 24 years" is worked out as age at onset from the patient's age, and the sum is shown.
7. **Questions:** "Is Priya's appointment booked?", "any free slot tomorrow evening?" or "what medicines did he get last time?" are answered on any page from the records the person may see.
8. **Several steps in one go:** One dictation can fill several forms, for several patients, and move between pages. After a prescription was filled, the next page waits behind a button until the prescription is checked.
9. **Other pages and pop-ups:** EVA stays usable while a pop-up is open and fills its boxes, for example patient registration, booking and allergies. The person checks them and presses Save.
10. **Always a person's click:** finalizing a form, approving a prescription, issuing an invoice, booking, moving or cancelling an appointment, and saving a pop-up.
11. **Access:** the icon appears only for staff who have both **Use AI Copilot** and the **Eva AI** page. EVA follows that person's own Staff Access, not their designation. Anyone with the OPD page can fill and save OPD drafts. Issuing a bill needs the Billing page and **Issue Bills & Collect Payments**.

12. **One conversation on every page:** the icon and EVA's page share it, dictated or typed. While the icon stays open, "Now make the bill" works on any page for the patient the conversation is about. When the page shows another patient, EVA goes on in that patient's conversation. **New conversation** is in the voice dock and in the chat, and the chat also has the chat history.

### OPD Allergy Records
The allergy pop-up on the OPD page saves to the patient's record. The same list shows on the patient page, in reports and on printouts, and a prescription with a conflicting medicine shows a warning, also for medicines of the same group.

## Pages Keep Their Place

Leaving a page and coming back shows it as it was left.

| Page | What is kept |
|---|---|
| `/opd` | Open patient, queue date, queue drawer |
| `/appointments` | Date, month, tab, calendar view, doctor filter, therapy view |
| `/billing` | Tab, register filters and search, the patient or draft being billed |
| `/patients` | Card filter, filters, search |
| `/dashboard` | Date, card filter, filters, search, table page |
| `/staff` | Doctors or Staff tab, search, inactive doctors toggle |
| `/therapy-plans` | Filters, search, the open therapy plan |

- A link that names a patient, bill, date or tab wins over what was kept.
- Dates and the open patient are forgotten the next day.
- Search text lasts until the browser is reloaded.
- Each user, clinic and centre has its own view. Signing out or switching clinic clears it.
- Not kept: settings pages, historical entry, and half-filled pop-up forms.
