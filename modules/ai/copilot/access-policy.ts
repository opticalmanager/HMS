import type { StaffOperationalControls } from "@/db/schema/staff";

/**
 * Client- and server-safe snapshot of a staff member's effective panel access
 * from `staffAccessControls` / `getStaffAccessContext()` / `useStaffAccess()`.
 *
 * IMPORTANT: Do NOT import `server-only` modules here.
 */
export interface EvaAccessSnapshot {
  role: string;
  allowedPages: string[];
  controls: Partial<StaffOperationalControls>;
  dataScopeMode?: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  allowedBranchIds?: string[];
  canAccessAllClinicPatients?: boolean;
}

export interface EvaToolAccessResult {
  allowed: boolean;
  reason?: string;
}

export function hasPage(access: EvaAccessSnapshot, pageKey: string): boolean {
  if (access.role === "owner") return true;
  if (pageKey === "notifications") return true;
  return access.allowedPages.includes(pageKey);
}

function hasAnyPage(access: EvaAccessSnapshot, pageKeys: string[]): boolean {
  if (access.role === "owner") return true;
  return pageKeys.some((k) => hasPage(access, k));
}

function hasControl(
  access: EvaAccessSnapshot,
  controlKey: keyof StaffOperationalControls
): boolean {
  if (access.role === "owner") return true;
  return access.controls?.[controlKey] === true;
}

function deny(reason: string): EvaToolAccessResult {
  return { allowed: false, reason };
}

/**
 * Single source of truth mapping every Eva AI tool (and confirmation action)
 * strictly to the user's panel-granted `allowedPages` + `controls` flags.
 *
 * A staff member's role/designation label NEVER overrides what is explicitly
 * granted or restricted in their Staff Access panel (only `owner` bypasses,
 * matching `lib/auth-guard.ts`).
 *
 * The `copilot` page opens Eva itself. It never stands in for the page an action belongs
 * to, except for `patch_active_draft`, which edits the draft on Eva's own page.
 */
export function canUseEvaTool(
  toolName: string,
  access: EvaAccessSnapshot | null | undefined,
  args?: Record<string, unknown>
): EvaToolAccessResult {
  if (!access) {
    return deny("Staff access profile is unavailable.");
  }

  if (access.role === "owner") {
    return { allowed: true };
  }

  if (!hasControl(access, "canUseAiCopilot")) {
    return deny("Eva AI Copilot is disabled in your Staff Access settings.");
  }

  switch (toolName) {
    // --- Appointments / Queue / Schedule ---
    case "get_today_queue":
    case "list_appointments":
    case "get_available_slots":
      return hasAnyPage(access, ["appointments", "opd", "dashboard"])
        ? { allowed: true }
        : deny("Appointments access is not enabled for your account.");

    case "list_enquiries":
    case "list_waitlist":
      return hasPage(access, "appointments")
        ? { allowed: true }
        : deny("Appointments/Enquiries access is not enabled for your account.");

    case "prepare_followup_booking":
    case "CONFIRM_BOOK_FOLLOWUP":
      // The same pages as the booking form needs.
      if (!hasAnyPage(access, ["appointments", "opd"])) {
        return deny("Appointments module is not enabled for your account.");
      }
      return hasControl(access, "canManageAppointments")
        ? { allowed: true }
        : deny("Managing appointments is disabled in your Staff Access settings.");

    case "prepare_appointment_status_update":
    case "prepare_reschedule_appointment":
    case "CONFIRM_RESCHEDULE_APPOINTMENT":
    case "CONFIRM_APPOINTMENT_STATUS":
      if (!hasAnyPage(access, ["appointments", "opd"])) {
        return deny("Appointments module is not enabled for your account.");
      }
      return hasControl(access, "canManageAppointments")
        ? { allowed: true }
        : deny("Managing appointments & schedules is disabled in your Staff Access settings.");

    case "preview_block_doctor_slot":
    case "CONFIRM_BLOCK_SLOT":
      if (!hasPage(access, "appointments")) {
        return deny("Appointments module is not enabled for your account.");
      }
      return hasControl(access, "canManageAppointments")
        ? { allowed: true }
        : deny("Managing appointments & schedules is disabled in your Staff Access settings.");

    case "prepare_create_enquiry":
    case "CONFIRM_CREATE_ENQUIRY":
      if (!hasPage(access, "appointments")) {
        return deny("Appointments module is not enabled for your account.");
      }
      return hasControl(access, "canManageAppointments")
        ? { allowed: true }
        : deny("Managing appointments & enquiries is disabled in your Staff Access settings.");

    case "control_appointments_page":
      if (!hasPage(access, "appointments")) {
        return deny("Appointments page is not enabled in your Staff Access settings.");
      }
      if (args?.openBooking && !hasControl(access, "canManageAppointments")) {
        return deny("Booking appointments is disabled in your Staff Access settings.");
      }
      return { allowed: true };

    // --- Patients ---
    case "search_patients":
    case "get_patient_full_record":
      return hasAnyPage(access, ["patients", "opd", "appointments", "billing"])
        ? { allowed: true }
        : deny("Patient records access is not enabled for your account.");

    case "open_patient_profile":
      return hasPage(access, "patients")
        ? { allowed: true }
        : deny("Patients page is not enabled in your Staff Access settings.");

    case "prepare_register_patient":
    case "CONFIRM_REGISTER_PATIENT":
      if (!hasAnyPage(access, ["patients", "appointments", "opd"])) {
        return deny("Patients module is not enabled for your account.");
      }
      return hasControl(access, "canCreatePatients")
        ? { allowed: true }
        : deny("Registering new patients is disabled in your Staff Access settings.");

    case "prepare_update_patient":
    case "CONFIRM_UPDATE_PATIENT":
      if (!hasAnyPage(access, ["patients", "opd"])) {
        return deny("Patients module is not enabled for your account.");
      }
      return hasControl(access, "canEditPatients")
        ? { allowed: true }
        : deny("Editing patient demographics is disabled in your Staff Access settings.");

    case "control_patients_page":
      if (!hasPage(access, "patients")) {
        return deny("Patients page is not enabled in your Staff Access settings.");
      }
      if (args?.openRegister && !hasControl(access, "canCreatePatients")) {
        return deny("Registering new patients is disabled in your Staff Access settings.");
      }
      return { allowed: true };

    // --- Billing & Financials ---
    case "list_patient_invoices":
      if (!hasAnyPage(access, ["billing", "opd", "patients"])) {
        return deny("Billing access is not enabled for your account.");
      }
      return hasControl(access, "canViewFinancials") || hasControl(access, "canIssueInvoices")
        ? { allowed: true }
        : deny("Viewing financial records is disabled in your Staff Access settings.");

    case "prefill_opd_billing":
      // Eva only fills the bill, so the Billing page is enough. Issuing it is a button on
      // that page, and the server checks `canIssueInvoices` there.
      if (!hasPage(access, "billing")) {
        return deny("Billing page is not enabled in your Staff Access settings.");
      }
      if (
        typeof args?.discountPercent === "number" &&
        args.discountPercent > 0 &&
        !hasControl(access, "canGiveDiscounts")
      ) {
        return deny("Applying invoice discounts is disabled in your Staff Access settings.");
      }
      return { allowed: true };

    case "control_billing_page":
      if (!hasPage(access, "billing")) {
        return deny("Billing page is not enabled in your Staff Access settings.");
      }
      if (
        Number((args?.prefillInvoice as { discountPercent?: number } | undefined)?.discountPercent) > 0 &&
        !hasControl(access, "canGiveDiscounts")
      ) {
        return deny("Applying invoice discounts is disabled in your Staff Access settings.");
      }
      return { allowed: true };

    // --- OPD Clinical & Prescriptions ---
    case "select_opd_patient":
      return hasPage(access, "opd")
        ? { allowed: true }
        : deny("OPD Clinical page is not enabled in your Staff Access settings.");

    case "switch_or_add_opd_workup":
    case "patch_opd_workup":
    case "save_opd_workup":
      return hasPage(access, "opd")
        ? { allowed: true }
        : deny("OPD Clinical page is not enabled in your Staff Access settings.");

    case "prefill_opd_prescription":
      return hasPage(access, "opd")
        ? { allowed: true }
        : deny("OPD Clinical page is not enabled in your Staff Access settings.");

    case "patch_active_draft":
      return hasAnyPage(access, ["opd", "copilot"])
        ? { allowed: true }
        : deny("OPD/Copilot drafting is not enabled for your account.");

    case "open_opd_modal": {
      if (!hasPage(access, "opd")) {
        return deny("OPD Clinical page is not enabled in your Staff Access settings.");
      }
      if (args?.modal === "billing" && !hasPage(access, "billing")) {
        return deny("Billing page is not enabled in your Staff Access settings.");
      }
      return { allowed: true };
    }

    // --- Inventory / Optical Stock ---
    case "control_inventory_page":
      if (!hasPage(access, "inventory")) {
        return deny("Inventory page is not enabled in your Staff Access settings.");
      }
      if (args?.openGrn && !hasControl(access, "canManageInventory")) {
        return deny("Managing inventory/GRN is disabled in your Staff Access settings.");
      }
      return { allowed: true };

    // --- General Clinic / Navigation / Staff Notifications ---
    case "get_clinic_summary":
      return hasAnyPage(access, ["dashboard", "appointments", "opd", "reports"])
        ? { allowed: true }
        : deny("Clinic summary is not enabled for your account.");

    case "search_catalog":
    case "list_staff_members":
    case "prepare_staff_notification":
    case "CONFIRM_NOTIFY_STAFF":
    case "navigate_to_page":
    // The page that is open is only known when the tool runs, so `executeCopilotTool`
    // checks it there.
    case "fill_screen_fields":
      return { allowed: true };

    default:
      return deny(`Tool '${toolName}' is not permitted.`);
  }
}

/**
 * Drops the parts of Eva's background context that belong to pages this person does not
 * have, so the assistant cannot read them out.
 */
export function limitContextToAccess<
  T extends { queue: unknown[]; selectedPatient: unknown | null },
>(ctx: T, access: EvaAccessSnapshot | null | undefined): T {
  if (!access) return ctx;
  const seesQueue = canUseEvaTool("get_today_queue", access).allowed;
  const seesPatients = canUseEvaTool("search_patients", access).allowed;
  if (seesQueue && seesPatients) return ctx;
  return {
    ...ctx,
    queue: seesQueue ? ctx.queue : [],
    selectedPatient: seesPatients ? ctx.selectedPatient : null,
  };
}

/**
 * Returns true if the caller's branch scope restricts queries to `allowedBranchIds`.
 */
export function isBranchScopedAccess(access?: EvaAccessSnapshot | null): {
  isRestricted: boolean;
  allowedBranchIds: string[];
} {
  if (!access || access.role === "owner") {
    return { isRestricted: false, allowedBranchIds: [] };
  }
  const branchRestricted =
    access.dataScopeMode === "ASSIGNED_BRANCHES" ||
    access.canAccessAllClinicPatients === false;
  if (!branchRestricted) {
    return { isRestricted: false, allowedBranchIds: [] };
  }
  return {
    isRestricted: true,
    allowedBranchIds: Array.isArray(access.allowedBranchIds) ? access.allowedBranchIds : [],
  };
}
