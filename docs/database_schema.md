# Apex HMS — Database Schema Specifications

## 1. Schema Overview

The database is built on PostgreSQL using **Drizzle ORM**. Schemas are modularized into domain files under `db/schema/` and unified via `db/schema/index.ts`. All tenant tables strictly enforce multi-tenant isolation via mandatory `organization_id` foreign keys and dedicated B-Tree indexes. PostgreSQL extension `pg_trgm` provides fast fuzzy matching on medical catalogs, while partial unique indexes guarantee concurrency safety and write idempotency.

---

## 2. Table Catalog

### 0. Better Auth Core & Multi-Tenant Tables (`db/schema/auth.ts`)
- **`user`**: Clinical staff & users (`id` UUID PK, `name`, `email` UNIQUE, `emailVerified`, `image`).
- **`session`**: Server-side revocable sessions (`id` UUID PK, `userId` FK -> user.id, `token` UNIQUE, `expiresAt`, `ipAddress`, `userAgent`, `activeOrganizationId` UUID).
- **`account`**: User credentials & OAuth links (`id` UUID PK, `userId` FK, `accountId`, `providerId`, `password` hash).
- **`verification`**: Email verification & password reset tokens (`id` UUID PK, `identifier`, `value`, `expiresAt`).
- **`organizations`**: Hospital & clinic tenant roots (`id` UUID PK, `name`, `slug` UNIQUE, `logo`, `metadata`).
- **`member`**: Clinic staff memberships with RBAC roles (`id` UUID PK, `organizationId` FK, `userId` FK, `role` [owner/admin/branch_incharge/doctor/receptionist]). Indexed on `organization_id`.
- **`invitation`**: Staff onboarding invitations (`id` UUID PK, `organizationId` FK, `email`, `role`, `status`, `expiresAt`, `inviterId` FK). Indexed on `organization_id`.
- **`apikey`**: Machine-to-machine integration credentials (`id` UUID PK, `referenceId`, `key`, `metadata`, `permissions`).

### 1. `clinic_profiles` (`db/schema/clinic-profiles.ts`)
1-to-1 operational profile per clinic organization.
- `id` (UUID, PK)
- `organizationId` (UUID, UNIQUE FK -> organizations.id, ON DELETE CASCADE, Indexed)
- `timezone` (TEXT, default: 'Asia/Kolkata')
- `defaultSlotMinutes` (INTEGER, default: 15)
- `workingHoursJson` (JSONB: weekly opening/closing windows by day)
- `wabaId` (TEXT, UNIQUE nullable, Meta WABA ID)
- `broadcastWebhookUrl` (TEXT, nullable)
- `broadcastApiKeyEnc` (TEXT, nullable, AES-256-GCM encrypted format `iv:authTag:ciphertext`)
- `gstin` (TEXT, nullable, 15-char Indian GSTIN)
- `invoicePrefix` (TEXT, default: 'INV')
- `createdAt`, `updatedAt` (TIMESTAMPTZ)

### 2. `doctors` & `doctor_branch_assignments` (`db/schema/doctors.ts`)
Clinician directory and per-branch staffing matrix tied to tenant clinics and Better Auth users.
- **`doctors`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, ON DELETE CASCADE, Indexed)
  - `userId` (UUID, nullable FK -> user.id, ON DELETE SET NULL)
  - `primaryBranchId` (UUID, nullable FK -> branches.id, ON DELETE SET NULL)
  - `fullName` (TEXT, NOT NULL)
  - `roleTitle` (TEXT, nullable, e.g. "Lead Optometrist & Director", "Optometrist - Specialty")
  - `specialty` (TEXT, NOT NULL)
  - `phoneE164` (TEXT, nullable)
  - `consultationFee` (NUMERIC(10,2), default: '500.00')
  - `minAdvanceNoticeHours` (INTEGER, default: 0, e.g. 48h advance notice for visiting directors)
  - `isVisitingConsultant` (BOOLEAN, default: false)
  - `coveredAppointmentTypeCodes` (JSONB `string[]`, default `[]`)
  - `blockedAppointmentTypeCodes` (JSONB `string[]`, default `[]`, explicit specialty exclusions)
  - `notes` (TEXT, nullable)
  - `isActive` (BOOLEAN, default: true)
  - `agentToken` (TEXT, nullable UNIQUE; 32-byte hex bearer credential — never returned in list endpoints)
  - `agentTokenCreatedAt` (TIMESTAMPTZ, nullable)
  - `agentEnabled` (BOOLEAN, default: false; kill switch enforcing 401 when disabled)
  - `whatsappPhone` (TEXT, nullable; digits-only practitioner WhatsApp phone e.g. `918699381887`)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **Indexes**:
    - `doctors_organization_id_idx` on (`organization_id`)
    - `doctors_org_phone_idx` on (`organization_id`, `phone_e164`)
    - `doctors_org_whatsapp_phone_idx` on (`organization_id`, `whatsapp_phone`)
    - `doctors_org_primary_branch_idx` on (`organization_id`, `primary_branch_id`)
    - `doctors_agent_token_uidx` (UNIQUE) on (`agent_token`) WHERE `agent_token IS NOT NULL`
    - `doctors_org_user_unique_idx` (UNIQUE) on (`organization_id`, `user_id`) WHERE `user_id IS NOT NULL`
- **`doctor_branch_assignments`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, ON DELETE CASCADE, Indexed)
  - `doctorId` (UUID, FK -> doctors.id, ON DELETE CASCADE)
  - `branchId` (UUID, FK -> branches.id, ON DELETE CASCADE, Indexed)
  - `assignmentMode` (ENUM: `PRIMARY`, `ON_DEMAND`, `SCHEDULED_VISITS`, `ROSTERED_SUPPORT`, `OUTSTATION`, `UNAVAILABLE`)
  - `allowedAppointmentTypeCodes` (JSONB `string[]`, default `[]`, optional per-branch procedure scope)
  - `minNoticeHours` (INTEGER, default: 0)
  - `isActive` (BOOLEAN, default: true)
  - `notes` (TEXT, nullable)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **Unique Compound Index**: `doctor_branch_assignments_org_doc_branch_uidx` on (`organization_id`, `doctor_id`, `branch_id`)

### 2b. `branches` (`db/schema/branches.ts`)
Multi-branch clinic locations covering Primary daily clinics and Outstation camp sites.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, ON DELETE CASCADE, Indexed)
- `name` (TEXT, NOT NULL)
- `branchCode` (TEXT, NOT NULL; unique per org via `branches_org_code_unique_idx`)
- `branchType` (ENUM: `PRIMARY`, `OUTSTATION`, default: `'PRIMARY'`)
- `isPrimary` (BOOLEAN, default: false)
- `gstin`, `stateCode`, `addressLine1`, `addressLine2`, `city`, `pincode`, `phone`, `email`
- `wabaPhoneNumber` (TEXT, nullable; indexed via `branches_org_waba_phone_idx`), `wabaPhoneNumberId` (TEXT, nullable)
- `timezone` (TEXT, default: `'Asia/Kolkata'`)
- `operatingHoursJson` (JSONB: Mon–Sun `{ start, end, enabled }`)
- `advanceBookingWindowDays` (INTEGER, default: 30; e.g. 21 for Outstation 3-week advance windows)
- `visitsPerMonth` (INTEGER, nullable; e.g. 2 for Outstation camps)
- `printHeaderConfig` (JSONB, nullable)
- `isActive` (BOOLEAN, default: true)
- `createdAt`, `updatedAt` (TIMESTAMPTZ)

### 2c. `appointment_types` (`db/schema/appointment-types.ts`)
Configurable clinical appointment types encoding exact slot durations, post-slot buffers, branch restrictions, practitioner rules, and clinical pre-registration/referral gates.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, ON DELETE CASCADE, Indexed)
- `code` (TEXT, NOT NULL; unique per org via `appointment_types_org_code_uidx`)
- `name` (TEXT, NOT NULL)
- `category` (ENUM: `CONSULTATION`, `THERAPY`, `REHABILITATION`, `PROSTHESIS`, `DIAGNOSTIC`, `FOLLOW_UP`, `OUTSTATION`, `WALK_IN`)
- `durationMinutes` (INTEGER, default: 30)
- `durationMaxMinutes` (INTEGER, nullable, e.g. 60 for 45–60 min sessions)
- `bufferAfterMinutes` (INTEGER, default: 0, e.g. 15 min post-slot buffer)
- `allowedBranchIds` (JSONB `string[]`, default `[]`; empty = all active branches)
- `practitionerRule` (ENUM: `ANY_AVAILABLE`, `PREFERRED`, `REQUIRED`, `SPECIFIC_LIST`)
- `allowedDoctorIds` (JSONB `string[]`, default `[]`)
- `preferredDoctorId` (UUID, nullable FK -> doctors.id, ON DELETE SET NULL)
- `preRegMode` (ENUM: `NONE`, `REQUIRED`, `AUTO`)
- `requiresReferral` (BOOLEAN, default: false)
- `requiresExistingPatient` (BOOLEAN, default: false)
- `allowExistingOrReferral` (BOOLEAN, default: false)
- `requiresDoctorApproval` (BOOLEAN, default: false)
- `defaultTariffId` (UUID, nullable FK -> service_tariffs.id, ON DELETE SET NULL)
- `notes` (TEXT, nullable)
- `displayOrder` (INTEGER, default: 0)
- `isActive` (BOOLEAN, default: true)
- `createdAt`, `updatedAt` (TIMESTAMPTZ)

### 3. `doctor_schedules`, `doctor_slot_blocks`, `monthly_visit_calendars` & `clinic_holidays` (`db/schema/schedules.ts`)
Weekly consultation hours, calendar leave/break blocks, monthly visiting practitioner calendars, and clinic/branch holidays & emergency closures.
- **`doctor_schedules`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, Indexed)
  - `doctorId` (UUID, FK -> doctors.id, Indexed)
  - `branchId` (UUID, nullable FK -> branches.id, ON DELETE SET NULL, Indexed)
  - `dayOfWeek` (SMALLINT, 0=Sun to 6=Sat)
  - `startTime` (TEXT, HH:mm 24h)
  - `endTime` (TEXT, HH:mm 24h)
  - `slotDurationMins` (INTEGER, default: 15)
  - `isActive` (BOOLEAN, default: true)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **Check Constraint**: `CHECK (start_time < end_time)`
- **`doctor_slot_blocks`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, Indexed)
  - `doctorId` (UUID, FK -> doctors.id, Indexed)
  - `branchId` (UUID, nullable FK -> branches.id, ON DELETE SET NULL, Indexed; null = blocks all branches)
  - `startAt` (TIMESTAMPTZ, NOT NULL)
  - `endAt` (TIMESTAMPTZ, NOT NULL)
  - `reason` (TEXT, nullable)
  - `createdVia` (TEXT: 'WEB' | 'WHATSAPP', default: 'WEB')
  - `createdByUserId` (UUID, nullable FK -> user.id)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **Index**: `doctor_slot_blocks_org_doc_range_idx` on (`organization_id`, `doctor_id`, `start_at`, `end_at`)
- **`monthly_visit_calendars`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, ON DELETE CASCADE, Indexed)
  - `doctorId` (UUID, FK -> doctors.id, ON DELETE CASCADE)
  - `branchId` (UUID, FK -> branches.id, ON DELETE CASCADE)
  - `calendarMonth` (TEXT, `YYYY-MM`, Indexed)
  - `visitType` (ENUM: `SCHEDULED_VISIT`, `OUTSTATION`)
  - `visitDatesJson` (JSONB array of `{ date, startTime?, endTime?, slotDurationMins?, status: 'ACTIVE' | 'CANCELLED', cancellationReason?, cancelledAt?, notes? }`)
  - `status` (ENUM: `DRAFT`, `PUBLISHED`, `CANCELLED`, default: `'DRAFT'`)
  - `publishedAt` (TIMESTAMPTZ, nullable; tracks 1st-of-month publish SLA)
  - `publishedByUserId`, `cancelledByUserId` (UUID, nullable FK -> user.id)
  - `cancelledAt` (TIMESTAMPTZ, nullable), `cancellationReason` (TEXT, nullable), `notes` (TEXT, nullable)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **Unique Index**: `monthly_visit_calendars_org_doc_branch_month_uidx` on (`organization_id`, `doctor_id`, `branch_id`, `calendar_month`)
- **`clinic_holidays`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, ON DELETE CASCADE, Indexed)
  - `branchId` (UUID, nullable FK -> branches.id, ON DELETE CASCADE; null = clinic-wide national public holiday)
  - `holidayDate` (TEXT, `YYYY-MM-DD`, Indexed)
  - `name` (TEXT, NOT NULL)
  - `holidayType` (ENUM: `NATIONAL_PUBLIC`, `BRANCH_CLOSURE`, `EMERGENCY_CLOSURE`, default: `'BRANCH_CLOSURE'`)
  - `isEmergency` (BOOLEAN, default: false)
  - `reason` (TEXT, nullable), `isActive` (BOOLEAN, default: true), `createdByUserId` (UUID, nullable FK -> user.id)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **Partial Unique Indexes**:
    - `clinic_holidays_org_global_date_uidx` on (`organization_id`, `holiday_date`) WHERE `branch_id IS NULL AND is_active = true`
    - `clinic_holidays_org_branch_date_uidx` on (`organization_id`, `branch_id`, `holiday_date`) WHERE `branch_id IS NOT NULL AND is_active = true`

### 4. `medicine_master` & `service_tariffs` (`db/schema/catalog.ts`)
Standard clinic formulary and procedure charge master with `pg_trgm` GIN indexes.
- **`medicine_master`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, Indexed)
  - `brandName` (TEXT, NOT NULL)
  - `genericName` (TEXT, NOT NULL)
  - `strength` (TEXT, nullable)
  - `form` (ENUM: `TABLET`, `CAPSULE`, `SYRUP`, `INJECTION`, `DROPS`, `OINTMENT`, `OTHER`)
  - `defaultDosage` (TEXT, nullable)
  - `defaultFrequency` (ENUM: `OD`, `BD`, `TDS`, `SOS`)
  - `defaultDurationDays` (INTEGER, nullable)
  - `isActive` (BOOLEAN, default: true)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **GIN Indexes**:
    - `medicine_master_brand_trgm_idx` USING gin (`brand_name` gin_trgm_ops)
    - `medicine_master_generic_trgm_idx` USING gin (`generic_name` gin_trgm_ops)
- **`service_tariffs`**:
  - `id` (UUID, PK)
  - `organizationId` (UUID, FK -> organizations.id, Indexed)
  - `billingEntityId` (UUID, nullable FK -> billing_entities.id, ON DELETE SET NULL)
  - `name` (TEXT, NOT NULL)
  - `category` (ENUM: `CONSULTATION`, `LAB`, `PROCEDURE`, `DIAGNOSTIC`, `OTHER`)
  - `price` (NUMERIC(10,2), NOT NULL)
  - `taxRate` (NUMERIC(5,2), default: '0.00')
  - `hsnSacCode` (TEXT, nullable)
  - `isActive` (BOOLEAN, default: true)
  - `createdAt`, `updatedAt` (TIMESTAMPTZ)
  - **GIN Index**: `service_tariffs_name_trgm_idx` USING gin (`name` gin_trgm_ops)

### 5. `prescriptions` (`db/schema/prescriptions.ts`)
Electronic outpatient prescriptions with mandatory Human-In-The-Loop approval.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, Indexed)
- `appointmentId` (UUID, nullable FK -> appointments.id)
- `doctorId` (UUID, FK -> doctors.id, Indexed)
- `patientId` (UUID, FK -> patients.id, Indexed)
- `status` (ENUM: `DRAFT`, `APPROVED`, default: 'DRAFT')
- `rawTranscript` (TEXT, nullable, voice dictation or copilot transcription)
- `chiefComplaint` (TEXT, nullable)
- `diagnosis` (TEXT, nullable)
- `itemsJson` (JSONB: medicineId, brandName, genericName, dosage, frequency, durationDays, instructions)
- `followUpDate` (TIMESTAMPTZ, nullable)
- `approvedByUserId` (UUID, nullable FK -> user.id)
- `approvedAt` (TIMESTAMPTZ, nullable)
- `createdAt`, `updatedAt` (TIMESTAMPTZ)

### 6. `webhook_outbox` (`db/schema/outbox.ts`)
Transactional outbox decoupling database commits from synchronous third-party HTTP delivery.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, Indexed)
- `eventType` (TEXT, NOT NULL)
- `payloadJson` (JSONB, NOT NULL)
- `status` (ENUM: `PENDING`, `PROCESSING`, `SENT`, `FAILED`, `FAILED_PERMANENT`, default: 'PENDING')
- `attempts` (INTEGER, default: 0)
- `maxAttempts` (INTEGER, default: 5)
- `nextRetryAt` (TIMESTAMPTZ, nullable)
- `lastError` (TEXT, nullable)
- `externalMessageId` (TEXT, nullable; Hermes WhatsApp messageId)
- `sentAt` (TIMESTAMPTZ, nullable)
- `createdAt`, `updatedAt` (TIMESTAMPTZ)
- **Partial Index**: `webhook_outbox_status_retry_idx` on (`status`, `next_retry_at`) WHERE `status IN ('PENDING', 'FAILED')`

### 7. `ai_audit_logs` (`db/schema/ai-audit.ts`)
Strict governance and token telemetry audit trail. Zero PHI / zero raw audio logged.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, Indexed)
- `traceId` (TEXT, Indexed)
- `channel` (ENUM: `WEB_COPILOT`, `WHATSAPP`, `VOICE_DOGRAH`)
- `actorRole` (TEXT, nullable)
- `actorId` (TEXT, nullable)
- `actionType` (TEXT, NOT NULL)
- `model` (TEXT, nullable)
- `toolCallsJson` (JSONB: tool names and sanitized args)
- `latencyMs` (INTEGER, nullable)
- `tokensIn` (INTEGER, default: 0)
- `tokensOut` (INTEGER, default: 0)
- `estimatedCostUsd` (NUMERIC(10,6), default: '0.000000')
- `status` (ENUM: `SUCCESS`, `ERROR`, `BLOCKED`)
- `errorCode` (TEXT, nullable)
- `createdAt` (TIMESTAMPTZ)
- `updatedAt` (TIMESTAMPTZ)

### 8. `patients` (`db/schema/patients.ts`)
Universal patient master file with longitudinal clinical identifiers, age-band classification, referral governance, communication consent, reschedule flagging, and duplicate merge support.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, Indexed)
- `branchId` (UUID, nullable FK -> branches.id)
- `uhid` (TEXT, UNIQUE, e.g. `UHID-2026-000001`)
- `fullName` (TEXT, NOT NULL)
- `gender` (ENUM: `male`, `female`, `other`)
- `dateOfBirth` (TEXT, YYYY-MM-DD)
- `age` (INTEGER)
- `ageGroup` (ENUM: `PAEDIATRIC`, `ADULT`, `SENIOR`, auto-classified from DOB/Age `<18`, `18–59`, `>=60`)
- `phone` (TEXT, NOT NULL)
- `phoneE164` (TEXT, nullable)
- `bloodGroup` (ENUM: `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`)
- `referralSource` (ENUM: `WALK_IN`, `WHATSAPP`, `PHONE`, `WEBSITE`, `GOOGLE`, `JUSTDIAL`, `DOCTOR_REFERRAL`, `SOCIAL_MEDIA`, nullable)
- `referringDoctorName` (TEXT, conditional mandatory when `referralSource = 'DOCTOR_REFERRAL'`)
- `referringClinicName` (TEXT, nullable), `specialRequirements` (TEXT, nullable)
- `communicationConsent` (BOOLEAN, nullable; `communicationConsentAt` TIMESTAMPTZ)
- `source` (TEXT, default: `'web'`, e.g. `'whatsapp_agent'` for patients created via doctor WhatsApp bookings)
- `isFrequentRescheduler` (BOOLEAN, default: false; `rescheduleCount90d` INTEGER, `frequentRescheduleFlaggedAt` TIMESTAMPTZ)
- `mergedIntoPatientId` (UUID, nullable self-tombstone after duplicate merge)
- `allergies` (JSONB string list; entries from the OPD allergy pop-up keep their details in the text, for example `"Penicillin (drug, severe: facial swelling)"`, read with `lib/allergies.ts`), `chronicConditions` (JSONB)

### 8b. `agent_audit_log` (`db/schema/audit.ts`)
Rate-limiting & immutable write audit log for doctor-facing `/api/agent/*` operations and `/api/internal/doctor-agent-tokens` (`agent_token_sync`).
- `id` (UUID, PK), `organizationId` (UUID, nullable FK -> organizations.id, ON DELETE CASCADE)
- `doctorId` (UUID, nullable FK -> doctors.id, ON DELETE CASCADE — `NULL` for system-level `agent_token_sync` rows)
- `action` (TEXT, NOT NULL; e.g. `GET_ME`, `CREATE_APPOINTMENT`, `CREATE_BLOCK`, `CANCEL_APPOINTMENT`, `agent_token_sync`)
- `payloadJson` (JSONB, nullable), `ipAddress` (TEXT, nullable), `createdAt` (TIMESTAMPTZ, Indexed with `doctorId`)
- `isFrequentRescheduler` (BOOLEAN, default: `false`), `rescheduleCount90d` (INTEGER, default: `0`), `frequentRescheduleFlaggedAt` (TIMESTAMPTZ, nullable)
- `mergedIntoPatientId` (UUID, nullable; tombstone link after duplicate merge, indexed via `patients_org_merged_idx`)
- `allergies` (JSONB)
- `chronicConditions` (JSONB)
- `createdAt`, `updatedAt` (TIMESTAMPTZ)
- **Phone Lookup Index**: `patients_org_phone_e164_idx` on (`organization_id`, `phone_e164`)
- **Partial Composite Unique Index**: `patients_org_phone_name_uidx` on (`organization_id`, `phone_e164`, `lower(trim(full_name))`) WHERE `phone_e164 IS NOT NULL AND merged_into_patient_id IS NULL` (allows multiple family members/patients with different names to share a mobile number while strictly preventing duplicate same-name + same-phone records).

### 9. `appointments` & `appointment_reschedules` (`db/schema/appointments.ts`)
Outpatient appointments with contiguous duration+buffer occupancy locking, practitioner approval workflow, duration override audit columns, referral governance, 14-step lifecycle timestamps, Therapy/Rehab continuity reschedule approvals, and write idempotency.
- `id` (UUID, PK)
- `organizationId` (UUID, FK -> organizations.id, Indexed)
- `branchId` (UUID, nullable FK -> branches.id)
- `appointmentTypeId` (UUID, nullable FK -> appointment_types.id, ON DELETE SET NULL)
- `durationMinutes` (INTEGER, nullable), `bufferMinutes` (INTEGER, default: 0)
- `patientId` (UUID, FK -> patients.id), `doctorId` (UUID, FK -> doctors.id)
- `department` (TEXT), `tokenNumber` (INTEGER), `appointmentDate` (TEXT, YYYY-MM-DD), `timeSlot` (TEXT, HH:mm)
- `slotStart` (TIMESTAMPTZ, nullable), `slotEnd` (TIMESTAMPTZ, nullable; includes `durationMinutes + bufferMinutes` occupancy)
- `source` (ENUM: `WEB`, `WHATSAPP`, `VOICE_DOGRAH`, default: 'WEB')
- `visitType` (ENUM: `ON_CENTRE`, `TELECOMMUNICATION`, default: `'ON_CENTRE'`, indexed via `appointments_org_visit_type_idx`)
- `bookingChannel` (ENUM: `WEB`, `WHATSAPP`, `PHONE_IVR`, `WEBSITE`, `WALK_IN`, `GOOGLE`, `JUSTDIAL`, `SOCIAL_MEDIA`, `VOICE_DOGRAH`, default: `'WEB'`)
- `enquiryTicketId` (UUID, nullable at column level; automatically populated by `AppointmentDomainService.createAppointment` with a `CONVERTED` `enquiry_tickets` record when omitted), `waitlistEntryId` (UUID, nullable), `idempotencyKey` (TEXT, nullable)
- `status` (ENUM: `pending_approval`, `scheduled`, `arrived`, `in_consultation`, `completed`, `cancelled`, `no_show`)
- `approvalStatus` (ENUM: `NOT_REQUIRED`, `PENDING`, `APPROVED`, `REJECTED`, default: `'NOT_REQUIRED'`)
- `approvedByUserId` (UUID, nullable FK -> user.id), `approvedAt` (TIMESTAMPTZ, nullable), `approvalNotes` (TEXT, nullable)
- `cancellationReason` (TEXT, nullable), `isLateCancellation` (BOOLEAN, default: `false`)
- `durationOverrideMinutes` (INTEGER, nullable), `durationOverrideByUserId` (UUID, nullable FK -> user.id), `durationOverrideReason` (TEXT, nullable)
- `hasReferral` (BOOLEAN, default: `false`), `referralSource` (TEXT), `referringDoctorName` (TEXT), `referringClinicName` (TEXT), `referralNotes` (TEXT), `communicationConsent` (BOOLEAN, default: `true`)
- **14-Step Lifecycle Fields**: `confirmedAt`, `confirmationSentAt`, `confirmationChannelsJson`, `preVisitFormStatus` (`NOT_REQUIRED` | `PENDING` | `SENT` | `SUBMITTED`), `preVisitFormToken`, `preVisitFormSentAt`, `preVisitFormSubmittedAt`, `preVisitFormDataJson`, `reminder48hSentAt`, `reminder2hSentAt`, `arrivalRecordedAt`, `checkInCompletedAt`, `checkInWaitMinutes`, `consultationNotes`, `diagnosisSummary`, `treatmentPlan`, `recommendedFollowUpDate`, `recommendedFollowUpTypeCode`, `followUpAppointmentId`, `thankYouSentAt`, `feedbackSurveyDueAt`, `feedbackSurveySentAt`, `noShowFlaggedAt`, `noShowOutreachSentAt`
- **Reschedule Continuity Fields**: `rescheduleCount` (INTEGER), `rescheduleApprovalStatus` (`NOT_REQUIRED` | `PENDING` | `APPROVED` | `REJECTED`), `pendingRescheduleJson` (JSONB), `rescheduleApprovedByUserId`, `rescheduleApprovedAt`
- **Recurring Care Plan Series (`0009_appointment_series.sql`)**: `seriesId` (`UUID`), `sessionNumber` (`INTEGER`), `totalSessions` (`INTEGER`), indexed via `appointments_org_series_idx` (`organization_id`, `series_id`). Series management keeps `sessionNumber` stable when sessions are cancelled (gaps allowed), updates `totalSessions` on every row when a plan is extended, and links all sessions to the single series enquiry ticket. Since `0012_care_plans.sql`, `series_id` references `care_plans.id` (`appointments_series_id_care_plans_fk`, `ON DELETE SET NULL`). Since `0013_appointment_session_notes.sql`, `sessionNotes` (`session_notes` TEXT, nullable) stores an optional per-session note for multi-session therapy / care plan appointments.
- `priority` (ENUM: `normal`, `urgent`, `emergency`), `consultationFee` (NUMERIC(10,2)), `isPaid` (BOOLEAN), `createdAt`, `updatedAt` (TIMESTAMPTZ)
- **Partial Unique Concurrency Index**:
  `appointments_doctor_slot_concurrency_idx` on (`organization_id`, `doctor_id`, `slot_start`)
  WHERE `status IN ('pending_approval', 'scheduled', 'arrived', 'in_consultation') AND slot_start IS NOT NULL`
- **Partial Unique Idempotency Index**:
  `appointments_idempotency_key_idx` on (`organization_id`, `idempotency_key`)
  WHERE `idempotency_key IS NOT NULL`
- **Daily Token Uniqueness Index (`0011_appointment_token_uniqueness.sql`)**:
  `appointments_org_date_token_uidx` on (`organization_id`, `appointment_date`, `token_number`)
  (migration renumbers only dates that already contain duplicate tokens, ordered by `created_at, id`, before creating the index)
- **`appointment_reschedules`**: Rolling 90-day audit log of every reschedule (`id`, `organizationId`, `appointmentId`, `patientId`, `oldDate`, `oldTimeSlot`, `newDate`, `newTimeSlot`, `isLateReschedule`, `requiresPractitionerApproval`, `approvedByUserId`, `initiatedByUserId`, `reason`, `createdAt`).

### 9a-2. `care_plans` (`db/schema/care-plans.ts`, migration `0012_care_plans.sql`)
First-class multi-session therapy / rehabilitation / follow-up care plans with package billing and OPD therapy linkage. For scheduled plans, `care_plans.id` equals `appointments.series_id`; plans created from an OPD consultation start as `DRAFT` with zero sessions until reception schedules them.
- `id` (UUID PK), `organizationId` (UUID FK -> organizations.id, ON DELETE CASCADE, Indexed), `branchId` (nullable FK -> branches.id), `patientId` (UUID FK -> patients.id), `doctorId` (UUID FK -> doctors.id), `appointmentTypeId` (nullable FK -> appointment_types.id)
- `department` (TEXT), `planName` (TEXT), `diagnosis` (TEXT, nullable), `notes` (TEXT, nullable)
- `status` (`DRAFT` | `ACTIVE` | `COMPLETED` | `CANCELLED`, default `DRAFT`), `totalSessions` (INTEGER, default 0), `completedSessions` (INTEGER, default 0), `cancelledSessions` (INTEGER, default 0)
- `startDate`, `endDate` (TEXT `YYYY-MM-DD`, nullable), `recurrencePattern` (`DAILY` | `WEEKLY` | `WEEKDAYS` | `ALTERNATE` | `CUSTOM_DATES`, nullable)
- **Package Billing**: `packagePrice` (NUMERIC(12,2), default 0), `amountPaid` (NUMERIC(12,2), default 0), `billingStatus` (`NOT_BILLED` | `INVOICED` | `PARTIALLY_PAID` | `PAID` | `VOID`, default `NOT_BILLED`), `invoiceId` (UUID FK -> invoices.id, ON DELETE SET NULL)
- **Clinical Source Linkage**: `source` (`DIRECT` | `OPD_PRESCRIPTION` | `OPD_CONSULTATION`, default `DIRECT`), `prescriptionId` (UUID FK -> prescriptions.id), `opdConsultationId` (UUID FK -> opd_consultations.id), `enquiryTicketId` (UUID FK -> enquiry_tickets.id), `therapiesJson` (JSONB `PrescriptionTherapyItem[]`, default `[]`)
- `createdByUserId` (UUID FK -> user.id), `createdAt`, `updatedAt` (TIMESTAMPTZ)
- **Indexes**: `care_plans_org_idx`, `care_plans_org_branch_idx`, `care_plans_org_patient_idx`, `care_plans_org_doctor_idx`, `care_plans_org_status_idx`, `care_plans_org_invoice_idx`
- **Lifecycle Sync**: `AppointmentDomainService` creates the plan row atomically in `createRecurringAppointments` (or activates an existing `DRAFT` plan when `carePlanId` is supplied) and recomputes `status`, `totalSessions`, `completedSessions`, `cancelledSessions`, `startDate`, `endDate` inside the same transaction on session updates, `cancelSeries` and `extendSeries`. `OpdDomainService` auto-creates a `DRAFT` plan (idempotent per consultation) when an OPD consultation is finalized with `therapiesJson`. Migration `0012_care_plans.sql` backfills existing `appointments.series_id` groups into `care_plans`.
- **Plans from the General OPD form**: `therapies_json` entries may have `fromOpd` (written by a Plan & Management row, which keeps them up to date) and `withdrawnAt` (the doctor took it back). A plan that is not billed or booked is then `CANCELLED`. Otherwise it stays as it is and reception is told. `prescriptions.therapies_json` uses `fromOpd` in the same way. An invoice line points to its plan with `carePlanId`: issuing the bill sets `invoice_id`, voiding it clears it. No migration is needed.

### 9b. `enquiry_tickets` (`db/schema/enquiry-tickets.ts`)
Step 1 omnichannel intake tickets (no bookings outside CRM) with after-hours & missed-call SLA tracking.
- `id` (UUID PK), `organizationId` (UUID FK -> organizations.id, Indexed), `branchId` (nullable FK -> branches.id)
- `ticketNumber` (TEXT, e.g. `ENQ-2026-123456`; unique per org via `enquiry_tickets_org_number_uidx`)
- `channel` (`WHATSAPP`, `PHONE_IVR`, `WEBSITE`, `WALK_IN`, `GOOGLE`, `JUSTDIAL`, `SOCIAL_MEDIA`, `VOICE_DOGRAH`)
- `patientId`, `patientName`, `phone`, `phoneE164`, `preferredAppointmentTypeId`, `preferredDoctorId`, `preferredDate`, `chiefComplaint`, `referralSource`, `referringDoctorName`
- `status` (`OPEN`, `CALLBACK_DUE`, `IN_PROGRESS`, `CONVERTED`, `WAITLISTED`, `CLOSED_LOST`)
- `isAfterHours` (BOOLEAN), `isMissedCall` (BOOLEAN), `slaCallbackDueAt` (TIMESTAMPTZ), `callbackCompletedAt` (TIMESTAMPTZ), `appointmentId` (UUID), `waitlistEntryId` (UUID), `createdAt`, `updatedAt`.

### 9c. `waitlist_entries` (`db/schema/waitlist.ts`)
Branch waitlist & 2-hour auto-cascade offer queue.
- `id` (UUID PK), `organizationId` (UUID FK -> organizations.id, Indexed), `branchId` (UUID FK -> branches.id), `patientId` (UUID FK -> patients.id)
- `appointmentTypeId` (nullable FK), `preferredDoctorId` (nullable FK)
- `preferredDateStart`, `preferredDateEnd` (`YYYY-MM-DD`), `preferredTimeWindow` (`ANY`, `MORNING`, `AFTERNOON`, `EVENING`), `priority` (`normal`, `urgent`, `emergency`), `channel`, `enquiryTicketId`, `hasReferral`, `referralSource`, `referringDoctorName`
- `status` (`WAITING`, `OFFERED`, `CONFIRMED`, `EXPIRED`, `CANCELLED`)
- **2-Hour Offer Tracking**: `offeredAppointmentDate`, `offeredTimeSlot`, `offeredSlotStart`, `offeredSlotEnd`, `offeredDoctorId`, `offeredFromAppointmentId`, `offerSentAt`, `offerExpiresAt`, `offerReplyCode`, `confirmedAppointmentId`, `confirmedAt`, `cascadeAttemptCount`
- **Partial Index**: `waitlist_entries_offer_expiry_idx` on (`status`, `offer_expires_at`) WHERE `status = 'OFFERED'`.

### 10. `invoices`, `payments` & `billing_entities` (`db/schema/billing.ts`, `db/schema/billing-entities.ts`)
- **`billing_entities`**: Multi-entity / sister billing organizations under one clinic tenant (e.g., `Visual Eyez` [`VE`, non-GST `exempt`] and `Re Vision` [`RV`, GST `exclude`]). Columns: `id` (UUID PK), `organizationId` (UUID FK -> organizations.id, ON DELETE CASCADE), `name`, `legalName`, `code` (unique per org via `billing_entities_org_code_uidx`), `invoicePrefix`, `nextInvoiceSeq` (INTEGER, incremented atomically in transactions), `logoUrl`, `isGstEnabled` (BOOLEAN, default `false`), `defaultGstMode` (`exempt` | `exclude` | `include`), `gstin`, `stateCode` (default `'09'`), `addressLine1`, `addressLine2`, `city`, `pincode`, `phone`, `email`, `bannerTitle`, `isDefault`, `isActive`, `sortOrder`, `createdAt`, `updatedAt`. Indexed on `(organization_id, is_active)` via `billing_entities_org_active_idx`, with partial unique index `billing_entities_org_default_uidx` on `(organization_id) WHERE is_default = true AND is_active = true`.
- **`invoices`**: `id`, `organizationId` (FK, Indexed), `branchId` (FK), `billingEntityId` (nullable FK -> billing_entities.id, ON DELETE SET NULL, indexed via `invoices_org_entity_idx`), `billingEntitySnapshotJson` (immutable JSONB snapshot of entity header/logo/GSTIN/address at invoice creation), `patientId` (FK), `appointmentId` (nullable FK -> appointments.id), `billerId` (FK), `invoiceNumber` (UNIQUE per org, e.g. `VE-2026-0001` / `RV-2026-0001`), `status` (ENUM: `DRAFT`, `ISSUED`, `PAID`, `VOID`, default: 'ISSUED'), `invoiceType`, `items` (JSONB), `subtotal`, `taxTotal`, `discountTotal`, `grandTotal`, `amountPaid`, `balanceDue`, `paymentStatus`.
- **`payments`**: `id`, `organizationId` (FK, Indexed), `receiptNumber`, `invoiceId` (FK), `patientId` (FK), `collectedBy`, `amount`, `paymentMode`.

### 11. `print_settings` (`db/schema/print-settings.ts`)
- **`print_settings`**: `id` (UUID PK), `organizationId` (UUID FK -> organizations.id, Indexed), `templateType` (TEXT: `opd_treatment`, `opd_case_paper`, `opd_consent_form`, `ipd_document`, `ipd_treatment`, `ipd_initial_assessment`, `lab_order`, `opd_billing`, `thermal_print`), `title`, `pageSize` (`A4`, `A5`, `3in`), `marginTop`, `marginBottom`, `marginLeft`, `marginRight` (Inches), `columnType` (`single`, `double`), `columnWidth` (10-100%), `fontSize` (8-15 pt), `lineSpacing` (0-10 pt), `fontFamily`, `displayHeader`, `displayFooter`, `includeLogo`, `displayDoctorDetails`, `displaySignature`, `patientKinSignature`, `displayBarcode`, `displayDateTime`, `displayVitals`, `displayPatientDetailsInColumns`, `headerHeight`, `headerImageUrl`, `footerImageUrl`, `footerText`, `billHeader`, `receiptHeader`, `depositHeader`, `refundHeader`, `displayOperatorName`, `displayHsnCode`, `displayGstNumber`, `hsnCodeLabel`, `printOrderJson` (JSONB), `visibleFieldsJson` (JSONB), `customConfigJson` (JSONB), `createdAt`, `updatedAt`.
- **Unique Compound Index**: `print_settings_org_template_uidx` on (`organization_id`, `template_type`) ensures at most one customized configuration per template per clinic tenant.

### 12. `opd_consultations` (`db/schema/clinical.ts`, Migration `0008_opd_reason_workups.sql`)
Reason-driven outpatient consultation and specialty workup records:
- `id` (UUID PK), `consultationNumber` (TEXT UNIQUE, e.g. `OPD-2026-A1B2C3`)
- `organizationId` (UUID FK -> organizations.id, Indexed), `branchId` (nullable FK -> branches.id), `patientId` (UUID FK -> patients.id), `doctorId` (nullable FK -> profiles.id), `doctorRecordId` (nullable FK -> doctors.id), `appointmentId` (nullable FK -> appointments.id)
- `consultationDate` (`YYYY-MM-DD`)
- `workupReason` (TEXT: `ORTHOPTICS_BV`, `MYOPIA_CASE_SHEET`, `RGP_LENS`, `SCLERAL_LENS`, `SOFT_CONTACT_LENS`, `GENERAL_OPD`)
- `workupDataJson` (JSONB: validated against discriminated Zod schemas per `workupReason`)
- `status` (`DRAFT` | `FINALIZED`), `finalizedAt` (TIMESTAMPTZ, nullable)
- **Indexes**: `opd_consultations_organization_id_idx` (`organization_id`), `opd_consultations_org_appt_idx` (`organization_id`, `appointment_id`), `opd_consultations_org_patient_idx` (`organization_id`, `patient_id`).

- **Saving from two computers**: a save may carry `expectedUpdatedAt`, the `updated_at` its edits started from. It is checked under an advisory lock per appointment and form, so an older version never replaces a newer one.

### 12d. `test_orders` (`db/schema/test-orders.ts`, Migration `0017_test_orders.sql`)
- One test that a doctor ordered on the General OPD form of a visit: `id`, `organizationId`, `branchId?`, `patientId`, `appointmentId`, `consultationId?`, `doctorId?`, `testName`, `testKey` (the name in lower case, for comparing), `status` (`ORDERED` | `BILLED` | `CANCELLED`), `invoiceId?`, `orderedByUserId?`, `orderedAt`, `billedAt?`, `cancelledAt?`, `createdAt`, `updatedAt`.
- Unique on (`organization_id`, `appointment_id`, `test_key`), so saving a form again never orders a test twice. A test that the doctor takes back after it was billed stays `BILLED` with `cancelledAt` set.
- An invoice line points to a prescribed medicine with `prescriptionId` and `prescriptionItem` (its position in `prescriptions.items_json`) in `invoices.items`. There is no table for this: the status of a medicine is read from the bills that are not `VOID`. Approved prescriptions cannot change, so the position stays right.
- An invoice line points to its test with `testOrderId` in `invoices.items`. Issuing the bill sets `BILLED`, voiding it frees the test.
- RLS is on without policies. Until the migration is applied forms save as before, without orders or alerts.

### 12c. `eva_conversations` (`db/schema/eva-conversations.ts`, Migration `0016_eva_conversations.sql`)
- One conversation of one person with EVA: `id` (UUID, made in the browser), `organizationId`, `userId`, `patientId?` (CASCADE), `appointmentId?` (SET NULL), `title` (the first request), `contentJson` (`evaConversationContentSchema`: `messages`, the open `tab`, and `bill` with what is not saved in a bill yet), `messageCount`, `hasUnsavedBill`, `createdAt`, `updatedAt`.
- The forms, prescriptions and bills themselves are not copied here. A message holds only a reference to them (`forms`), and their state is read from their own tables each time.
- Index on (`organization_id`, `user_id`, `updated_at`). RLS is on without policies, like the other clinic tables, so only the server reads it. Until the migration is applied the API answers `503 NOT_SET_UP` and conversations last until the browser tab is refreshed.

### 12b. `patient_documents`, `patient_document_files` & `opd_rx_drafts` (`db/schema/patient-documents.ts`, Migration `0015_patient_documents_and_drafts.sql`)
- **`patient_documents`**: `id`, `organizationId`, `branchId` (the visit's, else the patient's), `patientId`, `appointmentId?`, `title`, `category` (`lab` | `radiology` | `prescription` | `clinical_photo` | `other`), `notes?`, `mimeType` (read from the content), `sizeBytes`, `sha256` (the same file is kept once per patient), `uploadedByUserId`, `uploadedByName`, `createdAt`, `removedAt?`, `removedByUserId?`. Removing hides a document, the file is kept.
- **`patient_document_files`**: `documentId` (PK), `organizationId`, `content` (BYTEA, at most 9 MB). A separate table, so that lists never load the files.
- **`opd_rx_drafts`**: the prescription that is being written. `appointmentId` (PK), `organizationId`, `draftJson` (`rxDraftSchema`), `updatedByUserId`, `updatedAt`. The row is deleted when it becomes a prescription.
- The three tables have row level security on and no policy, so only the app's own connection reads them.
- The migration also adds `audit_logs_org_time_idx`, `invoices_org_created_idx` and `payments_org_time_idx` for Reports and Audit Logs.
- **Apply it to a database before using these features.** Until then the documents and draft routes answer `503 NOT_SET_UP`; OPD forms, breaks, reports and the audit log work without it.

### 13. `staff_profiles` & `staff_access_controls` (`db/schema/staff.ts`)
- **`staff_profiles`**: `id` (UUID PK), `organizationId` (FK), `memberId` (FK -> `member.id`, unique per org), `userId` (FK -> `user.id`), `employeeCode`, `fullName`, `designation`, `department`, `phone`, `alternatePhone`, `gender`, `dateOfBirth`, `joiningDate`, `address`, `city`, `state`, `pincode`, `emergencyContactName`, `emergencyContactPhone`, `qualification`, `registrationNumber`, `notes`, `isActive`, `createdAt`, `updatedAt`.
- **`staff_access_controls`**: `id` (UUID PK), `organizationId` (FK), `memberId` (FK -> `member.id`, unique per org), `userId` (FK -> `user.id`), `allowedPages` (JSONB `string[]`), `dataScopeMode` (`ALL_BRANCHES` | `ASSIGNED_BRANCHES`), `allowedBranchIds` (JSONB `string[]`), `canAccessAllClinicPatients` (BOOLEAN), `controls` (JSONB operational flags), `loginEnabled` (BOOLEAN kill-switch), `updatedBy`, `createdAt`, `updatedAt`.

### 14. `notification_templates` & `notification_triggers` (`db/schema/notifications.ts`)
Clinic-configurable WhatsApp message templates and smart event triggers:
- **`notification_templates`**: `id` (UUID PK), `organizationId` (FK -> `organizations.id`), `templateKey` (TEXT, unique per org via `notification_templates_org_key_uidx`), `category` (`APPOINTMENT` | `DOCTOR_ALERT` | `CLINICAL_RX` | `BILLING` | `REMINDER_FOLLOWUP` | `WAITLIST_ENQUIRY`), `label`, `description`, `recipientType` (`PATIENT` | `DOCTOR` | `STAFF`), `metaTemplateName`, `language` (default `'en'`), `headerText`, `bodyTemplate`, `footerText`, `availableVariables` (JSONB `string[]`), `isActive`, `updatedBy`, `createdAt`, `updatedAt`.
- **`notification_triggers`**: `id` (UUID PK), `organizationId` (FK -> `organizations.id`), `eventType` (TEXT, unique per org via `notification_triggers_org_event_uidx`), `category`, `label`, `description`, `isEnabled` (BOOLEAN), `isCore` (BOOLEAN), `channels` (JSONB `string[]`, default `["WHATSAPP"]`), `recipientRole` (`PATIENT` | `DOCTOR` | `BOTH`), `delayMinutes` (INTEGER), `respectQuietHours` (BOOLEAN), `templateKey`, `updatedBy`, `createdAt`, `updatedAt`.

### 15. `webhook_outbox` & `ai_audit_logs` (`db/schema/outbox.ts`, `db/schema/ai-audit.ts`)
- **`webhook_outbox`**: `id` (UUID PK), `organizationId` (FK), `eventType`, `payloadJson` (JSONB), `status` (`PENDING` | `PROCESSING` | `SENT` | `FAILED` | `FAILED_PERMANENT`), `attempts`, `maxAttempts`, `nextRetryAt`, `lastError`, `externalMessageId`, `sentAt`, `createdAt`, `updatedAt` (with partial retry index on `PENDING`/`FAILED`).
- **`ai_audit_logs`**: `id` (UUID PK), `organizationId` (FK), `userId`, `channel` (`WEB_COPILOT` | `WHATSAPP` | `VOICE_DOGRAH`), `taskType`, `model`, `promptVersion`, `inputTokens`, `outputTokens`, `latencyMs`, `status`, `createdAt` (strictly zero raw transcripts or PII).

---

## 3. Concurrency & Integrity Invariants

1. **Atomic Doctor Slot Concurrency**: Two active appointments can never be scheduled for the same doctor at the same slot start time under the same organization. Overlapping inserts fail atomically with PostgreSQL error `23505`. When an appointment transitions to `cancelled` or `no_show`, the slot is freed immediately for re-booking.
2. **External Write Idempotency**: All booking channels (Web, WhatsApp, Voice Dograh) can pass an `idempotency_key`. Retried webhook requests or network replays are rejected with code `23505` to prevent duplicate patient records or double-charging.
3. **Mandatory Tenant Scoping**: Every table has a NOT NULL `organization_id` foreign key referencing `organizations.id` with `ON DELETE CASCADE` and an explicit index.
4. **Per-Clinic & Per-Branch Composite Uniqueness**: All business sequence identifiers are unique **per organization** (never globally) so multiple clinics never collide: `(organization_id, uhid)` on `patients`, `(organization_id, invoice_number)` on `invoices`, `(organization_id, receipt_number)` on `payments`, `(organization_id, consultation_number)` on `opd_consultations`, `(organization_id, admission_number)` on `ipd_admissions`, `(organization_id, code)` on `hospital_services`, and `(organization_id, branch_id, sku)` on `inventory_items`.
5. **Multi-Branch Foreign Keys & Composite Indexes**: Branch-scoped operational tables (`patients`, `appointments`, `opd_consultations`, `prescriptions`, `invoices`, `payments`, `webhook_outbox`, `staff_notifications`, `enquiry_tickets`, `whatsapp_messages`, `audit_logs`, `wards`, `ipd_admissions`, `inventory_items`, `hospital_services`, `profiles`) carry UUID `branch_id` FKs referencing `branches.id` and composite `(organization_id, branch_id)` B-Tree indexes for fast branch-isolated queries. `staff_notifications` enforces UUID FKs on `organization_id`, `branch_id`, `recipient_user_id`, `sender_user_id`, `patient_id`, and `appointment_id`.


---

## Clinical Consent & Follow-Up Forms (`db/schema/forms.ts`)

- **`clinical_form_templates`**: Tenant-scoped (`organization_id`) digital templates for 7 Informed Consent forms (ASD/ADHD, Vision Rehab/Low Vision, Myopia Management, NSBVA Adult, NSBVA Children, TBI/ABI, Visual Snow Syndrome) and 6 Follow-Up satisfaction & symptom survey forms (Amblyopia, Vision Rehab, NSBVA Adult, NSBVA Children, TBI/ABI, VSS). Includes `linked_appointment_type_codes` for auto-matching, `requires_signature`, `requires_guardian_if_minor`, `version`, and `is_active`.
- **`patient_form_submissions`**: Tenant-scoped record of every sent/signed form link. Stores **only `token_hash` (SHA-256)** of the 256-bit CSPRNG public token, `expires_at` (default 14 days), `status` (`PENDING` | `SUBMITTED` | `EXPIRED` | `REVOKED`), `template_version`, immutable `template_snapshot_json`, `responses_json`, `assistance_mode` (`SELF` | `ASSISTED`), `signer_name`, `signer_relation` (`SELF` | `PARENT` | `GUARDIAN`), `is_minor_at_signing`, optional guide/facilitator fields, strictly sanitized `signature_svg`, `content_hash_sha256`, `signed_at`, `submitted_ip`, `submitted_user_agent`, `send_on_approval`, and `whatsapp_outbox_id`.

### Therapy Slots & Stations (`db/schema/therapy.ts` & `appointments`)
- **`therapy_slot_configs`**: Per-branch (`branch_id` NOT NULL) or org-default (`branch_id` NULL) therapy scheduling configuration (`start_time` default `09:40`, `closing_time` default `18:45`, `slot_duration_minutes` default `45`, `station_count` default `6`, `station_labels_json`, `active_days_json`, `is_active`). Unique partial indexes on `(organization_id, branch_id)` and `(organization_id) WHERE branch_id IS NULL`.
- **`appointments` therapy columns**: Added `therapy_station_number` (`integer`, nullable `1..N`), `therapy_slot_end_time` (`text`, `HH:mm`), `therapy_follow_up_date` (`text`, `YYYY-MM-DD`), and `therapy_remarks` (`text`).
- **Concurrency Indexes**: Updated `appointments_doctor_slot_concurrency_idx` to apply only when `therapy_station_number IS NULL` (so parallel `S1..S6+` therapy sessions can share a supervising doctor), and added `appointments_therapy_station_concurrency_uidx` on `(organization_id, branch_id, appointment_date, time_slot, therapy_station_number)` for active therapy bookings.
