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
    description: "Patient directory, UHID records, clinical history, and WhatsApp outreach",
  },
  {
    key: "opd",
    label: "OPD Clinical",
    href: "/opd",
    description: "OPD consultations, vitals recording, and e-prescriptions",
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
    description: "Immutable clinical, billing, and security audit trail",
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
    description: "Create new patient UHID records and demographics",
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
    description: "Merge duplicate UHIDs or archive patient records",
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
