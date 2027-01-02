# Apex HMS — API Contract & Service Interfaces

## 1. Internal Clinical Service Layer

Apex HMS encapsulates business logic into monolithic domain services residing in `services/domain/*` and `services/*`:

### 1. `ClinicService` (`services/domain/clinic-service.ts`)
```ts
static getClinicProfile(organizationId: string): Promise<SanitizedClinicProfile>;

static updateClinicProfile(
  organizationId: string,
  input: z.infer<typeof updateClinicProfileSchema>
): Promise<SanitizedClinicProfile>;
```

### 2. `DoctorService` (`services/domain/doctor-service.ts`)
```ts
static listDoctors(
  organizationId: string,
  options?: { isActiveOnly?: boolean }
): Promise<DoctorEntity[]>;

static listDoctorsWithAssignments(
  organizationId: string,
  options?: { isActiveOnly?: boolean; branchId?: string }
): Promise<DoctorWithAssignments[]>;

static getDoctorById(
  organizationId: string,
  doctorId: string
): Promise<DoctorEntity | null>;

static getDoctorByUserId(
  organizationId: string,
  userId: string
): Promise<DoctorEntity | null>;

static createDoctor(
  organizationId: string,
  input: z.input<typeof createDoctorSchema>
): Promise<DoctorEntity>;

static updateDoctor(
  organizationId: string,
  doctorId: string,
  input: z.infer<typeof updateDoctorSchema>
): Promise<DoctorEntity | null>;

static listBranchAssignments(
  organizationId: string,
  options?: { doctorId?: string; branchId?: string }
): Promise<DoctorBranchAssignmentEntity[]>;

static upsertBranchAssignment(
  organizationId: string,
  input: z.input<typeof upsertDoctorBranchAssignmentSchema>
): Promise<DoctorBranchAssignmentEntity>;

static deleteBranchAssignment(
  organizationId: string,
  doctorId: string,
  branchId: string
): Promise<boolean>;
```

### 2b. `BranchService` (`services/domain/branch-service.ts`)
```ts
static listBranches(
  organizationId: string,
  options?: { isActiveOnly?: boolean; branchType?: "PRIMARY" | "OUTSTATION" }
): Promise<Branch[]>;
static getBranchById(organizationId: string, branchId: string): Promise<Branch | null>;
static getBranchByCode(organizationId: string, branchCode: string): Promise<Branch | null>;
static createBranch(organizationId: string, input: z.input<typeof createBranchSchema>): Promise<Branch>;
static updateBranch(organizationId: string, branchId: string, input: z.infer<typeof updateBranchSchema>): Promise<Branch | null>;
static deactivateBranch(organizationId: string, branchId: string): Promise<Branch | null>;
```

### 2c. `AppointmentTypeService` (`services/domain/appointment-type-service.ts`)
```ts
static listAppointmentTypes(
  organizationId: string,
  options?: { isActiveOnly?: boolean; branchId?: string; doctorId?: string }
): Promise<AppointmentTypeEntity[]>;
static getAppointmentTypeById(organizationId: string, id: string): Promise<AppointmentTypeEntity | null>;
static getAppointmentTypeByCode(organizationId: string, code: string): Promise<AppointmentTypeEntity | null>;
static createAppointmentType(organizationId: string, input: z.input<typeof createAppointmentTypeSchema>): Promise<AppointmentTypeEntity>;
static updateAppointmentType(organizationId: string, id: string, input: z.infer<typeof updateAppointmentTypeSchema>): Promise<AppointmentTypeEntity | null>;
static deactivateAppointmentType(organizationId: string, id: string): Promise<AppointmentTypeEntity | null>;
```

### 3. `ScheduleService` (`services/domain/schedule-service.ts`)
```ts
static listSchedules(
  organizationId: string,
  doctorId?: string,
  branchId?: string
): Promise<DoctorScheduleEntity[]>;

static createSchedule(
  organizationId: string,
  input: z.input<typeof createDoctorScheduleSchema>
): Promise<DoctorScheduleEntity>;

static updateSchedule(
  organizationId: string,
  scheduleId: string,
  input: z.infer<typeof updateDoctorScheduleSchema>
): Promise<DoctorScheduleEntity | null>;

static listSlotBlocks(
  organizationId: string,
  options?: { doctorId?: string; branchId?: string; fromDate?: Date; toDate?: Date }
): Promise<DoctorSlotBlockEntity[]>;

static blockDoctorSlot(
  organizationId: string,
  input: {
    doctorId: string;
    branchId?: string | null;
    startAt: Date | string;
    endAt: Date | string;
    reason?: string | null;
    createdVia?: "WEB" | "WHATSAPP";
    createdByUserId?: string | null;
    dryRun?: boolean;
    notifyAffectedPatients?: boolean;
  }
): Promise<BlockDoctorSlotResult>;

static createSlotBlock(
  organizationId: string,
  input: z.infer<typeof createDoctorSlotBlockSchema>,
  createdByUserId?: string
): Promise<DoctorSlotBlockEntity>;

static deleteSlotBlock(
  organizationId: string,
  blockId: string
): Promise<boolean>;

static deleteSchedule(
  organizationId: string,
  scheduleId: string
): Promise<boolean>;

static listMonthlyVisitCalendars(
  organizationId: string,
  options?: { doctorId?: string; branchId?: string; calendarMonth?: string; status?: string; visitType?: string }
): Promise<MonthlyVisitCalendarEntity[]>;

static upsertMonthlyVisitCalendar(
  organizationId: string,
  input: z.input<typeof upsertMonthlyVisitCalendarSchema>,
  actorUserId?: string | null
): Promise<MonthlyVisitCalendarResult>;

static publishMonthlyVisitCalendar(
  organizationId: string,
  calendarId: string,
  actorUserId?: string | null,
  publishedAtOverride?: Date
): Promise<MonthlyVisitCalendarResult | null>;

static cancelMonthlyVisit(
  organizationId: string,
  input: z.infer<typeof cancelMonthlyVisitSchema>,
  cancelledByUserId?: string | null
): Promise<CancelMonthlyVisitResult | null>;

static listHolidays(
  organizationId: string,
  options?: { branchId?: string; fromDate?: string; toDate?: string; holidayType?: string; includeInactive?: boolean }
): Promise<ClinicHolidayEntity[]>;

static createHoliday(
  organizationId: string,
  input: z.input<typeof createClinicHolidaySchema>,
  actorUserId?: string | null
): Promise<CreateHolidayResult>;

static deleteHoliday(
  organizationId: string,
  holidayId: string
): Promise<boolean>;
```

### 4. `AppointmentDomainService` (`services/domain/appointment-service.ts`)
```ts
static listAppointments(
  clinicId: string,
  options?: {
    limit?: number;
    doctorId?: string;
    branchId?: string;
    patientId?: string;
    status?: string;
    appointmentDate?: string;
    startDate?: string;
    endDate?: string;
    sort?: "recent" | "token";
  }
): Promise<AppointmentWithDetails[]>;

static getAppointmentById(
  clinicId: string,
  appointmentId: string
): Promise<AppointmentWithDetails | null>;

static getAvailableSlotsWithContext(options: {
  organizationId: string;
  doctorId: string;
  date: string | Date;
  branchId?: string | null;
  appointmentTypeId?: string | null;
  durationOverrideMinutes?: number | null;
  maxSlots?: number;
  filterPastSlots?: boolean;
  enforceAdvanceNotice?: boolean;
  now?: Date;
}): Promise<AvailableSlotsContextResult>;

static getAvailableSlots(options: {
  organizationId: string;
  doctorId: string;
  date: string | Date;
  branchId?: string | null;
  appointmentTypeId?: string | null;
  durationOverrideMinutes?: number | null;
  maxSlots?: number;
  filterPastSlots?: boolean;
  enforceAdvanceNotice?: boolean;
  now?: Date;
}): Promise<AvailableSlot[]>;

static getSchedulingRecommendations(options: {
  organizationId: string;
  doctorId: string;
  date: string;
  branchId?: string | null;
  appointmentTypeId?: string | null;
  durationOverrideMinutes?: number | null;
  now?: Date;
}): Promise<SchedulingRecommendations>;

// Validates tenant-scoped enquiryTicketId/waitlistEntryId if supplied; when input.enquiryTicketId is omitted, atomically creates and links a CONVERTED enquiry_tickets row in the same booking transaction (SOP Step 1).
static createAppointment(
  clinicId: string,
  input: CreateAppointmentInput,
  actor?: AppointmentActorContext
): Promise<{ appointment: AppointmentEntity; isDuplicate?: boolean }>;

static reviewAppointmentApproval(
  clinicId: string,
  appointmentId: string,
  input: { action: "APPROVE" | "REJECT"; notes?: string | null; reason?: string | null; actor: AppointmentActorContext }
): Promise<AppointmentEntity | null>;

static updateAppointment(
  clinicId: string,
  appointmentId: string,
  input: UpdateAppointmentInput,
  actor?: AppointmentActorContext
): Promise<AppointmentEntity | null>;

static cancelAppointment(
  clinicId: string,
  appointmentId: string,
  reason?: string,
  now?: Date
): Promise<AppointmentEntity | null>;
```

### 5. `PrescriptionDomainService` (`services/domain/prescription-service.ts`)
```ts
static createDraftPrescription(input: {
  organizationId: string;
  doctorId: string;
  patientId: string;
  appointmentId?: string;
  rawTranscript?: string;
  extraction: VisitExtraction;
}): Promise<PrescriptionEntity>;

static listPrescriptions(
  organizationId: string,
  options?: { patientId?: string; doctorId?: string; appointmentId?: string; status?: "DRAFT" | "APPROVED" | "CANCELLED"; limit?: number }
): Promise<PrescriptionEntity[]>;

static getPrescriptionById(
  organizationId: string,
  prescriptionId: string
): Promise<PrescriptionEntity | null>;

static updateDraftPrescription(input: {
  organizationId: string;
  prescriptionId: string;
  chiefComplaint?: string | null;
  symptoms?: string[];
  diagnosis?: string | null;
  medicines?: Array<...>;
  instructions?: string | null;
}): Promise<PrescriptionEntity>;

static approvePrescription(input: {
  organizationId: string;
  prescriptionId: string;
  approvedByUserId: string;
}): Promise<PrescriptionEntity>;
```

### 6. `BillingDomainService` (`services/domain/billing-service.ts`)
```ts
static createDraftInvoiceFromItems(input: {
  organizationId: string;
  patientId: string;
  appointmentId?: string;
  items: Array<{ spokenServiceName: string; quantity?: number; customAmountIfStated?: number }>;
  billerUserId?: string;
}): Promise<InvoiceEntity>;

static listInvoices(
  organizationId: string,
  options?: { patientId?: string; status?: "DRAFT" | "ISSUED" | "PAID" | "VOID"; limit?: number }
): Promise<InvoiceEntity[]>;

static getInvoiceById(
  organizationId: string,
  invoiceId: string
): Promise<InvoiceEntity | null>;

static updateDraftInvoice(input: {
  organizationId: string;
  invoiceId: string;
  items: Array<{ spokenServiceName: string; quantity?: number; customAmountIfStated?: number }>;
}): Promise<InvoiceEntity>;

static issueInvoice(input: {
  organizationId: string;
  invoiceId: string;
}): Promise<InvoiceEntity>;

static listPayments(
  organizationId: string,
  invoiceId?: string
): Promise<PaymentEntity[]>;

static recordPayment(input: {
  organizationId: string;
  invoiceId: string;
  amount: number;
  paymentMode: "cash" | "upi" | "card" | "netbanking" | "insurance";
  transactionReference?: string | null;
  isAdvance?: boolean;
  collectedByUserId?: string | null;
}): Promise<{ payment: PaymentEntity; invoice: InvoiceEntity }>;

static voidInvoice(input: {
  organizationId: string;
  invoiceId: string;
}): Promise<InvoiceEntity>;
```

### 7. `NotificationDomainService` (`services/domain/notification-service.ts`)
```ts
static enqueueWebhookEvent(
  tx: any,
  input: {
    organizationId: string;
    eventType: string;
    payload: Record<string, any>;
  }
): Promise<WebhookOutboxEntity>;

static dispatchPendingOutboxEvents(options?: {
  batchSize?: number;
  fetchFn?: typeof fetch;
  organizationId?: string;
}): Promise<{ claimed: number; sent: number; failed: number; skipped: number }>;

static generateOutboxSignature(payloadString: string, secret: string): string;
```

### 8. `AI Core (LlmClient)` (`modules/ai/llm-client.ts`)
```ts
export class LlmClient {
  constructor(options?: { provider?: LLMProvider });
  generateStructured<T>(req: StructuredPromptRequest, schema: z.ZodSchema<T>): Promise<T>;
  generateStructuredFromAudio<T>(req: AudioPromptRequest, schema: z.ZodSchema<T>): Promise<T>;
  generateText(req: TextPromptRequest): Promise<string>;
  streamText(req: TextPromptRequest): AsyncGenerator<string>;
}
```

### 10. `ChatOrchestrator` (`modules/ai/copilot/chat-orchestrator.ts`)
```ts
export class ChatOrchestrator {
  static streamChat(
    context: CopilotSessionContext,
    userMessage: string,
    history?: Array<{ role: "user" | "assistant"; content: string }>
  ): AsyncGenerator<CopilotStreamEvent>;
}
```

### 5. `CatalogService` (`services/domain/catalog-service.ts`)
```ts
static listMedicines(
  organizationId: string,
  query?: string,
  limit?: number
): Promise<Array<MedicineMasterEntity | FuzzyMedicineResult>>;

static createMedicine(
  organizationId: string,
  input: z.infer<typeof createMedicineSchema>
): Promise<MedicineMasterEntity>;

static updateMedicine(
  organizationId: string,
  medicineId: string,
  input: z.infer<typeof updateMedicineSchema>
): Promise<MedicineMasterEntity | null>;

static listTariffs(
  organizationId: string,
  query?: string,
  limit?: number
): Promise<Array<ServiceTariffEntity | FuzzyTariffResult>>;

static createTariff(
  organizationId: string,
  input: z.infer<typeof createTariffSchema>
): Promise<ServiceTariffEntity>;

static updateTariff(
  organizationId: string,
  tariffId: string,
  input: z.infer<typeof updateTariffSchema>
): Promise<ServiceTariffEntity | null>;
```

### 5. `FuzzySearch` (`lib/fuzzy-search.ts`)
```ts
export async function fuzzyMatchMedicines(
  organizationId: string,
  query: string,
  limit?: number
): Promise<FuzzyMedicineResult[]>;

export async function fuzzyMatchTariffs(
  organizationId: string,
  query: string,
  limit?: number
): Promise<FuzzyTariffResult[]>;
```

### 6. `Phone` & `Crypto` Utilities
```ts
// lib/phone.ts
export function normalizePhoneE164(
  input: string | null | undefined,
  defaultCountryCode?: string
): string | null;

// lib/crypto.ts (server-only)
export function encryptBroadcastApiKey(plaintext: string): string;
export function decryptBroadcastApiKey(cipherString: string): string;
```

---

## 2. HTTP Route Handlers & CRM REST API

> **Auth guard convention.** Every tenant route handler below is guarded by `requireApiAccess()` (`lib/auth-guard.ts`), which composes four checks in one call: RBAC permission (`requireClinicSession`), the per-staff `allowedPages` module whitelist, any required operational `controls`, and branch scope. Where an entry below still reads "via `requireClinicSession`", read it as "via `requireApiAccess`" — the RBAC requirement is unchanged, the page/control/branch layers are additive. See `docs/rbac_matrix.md` §4 for the page-prefix map (`STAFF_API_PAGE_KEYS`) and the full control → endpoint table.

### 1. `GET /api/crm/settings/clinic`
- **Purpose**: Retrieve clinic timezone, slot duration, working hours, and WABA status.
- **RBAC Requirement**: `{ clinic: ["read"] }`
- **Response**: `{ success: true, clinicId, role, profile: {...} }`

### 2. `PUT /api/crm/settings/clinic`
- **Purpose**: Update clinic operational configuration. Encrypts WABA API key with AES-256-GCM.
- **RBAC Requirement**: `{ clinic: ["update"] }`
- **Payload**: `{ timezone, defaultSlotMinutes, invoicePrefix, gstin?, wabaId?, broadcastWebhookUrl?, broadcastApiKey?, workingHoursJson? }`
- **Response**: `{ success: true, profile: {...} }`

### 3. `GET /api/crm/schedules`
- **Purpose**: List recurring weekly consultation schedules by clinic, doctor, or branch.
- **RBAC Requirement**: `{ schedule: ["read"] }`
- **Query Params**: `doctorId?`, `branchId?`
- **Response**: `{ success: true, count, schedules: [...] }`

### 4. `POST /api/crm/schedules`
- **Purpose**: Create a recurring weekly schedule block (optionally branch-scoped).
- **RBAC Requirement**: `{ schedule: ["manage_own"] }`. Doctors may only create schedules for their own clinician record; Receptionists get 403 Forbidden.
- **Payload**: `{ doctorId, branchId?, dayOfWeek, startTime, endTime, slotDurationMins, isActive? }`
- **Response**: `{ success: true, schedule: {...} }` with HTTP 201.

### 5. `PUT /api/crm/schedules`
- **Purpose**: Update a recurring weekly schedule block.
- **RBAC Requirement**: `{ schedule: ["manage_own"] }`. Doctors get 403 Forbidden when attempting to modify another doctor's schedule.
- **Payload**: `{ id, branchId?, dayOfWeek?, startTime?, endTime?, slotDurationMins?, isActive? }`
- **Response**: `{ success: true, schedule: {...} }`

### 6. `DELETE /api/crm/schedules`
- **Purpose**: Delete a recurring weekly schedule block.
- **RBAC Requirement**: `{ schedule: ["manage_own"] }`. Doctors get 403 Forbidden when attempting to delete another doctor's schedule.
- **Query Params**: `id=<scheduleUuid>`
- **Response**: `{ success: true, message: "Schedule removed successfully" }`

### 6a. `POST /api/crm/schedules/bulk`
- **Purpose**: Atomically replace/sync a doctor's weekly shifts or bulk-update `slotDurationMins` in a single PostgreSQL transaction, automatically propagating updates to all future `ACTIVE` entries in `monthly_visit_calendars` (preserving past & cancelled dates) with upcoming-booking conflict detection (`OFF_DAY`, `OUTSIDE_SHIFT_HOURS`, `SLOT_GRID_SHIFTED`).
- **RBAC Requirement**: `{ schedule: ["manage_own"] }`. Doctors may only manage their own schedules.
- **Payload**: Discriminated union on `action`: `"BULK_UPSERT"` (`doctorId, branchId?, daysOfWeek, startTime, endTime, slotDurationMins, replaceExisting?, confirmBookingConflicts?`), `"BULK_SYNC_GRID"` (`doctorId, branchId?, slotDurationMins, days, confirmBookingConflicts?`), or `"UPDATE_DURATION"` (`doctorId, branchId?, slotDurationMins, confirmBookingConflicts?`).
- **Response**: `{ success: true, requiresConfirmation, conflictCount, conflicts, schedules }` with `Cache-Control: no-store, max-age=0`.

### 6. `GET /api/crm/schedules/blocks`
- **Purpose**: List doctor calendar leaves and temporary slot blocks.
- **RBAC Requirement**: `{ schedule: ["read"] }`
- **Query Params**: `doctorId?`, `branchId?`, `fromDate?`, `toDate?`
- **Response**: `{ success: true, count, blocks: [...] }`

### 7. `POST /api/crm/schedules/blocks`
- **Purpose**: Register a temporary doctor slot block (leave, meeting, break; optionally branch-scoped).
- **RBAC Requirement**: `{ schedule: ["manage_own"] }`. Doctors may only block their own slots; Receptionists get 403.
- **Payload**: `{ doctorId, branchId?, startAt, endAt, reason?, createdVia? }`
- **Response**: `{ success: true, block: {...} }` with HTTP 201.

### 8. `DELETE /api/crm/schedules/blocks`
- **Purpose**: Delete a doctor slot block.
- **RBAC Requirement**: `{ schedule: ["manage_own"] }`
- **Query Params**: `id=<blockUuid>`
- **Response**: `{ success: true, message: "Slot block removed successfully" }`

### 8b. `GET / POST /api/crm/schedules/breaks`
- **Purpose**: Breaks and leave as shown on the appointment calendar and planned from its **Break & Block** pop-up (`DoctorBreakService`). Rows are stored in `doctor_slot_blocks`, so staff, WhatsApp and voice booking all refuse the time.
- `GET ?from&to&branchId?` (`{ schedule: ["read"] }`): breaks that touch these clinic days, with clinic-local `startsAt` / `endsAt`.
- `POST` (`{ schedule: ["manage_own"] }`): `{ doctorIds, branchId, startDate, endDate, startTime, endTime, reason, dryRun, notifyPatients }`. Null times mean whole days. `dryRun: true` only returns the appointments already booked in that time. Saving twice creates nothing new. Doctors may only block their own time.

### 9. `GET /api/crm/catalog/medicines`
- **Purpose**: Search drug formulary. If `q` is provided, executes pg_trgm fuzzy matching returning similarity `score` and `needsReview`.
- **RBAC Requirement**: `{ knowledge: ["read"] }`
- **Query Params**: `q?`, `limit?`
- **Response**: `{ success: true, count, medicines: [...] }`

### 10. `POST /api/crm/catalog/medicines`
- **Purpose**: Add an approved drug to clinic formulary master.
- **RBAC Requirement**: `{ knowledge: ["manage"] }`. Only Owner & Admin permitted; Receptionist & Doctor get 403.
- **Payload**: `{ brandName, genericName, strength?, form, defaultDosage?, defaultFrequency?, defaultDurationDays?, isActive? }`
- **Response**: `{ success: true, medicine: {...} }` with HTTP 201.

### 11. `PATCH /api/crm/catalog/medicines`
- **Purpose**: Update an approved drug entry.
- **RBAC Requirement**: `{ knowledge: ["manage"] }`
- **Payload**: `{ id, brandName?, genericName?, strength?, form?, defaultDosage?, defaultFrequency?, defaultDurationDays?, isActive? }`
- **Response**: `{ success: true, medicine: {...} }`

### 12. `GET /api/crm/catalog/tariffs`
- **Purpose**: List or fuzzy match clinical service tariffs and procedure charge master.
- **RBAC Requirement**: `{ billing: ["read"] }`
- **Query Params**: `q?`, `limit?`
- **Response**: `{ success: true, count, tariffs: [...] }`

### 13. `POST /api/crm/catalog/tariffs`
- **Purpose**: Create a new clinical service tariff or procedure.
- **RBAC Requirement**: `{ billing: ["void"] }`. Owner & Admin permitted; Receptionist & Doctor get 403 Forbidden.
- **Payload**: `{ name, category, price, taxRate?, hsnSacCode?, isActive? }`
- **Response**: `{ success: true, tariff: {...} }` with HTTP 201.

### 14. `PATCH /api/crm/catalog/tariffs`
- **Purpose**: Update tariff pricing or tax rate.
- **RBAC Requirement**: `{ billing: ["void"] }`
- **Payload**: `{ id, name?, category?, price?, taxRate?, hsnSacCode?, isActive? }`
- **Response**: `{ success: true, tariff: {...} }`

### 15. `GET /api/crm/appointments/slots`
- **Purpose**: Query verified open time slots for a doctor on a specific date, enforcing clinic holidays (`clinic_holidays`), branch Sunday/operating hours, branch advance booking window (`advanceBookingWindowDays`, e.g., 21d outstation), published monthly visit calendars (`monthly_visit_calendars`), appointment type eligibility and contiguous `durationMinutes + bufferAfterMinutes` occupancy, min advance notice hours (`48h`), slot blocks, and active bookings. Optionally returns `recommendations` (`nextBranchSlots` + `alternateBranches`).
- **RBAC Requirement**: `{ appointment: ["read"] }`
- **Query Params**: `doctorId` (UUID), `branchId?` (UUID), `appointmentTypeId?` (UUID), `durationOverrideMinutes?` (5–240), `includeAlternatives?` (`"true"`), `date` (`YYYY-MM-DD`, default clinic-local today via `clinic_profiles.timezone`)
- **Response**: HTTP 200 `{ success: true, doctorId, branchId, appointmentTypeId, date, slots: [...], unavailableCode, unavailableReason, effectiveDurationMinutes, bufferMinutes, minAdvanceNoticeHours, advanceBookingWindowDays, recommendations }`

### 15b. `GET /api/crm/appointments/booking-context`
- **Purpose**: Single-request modal bootstrap returning branches, appointment types (enriched with `defaultFee` from linked `service_tariffs`), doctors, initial verified slots, and permission flags. Evaluates every eligible doctor's live slots in memory (including cross-branch `doctor_slot_blocks`) before selecting the requested/preferred practitioner, falling back to the first eligible doctor with open slots.
- **RBAC Requirement**: `{ appointment: ["read"] }`
- **Query Params**: `date?` (`YYYY-MM-DD`, default clinic-local today), `branchId?` (UUID), `appointmentTypeId?` (UUID), `doctorId?` (UUID), `isQuickWalkIn?` (`"true"`), `metaOnly?` (`"1"`/`"true"`)
- **`metaOnly` fast path**: When set, returns only the cached branch/type/practitioner metadata and resolved `selectedBranchId`/`selectedTypeId`/`selectedDoctorId`/`canOverrideDuration`, skipping the per-date occupancy queries, the in-memory per-doctor slot loop, and recommendations (`slots: []`, `recommendations: null`, `prefetchedSlotsByDoctor: {}`). The appointments page uses it to warm the client metadata cache on idle so the booking modal's upper section (branch → visit mode → medical type → practitioner) paints instantly on first open.
- **Response**: HTTP 200 `{ success: true, date, branches, allAppointmentTypes, allDoctors, selectedBranchId, selectedTypeId, selectedDoctorId, canOverrideDuration, slots, unavailableCode, unavailableReason, effectiveDurationMinutes, bufferMinutes, minAdvanceNoticeHours, advanceBookingWindowDays, recommendations, prefetchedSlotsByDoctor }`
- **`canOverrideDuration`**: `true` only when the session role authorizes `{ appointment: ["override_duration"] }` (Branch Incharge, Admin, Owner); gates multi-slot range selection and manual duration override in the booking modal.

### 16. `GET / POST /api/crm/appointments`
- **Purpose**:
  - `GET`: List appointments scoped to the active clinic organization (optionally filtered by `branchId`, `doctorId`, `patientId`, `status`, `date`, `startDate`, `endDate`, `seriesId`, `sort=recent|token`, `limit` up to 500).
  - `POST`: Atomically schedule or walk-in book an appointment using single-batch metadata loading + in-memory schedule rule evaluation, date-scoped token advisory locking (`pg_advisory_xact_lock` on `clinicId:token:appointmentDate`) followed by per-doctor advisory locking, sequential daily token assignment (server-generated only; enforced by `appointments_org_date_token_uidx`), contiguous buffer overlap detection, initial `"scheduled"` (or `"pending_approval"` when `requiresDoctorApproval` is true) lifecycle status until explicitly checked in as `"arrived"`, `Branch Incharge` duration override auditing (`audit_logs`), and transactional outbox event creation. Multi-session `sessions[]` payloads run inside a single transaction with sorted date locks so a mid-series conflict rolls back the entire series. Only the first session creates the CRM enquiry ticket and enqueues `appointment.confirmed` / `appointment.doctor_notified`; sessions 2..N link to the same ticket silently. Per-session `doctorId`, `appointmentTypeId`, `durationMinutes`, `durationOverrideReason`, `department`, and `sessionNotes` overrides are pre-validated against each session's own practitioner/type schedule.
- **RBAC Requirement**: `{ appointment: ["read"] }` (`GET`), `{ appointment: ["create"] }` (`POST`), `{ appointment: ["override_duration"] }` (when overriding appointment type duration)
- **Query Params (`GET`)**: `doctorId?`, `branchId?`, `patientId?`, `status?`, `date?`, `startDate?`, `endDate?`, `seriesId?`, `sort?`, `limit?`
- **Payload (`POST`)**: `{ patientId, doctorId, branchId?, appointmentTypeId?, durationMinutes?, durationOverrideReason?, hasReferral?, approveImmediately?, isWalkIn?, department, appointmentDate?, timeSlot?, slotStart?, slotEnd?, source?, bookingChannel?, idempotencyKey?, priority?, chiefComplaints?, sessionNotes?, consultationFee?, sessions? }`. `appointmentDate` and `timeSlot` are required unless `sessions` (2–30) is supplied; each `sessions[]` item is `{ appointmentDate, timeSlot, slotStart?, slotEnd?, doctorId?, appointmentTypeId?, durationMinutes?, durationOverrideReason?, department?, sessionNotes? }`; `tokenNumber` is never accepted from clients. Clients should send a stable `idempotencyKey` per booking attempt so double-submits replay instead of duplicating the series.
- **Response (`POST`)**: HTTP 201 `{ success: true, appointment: {...}, duplicate: false }` (single) or `{ success: true, appointment, appointments, seriesId, count, duplicate: false }` (series); HTTP 200 on idempotent replay (`duplicate: true`); HTTP 409/400/403 with `code`, `suggestedSlots`, and `alternateBranches` on conflict or scheduling rule rejection (`TOKEN_CONFLICT` when the daily token uniqueness index is violated).

### 16b. `PATCH /api/crm/appointments/:id` & `POST /api/crm/appointments/:id/approve`
- **Purpose**:
  - `PATCH /api/crm/appointments/:id`: Update appointment status, duration override, or reschedule with concurrency & approval-state checking. Rescheduling to a different calendar date reassigns a fresh daily token for the target date inside the transaction (under the date-scoped token lock); completed appointments cannot be cancelled (`APPOINTMENT_ALREADY_COMPLETED`).
  - `POST /api/crm/appointments/:id/approve`: Explicit Doctor/Owner review (`APPROVE` or `REJECT`) for `pending_approval` appointments (e.g., Custom Made Ocular Prosthesis), transitioning status to `scheduled` or `cancelled`, writing `audit_logs`, and queuing `appointment.confirmed` or `appointment.approval_rejected`.
- **RBAC Requirement**: `{ appointment: ["update"] }` (`PATCH`), `{ appointment: ["approve"] }` (`POST /approve`; `doctor` role is strictly restricted to their own assigned practitioner appointments)
- **Payload (`PATCH`)**: `{ appointmentDate?, timeSlot?, slotStart?, slotEnd?, durationMinutes?, durationOverrideReason?, cancellationReason?, status?, priority?, chiefComplaints?, consultationFee?, isPaid?, sessionNotes? }`
- **Payload (`/approve`)**: `{ action: "APPROVE" | "REJECT", notes?, reason? }`

### 16c. `GET / POST / PUT / PATCH / DELETE /api/crm/schedules/visit-calendars`
- **Purpose**: Manage monthly practitioner visit calendars (`SCHEDULED_VISIT` and 2x/month `OUTSTATION`), 1st-of-month publish timestamp tracking, and visit cancellation workflow that cancels affected bookings and queues 30-min SLA `appointment.reschedule_needed` outbox alerts with alternate options.
- **RBAC Requirement**: `GET` `{ schedule: ["read"] }`; `POST`/`PUT`/`PATCH`/`DELETE` `{ schedule: ["manage_own"] }` (`doctor` restricted to own practitioner ID).

### 16d. `GET / POST / DELETE /api/crm/schedules/holidays`
- **Purpose**: Manage national public holidays (`branchId: null`), planned branch closures (`>= 7` days advance validation), and same-day/short-notice `EMERGENCY_CLOSURE` alerts (queuing 30-min SLA outbox notifications for booked patients, with `dryRun` conflict check).
- **RBAC Requirement**: `GET` `{ schedule: ["read"] }`; `POST`/`DELETE` `{ schedule: ["manage_all"] }` (`owner`, `admin`, `branch_incharge`).

### 17. `POST /api/crm/prescriptions`
- **Purpose**: Create a human-in-the-loop DRAFT prescription with fuzzy drug grounding from doctor dictation extraction.
- **RBAC Requirement**: `requireOpdAccess("draft")`: `{ prescription: ["draft"] }`, or the `opd` page in that person's Staff Access (limited to their branches).
- **Payload**: `{ doctorId, patientId, appointmentId?, rawTranscript?, extraction: VisitExtraction }`
- **Response**: HTTP 201 `{ success: true, prescription: {...} }` with status `"DRAFT"`.
- **Medicine names**: This route is called by forms, so a name is saved exactly as written and is linked to `medicine_master` only when it is the same name. Dictation in the Copilot workspace also accepts a close match (score 0.45 or more). A weaker match never replaces the name and is marked `needsReview`.

### 18. `GET /api/crm/prescriptions`
- **Purpose**: List prescriptions scoped to active clinic organization.
- **RBAC Requirement**: `requireOpdAccess("read")`: `{ prescription: ["read"] }`, or the `opd` page in that person's Staff Access (limited to their branches). `GET`/`PATCH /api/crm/prescriptions/:id` follow the same rule (`PATCH` uses `"draft"`).
- **Query Params**: `patientId?`, `doctorId?`, `appointmentId?`, `status?`, `limit?`
- **Response**: `{ success: true, count, prescriptions: [...] }`

### 19. `POST /api/crm/prescriptions/:id/approve`
- **Purpose**: Atomically approve a DRAFT prescription, record clinician sign-off, lock against subsequent edits, and enqueue `prescription.approved` outbox event.
- **RBAC Requirement**: `{ prescription: ["approve"] }`. Doctors, Admins, and Owners only; Receptionists get 403 Forbidden.
- **Response**: `{ success: true, prescription: {...} }` or HTTP 409 if already approved.

### 20. `POST /api/crm/invoices`
- **Purpose**: Create a DRAFT invoice with deterministic pricing grounded against official clinic `service_tariffs`.
- **RBAC Requirement**: `{ billing: ["draft"] }`. A request that issues the bill or records a payment also needs `{ billing: ["issue"] }` and `canIssueInvoices` (403 otherwise).
- **Payload**: `{ patientId, appointmentId?, items: [{ spokenServiceName, quantity?, customAmountIfStated? }] }`. The New Bill form sends priced items instead (see section 52).
- **Checks**: the patient and the appointment must belong to the clinic (404 otherwise).
- **Response**: HTTP 201 `{ success: true, invoice: {...} }` with status `"DRAFT"`.

### 21. `GET /api/crm/invoices`
- **Purpose**: List invoices scoped to active clinic organization.
- **RBAC Requirement**: `{ billing: ["read"] }`
- **Query Params**: `patientId?`, `status?`, `limit?`
- **Response**: `{ success: true, count, invoices: [...] }`

### 22. `POST /api/crm/invoices/:id/issue`
- **Purpose**: Finalize a DRAFT invoice to `"ISSUED"`, generate sequential invoice number, and enqueue `invoice.issued` outbox event (including `recipientPhone`, `patientName`, branch metadata, and `receiptUrl`).
- **RBAC Requirement**: `{ billing: ["issue"] }`
- **Response**: `{ success: true, invoice: {...} }` or HTTP 409 if not in DRAFT status.

### 22b. `GET / POST /api/crm/invoices/:id/payments`
- **Purpose**: List invoice payments (`GET`) or atomically record a cash/UPI/card/netbanking/insurance payment against an issued invoice (`POST`), updating `amountPaid`, `balanceDue`, `paymentStatus`, generating `RCT-*` receipt numbers, and enqueuing `payment.received` into `webhook_outbox`.
- **RBAC Requirement**: `GET` `{ billing: ["read"] }`; `POST` `{ billing: ["issue"] }`
- **Payload (`POST`)**: `{ amount, paymentMode, transactionReference?, isAdvance? }`
- **Response (`POST`)**: HTTP 201 `{ success: true, payment: {...}, invoice: {...} }`

### 23. `POST /api/internal/outbox/dispatch`
- **Purpose**: Trigger transactional outbox processor (`maxDuration = 60`, safe batch clamp `1..40`) to claim pending outbound events (`status IN ('PENDING', 'FAILED')`) and deliver signed JSON envelopes (`{ eventType, payload }`) via HMAC-SHA256 (`X-CRM-Signature`, `X-CRM-Event`, `X-CRM-Delivery-Id` = `webhook_outbox.id`) to Hermes (`clinic_profiles.broadcast_webhook_url`). Marks `SENT` + stores `externalMessageId` on `200`, marks `FAILED_PERMANENT` on `200 skipped: "no_phone"` or `401` signature mismatch, and retries `502`/`5xx`/timeout with exponential backoff preserving identical `X-CRM-Delivery-Id`.
- **Authorization**: Protected by Bearer token matching `INTERNAL_CRON_SECRET` or an authenticated `owner`/`admin` session.
- **Query Params / Body**: `?batchSize=` or JSON `{ batchSize }` (default 40, capped at 40)
- **Response**: `{ success: true, batchSize, result: { claimed, sent, failed, skipped, permanentFailed } }`

### 23b. `GET / POST /api/crm/whatsapp/outbox`
- **Purpose**: Powers the `/whatsapp` Hermes WhatsApp Gateway dashboard (`app/(dashboard)/whatsapp/page.tsx`) and patient document WhatsApp sharing (`SendPatientWhatsAppModal`). `GET` returns sanitized Hermes gateway configuration (`broadcastWebhookUrl`, `hasBroadcastApiKey`, `wabaId`, `isConfigured`), active branch WABA sender numbers, outbox status counts, and the latest `webhook_outbox` rows. `POST` supports:
  - `send_patient_document`: Loads the real tenant-scoped `patient` and selected (or latest) `prescription`, `invoice`, `medical_record` (`opd_consultations`), or `appointment` from PostgreSQL (returning `404` if not yet created — zero fabricated data), maps to the clinic's saved **Notification Settings** template (`prescription.approved`, `payment.received` / `invoice.issued`, `appointment.post_visit_thank_you`, `appointment.confirmed`), and dispatches immediately via `webhook_outbox` → Hermes with `forceSend: true`.
  - `send_test`: Enqueues + dispatches a signed test webhook event via `NotificationDomainService`.
  - `send_appointment_update`: Dispatches an appointment confirmation/reschedule update for a real `appointmentId`.
  - `dispatch_pending` & `retry`: Sweeps pending clinic outbox items or retries a single `outboxId`.
- **RBAC Requirement**: `GET` `{ clinic: ["read"] }`; `POST` `{ appointment: ["create"] }`.
- **Payload (`POST`)**: `{ action: "send_patient_document", patientId, recipientPhone, documentType: "prescription"|"invoice"|"medical_record"|"appointment", documentId?, branchId? }` | `{ action: "send_test", recipientPhone, patientName, templateName, branchId?, doctorName? }` | `{ action: "send_appointment_update", appointmentId }` | `{ action: "dispatch_pending" }` | `{ action: "retry", outboxId }`

### 24. `GET /api/crm/copilot/context`
- **Purpose**: Fetch complete clinical context for the Doctor AI Copilot workspace (today's OPD queue, clinic doctors, linked logged-in doctor profile, currently selected patient profile with allergies, and role capabilities).
- **RBAC Requirement**: `{ prescription: ["draft"] }`. Allows doctor, admin, owner.
- **Query Params**: `patientId?` (optional active patient selection), `doctorId?` (optional doctor filter)
- **Response**: `{ success: true, todayQueue: [...], doctors: [...], linkedDoctorId, selectedPatient: {...}, capabilities: {...} }`

### 28. `POST /api/crm/copilot/chat`
- **Purpose**: Context-aware clinical assistant streaming NDJSON events (`status`, `token`, `page_action`, `action_card`, `done`). Validates inputs against prompt injection heuristically, bounds agent loops to max 5 iterations, opens built-in forms for bookings, blocked time, patients and enquiries, and shows action cards for status changes and staff notifications.
- **RBAC Requirement**: `{ prescription: ["draft"] }`
- **Payload**: `{ message: string, patientId?: string, doctorId?: string, history?: Array<{ role, content }> }`
- **Response**: Streaming HTTP response (`Content-Type: application/x-ndjson`)

### 29. `POST /api/crm/copilot/actions/confirm`
- **Purpose**: Runs an action that a person confirmed on EVA's card. Only actions without a built-in form use it. Everything else opens its form (`OPEN_FORM`).
- **Access**: that person's own Staff Access, through `canUseEvaTool` (`prepare_appointment_status_update` and `prepare_staff_notification` follow the same rules).
- **Payload**:
  - `{ action: "CONFIRM_APPOINTMENT_STATUS", appointmentId, nextStatus: "arrived" | "in_consultation" | "completed" | "cancelled", reason? }`. Runs through `AppointmentDomainService.updateAppointment`, so scheduling rules, patient messages and the waitlist behave as on the Appointments page.
  - `{ action: "CONFIRM_NOTIFY_STAFF", recipientUserIds, message, ... }`, see section 60.
- **Response**: `{ success: true, message: "...", data: {...} }`

### 30. `GET /api/crm/print-settings`
- **Purpose**: Fetch print template configuration for the active clinic organization. Returns all 9 template configurations, or a single template if `?templateType=...` is specified. Falls back to clinic defaults if uncustomized.
- **RBAC Requirement**: Authenticated clinic session via `requireClinicSession`.
- **Query Params**: `templateType?` (`opd_treatment`, `opd_case_paper`, `opd_consent_form`, `ipd_document`, `ipd_treatment`, `ipd_initial_assessment`, `lab_order`, `opd_billing`, `thermal_print`)
- **Response**: `{ success: true, clinicId, role, data: {...} }`

### 31. `PUT /api/crm/print-settings`
- **Purpose**: Upsert customized print settings (margins, column type, typography, header/footer branding, logo, barcode, signatures, print order, visible fields) for a specified template type.
- **RBAC Requirement**: Authenticated clinic session with staff access.
- **Payload**: `savePrintSettingsSchema` (`templateType`, `title?`, `pageSize?`, `marginTop?`, `marginBottom?`, `marginLeft?`, `marginRight?`, `columnType?`, `columnWidth?`, `fontSize?`, `lineSpacing?`, `fontFamily?`, `displayHeader?`, `displayFooter?`, `includeLogo?`, `displayDoctorDetails?`, `displaySignature?`, `patientKinSignature?`, `displayBarcode?`, `displayDateTime?`, `displayVitals?`, `displayPatientDetailsInColumns?`, `footerText?`, `printOrder?`, `visibleFields?`, `customConfig?`).
- **Response**: `{ success: true, clinicId, role, data: {...} }`

### 32. `DELETE /api/crm/print-settings`
- **Purpose**: Reset a customized print template to factory defaults.
- **RBAC Requirement**: Authenticated clinic session.
- **Query Params**: `templateType` (required)
- **Response**: `{ success: true, clinicId, role, data: {...} }` (returns default configuration)

### 33. `GET /api/crm/branches`
- **Purpose**: List clinic branches (Primary & Outstation) scoped to the active organization, including WABA numbers, operating hours, advance booking window, and monthly visit caps.
- **RBAC Requirement**: `{ branch: ["read"] }`
- **Query Params**: `activeOnly?` (`"true"`), `branchType?` (`"PRIMARY"` | `"OUTSTATION"`)
- **Response**: `{ success: true, clinicId, role, count, branches: [...] }`

### 34. `POST / PUT / PATCH / DELETE /api/crm/branches`
- **Purpose**:
  - `POST`: Create a new branch with normalized E.164 clinic/WABA phone numbers (Indian mobile & STD landline supported via `normalizeClinicPhoneE164`) and uppercase `branchCode` uniqueness per organization.
  - `PUT` / `PATCH`: Update branch metadata, WABA routing phone/ID, operating hours, advance booking window, monthly visit limits, or primary designation.
  - `DELETE`: Soft-deactivate a branch (`isActive = false`).
- **RBAC Requirement**: `{ branch: ["manage"] }` (`owner`, `admin`, `branch_incharge`)
- **Query Params (`DELETE`)**: `id=<branchUuid>`
- **Payloads**: `createBranchSchema` (`POST`); `updateBranchSchema & { id }` (`PUT`/`PATCH`)
- **Response**: `{ success: true, branch: {...} }` (`201` on `POST`, `409` on duplicate `branchCode`, `404` if missing)

### 35. `GET /api/crm/appointment-types`
- **Purpose**: List configured appointment types scoped to the clinic, optionally filtered by active status, allowed branch, or eligible practitioner (applying capability/exclusion rules).
- **RBAC Requirement**: `{ appointmentType: ["read"] }`
- **Query Params**: `activeOnly?` (`"true"`), `branchId?` (UUID), `doctorId?` (UUID)
- **Response**: `{ success: true, clinicId, role, count, appointmentTypes: [...] }`

### 36. `POST / PUT / PATCH / DELETE /api/crm/appointment-types`
- **Purpose**: Create, update, or soft-deactivate an appointment type with slot duration bounds, post-slot buffer minutes, branch restrictions, practitioner eligibility rules, pre-registration mode (`"NONE"` | `"REQUIRED"` | `"AUTO"`), referral requirement, and doctor approval requirement.
- **RBAC Requirement**: `{ appointmentType: ["manage"] }` (`owner`, `admin`, `branch_incharge`)
- **Query Params (`DELETE`)**: `id=<appointmentTypeUuid>`
- **Payloads**: `createAppointmentTypeSchema` (`POST`); `updateAppointmentTypeBaseSchema & { id }` (`PUT`/`PATCH`)
- **Response**: `{ success: true, appointmentType: {...} }` (`201` on `POST`, `409` on duplicate code, `400` on invalid branch/practitioner refs, practitionerRule constraints, or `durationMaxMinutes < durationMinutes`)

### 37. `GET /api/crm/doctors`
- **Purpose**: List clinic practitioners, optionally including per-branch assignment rows and filtered by assigned branch.
- **RBAC Requirement**: `{ clinic: ["read"] }`
- **Query Params**: `includeAssignments?` (`"true"`), `includeInactive?` (`"true"`), `branchId?` (UUID)
- **Response**: `{ success: true, clinicId, role, count, doctors: [...] }`

### 38. `POST / PATCH /api/crm/doctors`
- **Purpose**:
  - `POST`: Create a practitioner profile with specialty, role title, primary branch, advance notice hours, covered/blocked appointment type codes, and visiting consultant flag.
  - `PATCH`: Update practitioner capabilities, exclusions, notice lead time, or primary branch.
- **RBAC Requirement**:
  - `POST`: `{ branch: ["manage"] }` (`owner`, `admin`, `branch_incharge`)
  - `PATCH`: `{ schedule: ["manage_own"] }` (`doctor` role may only patch their own linked practitioner record; `403 Forbidden` otherwise)
- **Payloads**: `createDoctorSchema` (`POST`), `updateDoctorSchema & { id }` (`PATCH`)
- **Response**: HTTP `201` `{ success: true, doctor: {...} }` (`POST`), HTTP `200` `{ success: true, doctor: {...} }` (`PATCH`)

### 38b. `PATCH / POST /api/crm/doctors/:id/agent`
- **Purpose**:
  - `PATCH`: Update a practitioner's WhatsApp Assistant settings (`whatsappPhone` normalized to digits-only, `agentEnabled` kill switch).
  - `POST`: Generate or rotate a 32-byte hex `agentToken` (`crypto.randomBytes(32).toString("hex")`), immediately invalidating any previous token, and returning `agentToken` once for clipboard copy. Never returned by list/read endpoints.
- **RBAC Requirement**: `{ branch: ["manage"] }` (`owner`, `admin`, `branch_incharge`)
- **Payloads**: `{ whatsappPhone?, agentEnabled? }` (`PATCH`); empty (`POST`)
- **Response**: `{ success: true, doctor }` (`PATCH`), `{ success: true, doctor, agentToken }` (`POST`)

### 39. `GET / POST / PUT / DELETE /api/crm/doctors/assignments`
- **Purpose**:
  - `GET`: List practitioner×branch assignment matrix rows (`"PRIMARY"` | `"ON_DEMAND"` | `"SCHEDULED_VISITS"` | `"ROSTERED_SUPPORT"` | `"OUTSTATION"` | `"UNAVAILABLE"`), filtered by `doctorId?` and/or `branchId?`.
  - `POST` / `PUT`: Upsert a `(doctorId, branchId)` assignment mode, allowed appointment type codes, per-branch advance notice hours (`minNoticeHours`), active flag, and notes.
  - `DELETE`: Remove a `(doctorId, branchId)` assignment row.
- **RBAC Requirement**:
  - `GET`: `{ clinic: ["read"] }`
  - `POST` / `PUT` / `DELETE`: `{ schedule: ["manage_all"] }` (`owner`, `admin`, `branch_incharge`)
- **Query Params (`GET`/`DELETE`)**: `doctorId?`, `branchId?` (both required as UUIDs for `DELETE`)
- **Payload (`POST`/`PUT`)**: `{ doctorId, branchId, assignmentMode, allowedAppointmentTypeCodes?, minNoticeHours?, isActive?, notes? }`
- **Response**: `{ success: true, assignments }` (`GET`), `{ success: true, assignment }` (`POST`/`PUT`), `{ success: true, message: "Branch assignment removed" }` (`DELETE`)

### 40. `POST /api/crm/patients/lookup` & `POST /api/crm/patients/merge`
- **Purpose**:
  - `POST /lookup`: Normalized E.164 mobile check returning `{ isReturning, patient, ageGroup, previousVisitSummary, potentialDuplicates, duplicateAlert }`.
  - `POST /merge`: Transactionally merges a duplicate patient record (`duplicatePatientId`) into `primaryPatientId`, reassigning all clinical/billing/waitlist/enquiry records and writing an immutable `PATIENT_MERGED` audit log.
- **RBAC Requirement**: `/lookup` `{ patient: ["read"] }`; `/merge` `{ patient: ["merge"] }` (`owner`, `admin`, `branch_incharge`).

### 41. `GET / POST /api/crm/enquiries`, `PATCH /api/crm/enquiries/:id` & `POST /api/crm/enquiries/suggest-type`
- **Purpose**:
  - `GET / POST /api/crm/enquiries`: Step 1 omnichannel enquiry ticket creation (`WHATSAPP`, `PHONE_IVR`, `WEBSITE`, `WALK_IN`, `GOOGLE`, `JUSTDIAL`, `SOCIAL_MEDIA`) with automatic after-hours (next working day 10:30 AM) and missed-call (30-min) callback SLAs and outbox auto-replies.
  - `PATCH /api/crm/enquiries/:id`: Update enquiry status or mark callback completed.
  - `POST /api/crm/enquiries/suggest-type`: Suggest ranked SOP appointment types from chief complaint keywords.
- **RBAC Requirement**: `{ enquiry: ["read" | "create" | "manage"] }`.

### 42. `GET / POST /api/crm/waitlist`, `DELETE /api/crm/waitlist/:id`, `POST /api/crm/waitlist/:id/confirm` & `POST /api/crm/waitlist/cascade`
- **Purpose**:
  - `GET / POST /api/crm/waitlist`: List or register a patient on a branch waitlist (`preferredDateStart`–`preferredDateEnd`, `preferredTimeWindow`, `priority`).
  - `POST /api/crm/waitlist/:id/confirm`: Confirm a 2-hour `OFFERED` slot (`replyCode: "YES"`), atomically booking the appointment and marking the entry `CONFIRMED`.
  - `POST /api/crm/waitlist/cascade`: Expire elapsed 2-hour offers and cascade the freed slot to the next eligible waiting patient.
- **RBAC Requirement**: `{ waitlist: ["read" | "create" | "manage"] }`.

### 43. `POST /api/crm/appointments/:id/approve-reschedule`, `GET / POST /api/crm/appointments/:id/pre-visit-form`, `POST /api/crm/appointments/:id/complete` & `POST /api/internal/lifecycle/sweep`
- **Purpose**:
  - `POST /approve-reschedule`: Practitioner/Owner `APPROVE` or `REJECT` for Therapy/Rehabilitation continuity reschedule requests (`appointment: ["approve"]`).
  - `GET / POST /pre-visit-form`: Retrieve or submit Step 9 digital pre-visit patient history form.
  - `POST /complete`: Step 13 & 14 consultation closure enforcing mandatory notes/diagnosis/treatment plan, queuing `appointment.post_visit_thank_you`, scheduling 24-hour feedback survey, and optionally pre-scheduling follow-up.
  - `POST /api/internal/lifecycle/sweep`: Cron- or Admin-triggered automated 14-step sweep (`maxDuration = 60`) for 24h pre-visit form, 48h WhatsApp+SMS reminder, 2h WhatsApp-only reminder, 15m No-Show auto-flag + waitlist cascade, 24h feedback survey, and 2h waitlist offer expiry cascade.

### 44. Doctor-Facing WhatsApp Agent API (`/api/agent/*`)
All endpoints authenticate via `Authorization: Bearer <agent_token>` (`requireDoctorAgent`), never accept a caller-supplied `doctorId` (`403 out_of_scope` on mismatch), enforce `agent_enabled = true` (`401 invalid_token` otherwise), enforce **60 req/min/doctor** rate limiting (`429 rate_limited`), record `agent_audit_log` rows, and always return JSON (`401`, `403`, `404`, `409`, `422`, `429`, `500`).
- `GET /api/agent/me` → `{ doctorId, fullName, specialty, branchName, branchCode, clinicName, timezone }`
- `GET /api/agent/appointments?from=YYYY-MM-DD&to=YYYY-MM-DD&status=` → `{ count, appointments: [...] }` sorted ascending with masked phone (`+919****3210`).
- `GET /api/agent/slots?date=YYYY-MM-DD` → `{ date, slots: [{ time, available, reason?: "booked" | "blocked" | "closed" | "past" }] }`
- `POST /api/agent/appointments` (`{ patientName, patientPhone, date, time, notes? }`) → resolves/creates `source = 'whatsapp_agent'` patient, enforces doctor schedule + concurrency lock, emits `appointment.confirmed`, returns `201 { ok: true, appointmentId, date, time, tokenNumber }` (`409 slot_taken`, `422 invalid_slot`).
- `POST /api/agent/blocks` (`{ date, startTime, endTime, reason? }`) → rejects overlapping appointments (`409 slot_taken` with `conflicts`), inserts `WHATSAPP` slot block, returns `201 { ok: true, blockId, date, startTime, endTime }`.
- `DELETE /api/agent/appointments/:id` (`{ reason? }`) → `403 out_of_scope` if owned by another doctor, `404 not_found` if nonexistent, cancels and emits `appointment.cancelled` (`200 { ok: true, cancelled }`).
- `GET /api/agent/patients?q=` → clinic-scoped lookup capped at 10 results (`{ count, patients: [{ id, fullName, phone, lastVisit }] }`, zero clinical notes/diagnoses).

### 45. `GET /api/internal/doctor-agent-tokens`
- **Purpose**: Exposes all active, `agent_enabled = true` doctors that have both `agent_token` and `whatsapp_phone` configured, sorted by `full_name`, so Hermes can self-provision its phone → bearer token registry without manual token copying.
- **Authorization**: `Authorization: Bearer <INTERNAL_CRON_SECRET>` (`401 { ok: false, error: "invalid_token" }` when missing or invalid).
- **Security & Auditing**: Sets `Cache-Control: no-store`, enforces a **10 req/min/source** sliding-window rate limit (`429 rate_limited`) backed by `agent_audit_log`, logs only `doctorId` + `"token issued"` (never the token), and writes one `agent_audit_log` row per allowed call (`action: "agent_token_sync"`, `doctor_id: null`, `payload_json: { count }`, `ip_address` from `x-forwarded-for`).
- **Response (`200`)**: `{ generatedAt, doctors: [{ doctorId, fullName, whatsappPhone, agentToken, agentEnabled, branchCode, timezone }] }` (returns `doctors: []` when none are enabled).

### 45b. `GET / POST / DELETE /api/crm/opd/allergies`
- **Purpose**: Read, add and remove a patient's recorded allergies from the OPD allergy pop-up. Stored in `patients.allergies`, so the patient page, printouts, reports and the prescription safety check use the same list.
- **RBAC Requirement**: `requireOpdAccess` (`read` / `draft`) plus the caller's branch scope (`403` for a patient of another branch).
- **Payload**: `GET ?patientId=`; `POST { patientId, allergen, allergyType: drug|food|environmental|contact, severity: mild|moderate|severe, reaction? }`; `DELETE { patientId, allergy }` with the entry exactly as stored.
- **Response**: `{ success: true, allergies: string[] }`. Every change is written to `audit_logs` as `PATIENT_ALLERGIES_CHANGED`.

### 46. `GET / POST /api/crm/opd/consultations` & `POST /api/crm/opd/consultations/:id/finalize`
- **Purpose**:
  - `GET /api/crm/opd/consultations?appointmentId=<uuid>` or `?patientId=<uuid>`: Loads all saved OPD consultation workup sheets (`consultations` + latest `consultation`) for an appointment along with the inferred workup reason from its `AppointmentType`, or lists patient workup history.
  - `POST /api/crm/opd/consultations`: Validates `workupData` against the discriminated Zod schema for `workupReason` (`ORTHOPTICS_BV`, `MYOPIA_CASE_SHEET`, `RGP_LENS`, `SCLERAL_LENS`, `SOFT_CONTACT_LENS`, `GENERAL_OPD`) and upserts independently per `(organizationId, appointmentId, workupReason)` into `opd_consultations` via `OpdDomainService` so multiple sheets on one visit never overwrite each other.
  - **Two computers**: `POST` accepts `expectedUpdatedAt` (null for a new form) and `autosave`. When the stored form is newer it answers `409 { code: "CONFLICT", consultation }`, and the page joins both versions field by field and sends again (`lib/drafts/`). `GET ?appointmentId&changedSince=<ISO>` returns only the forms saved after that moment.
  - `DELETE /api/crm/opd/consultations/:id`: Removes a draft form opened by mistake. Its values stay in `audit_logs` (`OPD_DRAFT_REMOVED`). A finalized form answers `409`.
  - `POST /api/crm/opd/consultations/:id/finalize`: Marks the consultation and any sibling `DRAFT` workup sheets on the same appointment `FINALIZED`, sets `finalizedAt`, and marks the linked appointment `completed`.
- **RBAC Requirement**: `GET`, `POST` and `PATCH /:id` use `requireOpdAccess()`: the `prescription:read`/`draft` permission, or the `opd` page in that person's Staff Access (limited to their branches). `POST /finalize` needs `{ prescription: ["approve"] }` and `canApprovePrescriptions`. Changing a finalized form without the approve permission returns `409`.

### 46a. Test orders: `GET /api/crm/test-orders?appointmentId=<uuid>`
- **When orders are made**: `POST /api/crm/opd/consultations` (General OPD, not with `autosave`) and `POST /:id/finalize` call `TestOrderService.syncAfterSave`. It compares the ticked investigations with the visit's orders, updates the Tests of the prescription draft (never an approved prescription) and sends one in-app alert per recipient, only when something changed. The response carries `testOrders: { level, message } | null` for the toast. A failure here never fails the save.
- **`GET`** returns the tests still to be billed: `{ success, tests: [{ id, name }], isVisitBilled }`. `404` outside the person's branches, `503 NOT_SET_UP` until migration `0017` is applied.
- **Billing**: lines of `POST /api/crm/invoices` and `PUT /api/crm/invoices/:id` accept `testOrderId`. A test of another patient, or one already billed or cancelled, answers `409 TEST_NOT_BILLABLE`, also when the bill is issued.
- `GET /api/crm/notifications` adds `tests: [{ id, name, status, isWithdrawn }]` to alerts with `metadataJson.kind = "TEST_ORDER"`.
- `GET /api/crm/notifications` (served by `StaffNotificationService.listInbox`) also adds `visit: { doctorId, therapies: [{ name, frequency, duration }], isPrescriptionSigned }` to rows with an `appointmentId`. Therapies come from the newest prescription of the visit (tests excluded) and may be from an unsigned draft. It is left out when the viewer can open none of Appointments, OPD or Patients, or the visit is outside their branches. `PATCH /api/crm/notifications/[id]` with `{ isActioned: false }` reopens a notification.
- **RBAC Requirement**: `{ billing: ["read"] }` and the `billing` page.

### 46b. Therapy orders: `GET /api/crm/therapy-orders?appointmentId=<uuid>` or `?patientId=<uuid>`
- **When orders are made**: after the test orders, the same two routes call `TherapyOrderService.syncAfterSave`. It reads `planItems` of the General OPD form. All of them go to the Therapies of the unsigned prescription. Each one done in the clinic also becomes a `DRAFT` therapy plan (`care_plans`), and reception gets one alert when something changed. The response carries `therapyOrders: { level, message } | null`. A failure here never fails the save.
- **The form decides**: a prescription line that came from the form (`fromOpd`) follows the form until someone edits it on the prescription. A line that is deleted there comes back with the next Save while its row is still on the form.
- **`GET`** returns `{ success, orders: [{ id, name, details, sessions, booked, isBilled, isWithdrawn, isOpen, prescribedOn }], isVisitBilled }`. `id` is the therapy plan. By patient it returns the last 120 days. Therapies outside the person's branches are left out.
- **Billing**: bill lines accept `carePlanId`. A therapy of another patient, or one already billed or taken back, answers `409 THERAPY_NOT_BILLABLE`, also when the bill is issued.
- **Booking**: `POST /api/crm/therapy-slots/book` accepts `carePlanId` and then adds the sessions to that plan instead of making a new one. A plan of another patient or branch, or one taken back, answers `409 THERAPY_NOT_BOOKABLE`.
- `GET /api/crm/notifications` adds `therapyOrders` to alerts with `metadataJson.kind = "THERAPY_ORDER"`.
- **RBAC Requirement**: `{ appointment: ["read"] }` and the `billing` or `appointments` page.

### 46d. Prescribed medicines to bill: `GET /api/crm/medicine-orders?prescriptionId=<uuid>`
- **Auth**: the `billing` page and `billing: read`. Limited to the person's branches.
- **Returns** `{ success, medicines: [{ prescriptionId, prescriptionItem, name, quantity }], isVisitBilled }`: the medicines of an approved prescription that are on no bill yet, not even a draft. `quantity` is `null` when it cannot be counted from the dose (drops, syrups, "as told"), and staff enter it. No price is returned.
- **Billing**: lines of `POST /api/crm/invoices`, `PUT` and `PATCH /api/crm/invoices/:id` accept `prescriptionId` with `prescriptionItem` (the position of the medicine on the prescription). A medicine that is on another issued bill, twice on this bill, on an unapproved prescription or of another patient answers `409 MEDICINE_NOT_BILLABLE`, also when the bill is issued.
- `/billing?patientId=…&medicines=<prescriptionId>` opens the bill form with these medicines filled in.

### 46b. `GET / PUT / DELETE /api/crm/opd/rx-drafts`
- **Purpose**: The prescription that is being written, shared by the OPD pop-up and the prescription page (`RxDraftService`, `hooks/useRxDraft.ts`). It is not a prescription yet and is never printed or counted.
- `PUT { appointmentId, draft, expectedUpdatedAt }` answers `409 { code: "CONFLICT", draft, updatedAt }` when another computer saved in between.
- **RBAC Requirement**: `requireOpdAccess()`, limited to the person's branches.

### 46c. `GET / POST /api/crm/opd/documents` & `GET / DELETE /api/crm/opd/documents/:id`
- **Purpose**: Reports, scans and photos on a patient's record (`PatientDocumentService`).
- `POST` is `multipart/form-data` (`file`, `patientId`, `appointmentId?`, `title`, `category`, `notes?`), at most 9 MB. PDF, PNG, JPG, WebP and DICOM are recognised by content. Large photos are made smaller in the browser first.
- `GET /:id` sends the file with `nosniff` and `no-store`. `DELETE` hides it: the uploader, or anyone with the approve permission.
- **RBAC Requirement**: `requireOpdAccess()`, limited to the person's branches. Adding and removing is written to `audit_logs`.

### 46d. `GET /api/crm/reports`
- **Purpose**: One report of `lib/reports-catalog.ts` (`ReportService`): `?report&from&to&branchId&doctorId&mode&search`, clinic-local days, at most 366 days and 5,000 rows (`truncated: true` beyond that).
- **RBAC Requirement**: `{ clinic: ["read"] }` and the `reports` page. Reports marked `money` also need `canViewFinancials`. Limited to the person's branches.

### 46e. `GET /api/crm/audit-logs`
- **Purpose**: Who changed what (`AuditService.list`): `?from&to&module&search&branchId&page`, 50 per page. Internal ids and technical fields are left out.
- **RBAC Requirement**: `{ clinic: ["read"] }` and the `audit-logs` page. Changes that belong to no branch, such as staff access, are shown only to people with all branches.

### 47. `POST /api/crm/appointments` — Visit Type & Recurring Care Plan Series Support
- **Optional `visitType`**: `"ON_CENTRE"` (default) or `"TELECOMMUNICATION"`. Persisted on `appointments.visit_type` (indexed via `appointments_org_visit_type_idx`), displayed on appointment cards/calendar/table views, and used to route appointments into the **On Centre** vs **Telecommunication** tabs inside the OPD queue drawer (with a notification dot when active Telecommunication appointments exist).
- **Optional `sessions` Array (2–30 items)**: `{ appointmentDate, timeSlot, slotStart?, slotEnd?, doctorId?, appointmentTypeId?, durationMinutes?, durationOverrideReason?, department?, sessionNotes? }[]`. When provided, calls `AppointmentDomainService.createRecurringAppointments(...)` which pre-validates every session (including per-session doctor / appointment type overrides) against live schedules and blocks, assigns a shared `seriesId`, `sessionNumber` (`1..N`), and `totalSessions`, creates one CRM enquiry ticket and one confirmation/doctor notification for the series, rolls back on concurrent conflicts, and returns `201 { success: true, appointment, appointments, seriesId, count, duplicate }` (HTTP 200 with `duplicate: true` on idempotent replay). A first-class `care_plans` row (`id = seriesId`) is created in the same transaction. Optional `carePlanId` schedules an existing `DRAFT` care plan (e.g. from an OPD therapy prescription): the plan id becomes the `seriesId` and the plan is activated; scheduling an already-scheduled plan returns `409 CARE_PLAN_ALREADY_SCHEDULED`.

### 47b. Therapy Plan Series Management Endpoints
- **`GET /api/crm/appointments/series`**: Lists recurring therapy plan summaries (`seriesId`, patient, doctor, branch, service, `totalSessions`, `completedSessions`, `cancelledSessions`, `upcomingSessions`, `firstSessionDate`, `lastSessionDate`, `nextSessionDate`, `status: ACTIVE | COMPLETED | CANCELLED`). Query params: `patientId?`, `doctorId?`, `branchId?`, `status?`, `limit?` (max 200). RBAC `{ appointment: ["read"] }`; branch-scope filtered.
- **`GET /api/crm/appointments/series/:seriesId`**: Returns `{ success, seriesId, summary, appointments }` for one series (ordered by `sessionNumber`). RBAC `{ appointment: ["read"] }`; returns `404` for another tenant and `403` for another branch.
- **`POST /api/crm/appointments/series/:seriesId/cancel`**: Cancels all cancellable sessions (optionally `fromDate`), preserves `completed` / `no_show` / already-cancelled sessions, keeps `sessionNumber` stable (gaps allowed), frees each slot for waitlist auto-cascade, writes `SERIES_CANCELLED` audit log, and enqueues one `appointment.series_cancelled` outbox event. Payload `{ reason?, fromDate? }`. RBAC `{ appointment: ["cancel"] }`.
- **`POST /api/crm/appointments/series/:seriesId/reschedule`**: Reschedules one or more sessions. Payload `{ sessions: [{ appointmentId, appointmentDate, timeSlot, slotStart?, slotEnd? }], reason?, practitionerApproved?, requestApprovalIfNeeded? }`. Pre-validates every target slot before writing; each session is updated atomically via `updateAppointment` (token reassignment, Therapy/Rehab continuity approval, audit, outbox, waitlist cascade). RBAC `{ appointment: ["update"] }`; returns `409` with `suggestedSlots` on conflict.
- **`POST /api/crm/appointments/series/:seriesId/extend`**: Appends 1–30 new sessions. Payload `{ sessions: [{ appointmentDate, timeSlot, slotStart?, slotEnd?, doctorId?, appointmentTypeId?, durationMinutes?, durationOverrideReason?, department?, sessionNotes? }] }`. Session numbering continues from the highest existing `sessionNumber`, `totalSessions` is updated on every row, new sessions link to the series enquiry ticket, only the first new session enqueues a confirmation, and `SERIES_EXTENDED` is audited. RBAC `{ appointment: ["create"] }`.

### 47c. Care Plans (Therapy Plans) & Package Billing Endpoints
- **`GET /api/crm/care-plans`**: Lists care plans with live session progress (`progress: { totalSessions, completedSessions, cancelledSessions, upcomingSessions, nextSessionDate, lastSessionDate, status }`) and derived billing state (`billingStatus`, `amountPaid`, `invoiceNumber`, `invoiceStatus`, `invoiceBalanceDue`). Query params: `patientId?`, `doctorId?`, `branchId?`, `status?` (`DRAFT | ACTIVE | COMPLETED | CANCELLED`), `source?` (`DIRECT | OPD_PRESCRIPTION | OPD_CONSULTATION`), `limit?` (max 200). RBAC `{ appointment: ["read"] }`; branch-scope filtered.
- **`POST /api/crm/care-plans`**: Creates a standalone `DRAFT` care plan (typically from an OPD therapy prescription). Payload `{ patientId, doctorId, branchId?, appointmentTypeId?, department?, planName?, diagnosis?, notes?, totalSessions? (0–60), startDate?, endDate?, recurrencePattern? (DAILY | WEEKLY | WEEKDAYS | ALTERNATE | CUSTOM_DATES), packagePrice?, source?, prescriptionId?, opdConsultationId?, therapiesJson? }`. Validates that patient / doctor / branch / appointment type belong to the clinic. RBAC `{ appointment: ["create"] }`; returns `201 { success: true, carePlan }`.
- **`GET /api/crm/care-plans/:carePlanId`**: Returns `{ success, carePlan, progress, appointments, invoice }` for one plan (sessions ordered by `sessionNumber`). RBAC `{ appointment: ["read"] }`; `404` for another tenant, `403` for another branch.
- **`PATCH /api/crm/care-plans/:carePlanId`**: Updates editable metadata (`planName`, `diagnosis`, `notes`, `department`, `startDate`, `endDate`, `recurrencePattern`, `appointmentTypeId`, `packagePrice`, `totalSessions` for unscheduled plans only). Session counts for scheduled plans are managed by Extend Plan / Cancel Remaining (`409 TOTAL_SESSIONS_MANAGED`), and `packagePrice` is locked once the package invoice is issued (`409 PACKAGE_PRICE_LOCKED`). RBAC `{ appointment: ["update"] }`.
- **`POST /api/crm/care-plans/:carePlanId/invoice`**: Generates and issues a single package invoice covering the plan (`{ packagePrice?, notes? }`), links it to `care_plans.invoice_id`, sets `billingStatus = INVOICED`, and audits `CARE_PLAN_INVOICED`. Idempotent: returns the existing invoice with `alreadyInvoiced: true` (HTTP 200) when already invoiced; `400 PACKAGE_PRICE_REQUIRED` when no price is set. RBAC `{ billing: ["issue"] }`; returns `201 { success: true, invoice, carePlan, alreadyInvoiced }`.
- **OPD Therapies Link**: Finalizing an OPD consultation with `therapiesJson` (via `POST /api/crm/opd/consultations/:id/finalize` when workup therapies exist) auto-creates one `DRAFT` care plan (`source: OPD_CONSULTATION`, `opdConsultationId`, `therapiesJson`) per consultation. Reception can then schedule sessions for that plan via `POST /api/crm/appointments` with `carePlanId`.


### 48. `GET / PATCH /api/crm/doctors/:id`
- **`GET /api/crm/doctors/:id`**: Loads a single clinic doctor's complete profile (`DoctorService.getDoctorById` without `agentToken`), branch assignments, clinic branches, weekly schedules, upcoming slot blocks, recent/upcoming appointments, and active clinic `appointmentTypes` scoped to `clinicId` (`Cache-Control: private, no-store`).
  - **RBAC Requirement**: `{ clinic: ["read"] }`.
  - **Response (`200`)**: `{ success, clinicId, role, doctor, branches, schedules, blocks, appointments, appointmentTypes }` (`400` on invalid UUID, `404` if not found in `clinicId`).
- **`PATCH /api/crm/doctors/:id`**: Updates personal/clinical details (`fullName`, `roleTitle`, `specialty`, `phone`, `consultationFee`, `minAdvanceNoticeHours`, `primaryBranchId`, `isVisitingConsultant`, `isActive`, `coveredAppointmentTypeCodes`, `blockedAppointmentTypeCodes`, `notes`) via `updateDoctorSchema` and immediately invalidates server doctor caches (`clinic:${clinicId}:doctors`).
  - **RBAC Requirement**: `{ schedule: ["manage_own"] }` (`doctor` role restricted to own profile).
  - **Response (`200`)**: `{ success: true, doctor }` (with `branchAssignments`).

### 49. `GET /api/crm/staff`
- **Purpose**: Loads verified Better Auth organization `member` + `user` rows and pending `invitation` rows scoped to `clinicId`, cross-linked with any matching `doctors.userId` practitioner record.
- **RBAC Requirement**: `{ clinic: ["read"] }`.
- **Response (`200`)**: `{ success, clinicId, role, staff, invitations }`.


### 50. `GET /api/crm/doctors/:id/slots` & Cross-Centre Unavailability
- **Purpose**: Returns the complete date-wise slot matrix for a doctor (`AVAILABLE`, `BOOKED`, `BLOCKED`, `PAST`) via `AppointmentDomainService.getDoctorDateSlotMatrix`, unifying cross-centre `doctor_slot_blocks` and cross-centre bookings into a single source of truth.
- **Cross-Centre Propagation**: Both `AppointmentDomainService` (Web & Walk-In) and `DoctorAgentService` (WhatsApp) check `doctor_slot_blocks` for a `doctorId` across **all clinic branches** during `[startAt, endAt]`, ensuring a doctor marked unavailable at one centre is blocked at every centre during that time.
- **RBAC Requirement**: `{ clinic: ["read"] }` (`POST /api/crm/schedules/blocks` & `DELETE /api/crm/schedules/blocks` require `{ schedule: ["manage_own"] }`).


### 51. `GET /api/crm/patients/:id?include=records`
- **`care`** (`PatientCareSummary` in `lib/patients/care-summary.ts`) sums up the patient: `medicines` (dose, course day and days left, countable quantity, bill status), `tests`, `therapies` and `money` (`billed`, `paid`, `balanceDue`, `unpaidBills`, `draftBills`). Draft bills are never part of the amounts.
- Bill status is `NOT_BILLED`, `DRAFT_BILL`, `BILLED`, `PAID` or `NOT_LINKED`. `NOT_LINKED` is for prescriptions from before bills recorded their medicines (2 January 2027).
- Without `billing: read`, `invoices` is empty, `care.money` is `null` and every medicine has `bill: null`.
- Prescriptions also carry `therapiesJson`, `advice` and `followUpInstructions`.

- **Purpose**: Loads a patient's profile along with tenant-scoped `appointments`, `opdConsultations` (medical workup sheets), `prescriptions`, and `invoices` from PostgreSQL for `/patients/[id]`.
- **RBAC Requirement**: `{ patient: ["read"] }`.


### 52. `GET /api/crm/invoices/:id` & Multi-Entity / GST Billing Support
- **`GET /api/crm/invoices`**: Lists tenant-scoped invoices with optional `?branchId=`, `?billingEntityId=`, and `?limit=`. Each row returns `billingEntityId`, `billingEntityName`, and `billingEntityCode`.
- **`GET /api/crm/invoices/:id`**: Returns tenant-scoped invoice (including immutable `billingEntitySnapshotJson`), payment history, patient summary, and branch info (`{ billing: ["read"] }`).
- **`POST /api/crm/invoices`**: Supports direct billing counter items (`description`, `quantity`, `unitPrice`, `gstRate`, `discount`) with `gstMode` (`"exclude" | "include" | "exempt"`), `placeOfSupply` (Indian GST state code + name), optional `billingEntityId`, and optional `allowGstOverride`. When the selected billing entity has `isGstEnabled === false`, the server enforces `gstMode = "exempt"` and `gstRate = 0` unless `allowGstOverride === true`. Invoice numbers are reserved atomically per entity (`<PREFIX>-<YEAR>-<0001>`, e.g., `VE-2026-0001`, `RV-2026-0001`) inside a DB transaction.
- **`PUT /api/crm/invoices/:id`**: Saves the New Bill form over an existing DRAFT (`CounterBillService.replaceDraft`). Same payload as the direct counter `POST`, without `branchId` because a draft keeps its branch, plus optional `expectedUpdatedAt`.
  - **RBAC**: `{ billing: ["draft"] }`, the caller's branch scope, `canGiveDiscounts` for a discount, and `{ billing: ["issue"] }` with `canIssueInvoices` when `issueImmediately` or `payment` is sent.
  - The bill number stays the same unless the billing entity changes, which reserves a number of the new entity.
  - **409** `DRAFT_CHANGED` when someone else saved the draft after `expectedUpdatedAt`, `INVOICE_ALREADY_FINALIZED` when it is no longer a draft.
- **Drafts owe nothing**: DRAFT invoices are left out of patient dues (`GET /api/crm/patients`), dashboard billing totals, EVA's unpaid look-ups, and `send_patient_document`, which returns 404 when only a draft exists.


### 53. `GET /api/crm/patients?directory=true`
- **Purpose**: Loads the clinic-scoped patient directory with optional filters (`query`, `branchId`, `gender`, `ageGroup`, `source`, `hasAllergies`, `hasDue`, `limit`), aggregated per-patient metrics (`visitCount`, `lastVisitDate`, `rxCount`, `invoiceCount`, `outstandingBalance`, `branchName`, `branchCode`), and directory `summary` KPIs.
- **RBAC Requirement**: `{ patient: ["read"] }` (also filters by `staffAccess.allowedBranchIds` when `dataScopeMode === "ASSIGNED_BRANCHES"`).

---

### 54. `GET /api/crm/me/organizations` & `GET /api/crm/me/access`
- **`GET /api/crm/me/organizations`**: Returns the authenticated user's clinic memberships ordered by `COALESCE(login_enabled, true) DESC`, `staff_access_controls.updated_at DESC NULLS LAST`, `member.created_at DESC` (`Cache-Control: no-store`) so login activates the newly configured clinic rather than an older empty org.
- **`GET /api/crm/me/access`**: Returns `{ clinicId, memberId, userId, role, allowedPages, dataScopeMode, allowedBranchIds, allowedBranches, canAccessAllClinicPatients, controls, canReadTeam, canManageTeam }` (`Cache-Control: private, no-store`, `Vary: Cookie`), returning `403` if `loginEnabled === false`. `allowedBranches` resolves `allowedBranchIds` to `{ id, name, branchCode }` for UI chips; `canReadTeam` / `canManageTeam` mirror `team:read` / `team:update_role`.

### 55. `POST /api/crm/staff` & `GET/PATCH/DELETE /api/crm/staff/:memberId`
- **`GET /api/crm/staff`** (`{ team: ["read"] }`): Returns `{ canManageTeam, invitations, branches, staff }` (`Cache-Control: private, no-store`, `Vary: Cookie`). Each staff row includes `allowedBranchIds` and `allowedBranchNames`. `invitations` (pending invitation emails) is only populated for `team: ["update_role"]`; other team readers receive `[]`. Non-team roles receive `403`.
- **`POST /api/crm/staff`** (`{ team: ["invite"] }`): Creates or links a Better Auth `user` + `account` (syncing `user.name` for existing accounts) + `member` + `staff_profiles` + `staff_access_controls` (and optional `doctors` row for `doctor` role). Validates: `allowedBranchIds` ⊆ clinic branches (`400`), `ASSIGNED_BRANCHES` requires ≥1 branch (`400`), `allowedPages` non-empty after sanitisation (`400`), `role: "admin"` and `controls.canManageStaff: true` are owner-only (`403`).
- **`GET /api/crm/staff/:memberId`** (`{ clinic: ["read"] }` + self **or** `{ team: ["read"] }`): Returns `{ viewerRole, isSelf, canManageTeam, staff, branches }`. `branches` is filtered to the viewer's branch scope. Non-team, non-self callers receive `403`.
- **`PATCH /api/crm/staff/:memberId`** (`{ team: ["update_role"] }`): Updates `personalDetails`, `accessControls` (role, `allowedPages`, `dataScopeMode`, `allowedBranchIds`, `canAccessAllClinicPatients`, `controls`, `loginEnabled`) and `credentials` (loginId, password, `loginEnabled`, `revokeSessions`). Guards: non-owner self-edit of `accessControls` → `403`; admin editing another admin → `403`; promoting to `admin`/`owner` → owner-only `403`; changing the `owner` role → `400`; branch IDs outside the clinic → `400`; **newly granted** branch IDs outside the caller's own branch scope → `403` (branch IDs already assigned to the target are preserved verbatim, so a branch-restricted manager round-tripping the existing access matrix never fails); empty `allowedPages` → `400`; `canManageStaff` → owner-only `403`.
- **`DELETE /api/crm/staff/:memberId`** (`{ team: ["remove"] }`): Removes the `member` (cascading `staff_profiles` / `staff_access_controls`). Self-removal → `400`; `owner` removal → `403`; admin removing another admin → `403`.

### 56. `GET /api/crm/appointments/slots` (Single & Multi-Date Batch)
- **Single Date (`?doctorId=...&date=YYYY-MM-DD&includeMatrix=true`)**: Runs `AppointmentDomainService.getSlotsAndMatrixBatch` in 1 parallel DB batch and returns `{ slots, matrixSlots, unavailableCode, unavailableReason, recommendations }`.
- **Multi-Date Batch (`?doctorId=...&dates=YYYY-MM-DD,YYYY-MM-DD,...&includeMatrix=true`)**: Evaluates up to 60 dates in 1 single DB batch across `[minDate, maxDate]` and returns `{ byDate: Record<date, { slots, matrixSlots, unavailableCode, unavailableReason }> }` for zero-latency Service (Follow-ups) scheduling.

### 57. `GET/PUT /api/crm/settings/notifications` & `POST /api/crm/settings/notifications/test`
- **`GET /api/crm/settings/notifications`** (`{ clinic: ["read"] }`): Returns all 21+ merged `templates`, `triggers`, and summary counts for the clinic (`Cache-Control: no-store`).
- **`PUT /api/crm/settings/notifications`** (`{ clinic: ["update"] }`): Zod-validated discriminated union supporting `update_template`, `reset_template`, `update_trigger` (`isEnabled`, `delayMinutes`, `respectQuietHours`, `templateKey`), and `bulk_update_triggers`; invalidates clinic notification cache and writes an `audit_logs` record.
- **`POST /api/crm/settings/notifications/test`** (`{ clinic: ["update"] }`): Enqueues and dispatches a live test WhatsApp message (`forceSend: true`) for any template key with sample/override content.

### 58. `GET /api/crm/print-settings` & `PUT /api/crm/print-settings`
- **`GET /api/crm/print-settings?templateType=...`** (`{ clinic: ["read"] }`): Loads clinic printout template settings (`opd_treatment`, `opd_case_paper`, `opd_consent_form`, `ipd_document`, `ipd_treatment`, `ipd_initial_assessment`, `lab_order`, `opd_billing`, `thermal_print`).
- **`PUT /api/crm/print-settings`** (`{ clinic: ["update"] }`): Persists margins, font settings, headers/footers, section visibility, and custom print order.

### 60. `POST /api/crm/copilot/chat` & `POST /api/crm/copilot/actions/confirm` — Staff `@Tagging` & Notification Dispatch
- **`ChatOrchestrator` Tools (`list_staff_members`, `prepare_staff_notification`)**: When asked to tag or notify clinic staff, resolves active clinic members from `member` + `staff_profiles` + `staff_access_controls` and streams a `NOTIFY_STAFF` action card with attached patient context.
- **`POST /api/crm/copilot/actions/confirm` (`action: "CONFIRM_NOTIFY_STAFF"`)**: Validates tenant membership for `recipientUserIds`, inserts rows into `staff_notifications`, and emits real-time updates via `publishStaffNotification` to the in-app Notification Panel.

### 61. `GET/POST /api/crm/settings/billing-entities`, `GET/PATCH/DELETE /api/crm/settings/billing-entities/:id` & `POST /api/crm/settings/billing-entities/:id/logo`
- **Purpose**: Manage sister / multi-entity billing organizations under one clinic tenant (e.g., `Visual Eyez` [`VE`, non-GST `exempt`] and `Re Vision` [`RV`, GST `exclude`]). Mapped in `lib/staff-access.ts` to `["settings", "billing"]` so billing staff can read active entities on `/billing`.
- **`GET /api/crm/settings/billing-entities`** (`{ clinic: ["read"] }`): Lists clinic billing entities (`?includeInactive=true` optional).
- **`POST /api/crm/settings/billing-entities`** (`{ clinic: ["update"] }`): Creates a new entity with Zod validation, 15-character GSTIN format check, unique `(organizationId, code)`, `invoicePrefix`, `defaultGstMode`, `isGstEnabled`, `bannerTitle`, address, and `isDefault`.
- **`GET / PATCH / DELETE /api/crm/settings/billing-entities/:id`**: Fetch (`{ clinic: ["read"] }`), update (`{ clinic: ["update"] }`), or soft-deactivate (`{ clinic: ["update"] }`) an entity.
- **`POST /api/crm/settings/billing-entities/:id/logo`** (`{ clinic: ["update"] }`): Multipart image upload (≤ 2 MB, PNG/JPG/WebP/SVG) saved under `public/uploads/logos/entity-<id>-<ts>.<ext>`, updating `billing_entities.logo_url`.


---

## Clinical Consent & Follow-Up Forms API

- `GET /api/crm/forms/templates?category=&activeOnly=` — Lists tenant form templates (auto-seeds 7 Consent + 6 Follow-Up defaults idempotently) with submission counts.
- `PATCH /api/crm/forms/templates` — Updates `isActive`, `linkedAppointmentTypeCodes`, `title`, or `description` (`requireClinicSession({ clinic: ["update"] })`).
- `GET /api/crm/forms/submissions?patientId=&appointmentId=&status=&category=` — Lists tenant form submissions (never exposes `tokenHash`).
- `POST /api/crm/forms/submissions` — Creates a 14-day SHA-256 hashed link for consent forms and `FOLLOW_UP` surveys, auto-revokes prior `PENDING` link for the same `(patientId, templateId)`, dispatches via WhatsApp outbox when enabled, and returns `publicUrl` + `whatsappFallbackUrl` (`wa.me`).
- `GET /api/crm/forms/submissions/[id]` — Returns full signed record with immutable `templateSnapshotJson` and sanitized `signatureSvg` for staff viewing/printing.
- `DELETE /api/crm/forms/submissions/[id]` — Revokes a `PENDING` link.
- `GET /api/public/forms/[token]` — Unauthenticated token-hash lookup returning minimal non-PII context for consent and follow-up forms.
- `POST /api/public/forms/[token]` — Validates required responses, enforces Parent/Guardian signature for minors, sanitizes Kokonut SVG signature, writes immutable snapshot + SHA-256 content hash, and atomically marks `SUBMITTED` (blocks `CONSENT` templates with `403 CONSENT_IN_CLINIC_ONLY`).


---

## Optical Stock & Store Inventory API

- `GET /api/crm/inventory?branchId=&category=&search=&stockStatus=` — Lists branch-scoped optical inventory (`inventory_items` joined with `inventory_batches` and `branches`) for the authenticated clinic (`{ branch: ["read"] }`), enforced via `requireApiAccess` + `getEffectiveBranchScope`. Passing a specific `branchId` returns only that store's stock; `"ALL"` returns all permitted centres.
- `POST /api/crm/inventory` — Processes an inward Goods Received Note (GRN) into a specific `branchId` (`{ billing: ["issue"] }` + `canManageInventory`), creating/updating `inventory_items`, `inventory_batches`, and appending `purchase_grn` rows to `stock_movements`.
- `POST /api/crm/inventory/adjust` — Atomically adjusts batch stock quantity (`delta != 0`, clamped at `>= 0`) for a `(branchId, sku, batchNumber)` inside the caller's branch scope (`{ billing: ["issue"] }` + `canManageInventory`) and records an `adjustment` audit entry in `stock_movements`.

---

## Eva AI — In-Page Voice & Chat Assistant API

- **`POST /api/crm/copilot/voice-command`**: Single-pass multimodal voice/text command planner used by `EvaVoiceDock` and `EvaFloatingChatCard` (replaces the legacy `/transcribe` → `/page-command` 2-hop pipeline). Accepts either `multipart/form-data` (`audio` ≤ 10 MB, `pageContext`, `recentTurns`, `pendingIntent`) or JSON (`text` ≤ 12000 chars, `step`, + the same optional fields). Enforces `requireApiAccess` (`control: "canUseAiCopilot"`), server-side `getStaffAccessContext` (`allowedPages`) and `getEffectiveBranchScope`, and streams NDJSON events: `status`, `transcript`, `page_action`, `action_card`, `clarification`, `error`, `done`.
  - **Runner (`modules/ai/copilot/voice-runner.ts`)**: commands are carried out while the rest of the plan is still arriving, so finished steps stay when a later one fails. Planning runs on `AI_MODEL_FAST`; `AI_MODEL_BACKUP` and `AI_MODEL_REASONING` take over when it is busy or slow (`LlmClient.streamStructured`).
  - **Look-ups**: read tools return their results to the planner (at most 5 rounds), which then answers from them. Context is loaded only when a question needs it. Several matching records produce a `clarification`, and the tapped choice is applied without asking the AI again.
  - **Right patient**: when the request names another patient from around today, form commands wait until the plan selects that patient. The planner is asked once more if it did not.
  - **Continuation**: when the rest of a request needs a page or pop-up that was just opened, `done` carries `continueWith`. The client waits for the screen, then sends that text with fresh `pageContext` and `step` + 1 (at most 3).
  - **Notes check (`notes-check.ts`)**: text planned for a notes box is compared with the form's own fields. Matching values move to empty fields, a number that was not spoken is dropped, and the remaining words stay in the notes.
  - **Audio path**: only the fallback when live dictation is not available. The recording is transcribed with `AI_MODEL_FAST`.
  - **Plan schema**: the planner is sent `buildVoicePlanResponseSchema(authorizedToolNames)`, in which every field is required, tool names are an enum of the caller's authorized tools, and `needsFullContextRetry` comes before `commands`. Do not derive it from `voicePlanSchema`: that schema has defaults, so every field becomes optional and the model answers without any `commands`.
  - **Patient must be mentioned**: `select_opd_patient` and the `patientQuery` of bills and bookings only count when the speaker named the patient (`isPatientMentioned`). Otherwise `OPD_SELECT_PATIENT` is sent without a patient and the screen asks which one, holding the later steps.
  - **Form of the visit**: each queue entry in the planner context carries `opdForm`, the form of its appointment type.
  - **Spoken-word checks**: `executeCopilotTool` receives `spokenText`. A patient name the model completed ("Rahul" to one of several Rahuls) is cut back to the spoken part and matched again, and a payment mode that was not spoken is dropped.
  - **Guardrails**: `validateAiInput` prompt-injection screening applies to both typed text and transcribed audio. Voice transcripts use a raised `12000`-character cap (`MAX_VOICE_TRANSCRIPT_CHARS`) so multi-minute dictations are not rejected as `INPUT_LENGTH_EXCEEDED`; injection patterns still block.
  - **Tool args hardening**: `validateCopilotToolArgs` strips only the keys Zod reports as `unrecognized_keys` and re-validates once, so a stray LLM key cannot discard an entire dictation. `patch_opd_workup` args are additionally coerced via `coercePatchOpdWorkupArgs` when the model emits workup fields flat instead of nested under `patch`.
  - **Clarifications**: `resolveClarificationQuestion` synthesizes `question` from `questions[0].prompt` so a clarification is never dropped when only the structured `questions[]` array is populated.
  - **Context tiers**: `selectVoiceContextTier` picks `fast` (no queue/staff queries) and auto-upgrades to `full` in-stream when the plan sets `needsFullContextRetry`, without re-uploading audio. Every model call has a time limit (transcription 25 s, planning 25 s, notes check 7 s) inside `maxDuration = 120`.
- **`/api/crm/copilot/conversations`** (`EvaConversationService`): the signed-in person's own conversations. Access as for `voice-command`. Every query is limited to the clinic, the person and the branches they may open now. Another person's or clinic's id answers `404`.
  - `GET /conversations`: the newest 40, each `{ id, title, patientName, patientUhid, updatedAt, forms, openDrafts }`. `forms` has one entry for each form EVA filled: `{ key, kind, label, filled, popupForm?, state }`. `state` is `null` for a form of a page that this person may not open. `openDrafts` counts the forms that are a draft or not saved. The screen calls a conversation **Finalized** when it has forms and `openDrafts` is 0 (`conversationStatus`).
  - `GET /conversations?latest=true` with optional `appointmentId` or `patientId`: the one to go on with, or `null`. Without an appointment only one of the last 12 hours.
  - `GET | PUT | DELETE /conversations/:id`: `PUT` takes `saveEvaConversationSchema` (at most 200 messages and 1 MB). Messages are joined by id, so two computers do not overwrite each other. `moved` lists messages that went to another patient's conversation. A conversation never changes its patient (`409 OTHER_PATIENT`). `DELETE` removes only the conversation.
  - `GET /conversations/form-states?visit=&appointments=a,b`: the real state of the forms, prescription and bill of a visit, and of appointments made in a pop-up. OPD states need the `opd` page and the bill state the `billing` page.
  - `503 NOT_SET_UP` until migration `0016` is applied.
- **Patient of the conversation**: `pageContext.conversationPatient` (`{ patientId, appointmentId, patientName }`) is who the conversation is about. On a page that shows no patient the server treats them as the active patient (`withConversationPatient`), with the same clinic and branch checks. `recentTurns` takes up to 8 turns.
- **`POST /api/crm/copilot/live-speech`**: Returns a one-time pass `{ success, token, model }` for live dictation. Body: `{ branchId? }`. Guarded like `voice-command`. The browser (`lib/eva/live-speech.ts`, `hooks/useEvaLiveSpeech.ts`) sends the microphone sound straight to Google's live model (`AI_MODEL_LIVE_SPEECH`) and shows the words while the person speaks. The pass allows one connection, opened within a minute, for at most 10 minutes, with settings fixed by the server; `GEMINI_API_KEY` never reaches the browser. Names of patients and doctors around today go along as spelling hints, limited to the caller's access and branches. On `503`, or when the text is not complete, the browser sends its recording to `voice-command` instead.
- **`POST /api/crm/copilot/transcribe`**: Legacy fast verbatim speech-to-text endpoint (superseded by `/api/crm/copilot/voice-command`). Accepts `multipart/form-data` audio (≤ 10 MB), enforces `requireApiAccess` (`control: "canUseAiCopilot"`), does not require `doctorId`, and returns `{ success: true, transcript }` with zero DB writes and no Rx extraction.
- **`POST /api/crm/copilot/chat` (`pageContext` extension)**: Accepts an optional Zod-validated `pageContext` (shared `evaPageContextSchema`: `pathname`, `pageLabel`, `activeAppointmentId`, `activePatientId`, `activePatientName`, `activeWorkupReason`, `availableWorkupReasons`, plus the size-limited live content `activeWorkupSummary`, `rxSummary` and `screen`) and derives `allowedPages` server-side via `getStaffAccessContext`. Streams `page_action` NDJSON events alongside `status`, `token`, `action_card`, and `done`.
- **RBAC-Gated `page_action` Tools (`modules/ai/copilot/tool-registry.ts`)**:
  - `navigate_to_page`: Checks server-derived `allowedPages` against `EVA_ROUTE_MAP` before emitting a `NAVIGATE` event.
  - `prepare_register_patient`, `prepare_update_patient`, `prepare_followup_booking`, `prepare_reschedule_appointment`, `preview_block_doctor_slot`, `prepare_create_enquiry`: Emit `OPEN_FORM` with `{ form: EvaFormRequest, label }` (`lib/eva/form-request.ts`). The screen opens the built-in form with these values, and the person saves it through the form's own endpoint. Only a name is needed to register or to log an enquiry. `preview_block_doctor_slot` takes `startDate`, `endDate`, `startTime`, `endTime` and `wholeDay` in clinic time. A day that was given without a year is the next one to come.
  - `prepare_appointment_status_update`: Returns a confirmation card. This and `prepare_reschedule_appointment` find the appointment by spoken patient name (or the open patient). Appointment ids written by the model are not trusted.
  - `open_patient_profile`: Emits `NAVIGATE` to `/patients/:id` (needs the `patients` page).
  - `select_opd_patient`: Emits `OPD_SELECT_PATIENT` for reversible in-page patient selection on `/opd`. When several patients match, it emits no id and the screen asks which one. Later actions of the same command wait for the choice.
  - `switch_or_add_opd_workup`: Emits `OPD_SWITCH_WORKUP` to switch or add an OPD workup form tab (`GENERAL_OPD`, `ORTHOPTICS_BV`, `MYOPIA_CASE_SHEET`, `RGP_LENS`, `SCLERAL_LENS`, `SOFT_CONTACT_LENS`).
  - `patch_opd_workup`: Emits `OPD_PATCH_WORKUP` containing only explicitly stated fields; normalized and merged by `lib/eva/workup-patch.ts` without clobbering unmentioned fields or bypassing finalized lock guards. Doctor-entered values are kept and reported as conflicts unless `overwrite: true` (a spoken correction). `clear` empties the named fields. Values with no matching field are reported, never dropped silently.
  - `save_opd_workup`: Emits `OPD_SAVE_WORKUP` to save the open form as a draft. It never finalizes.
  - `open_opd_modal`: Emits `OPD_OPEN_MODAL` (`rx`, `billing`, `print`, `allergy`, `report` or `upload`).
  - `prefill_opd_prescription`: Emits `OPD_PREFILL_RX` (`prescription:draft`) to open the prescription form (`components/opd/PrescriptionForm.tsx` on `/opd/prescription`) and merge only explicitly spoken medicines, therapies, diagnosis, symptoms, advice, and follow-up days. A medicine already listed has only its spoken fields changed, and `removeMedicines`, `removeTherapies` and `removeSymptoms` take rows out. Values that were not spoken stay blank and are marked yellow. EVA never saves or approves the prescription.
  - `prefill_opd_billing`: Emits `OPD_PREFILL_BILLING` (`billing:draft` or `billing:issue`, plus the Billing page) and opens `/billing` for the open patient with the spoken items, discount % and payment mode filled in.
  - `control_billing_page`: Emits `BILLING_CONTROL`. `prefillInvoice` fills the New Invoice form. A missing price is taken from the clinic's tariffs or inventory (`lib/eva/bill-prefill.ts`), and is left at 0 with a warning when there is no single match. It never issues the invoice.
  - `fill_screen_fields`: Emits `SCREEN_FILL` to fill the labelled boxes of the open page or pop-up (`lib/eva/screen-fields.ts`), such as patient registration, booking and allergies. It never presses a button, so the person saves. Password, file and secret fields are never read, and phone, email and identity numbers are sent to the AI only as "(filled)".

---

## Therapy Slots & Stations API (`S1–S6+`)

- **`GET /api/crm/therapy-slots/config?branchId=`** (`appointment: ["read"]`): Returns effective per-branch (or org-default) therapy slot window (`09:40`–`18:45`), duration (`45`–`60m` default, `30`–`120m` supported), station count (`S1–S6+`), custom station labels, and active days.
- **`PUT /api/crm/therapy-slots/config`** (`clinic: ["update"]`): Upserts branch or org-default config; returns `409 STATION_SHRINK_WARNING` when shrinking stations below active future bookings unless `force: true`.
- **`GET /api/crm/therapy-slots/grid?branchId=&date=YYYY-MM-DD`** (`appointment: ["read"]`): Returns the live `Time × S1..S6+` matrix, slot occupancy counts, same-day multi-slot patient counts, and any unaligned bookings preserved after config changes.
- **`POST /api/crm/therapy-slots/expand`** (`appointment: ["create"]`): Atomically increments `stationCount` by `delta` (powers the `+` column header button, capped at 24).
- **`POST /api/crm/therapy-slots/book`** (`appointment: ["create"]`): Advisory-locked transaction booking 1 (single-day) or 2–30 (multi-day Care Plan) therapy station sessions with auto-assigned or manual `S1..S6+`, `followUpDate`, and `remarks`.
