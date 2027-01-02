import { z } from "zod";
import type { ClinicRole } from "@/lib/auth-permissions";
import type { StaffOperationalControls } from "@/db/schema/staff";

export interface StaffPageDefinition {
  key: string;
  label: string;
  href: string;
  description: string;
}

export const STAFF_PAGE_CATALOG: StaffPageDefinition[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    href: "/dashboard",
    description: "Clinic KPIs, daily queue overview, and performance metrics",
  },
  {
    key: "copilot",
    label: "AI Copilot",
    href: "/dashboard/copilot",
    description: "Doctor AI voice dictation, HITL prescription drafts, and clinical chat",
  },
  {
    key: "notifications",
    label: "Notifications",
    href: "/notifications",
    description: "Personal staff @mention inbox and patient handoff alerts",
  },
  {
    key: "appointments",
    label: "Appointments",
    href: "/appointments",
    description: "Slot booking, queue tokens, enquiries, and waitlist cascade",
  },
  {
    key: "patients",
    label: "Patients",
    href: "/patients",
    description: "Patient directory, MRD records, clinical history, and WhatsApp outreach",
  },
  {
    key: "opd",
    label: "OPD Clinical",
    href: "/opd",
    description: "OPD consultations, vitals recording, and e-prescriptions",
  },
  {
    key: "historical_entry",
    label: "Historical Entry",
    href: "/historical-entry",
    description: "Scan physical files with AI, verify backdated OPD forms, and save records",
  },
  {
    key: "billing",
    label: "Billing & Invoicing",
    href: "/billing",
    description: "OPD invoices, GST calculation, split payments, and receipts",
  },
  {
    key: "inventory",
    label: "Pharmacy Stock",
    href: "/inventory",
    description: "Medicine stock levels, batches, expiry alerts, and dispensing",
  },
  {
    key: "reports",
    label: "Reports & Analytics",
    href: "/reports",
    description: "Revenue analytics, GST reports, and clinic throughput exports",
  },
  {
    key: "whatsapp",
    label: "WhatsApp Alerts",
    href: "/whatsapp",
    description: "Automated WhatsApp reminders, templates, and message logs",
  },
  {
    key: "staff",
    label: "Staff & Doctors",
    href: "/staff",
    description: "Staff directory, doctor profiles, availability, and access controls",
  },
  {
    key: "audit_logs",
    label: "Audit Logs",
    href: "/audit-logs",
    description: "Who changed what: patients, appointments, bills, and staff access",
  },
  {
    key: "settings",
    label: "System Settings",
    href: "/settings",
    description: "Clinic profile, branches, schedules, catalog, printouts, and team",
  },
];

export const ALL_STAFF_PAGE_KEYS = STAFF_PAGE_CATALOG.map((p) => p.key);

export interface StaffControlDefinition {
  key: keyof StaffOperationalControls;
  label: string;
  description: string;
  category: "Clinical & Patient Data" | "Billing & Financials" | "Operations & Security";
}

export const STAFF_CONTROL_CATALOG: StaffControlDefinition[] = [
  {
    key: "canCreatePatients",
    label: "Register New Patients",
    description: "Create new patient MRD records and demographics",
    category: "Clinical & Patient Data",
  },
  {
    key: "canEditPatients",
    label: "Edit Patient Demographics",
    description: "Update patient phone, address, ABHA, and profile fields",
    category: "Clinical & Patient Data",
  },
  {
    key: "canDeletePatients",
    label: "Delete / Merge Patients",
    description: "Merge duplicate MRDs or archive patient records",
    category: "Clinical & Patient Data",
  },
  {
    key: "canManageAppointments",
    label: "Manage Appointments & Queue",
    description: "Book, reschedule, cancel, and override appointment slots",
    category: "Clinical & Patient Data",
  },
  {
    key: "canApprovePrescriptions",
    label: "Sign & Approve Prescriptions",
    description: "Finalize clinical e-prescriptions and OPD notes",
    category: "Clinical & Patient Data",
  },
  {
    key: "canExportData",
    label: "Export Reports & Patient Lists",
    description: "Download CSV/PDF exports from reports and registers",
    category: "Clinical & Patient Data",
  },
  {
    key: "canViewFinancials",
    label: "View Revenue & Financial Totals",
    description: "See clinic collection totals, GST summaries, and billing KPIs",
    category: "Billing & Financials",
  },
  {
    key: "canIssueInvoices",
    label: "Issue Bills & Collect Payments",
    description: "Generate invoices, thermal receipts, and record payments",
    category: "Billing & Financials",
  },
  {
    key: "canGiveDiscounts",
    label: "Apply Invoice Discounts",
    description: "Grant fee concessions or promotional discounts on bills",
    category: "Billing & Financials",
  },
  {
    key: "canVoidOrRefundBills",
    label: "Void Invoices & Process Refunds",
    description: "Cancel finalized bills or issue credit refunds",
    category: "Billing & Financials",
  },
  {
    key: "canManageInventory",
    label: "Manage Pharmacy Stock",
    description: "Add inward stock, adjust batches, and dispense medicines",
    category: "Operations & Security",
  },
  {
    key: "canUseAiCopilot",
    label: "Use Doctor AI Copilot",
    description: "Access AI dictation, smart extraction, and clinical assistant",
    category: "Operations & Security",
  },
  {
    key: "canSendWhatsapp",
    label: "Send WhatsApp Notifications",
    description: "Trigger manual or template WhatsApp messages to patients",
    category: "Operations & Security",
  },
  {
    key: "canManageStaff",
    label: "Manage Staff & Access Controls",
    description: "Create staff accounts, edit permissions, and reset credentials",
    category: "Operations & Security",
  },
];

export const staffOperationalControlsSchema = z.object({
  canCreatePatients: z.boolean(),
  canEditPatients: z.boolean(),
  canDeletePatients: z.boolean(),
  canExportData: z.boolean(),
  canManageAppointments: z.boolean(),
  canViewFinancials: z.boolean(),
  canIssueInvoices: z.boolean(),
  canVoidOrRefundBills: z.boolean(),
  canGiveDiscounts: z.boolean(),
  canApprovePrescriptions: z.boolean(),
  canManageInventory: z.boolean(),
  canManageStaff: z.boolean(),
  canUseAiCopilot: z.boolean(),
  canSendWhatsapp: z.boolean(),
});

export function getDefaultAccessForRole(role: ClinicRole | string): {
  allowedPages: string[];
  dataScopeMode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  allowedBranchIds: string[];
  canAccessAllClinicPatients: boolean;
  controls: StaffOperationalControls;
  loginEnabled: boolean;
} {
  switch (role) {
    case "owner":
      return {
        allowedPages: [...ALL_STAFF_PAGE_KEYS],
        dataScopeMode: "ALL_BRANCHES",
        allowedBranchIds: [],
        canAccessAllClinicPatients: true,
        loginEnabled: true,
        controls: {
          canCreatePatients: true,
          canEditPatients: true,
          canDeletePatients: true,
          canExportData: true,
          canManageAppointments: true,
          canViewFinancials: true,
          canIssueInvoices: true,
          canVoidOrRefundBills: true,
          canGiveDiscounts: true,
          canApprovePrescriptions: true,
          canManageInventory: true,
          canManageStaff: true,
          canUseAiCopilot: true,
          canSendWhatsapp: true,
        },
      };
    case "admin":
      return {
        allowedPages: ALL_STAFF_PAGE_KEYS.filter((k) => k !== "copilot"),
        dataScopeMode: "ALL_BRANCHES",
        allowedBranchIds: [],
        canAccessAllClinicPatients: true,
        loginEnabled: true,
        controls: {
          canCreatePatients: true,
          canEditPatients: true,
          canDeletePatients: true,
          canExportData: true,
          canManageAppointments: true,
          canViewFinancials: true,
          canIssueInvoices: true,
          canVoidOrRefundBills: true,
          canGiveDiscounts: true,
          canApprovePrescriptions: false,
          canManageInventory: true,
          canManageStaff: true,
          canUseAiCopilot: false,
          canSendWhatsapp: true,
        },
      };
    case "branch_incharge":
      return {
        allowedPages: [
          "dashboard",
          "notifications",
          "appointments",
          "patients",
          "opd",
          "billing",
          "inventory",
          "reports",
          "whatsapp",
          "staff",
        ],
        dataScopeMode: "ASSIGNED_BRANCHES",
        allowedBranchIds: [],
        canAccessAllClinicPatients: true,
        loginEnabled: true,
        controls: {
          canCreatePatients: true,
          canEditPatients: true,
          canDeletePatients: false,
          canExportData: true,
          canManageAppointments: true,
          canViewFinancials: true,
          canIssueInvoices: true,
          canVoidOrRefundBills: false,
          canGiveDiscounts: true,
          canApprovePrescriptions: false,
          canManageInventory: true,
          canManageStaff: false,
          canUseAiCopilot: false,
          canSendWhatsapp: true,
        },
      };
    case "doctor":
      return {
        allowedPages: ["dashboard", "copilot", "notifications", "appointments", "patients", "opd", "staff"],
        dataScopeMode: "ALL_BRANCHES",
        allowedBranchIds: [],
        canAccessAllClinicPatients: true,
        loginEnabled: true,
        controls: {
          canCreatePatients: true,
          canEditPatients: true,
          canDeletePatients: false,
          canExportData: false,
          canManageAppointments: true,
          canViewFinancials: false,
          canIssueInvoices: false,
          canVoidOrRefundBills: false,
          canGiveDiscounts: false,
          canApprovePrescriptions: true,
          canManageInventory: false,
          canManageStaff: false,
          canUseAiCopilot: true,
          canSendWhatsapp: false,
        },
      };
    case "receptionist":
    default:
      return {
        allowedPages: ["dashboard", "notifications", "appointments", "patients", "billing", "whatsapp"],
        dataScopeMode: "ASSIGNED_BRANCHES",
        allowedBranchIds: [],
        canAccessAllClinicPatients: true,
        loginEnabled: true,
        controls: {
          canCreatePatients: true,
          canEditPatients: true,
          canDeletePatients: false,
          canExportData: false,
          canManageAppointments: true,
          canViewFinancials: false,
          canIssueInvoices: true,
          canVoidOrRefundBills: false,
          canGiveDiscounts: false,
          canApprovePrescriptions: false,
          canManageInventory: false,
          canManageStaff: false,
          canUseAiCopilot: false,
          canSendWhatsapp: true,
        },
      };
  }
}

export function getPageKeyForPath(pathname: string | null): string | null {
  if (!pathname) return null;
  if (pathname === "/dashboard") return "dashboard";
  if (
    pathname === "/dashboard/copilot" ||
    pathname.startsWith("/dashboard/copilot/") ||
    pathname === "/copilot"
  ) {
    return "copilot";
  }
  if (pathname === "/therapy-plans" || pathname.startsWith("/therapy-plans/")) {
    return "appointments";
  }
  const match = STAFF_PAGE_CATALOG.find(
    (p) =>
      p.key !== "dashboard" &&
      p.key !== "copilot" &&
      (pathname === p.href || pathname.startsWith(`${p.href}/`))
  );
  return match?.key ?? null;
}

export function getDefaultHrefForAccess(
  allowedPages: string[] | null | undefined,
  role?: string | null
): string | null {
  if (role === "owner") return "/dashboard";
  if (!Array.isArray(allowedPages) || allowedPages.length === 0) return null;
  const firstPage = STAFF_PAGE_CATALOG.find((p) => allowedPages.includes(p.key));
  return firstPage?.href ?? null;
}

/**
 * Maps a REST API path prefix to the set of `allowedPages` module keys that legitimately
 * consume it. Used by server guards to translate an incoming API request into the page
 * permissions that must be present in `staff_access_controls.allowed_pages`.
 *
 * IMPORTANT — "any of" semantics: an endpoint is reachable when the caller holds AT LEAST
 * ONE of the listed pages. Clinic APIs are frequently shared across modules (the patient
 * directory feeds Appointments, Billing, OPD and Copilot; print templates feed Billing and
 * OPD; the drug formulary feeds OPD prescribing), so a strict single-page mapping would
 * break legitimate cross-module workflows. The lists below are derived from the actual
 * client consumers of each endpoint.
 *
 * Entries with an empty `pages` array — and prefixes absent from this table entirely —
 * are RBAC-only. That covers shared lookups (`/api/crm/branches`, `/api/crm/doctors`,
 * `/api/crm/me/*`), the always-on notification inbox (`/api/crm/notifications`), the
 * shell branding lookup (`/api/crm/settings/clinic`), and the @mention picker
 * (`/api/crm/staff/mentions`).
 *
 * Matching is longest-prefix-first so a narrow override (e.g. `/api/crm/staff/mentions`)
 * wins over its broader parent (`/api/crm/staff`).
 */
export interface StaffApiPageMapping {
  prefix: string;
  /** Page keys that may call this endpoint. Empty array = RBAC-only (no page gate). */
  pages: string[];
}

export const STAFF_API_PAGE_KEYS: StaffApiPageMapping[] = [
  // --- Module-exclusive endpoints -------------------------------------------------
  { prefix: "/api/crm/copilot", pages: ["copilot"] },
  { prefix: "/api/crm/enquiries", pages: ["appointments"] },
  { prefix: "/api/crm/waitlist", pages: ["appointments"] },
  { prefix: "/api/crm/care-plans", pages: ["appointments"] },
  { prefix: "/api/crm/therapy-slots", pages: ["appointments", "settings"] },
  { prefix: "/api/crm/reports", pages: ["reports"] },
  { prefix: "/api/crm/audit-logs", pages: ["audit_logs"] },
  { prefix: "/api/crm/appointment-types", pages: ["settings"] },

  // --- Staff module (the @mention picker is shared by every page) ------------------
  { prefix: "/api/crm/staff/mentions", pages: [] },
  { prefix: "/api/crm/staff", pages: ["staff"] },

  // --- Cross-module clinical & financial endpoints ---------------------------------
  {
    prefix: "/api/crm/appointments",
    pages: ["appointments", "opd", "dashboard", "staff"],
  },
  {
    prefix: "/api/crm/patients",
    pages: ["patients", "appointments", "billing", "opd", "historical_entry", "copilot"],
  },
  {
    prefix: "/api/crm/historical-entry",
    pages: ["historical_entry"],
  },
  {
    prefix: "/api/crm/invoices",
    pages: ["billing", "opd", "dashboard", "patients"],
  },
  { prefix: "/api/crm/test-orders", pages: ["billing"] },
  { prefix: "/api/crm/medicine-orders", pages: ["billing"] },
  { prefix: "/api/crm/therapy-orders", pages: ["billing", "appointments"] },
  { prefix: "/api/crm/prescriptions", pages: ["opd", "patients"] },
  { prefix: "/api/crm/opd", pages: ["opd", "patients"] },
  { prefix: "/api/crm/inventory", pages: ["inventory", "billing", "opd"] },
  {
    prefix: "/api/crm/whatsapp",
    pages: ["whatsapp", "billing", "appointments", "patients"],
  },

  // --- Configuration endpoints consumed outside the Settings module ----------------
  {
    prefix: "/api/crm/print-settings",
    pages: ["settings", "billing", "opd", "copilot"],
  },
  {
    prefix: "/api/crm/catalog",
    pages: ["billing", "inventory", "settings", "opd", "copilot"],
  },
  {
    prefix: "/api/crm/schedules",
    pages: ["settings", "appointments", "staff"],
  },
  {
    prefix: "/api/crm/settings/notifications",
    pages: ["settings", "patients"],
  },
  {
    prefix: "/api/crm/settings/billing-entities",
    pages: ["settings", "billing"],
  },
  // Clinic branding is read by AppSidebar on every page — never page-gated.
  { prefix: "/api/crm/settings/clinic", pages: [] },
  { prefix: "/api/crm/settings", pages: ["settings"] },
];

/**
 * Resolves the `allowedPages` keys that govern an API request path.
 * Returns `null` when the path is not page-gated (shared lookups, `/api/crm/me/*`,
 * `/api/crm/notifications`, `/api/crm/branches`, `/api/crm/doctors`).
 */
export function resolvePageKeysForApiPath(
  pathname: string | null | undefined
): string[] | null {
  if (!pathname) return null;
  const ordered = [...STAFF_API_PAGE_KEYS].sort((a, b) => b.prefix.length - a.prefix.length);
  for (const mapping of ordered) {
    if (pathname === mapping.prefix || pathname.startsWith(`${mapping.prefix}/`)) {
      return mapping.pages.length > 0 ? mapping.pages : null;
    }
  }
  return null;
}

/**
 * Normalises an untrusted page list: drops unknown keys, de-duplicates, and returns
 * the result in canonical catalog order so comparisons stay deterministic.
 */
export function sanitizeAllowedPages(pages: unknown): string[] {
  if (!Array.isArray(pages)) return [];
  const seen = new Set<string>();
  for (const page of pages) {
    if (typeof page === "string" && ALL_STAFF_PAGE_KEYS.includes(page)) {
      seen.add(page);
    }
  }
  return ALL_STAFF_PAGE_KEYS.filter((key) => seen.has(key));
}

/**
 * Fail-closed resolution of a staff member's effective page list.
 *
 * - No `staff_access_controls` row yet   -> role defaults (onboarding path).
 * - Row exists with a stored array       -> that array is authoritative, **even when empty**.
 *   Revoking every page must lock the account out of every module instead of silently
 *   restoring the role defaults (previous fail-open behaviour).
 * - Row exists but the column is corrupt -> empty list (fail closed).
 */
export function resolveEffectiveAllowedPages(
  row: { allowedPages?: unknown } | null | undefined,
  role: ClinicRole | string
): string[] {
  if (!row) return getDefaultAccessForRole(role).allowedPages;
  if (!Array.isArray(row.allowedPages)) return [];
  return sanitizeAllowedPages(row.allowedPages);
}

/**
 * Maps each operational control toggle to the RBAC statement/actions that must ALSO be
 * granted by the member's role for the control to be effective. A control can never
 * widen access beyond the role's RBAC matrix — it can only narrow it.
 */
export const STAFF_CONTROL_PERMISSION_MAP: Record<
  keyof StaffOperationalControls,
  { statement: string; actions: string[] }
> = {
  canCreatePatients: { statement: "patient", actions: ["create"] },
  canEditPatients: { statement: "patient", actions: ["update"] },
  canDeletePatients: { statement: "patient", actions: ["delete"] },
  canExportData: { statement: "clinic", actions: ["read"] },
  canManageAppointments: { statement: "appointment", actions: ["create"] },
  canViewFinancials: { statement: "billing", actions: ["read"] },
  canIssueInvoices: { statement: "billing", actions: ["issue"] },
  canVoidOrRefundBills: { statement: "billing", actions: ["void"] },
  canGiveDiscounts: { statement: "billing", actions: ["draft"] },
  canApprovePrescriptions: { statement: "prescription", actions: ["approve"] },
  canManageInventory: { statement: "clinic", actions: ["update"] },
  canManageStaff: { statement: "team", actions: ["update_role"] },
  canUseAiCopilot: { statement: "prescription", actions: ["draft"] },
  canSendWhatsapp: { statement: "clinic", actions: ["update"] },
};

export interface StaffRoleDefinition {
  key: ClinicRole;
  label: string;
  shortLabel: string;
  description: string;
  defaultDataScopeMode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  /** Whether a clinic `admin` (non-owner) is allowed to create / assign this role. */
  assignableByAdmin: boolean;
}

export const STAFF_ROLE_CATALOG: StaffRoleDefinition[] = [
  {
    key: "owner",
    label: "Owner (Clinic Director)",
    shortLabel: "Owner",
    description: "Full clinic control including billing, staff, and organization deletion.",
    defaultDataScopeMode: "ALL_BRANCHES",
    assignableByAdmin: false,
  },
  {
    key: "admin",
    label: "Admin (Operations)",
    shortLabel: "Admin",
    description: "Runs day-to-day operations and manages staff accounts across the clinic.",
    defaultDataScopeMode: "ALL_BRANCHES",
    assignableByAdmin: false,
  },
  {
    key: "branch_incharge",
    label: "Branch Incharge",
    shortLabel: "Branch Incharge",
    description: "Owns a centre: appointments, patients, billing, and stock for their branches.",
    defaultDataScopeMode: "ASSIGNED_BRANCHES",
    assignableByAdmin: true,
  },
  {
    key: "doctor",
    label: "Doctor (Consultant)",
    shortLabel: "Doctor",
    description: "Clinical workspace: OPD consultations, prescriptions, and AI copilot.",
    defaultDataScopeMode: "ALL_BRANCHES",
    assignableByAdmin: true,
  },
  {
    key: "receptionist",
    label: "Receptionist (Front Desk)",
    shortLabel: "Receptionist",
    description: "Front desk: patient registration, appointment booking, and billing collection.",
    defaultDataScopeMode: "ASSIGNED_BRANCHES",
    assignableByAdmin: true,
  },
];

export function getStaffRoleDefinition(role: string): StaffRoleDefinition | null {
  return STAFF_ROLE_CATALOG.find((r) => r.key === role) ?? null;
}
