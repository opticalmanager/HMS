import type { EvaPageContext } from "@/modules/ai/copilot/tool-registry";

export interface EvaStarterPrompt {
  label: string;
  prompt: string;
  kind: "voice" | "chat";
}

export interface EvaStarterPromptOptions {
  pathname: string;
  pageContext?: EvaPageContext | null;
  role?: string | null;
  allowedPages?: string[];
}

function canOpenPage(pageKey: string, role?: string | null, allowedPages?: string[]): boolean {
  if (!allowedPages || allowedPages.length === 0) return true;
  if (role === "owner") return true;
  if (pageKey === "notifications") return true;
  return allowedPages.includes(pageKey);
}

/**
 * Returns up to 4 role- and route-aware starter prompts for Eva Floating Chat
 * and Eva Voice Dock. Never emits a chip for a route missing from `allowedPages`
 * or an action outside the user's role.
 */
export function getEvaStarterPrompts(options: EvaStarterPromptOptions): EvaStarterPrompt[] {
  const { pathname, pageContext, role, allowedPages } = options;
  const r = (role || "").toLowerCase();
  const isClinical = r === "owner" || r === "admin" || r === "doctor";
  const canBill =
    r === "owner" || r === "admin" || r === "branch_incharge" || r === "receptionist" || r === "doctor";
  const canManagePatients =
    r === "owner" || r === "admin" || r === "branch_incharge" || r === "doctor" || r === "receptionist";
  const canBookAppointments = canManagePatients;
  const canCreateEnquiry =
    r === "owner" || r === "admin" || r === "branch_incharge" || r === "receptionist";

  const chips: EvaStarterPrompt[] = [];

  if (pathname.startsWith("/opd")) {
    if (isClinical && pageContext?.activeWorkupStatus !== "FINALIZED") {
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
    if (isClinical) {
      chips.push({
        label: "Open Rx",
        prompt: "Open Prescription modal",
        kind: "voice",
      });
    }
    if (pageContext?.activePatientName) {
      chips.push({
        label: "Patient summary",
        prompt: `Summarize ${pageContext.activePatientName}'s history and allergies`,
        kind: "chat",
      });
    }
    if (canBill && canOpenPage("billing", role, allowedPages)) {
      chips.push({
        label: "Open Billing",
        prompt: "Open Billing modal",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/appointments")) {
    if (canOpenPage("appointments", role, allowedPages)) {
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
    }
    if (canBookAppointments && canOpenPage("patients", role, allowedPages)) {
      chips.push({
        label: "Register patient",
        prompt: "Register a new patient",
        kind: "chat",
      });
    }
    if (canCreateEnquiry) {
      chips.push({
        label: "New enquiry",
        prompt: "Log a new patient enquiry",
        kind: "chat",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/patients")) {
    chips.push({
      label: "Search patient",
      prompt: "Search patients by name or phone",
      kind: "chat",
    });
    if (canManagePatients) {
      chips.push({
        label: "Register patient",
        prompt: "Register a new patient",
        kind: "chat",
      });
    }
    if (canBookAppointments && canOpenPage("appointments", role, allowedPages)) {
      chips.push({
        label: "Book follow-up",
        prompt: "Check open slots for tomorrow",
        kind: "chat",
      });
    }
    if (canOpenPage("opd", role, allowedPages)) {
      chips.push({
        label: "Open OPD",
        prompt: "Open OPD console",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  if (pathname.startsWith("/billing")) {
    if (canBill) {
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
    if (canOpenPage("opd", role, allowedPages)) {
      chips.push({
        label: "Open OPD",
        prompt: "Open OPD console",
        kind: "voice",
      });
    }
    if (canOpenPage("appointments", role, allowedPages)) {
      chips.push({
        label: "Appointments",
        prompt: "Open Appointments page",
        kind: "voice",
      });
    }
    return chips.slice(0, 4);
  }

  // Default dashboard / other CRM routes
  if (canOpenPage("appointments", role, allowedPages)) {
    chips.push({
      label: "Today's queue",
      prompt: "Show today's appointments and queue",
      kind: "chat",
    });
  }
  if (canOpenPage("opd", role, allowedPages)) {
    chips.push({
      label: "Open OPD",
      prompt: "Open OPD console",
      kind: "voice",
    });
  }
  if (canBill && canOpenPage("billing", role, allowedPages)) {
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
