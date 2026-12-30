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

function hasPage(access: EvaAccessSnapshot, pageKey: string): boolean {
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
      return hasAnyPage(access, ["appointments", "opd", "dashboard", "copilot"])
        ? { allowed: true }
        : deny("Appointments access is not enabled for your account.");

    case "list_enquiries":
    case "list_waitlist":
      return hasPage(access, "appointments")
        ? { allowed: true }
        : deny("Appointments/Enquiries access is not enabled for your account.");

    case "prepare_followup_booking":
    case "CONFIRM_BOOK_FOLLOWUP":
      if (!hasAnyPage(access, ["appointments", "opd", "patients", "copilot"])) {
        return deny("Appointments module is not enabled for your account.");
      }
      return hasControl(access, "canManageAppointments")
        ? { allowed: true }
        : deny("Managing appointments is disabled in your Staff Access settings.");

    case "prepare_appointment_status_update":
    case "CONFIRM_APPOINTMENT_STATUS":
    case "preview_block_doctor_slot":
    case "CONFIRM_BLOCK_SLOT":
      if (!hasAnyPage(access, ["appointments", "opd", "copilot"])) {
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
      return hasAnyPage(access, ["patients", "opd", "appointments", "billing", "copilot"])
        ? { allowed: true }
        : deny("Patient records access is not enabled for your account.");

    case "prepare_register_patient":
    case "CONFIRM_REGISTER_PATIENT":
      if (!hasAnyPage(access, ["patients", "appointments", "opd", "copilot"])) {
        return deny("Patients module is not enabled for your account.");
      }
      return hasControl(access, "canCreatePatients")
        ? { allowed: true }
        : deny("Registering new patients is disabled in your Staff Access settings.");

    case "prepare_update_patient":
    case "CONFIRM_UPDATE_PATIENT":
      if (!hasAnyPage(access, ["patients", "opd", "copilot"])) {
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
      if (!hasAnyPage(access, ["billing", "opd", "patients", "copilot"])) {
        return deny("Billing access is not enabled for your account.");
      }
      return hasControl(access, "canViewFinancials") || hasControl(access, "canIssueInvoices")
        ? { allowed: true }
        : deny("Viewing financial records is disabled in your Staff Access settings.");

    case "prefill_opd_billing":
      // Bills are prepared on the Billing page, so that page must be enabled.
      if (!hasPage(access, "billing")) {
        return deny("Billing page is not enabled in your Staff Access settings.");
      }
      if (!hasControl(access, "canIssueInvoices")) {
        return deny("Issuing bills is disabled in your Staff Access settings.");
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
        (args?.activeTab === "create" || args?.prefillInvoice) &&
        !hasControl(access, "canIssueInvoices")
      ) {
        return deny("Issuing invoices is disabled in your Staff Access settings.");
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
      if (!hasAnyPage(access, ["opd", "copilot"])) {
        return deny("OPD/Copilot module is not enabled for your account.");
      }
      return { allowed: true };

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
      if (args?.modal === "billing" && !hasControl(access, "canIssueInvoices") && !hasControl(access, "canViewFinancials")) {
        return deny("Billing controls are disabled in your Staff Access settings.");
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
    case "search_catalog":
    case "get_clinic_summary":
    case "list_staff_members":
    case "prepare_staff_notification":
    case "CONFIRM_NOTIFY_STAFF":
    case "navigate_to_page":
      return { allowed: true };

    default:
      return deny(`Tool '${toolName}' is not permitted.`);
  }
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
