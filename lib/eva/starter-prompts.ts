import type { EvaPageContext } from "@/modules/ai/copilot/tool-registry";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";

export interface EvaStarterPrompt {
  label: string;
  prompt: string;
  kind: "voice" | "chat";
}

export interface EvaStarterPromptOptions {
  pathname: string;
  pageContext?: EvaPageContext | null;
  access?: EvaAccessSnapshot | null;
}

function hasPage(pageKey: string, access?: EvaAccessSnapshot | null): boolean {
  if (!access) return false;
  if (access.role === "owner") return true;
  if (pageKey === "notifications") return true;
  return access.allowedPages.includes(pageKey);
}

function hasCtrl(
  controlKey: keyof NonNullable<EvaAccessSnapshot["controls"]>,
  access?: EvaAccessSnapshot | null
): boolean {
  if (!access) return false;
  if (access.role === "owner") return true;
  return access.controls?.[controlKey] === true;
}

/**
 * Returns up to 4 starter prompts strictly aligned to the user's panel-granted
 * `allowedPages` and `controls` (never branching on designation/role strings).
 */
export function getEvaStarterPrompts(options: EvaStarterPromptOptions): EvaStarterPrompt[] {
  const { pathname, pageContext, access } = options;
  if (!access) return [];

  const canOpd = hasPage("opd", access);
  const canAppointments = hasPage("appointments", access);
  const canPatients = hasPage("patients", access);
  const canBilling = hasPage("billing", access);
  const canInventory = hasPage("inventory", access);

  const canCreatePatients = hasCtrl("canCreatePatients", access);
  const canManageAppointments = hasCtrl("canManageAppointments", access);
  const canIssueInvoices = hasCtrl("canIssueInvoices", access);
  const canViewFinancials = hasCtrl("canViewFinancials", access);
  const canManageInventory = hasCtrl("canManageInventory", access);

  const chips: EvaStarterPrompt[] = [];

  if (pathname.startsWith("/opd") && canOpd) {
    if (pageContext?.activeWorkupStatus !== "FINALIZED") {
      chips.push({
        label: "Add Myopia Sheet",
        prompt: "Add Myopia Case Sheet",
        kind: "voice",
      });
      chips.push({
        label: "Add Orthoptics",
        prompt: "Add Orthoptics BV form",
        kind: "voice",
      });
    }
    chips.push({
      label: "Open Rx",
      prompt: "Open Prescription modal",
      kind: "voice",
    });
    if (pageContext?.activePatientName) {
      chips.push({
        label: "Patient summary",
        prompt: `Summarize ${pageContext.activePatientName}'s history and allergies`,
        kind: "chat",
      });
    }
    if (canBilling && canIssueInvoices) {
      chips.push({
        label: "Open Billing",
        prompt: "Open Billing modal",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/appointments") && canAppointments) {
    chips.push({
      label: "Today's queue",
      prompt: "Who is in today's OPD queue?",
      kind: "chat",
    });
    chips.push({
      label: "Open slots",
      prompt: "Check available slots for tomorrow",
      kind: "chat",
    });
    if (canPatients && canCreatePatients) {
      chips.push({
        label: "Register patient",
        prompt: "Register a new patient",
        kind: "chat",
      });
    }
    if (canManageAppointments) {
      chips.push({
        label: "New enquiry",
        prompt: "Log a new patient enquiry",
        kind: "chat",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/patients") && canPatients) {
    chips.push({
      label: "Search patient",
      prompt: "Search patients by name or phone",
      kind: "chat",
    });
    if (canCreatePatients) {
      chips.push({
        label: "Register patient",
        prompt: "Register a new patient",
        kind: "chat",
      });
    }
    if (canAppointments && canManageAppointments) {
      chips.push({
        label: "Book follow-up",
        prompt: "Check open slots for tomorrow",
        kind: "chat",
      });
    }
    if (canOpd) {
      chips.push({
        label: "Open OPD",
        prompt: "Open OPD console",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/billing") && canBilling) {
    if (canViewFinancials || canIssueInvoices) {
      chips.push({
        label: "Unpaid invoices",
        prompt: "Show pending and partially paid invoices",
        kind: "chat",
      });
    }
    chips.push({
      label: "Clinic summary",
      prompt: "Give me today's clinic summary",
      kind: "chat",
    });
    if (canOpd) {
      chips.push({
        label: "Open OPD",
        prompt: "Open OPD console",
        kind: "voice",
      });
    }
    if (canAppointments) {
      chips.push({
        label: "Appointments",
        prompt: "Open Appointments page",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/inventory") && canInventory) {
    chips.push({
      label: "Low stock items",
      prompt: "Filter low stock items",
      kind: "voice",
    });
    if (canManageInventory) {
      chips.push({
        label: "Receive stock",
        prompt: "Open GRN stock-in modal",
        kind: "voice",
      });
    }
    if (canBilling) {
      chips.push({
        label: "Open Billing",
        prompt: "Open Billing page",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  // Default dashboard / other permitted routes
  if (canAppointments) {
    chips.push({
      label: "Today's queue",
      prompt: "Show today's appointments and queue",
      kind: "chat",
    });
  }
  if (canOpd) {
    chips.push({
      label: "Open OPD",
      prompt: "Open OPD console",
      kind: "voice",
    });
  }
  if (canBilling && (canViewFinancials || canIssueInvoices)) {
    chips.push({
      label: "Pending bills",
      prompt: "Show pending invoices",
      kind: "chat",
    });
  }
  chips.push({
    label: "Clinic summary",
    prompt: "Give me today's clinic summary",
    kind: "chat",
  });
  return chips.slice(0, 4);
}
