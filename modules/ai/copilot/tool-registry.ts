import "server-only";
import { eq, ne, and, desc, inArray, } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { prescriptions } from "@/db/schema/prescriptions";
import { opdConsultations } from "@/db/schema/clinical";
import { invoices } from "@/db/schema/billing";
import { enquiryTickets } from "@/db/schema/enquiry-tickets";
import { waitlistEntries } from "@/db/schema/waitlist";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { ScheduleService } from "@/services/domain/schedule-service";
import { fuzzyMatchMedicines, fuzzyMatchTariffs } from "@/lib/fuzzy-search";
import { EvaLookupService, type EvaLookupScope } from "@/services/domain/eva-lookup-service";
import { addAllergies } from "@/lib/allergies";
import { isUuid, lookUpDoctor, lookUpPatient, type NeedsChoice } from "@/modules/ai/copilot/named-people";
import { clinicRoles, type ClinicRole, type ClinicPermissionStatement } from "@/lib/auth-permissions";
import { OPD_WORKUP_REASONS, type OpdWorkupReason } from "@/lib/validations/opd-workup";
import {
  isIdentifiedInSpeech,
  matchQueuePatient,
  spokenPartOfName,
  type QueuePatientEntry,
} from "@/lib/eva/patient-match";
import { asksForChange, dropUnspokenNone } from "@/lib/eva/spoken";
import type { EvaScreen, EvaScreenFill } from "@/lib/eva/screen-fields";
import { getPageKeyForPath } from "@/lib/staff-access";
import { validateCopilotToolArgs } from "@/modules/ai/copilot/tool-schemas";
import {
  canUseEvaTool,
  hasPage,
  isBranchScopedAccess,
  type EvaAccessSnapshot,
} from "@/modules/ai/copilot/access-policy";

export type EvaOpdModal = "rx" | "billing" | "print" | "allergy" | "report" | "upload";

export interface SpokenBillItem {
  description: string;
  category?: "consultation" | "procedure" | "diagnostic" | "optical" | "pharmacy";
  quantity?: number;
  /** Left out when the speaker gave no price. The Billing page then looks up the tariff. */
  unitPrice?: number;
}

export type SpokenPaymentMode = "cash" | "upi" | "card" | "insurance" | "netbanking";

export type EvaPageAction =
  | {
      type: "NAVIGATE";
      href: string;
      pageKey: string;
      label: string;
    }
  | {
      type: "OPD_SELECT_PATIENT";
      appointmentId?: string;
      patientId?: string;
      query?: string;
      patientName?: string;
      /** Set by the screen after the person chose to book a visit first. Never by the model. */
      newVisit?: "walk_in" | "register";
    }
  | {
      type: "OPD_SWITCH_WORKUP";
      workupReason: OpdWorkupReason;
      label: string;
    }
  | {
      type: "OPD_PATCH_WORKUP";
      workupReason?: OpdWorkupReason;
      patch: Record<string, unknown>;
      summary: string;
      /** Set when the speaker explicitly corrected a value that is already filled. */
      overwrite?: boolean;
      /** Field paths to empty because the speaker asked to remove them. */
      clear?: string[];
    }
  | {
      type: "OPD_SAVE_WORKUP";
    }
  | {
      type: "OPD_OPEN_MODAL";
      modal: EvaOpdModal;
    }
  | {
      type: "SCREEN_FILL";
      fields: EvaScreenFill[];
      overwrite?: boolean;
    }
  | {
      type: "OPD_PREFILL_RX";
      summary: string;
      chiefComplaint?: string;
      diagnosis?: string;
      symptoms?: string[];
      clinicalAdvice?: string;
      followUpDays?: string;
      followUpInstructions?: string;
      remarks?: string;
      medicines?: Array<{
        brandName: string;
        dosage?: string;
        frequency?: string;
        durationDays?: number;
        instructions?: string;
      }>;
      therapies?: Array<{
        therapyName: string;
        frequency?: string;
        duration?: string;
        instructions?: string;
      }>;
      removeMedicines?: string[];
      removeTherapies?: string[];
      removeSymptoms?: string[];
    }
  | {
      type: "OPD_PREFILL_BILLING";
      summary: string;
      patientQuery?: string;
      addToExisting?: boolean;
      items: SpokenBillItem[];
      discountPercent?: number;
      paymentMode?: SpokenPaymentMode;
    }
  | {
      type: "APPOINTMENTS_CONTROL";
      workspaceTab?: "calendar" | "enquiries" | "waitlist" | "therapy";
      therapySubView?: "grid" | "plans";
      selectedDate?: string;
      doctorId?: string;
      openBooking?: {
        patientQuery?: string;
        doctorId?: string;
        timeSlot?: string;
        date?: string;
      };
    }
  | {
      type: "PATIENTS_CONTROL";
      searchQuery?: string;
      kpiFilter?: string;
      openRegister?: {
        fullName?: string;
        phone?: string;
        age?: string;
        gender?: string;
      };
    }
  | {
      type: "BILLING_CONTROL";
      activeTab?: "create" | "history";
      statusFilter?: "all" | "paid" | "partially_paid" | "pending";
      search?: string;
      prefillInvoice?: {
        patientQuery?: string;
        /** Set by the app, never by the model, when the patient is already open. */
        patientId?: string;
        appointmentId?: string;
        doctorId?: string;
        items?: SpokenBillItem[];
        addToExisting?: boolean;
        discountPercent?: number;
        paymentMode?: SpokenPaymentMode;
      };
    }
  | {
      type: "INVENTORY_CONTROL";
      searchTerm?: string;
      categoryFilter?: string;
      stockFilter?: string;
      openGrn?: boolean;
    };

export interface EvaPageContext {
  pathname: string;
  pageLabel?: string;
  activeAppointmentId?: string | null;
  activePatientId?: string | null;
  activePatientName?: string | null;
  activeWorkupReason?: OpdWorkupReason | null;
  availableWorkupReasons?: OpdWorkupReason[];
  activeWorkupSummary?: Record<string, unknown> | null;
  activeBranchId?: string | null;
  activeWorkupStatus?: "DRAFT" | "FINALIZED" | null;
  dirtyWorkups?: OpdWorkupReason[];
  openModal?: "rx" | "billing" | "print" | null;
  filledFieldKeys?: string[];
  moduleState?: Record<string, string | number | boolean | null>;
  /** The prescription that is open, without its blanks. */
  rxSummary?: Record<string, unknown> | null;
  /** Inputs of the open pop-up, or of a page that has no command of its own. */
  screen?: EvaScreen | null;
}

interface EvaRoute {
  key: string;
  label: string;
  href: string;
  aliases: string[];
  /** The Staff Access page that opens this one, when it has no page tick of its own. */
  page?: string;
}

const EVA_ROUTE_MAP: EvaRoute[] = [
  { key: "dashboard", label: "Dashboard", href: "/dashboard", aliases: ["dashboard", "home", "overview"] },
  { key: "copilot", label: "Eva AI Workspace", href: "/dashboard/copilot", aliases: ["copilot", "eva", "eva ai", "ai"] },
  { key: "notifications", label: "Notifications", href: "/notifications", aliases: ["notifications", "alerts", "inbox"] },
  { key: "appointments", label: "Appointments", href: "/appointments", aliases: ["appointments", "schedule", "queue", "bookings"] },
  { key: "patients", label: "Patients", href: "/patients", aliases: ["patients", "directory", "records"] },
  { key: "opd", label: "OPD Clinical", href: "/opd", aliases: ["opd", "consultation", "clinical", "workup"] },
  { key: "billing", label: "Billing & Invoicing", href: "/billing", aliases: ["billing", "invoice", "invoices", "bill", "payments"] },
  { key: "inventory", label: "Optical Stock", href: "/inventory", aliases: ["inventory", "stock", "optical", "frames", "lenses"] },
  { key: "reports", label: "Reports & Analytics", href: "/reports", aliases: ["reports", "analytics", "revenue"] },
  { key: "whatsapp", label: "WhatsApp Alerts", href: "/whatsapp", aliases: ["whatsapp", "messages", "outbox"] },
  { key: "staff", label: "Staff & Doctors", href: "/staff", aliases: ["staff", "doctors", "team"] },
  { key: "audit_logs", label: "Audit Logs", href: "/audit-logs", aliases: ["audit", "logs"] },
  { key: "settings", label: "Settings", href: "/settings", aliases: ["settings", "config", "preferences"] },
  { key: "historical_entry", label: "Historical Entry & AI Scan", href: "/historical-entry", aliases: ["historical entry", "historical", "old records", "scan files"] },
  { key: "therapy_plans", page: "appointments", label: "Therapy Plans", href: "/therapy-plans", aliases: ["therapy plans", "therapy", "care packages"] },
  { key: "settings_clinic", page: "settings", label: "Clinic Profile", href: "/settings/clinic", aliases: ["clinic profile", "clinic settings"] },
  { key: "settings_branches", page: "settings", label: "Branches & Hours", href: "/settings/branches", aliases: ["branches", "operating hours"] },
  { key: "settings_practitioners", page: "settings", label: "Practitioners", href: "/settings/practitioners", aliases: ["practitioners", "branch matrix"] },
  { key: "settings_appointment_types", page: "settings", label: "Appointment Types", href: "/settings/appointment-types", aliases: ["appointment types", "appointment type"] },
  { key: "settings_schedules", page: "settings", label: "Doctor Schedules", href: "/settings/schedules", aliases: ["doctor schedules", "doctor schedule", "schedule settings"] },
  { key: "settings_catalog", page: "settings", label: "Master Catalog & Tariffs", href: "/settings/catalog", aliases: ["catalog", "tariffs", "medicine master"] },
  { key: "settings_team", page: "settings", label: "Team & Roles", href: "/settings/team", aliases: ["team settings", "roles", "permissions"] },
  { key: "settings_printouts", page: "settings", label: "Printout Templates", href: "/settings/printouts", aliases: ["printouts", "print templates", "print settings"] },
];

/** The most specific name wins, so "doctor schedules" is not the appointment schedule. */
function findEvaRoute(requested: string): EvaRoute | undefined {
  const exact = EVA_ROUTE_MAP.find((r) => r.key === requested || r.href === requested);
  if (exact) return exact;
  let best: { route: EvaRoute; length: number } | undefined;
  for (const route of EVA_ROUTE_MAP) {
    for (const alias of route.aliases) {
      if (requested.includes(alias) && alias.length > (best?.length ?? 0)) {
        best = { route, length: alias.length };
      }
    }
  }
  return best?.route;
}

export const EVA_OPD_MODALS: readonly EvaOpdModal[] = [
  "rx",
  "billing",
  "print",
  "allergy",
  "report",
  "upload",
];

function isOpdModal(value: string): value is EvaOpdModal {
  return (EVA_OPD_MODALS as readonly string[]).includes(value);
}

function isValidWorkupReason(val: unknown): val is OpdWorkupReason {
  return typeof val === "string" && (OPD_WORKUP_REASONS as readonly string[]).includes(val);
}

export type CopilotActionCardType =
  | "BLOCK_SLOT"
  | "BOOK_FOLLOWUP"
  | "NOTIFY_STAFF"
  | "REGISTER_PATIENT"
  | "UPDATE_PATIENT"
  | "UPDATE_APPOINTMENT_STATUS"
  | "RESCHEDULE_APPOINTMENT"
  | "CREATE_ENQUIRY";

export interface CopilotDraftPatch {
  chiefComplaint?: string | null;
  diagnosis?: string | null;
  clinicalAdvice?: string | null;
  followUpDays?: number | null;
  followUpInstructions?: string | null;
  addSymptoms?: string[];
  removeSymptoms?: string[];
  addMedicines?: Array<{
    brandName: string;
    dosage?: string;
    frequency?: string;
    durationDays?: number;
    instructions?: string;
  }>;
  removeMedicines?: string[];
  addTherapies?: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
  removeTherapies?: string[];
  addBillableItems?: Array<{
    description: string;
    quantity?: number;
    unitPrice?: number;
  }>;
  removeBillableItems?: string[];
  patientDetails?: {
    fullName?: string;
    phone?: string;
    gender?: "male" | "female" | "other";
    age?: string;
    allergies?: string[];
    chronicConditions?: string[];
    city?: string;
    address?: string;
  };
}

export type CopilotToolStreamEvent =
  | {
      type: "action_card";
      cardType: CopilotActionCardType;
      payload: Record<string, unknown>;
    }
  | {
      type: "draft_patch";
      patch: CopilotDraftPatch;
      summary: string;
    }
  | {
      type: "page_action";
      action: EvaPageAction;
    };

export interface CopilotStaffMember {
  userId: string;
  memberId: string;
  name: string;
  role: string;
  designation: string | null;
  department: string | null;
}

export interface CopilotContextData {
  todayDateStr: string;
  timezone: string;
  branchId: string | null;
  allowedBranchIds?: string[];
  queue: Array<{
    id: string;
    tokenNumber: number;
    status: string;
    timeSlot: string;
    chiefComplaints: string | null;
    patientId: string;
    patientName: string | null;
    patientUhid: string | null;
    doctorId: string;
    doctorName: string | null;
    /** The form that opens with this visit, from its appointment type. */
    opdForm?: OpdWorkupReason;
  }>;
  selectedPatient: {
    id: string;
    fullName: string;
    uhid: string;
    age: number | null;
    gender: string;
    phone: string;
    phoneE164?: string | null;
    bloodGroup: string | null;
    allergies: unknown;
    chronicConditions: unknown;
  } | null;
  doctor: {
    id: string;
    fullName: string;
    specialty: string;
    consultationFee: string;
  } | null;
  linkedDoctorId: string | null;
  staffList: CopilotStaffMember[];
}

export interface ToolExecutionContext {
  organizationId: string;
  branchId: string | null;
  allowedBranchIds?: string[];
  actorUserId: string;
  actorRole: ClinicRole;
  allowedPages?: string[];
  staffAccess?: EvaAccessSnapshot | null;
  pageContext?: EvaPageContext | null;
  ctx: CopilotContextData;
  /** What the user said or typed. Used to check the patient the model picked. */
  spokenText?: string;
  /** False when the model chose a patient whom the speaker did not mention. */
  isPatientMentioned?: (patient: Omit<QueuePatientEntry, "id" | "patientId">) => boolean;
  /** The option a person tapped after EVA asked which record was meant. */
  pickedValue?: string;
  patientId?: string | null;
  appointmentId?: string | null;
  doctorId?: string | null;
}

type PermissionResource = keyof ClinicPermissionStatement;

/**
 * Single source of truth RBAC check directly against Better Auth `clinicRoles` in `lib/auth-permissions.ts`.
 */
export function hasRolePermission<R extends PermissionResource>(
  role: ClinicRole,
  resource: R,
  action: ClinicPermissionStatement[R][number]
): boolean {
  const roleDef = clinicRoles[role];
  if (!roleDef) return false;
  const statements = roleDef.statements as Record<string, readonly string[] | undefined>;
  const allowed = statements[resource];
  if (!Array.isArray(allowed)) return false;
  return allowed.includes(action as string);
}

export interface CopilotToolSpec {
  name: string;
  description: string;
  argsHint: string;
  isAllowed: (role: ClinicRole) => boolean;
}

export const COPILOT_TOOL_SPECS: CopilotToolSpec[] = [
  {
    name: "get_today_queue",
    description:
      "Look up today's OPD queue for the open branch, or for one doctor.",
    argsHint:
      '{"doctorName"?: string}',
    isAllowed: (role) => hasRolePermission(role, "appointment", "read"),
  },
  {
    name: "list_appointments",
    description:
      "Look up appointments: of one patient (patientQuery, all dates unless a date is given), of a day, of a range (fromDate..toDate) or of all dates. Use it for \"is X booked\", \"when is X coming\", \"who is coming tomorrow\".",
    argsHint:
      '{"patientQuery"?: string, "doctorName"?: string, "date"?: "YYYY-MM-DD", "fromDate"?: "YYYY-MM-DD", "toDate"?: "YYYY-MM-DD", "allDates"?: boolean, "status"?: string, "limit"?: number}',
    isAllowed: (role) => hasRolePermission(role, "appointment", "read"),
  },
  {
    name: "search_patients",
    description: "Search clinic patients by name, phone number, or UHID.",
    argsHint: '{"query": string}',
    isAllowed: (role) => hasRolePermission(role, "patient", "read"),
  },
  {
    name: "get_patient_full_record",
    description:
      "Look up one patient's record: details, allergies, conditions, recent OPD forms, prescriptions, appointments and dues. Leave query out for the open patient.",
    argsHint:
      '{"query"?: string}',
    isAllowed: (role) => hasRolePermission(role, "patient", "read"),
  },
  {
    name: "get_available_slots",
    description:
      "Look up a doctor's open appointment times on a date. Give time to check one time.",
    argsHint:
      '{"doctorName"?: string, "date": "YYYY-MM-DD", "time"?: "HH:mm"}',
    isAllowed: (role) => hasRolePermission(role, "appointment", "read"),
  },
  {
    name: "search_catalog",
    description: "Search the clinic's medicine master or official service tariffs & prices.",
    argsHint: '{"query": string, "type"?: "medicines"|"tariffs"|"all"}',
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
  {
    name: "list_enquiries",
    description: "List clinic enquiry tickets / leads (open, callback due, or all).",
    argsHint: '{"status"?: "OPEN"|"CALLBACK_DUE"|"IN_PROGRESS"|"CONVERTED"|"WAITLISTED"|"CLOSED_LOST", "limit"?: number}',
    isAllowed: (role) => hasRolePermission(role, "enquiry", "read"),
  },
  {
    name: "list_waitlist",
    description: "List active patient waitlist entries.",
    argsHint: '{"status"?: "WAITING"|"OFFERED"|"CONFIRMED", "limit"?: number}',
    isAllowed: (role) => hasRolePermission(role, "waitlist", "read"),
  },
  {
    name: "list_patient_invoices",
    description:
      "Look up bills and balances: of the named patient, of the open patient, or of the whole clinic with allPatients.",
    argsHint:
      '{"patientQuery"?: string, "allPatients"?: boolean, "paymentStatus"?: "pending"|"partially_paid"|"paid", "limit"?: number}',
    isAllowed: (role) => hasRolePermission(role, "billing", "read"),
  },
  {
    name: "get_clinic_summary",
    description: "Get today's clinic operational snapshot (OPD appointment breakdown, open enquiries, pending bills).",
    argsHint: "{}",
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
  {
    name: "list_staff_members",
    description: "Search active clinic staff members for @tagging or notifications.",
    argsHint: '{"query"?: string}',
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
  {
    name: "patch_active_draft",
    description:
      "Live-edit the currently open Draft Prescription, Draft Bill, or Walk-in Patient Details form on screen (e.g. add/remove a medicine, therapy, symptom, bill item, update diagnosis, advice, or follow-up days). Only modifies the unapproved DRAFT form.",
    argsHint:
      '{"summary": string, "chiefComplaint"?: string, "diagnosis"?: string, "clinicalAdvice"?: string, "followUpDays"?: number, "followUpInstructions"?: string, "addSymptoms"?: string[], "removeSymptoms"?: string[], "addMedicines"?: [{"brandName": string, "dosage"?: string, "frequency"?: string, "durationDays"?: number, "instructions"?: string}], "removeMedicines"?: string[], "addTherapies"?: [{"therapyName": string, "frequency"?: string, "duration"?: string, "instructions"?: string}], "removeTherapies"?: string[], "addBillableItems"?: [{"description": string, "quantity"?: number, "unitPrice"?: number}], "removeBillableItems"?: string[]}',
    isAllowed: (role) => hasRolePermission(role, "prescription", "draft"),
  },
  {
    name: "prepare_followup_booking",
    description:
      "Prepare a confirmation card to book an appointment or follow-up. Leave patientQuery out for the open patient, and timeSlot out for the first open time.",
    argsHint:
      '{"patientQuery"?: string, "doctorName"?: string, "date": "YYYY-MM-DD", "timeSlot"?: "HH:mm", "chiefComplaints"?: string}',
    isAllowed: (role) => hasRolePermission(role, "appointment", "create"),
  },
  {
    name: "prepare_appointment_status_update",
    description:
      "Prepare a confirmation card to mark an appointment arrived, in_consultation or completed, or to cancel it. currentDate is the date of that appointment, only when it was spoken.",
    argsHint:
      '{"patientQuery"?: string, "currentDate"?: "YYYY-MM-DD", "status": "arrived"|"in_consultation"|"completed"|"cancelled", "reason"?: string}',
    isAllowed: (role) =>
      hasRolePermission(role, "appointment", "update") || hasRolePermission(role, "appointment", "cancel"),
  },
  {
    name: "prepare_reschedule_appointment",
    description:
      "Prepare a confirmation card to move an existing appointment to another date or time. currentDate is the date it is on now, only when it was spoken.",
    argsHint:
      '{"patientQuery"?: string, "currentDate"?: "YYYY-MM-DD", "date": "YYYY-MM-DD", "timeSlot"?: "HH:mm", "reason"?: string}',
    isAllowed: (role) => hasRolePermission(role, "appointment", "update"),
  },
  {
    name: "open_patient_profile",
    description: "Open the profile page of one patient, with all visits, forms, bills and documents.",
    argsHint: '{"patientQuery"?: string}',
    isAllowed: (role) => hasRolePermission(role, "patient", "read"),
  },
  {
    name: "preview_block_doctor_slot",
    description: "Run dryRun conflict check for blocking a doctor's schedule and present a 2-step confirmation card.",
    argsHint: '{"doctorName"?: string, "startAt": "ISO timestamp", "endAt": "ISO timestamp", "reason": string}',
    isAllowed: (role) =>
      hasRolePermission(role, "schedule", "manage_own") || hasRolePermission(role, "schedule", "manage_all"),
  },
  {
    name: "prepare_register_patient",
    description: "Prepare an interactive confirmation card to register a new patient in the CRM.",
    argsHint:
      '{"fullName": string, "phone": string, "gender": "male"|"female"|"other", "age"?: number, "city"?: string, "allergies"?: string[], "chronicConditions"?: string[]}',
    isAllowed: (role) => hasRolePermission(role, "patient", "create"),
  },
  {
    name: "prepare_update_patient",
    description:
      "Prepare a confirmation card to update a patient's phone, city or address, or to ADD allergies or chronic conditions. Leave patientQuery out for the open patient.",
    argsHint:
      '{"patientQuery"?: string, "phone"?: string, "city"?: string, "address"?: string, "allergies"?: string[], "chronicConditions"?: string[]}',
    isAllowed: (role) => hasRolePermission(role, "patient", "update"),
  },
  {
    name: "prepare_create_enquiry",
    description: "Prepare an interactive confirmation card to log a new patient enquiry/lead ticket.",
    argsHint:
      '{"patientName": string, "phone": string, "chiefComplaint"?: string, "preferredDate"?: "YYYY-MM-DD", "channel"?: "WALK_IN"|"WHATSAPP"|"PHONE_IVR"|"WEBSITE"|"GOOGLE", "notes"?: string}',
    isAllowed: (role) => hasRolePermission(role, "enquiry", "create"),
  },
  {
    name: "prepare_staff_notification",
    description: "Prepare an interactive staff notification card to @tag and notify one or more clinic staff members.",
    argsHint:
      '{"recipientNames"?: string[], "recipientQuery"?: string, "recipientUserIds"?: string[], "message": string, "targetModule"?: "copilot"|"opd"|"patient"|"billing", "includePatientContext"?: boolean}',
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
  {
    name: "navigate_to_page",
    description:
      "Navigate the user directly to another permitted CRM page (dashboard, opd, appointments, patients, billing, inventory, reports, whatsapp, staff, notifications, settings, audit_logs, copilot, historical_entry), therapy_plans (needs appointments) or a settings page: settings_clinic, _branches, _practitioners, _appointment_types, _schedules, _catalog, _team, _printouts.",
    argsHint: '{"page": string}',
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
  {
    name: "select_opd_patient",
    description:
      "Select a patient/appointment from the OPD queue on the current /opd page by name, phone, token number, or UHID.",
    argsHint: '{"query": string, "appointmentId"?: string, "patientId"?: string}',
    isAllowed: (role) =>
      hasRolePermission(role, "appointment", "read") && hasRolePermission(role, "patient", "read"),
  },
  {
    name: "switch_or_add_opd_workup",
    description:
      "Switch to or add a medical workup form tab on the /opd page (ORTHOPTICS_BV, MYOPIA_CASE_SHEET, RGP_LENS, SCLERAL_LENS, SOFT_CONTACT_LENS, GENERAL_OPD, REFRACTION, CASE_SHEET).",
    argsHint: '{"workupReason": "ORTHOPTICS_BV"|"MYOPIA_CASE_SHEET"|"RGP_LENS"|"SCLERAL_LENS"|"SOFT_CONTACT_LENS"|"GENERAL_OPD"|"REFRACTION"|"CASE_SHEET"}',
    isAllowed: (role) => hasRolePermission(role, "prescription", "draft"),
  },
  {
    name: "patch_opd_workup",
    description:
      "Fill or update ONLY explicitly stated fields inside the active (or specified) OPD medical workup form on /opd. Use nested JSON objects matching the form schema. Never invent clinical values.",
    argsHint: '{"workupReason"?: string, "summary": string, "patch": object, "overwrite"?: boolean, "clear"?: string[]}',
    isAllowed: (role) => hasRolePermission(role, "prescription", "draft"),
  },
  {
    name: "save_opd_workup",
    description:
      "Save the open OPD workup forms as a DRAFT, the same as the Save button. Never finalizes the consultation.",
    argsHint: "{}",
    isAllowed: (role) => hasRolePermission(role, "prescription", "draft"),
  },
  {
    name: "open_opd_modal",
    description: "Open a pop-up on the /opd console: 'rx' (prescription), 'billing', 'print', 'allergy' (record an allergy: when details are spoken, follow with fill_screen_fields using the labels \"Allergy Type\", \"Severity Rating\", \"Allergen Name\", \"Clinical Reaction Observed\" and no id), 'report' (patient report) or 'upload' (upload a document).",
    argsHint: '{"modal": "rx"|"billing"|"print"|"allergy"|"report"|"upload"}',
    isAllowed: (role) =>
      hasRolePermission(role, "prescription", "read") || hasRolePermission(role, "billing", "read"),
  },
  {
    name: "prefill_opd_prescription",
    description:
      "Open the prescription form of the open patient and pre-fill ONLY explicitly spoken medicines, therapies, diagnosis, chief complaint, symptoms, advice, follow-up days, or instructions. Never invent dosages or drug names.",
    argsHint:
      '{"summary": string, "chiefComplaint"?: string, "diagnosis"?: string, "symptoms"?: string[], "clinicalAdvice"?: string, "followUpDays"?: string, "followUpInstructions"?: string, "remarks"?: string, "medicines"?: [{"brandName": string, "dosage"?: string, "frequency"?: string, "durationDays"?: number, "instructions"?: string}], "therapies"?: [{"therapyName": string, "frequency"?: string, "duration"?: string, "instructions"?: string}], "removeMedicines"?: string[], "removeTherapies"?: string[], "removeSymptoms"?: string[]}',
    isAllowed: (role) => hasRolePermission(role, "prescription", "draft"),
  },
  {
    name: "fill_screen_fields",
    description:
      "Type values into the inputs listed under SCREEN FIELDS (the open pop-up, or a page without its own command). It never presses Save.",
    argsHint:
      '{"fields": [{"id": string, "label": string, "value": string}], "overwrite"?: boolean}',
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
  {
    name: "prefill_opd_billing",
    description:
      "From /opd, open the Billing page for the selected patient and pre-fill ONLY explicitly spoken billable items, prices, quantities, discount %, or payment mode. Never invent prices or items: leave out unitPrice when it was not spoken.",
    argsHint:
      '{"summary": string, "patientQuery"?: string, "addToExisting"?: boolean, "items": [{"description": string, "category"?: "consultation"|"procedure"|"diagnostic"|"optical"|"pharmacy", "quantity"?: number, "unitPrice"?: number}], "discountPercent"?: number, "paymentMode"?: "cash"|"upi"|"card"|"insurance"|"netbanking"}',
    isAllowed: (role) =>
      hasRolePermission(role, "billing", "draft") || hasRolePermission(role, "billing", "issue"),
  },
  {
    name: "control_appointments_page",
    description:
      "Control the Appointments module (switches tab/date/doctor or opens the booking modal pre-filled). Auto-navigates to /appointments if called from another page.",
    argsHint:
      '{"workspaceTab"?: "calendar"|"enquiries"|"waitlist"|"therapy", "therapySubView"?: "grid"|"plans", "selectedDate"?: "YYYY-MM-DD", "doctorId"?: string, "openBooking"?: {"patientQuery"?: string, "doctorId"?: string, "timeSlot"?: "HH:mm", "date"?: "YYYY-MM-DD"}}',
    isAllowed: (role) => hasRolePermission(role, "appointment", "read"),
  },
  {
    name: "control_patients_page",
    description:
      "Control the Patients directory (filter/search or open Quick Patient Registration modal pre-filled). Auto-navigates to /patients if called from another page.",
    argsHint:
      '{"searchQuery"?: string, "kpiFilter"?: "all"|"active"|"confirmed"|"due", "openRegister"?: {"fullName"?: string, "phone"?: string, "age"?: string, "gender"?: "male"|"female"|"other"}}',
    isAllowed: (role) => hasRolePermission(role, "patient", "read"),
  },
  {
    name: "control_billing_page",
    description:
      "Control the Billing module (switch Create/History tab, filter invoice status/search, or prefill a new invoice). Auto-navigates to /billing if called from another page.",
    argsHint:
      '{"activeTab"?: "create"|"history", "statusFilter"?: "all"|"paid"|"partially_paid"|"pending", "search"?: string, "prefillInvoice"?: {"patientQuery"?: string, "addToExisting"?: boolean, "items"?: [{"description": string, "category"?: "consultation"|"procedure"|"diagnostic"|"optical"|"pharmacy", "quantity"?: number, "unitPrice"?: number}], "discountPercent"?: number, "paymentMode"?: "cash"|"upi"|"card"|"insurance"|"netbanking"}}',
    isAllowed: (role) => hasRolePermission(role, "billing", "read"),
  },
  {
    name: "control_inventory_page",
    description:
      "Control the Optical Stock / Inventory module (search, category/stock filter, or open GRN stock-in modal). Auto-navigates to /inventory if called from another page.",
    argsHint:
      '{"searchTerm"?: string, "categoryFilter"?: "all"|"frame"|"sunglass"|"lens"|"contact_lens"|"accessory", "stockFilter"?: "all"|"in_stock"|"out_of_stock"|"low_stock", "openGrn"?: boolean}',
    isAllowed: (role) => hasRolePermission(role, "clinic", "read"),
  },
];

/** Tools that only read. Their results go back to the model, which then answers from them. */
const LOOKUP_TOOLS = new Set([
  "get_today_queue",
  "list_appointments",
  "search_patients",
  "get_patient_full_record",
  "get_available_slots",
  "search_catalog",
  "list_enquiries",
  "list_waitlist",
  "list_patient_invoices",
  "get_clinic_summary",
  "list_staff_members",
]);

export function isLookupTool(name: string): boolean {
  return LOOKUP_TOOLS.has(name);
}

/** Tools that work on one patient, who can be named instead of being open on the screen. */
const ONE_PATIENT_TOOLS = new Set([
  "get_patient_full_record",
  "list_patient_invoices",
  "prepare_followup_booking",
  "prepare_appointment_status_update",
  "prepare_reschedule_appointment",
  "prepare_update_patient",
  "open_patient_profile",
]);

const NAMED_DOCTOR_TOOLS = new Set([
  "get_today_queue",
  "list_appointments",
  "get_available_slots",
  "prepare_followup_booking",
  "preview_block_doctor_slot",
]);

const UPDATE_LABELS: Record<string, string> = {
  phone: "phone",
  city: "city",
  address: "address",
  allergies: "allergies",
  chronicConditions: "conditions",
};

const NOT_IN_ACCESS = "Not in this person's Staff Access";

const needsChoice = (choice: NeedsChoice) => ({ result: { needsChoice: choice } });

const showDate = (ymd: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${ymd}T00:00:00Z`));

/** Tool names this user may run, used to restrict what the planner can answer with. */
export function getAuthorizedToolNames(access: EvaAccessSnapshot): string[] {
  return COPILOT_TOOL_SPECS.filter((t) => canUseEvaTool(t.name, access).allowed).map((t) => t.name);
}

export function getAuthorizedToolPromptList(
  roleOrAccess: ClinicRole | EvaAccessSnapshot
): string[] {
  if (typeof roleOrAccess === "string") {
    return COPILOT_TOOL_SPECS.filter((t) => t.isAllowed(roleOrAccess)).map(
      (t, idx) => `${idx + 1}. ${t.name}: ${t.description} Args: ${t.argsHint}`
    );
  }
  return COPILOT_TOOL_SPECS.filter((t) => canUseEvaTool(t.name, roleOrAccess).allowed).map(
    (t, idx) => `${idx + 1}. ${t.name}: ${t.description} Args: ${t.argsHint}`
  );
}

function nameList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.length > 0 ? value.map(String) : undefined;
}

/** The model sometimes adds a payment mode that nobody mentioned, so the words are checked. */
const PAYMENT_MODE_WORDS: Record<SpokenPaymentMode, RegExp> = {
  cash: /\bcash\b|nakad|नकद|कैश/i,
  upi: /upi|u\.p\.i|g\s?pay|google\s?pay|phone\s?pe|paytm|bhim|यूपीआई|पेटीएम/i,
  card: /card|कार्ड/i,
  insurance: /insurance|insured|tpa|mediclaim|cashless|बीमा/i,
  netbanking: /net\s?-?banking|bank transfer|neft|imps|rtgs/i,
};

/**
 * Executes an authorized Copilot CRM tool with strict RBAC, multi-tenant (`organizationId`),
 * and branch (`branchId` / `allowedBranchIds`) enforcement.
 */
export async function executeCopilotTool(
  name: string,
  args: Record<string, unknown>,
  options: ToolExecutionContext
): Promise<{ result: Record<string, unknown>; streamEvent?: CopilotToolStreamEvent }> {
  const {
    organizationId,
    branchId,
    allowedBranchIds,
    actorRole,
    actorUserId,
    staffAccess,
    ctx,
    doctorId,
    patientId,
  } = options;

  // The model may complete a first name to one of several patients. Search only for the
  // part that was spoken, so the screen can find every patient it fits.
  const asSpoken = (query?: string) => {
    const trimmed = query?.trim();
    if (!trimmed) return undefined;
    // A number or a tapped choice already says exactly who is meant.
    if (/\d/.test(trimmed)) return trimmed;
    return (options.spokenText && spokenPartOfName(trimmed, options.spokenText)) || trimmed;
  };

  /** Like `asSpoken`, for a patient whose record is changed. A guessed name is dropped. */
  const mentionedPatient = (query?: string) => {
    const spoken = asSpoken(query);
    return spoken && !/\d/.test(spoken) && options.isPatientMentioned?.({ patientName: spoken }) === false
      ? undefined
      : spoken;
  };

  const ifSpoken = (mode?: SpokenPaymentMode) =>
    mode && (!options.spokenText || PAYMENT_MODE_WORDS[mode].test(options.spokenText))
      ? mode
      : undefined;

  const spec = COPILOT_TOOL_SPECS.find((t) => t.name === name);
  if (!spec) {
    return { result: { error: `Unknown tool: ${name}` } };
  }

  const validatedArgs = validateCopilotToolArgs(name, args);
  if (!validatedArgs.success) {
    return {
      result: {
        error: validatedArgs.error,
        validationErrors: validatedArgs.issues,
      },
    };
  }
  args = validatedArgs.data;

  // Per-user panel access check (source of truth) when staffAccess is supplied;
  // otherwise fall back to static role check for legacy callers.
  if (staffAccess) {
    const accessCheck = canUseEvaTool(name, staffAccess, args);
    if (!accessCheck.allowed) {
      return {
        result: {
          error: accessCheck.reason || `Access denied for '${name}'.`,
        },
      };
    }
  } else if (!spec.isAllowed(actorRole)) {
    return {
      result: {
        error: `Permission denied: role '${actorRole}' is not authorized to use '${name}'.`,
      },
    };
  }

  // Once a person's own Staff Access is known, it decides (checked above for this tool).
  // The designation is only used by legacy callers that do not send it.
  const allowedByRole = <R extends PermissionResource>(
    resource: R,
    action: ClinicPermissionStatement[R][number]
  ): boolean => (staffAccess ? true : hasRolePermission(actorRole, resource, action));

  const scoped = isBranchScopedAccess(staffAccess);
  // An empty list means a limited person without a branch, who must see nothing.
  const effectiveAllowedBranchIds =
    allowedBranchIds ?? (scoped.isRestricted ? scoped.allowedBranchIds : undefined);

  const effectiveBranchFilter = (column: typeof appointments.branchId | typeof patients.branchId | typeof invoices.branchId | typeof enquiryTickets.branchId | typeof waitlistEntries.branchId) => {
    const conds = [];
    if (effectiveAllowedBranchIds) {
      conds.push(inArray(column, effectiveAllowedBranchIds));
    }
    if (branchId) {
      if (!effectiveAllowedBranchIds || effectiveAllowedBranchIds.includes(branchId)) {
        conds.push(eq(column, branchId));
      }
    }
    return conds;
  };

  const lookupScope: EvaLookupScope = {
    organizationId,
    branchIds: effectiveAllowedBranchIds,
    limitPatients: Boolean(
      staffAccess && staffAccess.role !== "owner" && staffAccess.canAccessAllClinicPatients === false
    ),
  };
  const openPatientId = patientId || ctx.selectedPatient?.id || null;
  const openPatientName =
    options.pageContext?.activePatientName || ctx.selectedPatient?.fullName || null;
  const openPatient =
    openPatientId && openPatientName ? { id: openPatientId, name: openPatientName } : null;

  // The model is given names, never record ids to guess from. A name is looked up here, and
  // an id that is not a real one is treated as a name.
  const spokenPatient = asSpoken(
    [args.patientQuery, name === "get_patient_full_record" ? args.query : undefined]
      .concat(isUuid(args.patientId) ? [] : [args.patientId])
      .find((v): v is string => typeof v === "string" && v.trim().length > 0)
  );
  if (!isUuid(args.patientId)) delete args.patientId;
  let namedPatient: { id: string; fullName: string } | null = null;
  if (spokenPatient && ONE_PATIENT_TOOLS.has(name)) {
    const found = await lookUpPatient(lookupScope, spokenPatient, openPatient);
    if (found.kind === "none") return { result: { error: found.error } };
    if (found.kind === "choose") return needsChoice(found.choice);
    namedPatient = found.value;
    args.patientId = found.value.id;
  }

  let namedDoctor: { id: string; fullName: string; specialty: string } | null = null;
  if (NAMED_DOCTOR_TOOLS.has(name)) {
    const spokenDoctor =
      (typeof args.doctorName === "string" && args.doctorName) ||
      (typeof args.doctorId === "string" && !isUuid(args.doctorId) && args.doctorId) ||
      "";
    if (!isUuid(args.doctorId)) delete args.doctorId;
    if (spokenDoctor) {
      const found = await lookUpDoctor(organizationId, spokenDoctor);
      if (found.kind === "none") return { result: { error: found.error } };
      if (found.kind === "choose") return needsChoice(found.choice);
      namedDoctor = found.value;
      args.doctorId = found.value.id;
    }
  }

  switch (name) {
    case "get_today_queue": {
      const targetDocId = (typeof args.doctorId === "string" && args.doctorId) || doctorId || ctx.doctor?.id;
      const conditions = [
        eq(appointments.organizationId, organizationId),
        eq(appointments.appointmentDate, ctx.todayDateStr),
        ...effectiveBranchFilter(appointments.branchId),
      ];
      if (targetDocId) {
        conditions.push(eq(appointments.doctorId, targetDocId));
      }

      const queueRows = await db
        .select({
          id: appointments.id,
          tokenNumber: appointments.tokenNumber,
          status: appointments.status,
          timeSlot: appointments.timeSlot,
          chiefComplaints: appointments.chiefComplaints,
          patientId: appointments.patientId,
          patientName: patients.fullName,
          patientUhid: patients.uhid,
          doctorName: doctors.fullName,
        })
        .from(appointments)
        .leftJoin(patients, eq(appointments.patientId, patients.id))
        .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
        .where(and(...conditions))
        .orderBy(appointments.tokenNumber)
        .limit(25);

      return { result: { date: ctx.todayDateStr, queue: queueRows, count: queueRows.length } };
    }

    case "list_appointments": {
      const allDates = Boolean(args.allDates);
      const exactDate =
        typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
          ? args.date
          : undefined;
      const fromDate =
        typeof args.fromDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.fromDate)
          ? args.fromDate
          : undefined;
      const toDate =
        typeof args.toDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.toDate)
          ? args.toDate
          : undefined;
      const effectiveDate = !allDates && !fromDate && !toDate ? (exactDate || ctx.todayDateStr) : undefined;

      const requestedDocId = isUuid(args.doctorId) ? args.doctorId : undefined;
      const status = args.status as (typeof appointments.$inferSelect)["status"] | undefined;

      // A named patient is searched across the branches this person may see, because the
      // visit is often at another branch than the one that is open.
      const isOpenPatient =
        openPatient &&
        spokenPatient &&
        matchQueuePatient([{ id: openPatient.id, patientId: openPatient.id, patientName: openPatient.name }], {
          query: spokenPatient,
        }).kind === "match";
      const people = isUuid(args.patientId)
        ? { rows: [{ id: args.patientId, fullName: "" }], approximate: false }
        : isOpenPatient
        ? { rows: [{ id: openPatient.id, fullName: openPatient.name }], approximate: false }
        : spokenPatient
        ? await EvaLookupService.findPatients(lookupScope, spokenPatient)
        : null;
      if (people && people.rows.length === 0) {
        return {
          result: { count: 0, appointments: [], note: `No patient called "${spokenPatient}" is among the patients this person may see.` },
        };
      }

      // Doctors see their own list unless they ask about a patient or another doctor.
      const targetDocId =
        requestedDocId ||
        (!people && actorRole === "doctor" && ctx.linkedDoctorId ? ctx.linkedDoctorId : undefined);
      const noDateGiven = allDates || (!exactDate && !fromDate && !toDate);
      const limit = Math.max(1, Math.min(60, Number(args.limit) || (allDates ? 50 : 25)));

      const rows = await EvaLookupService.listAppointments(lookupScope, {
        patientIds: people?.rows.map((p) => p.id),
        doctorId: targetDocId,
        branchId: people ? null : branchId,
        date: people && noDateGiven ? undefined : effectiveDate,
        fromDate,
        toDate,
        statuses: status ? [status] : undefined,
        limit: people && noDateGiven ? 10 : limit,
      });

      const byDateCounts: Record<string, number> = {};
      for (const row of rows) {
        byDateCounts[row.appointmentDate] = (byDateCounts[row.appointmentDate] || 0) + 1;
      }

      const openOne =
        options.appointmentId &&
        (!people || people.rows.some((p) => p.id === options.patientId))
          ? await EvaLookupService.getAppointment(lookupScope, options.appointmentId)
          : null;

      return {
        result: {
          today: ctx.todayDateStr,
          ...(openOne
            ? {
                appointmentOnScreen: {
                  patientName: openOne.patientName,
                  day: showDate(openOne.appointmentDate),
                  timeSlot: openOne.timeSlot,
                  status: openOne.status,
                  doctorName: openOne.doctorName,
                },
              }
            : {}),
          scope:
            allDates || (people && noDateGiven)
              ? "all_dates"
              : effectiveDate || `${fromDate || "any"}..${toDate || "any"}`,
          doctorFiltered: Boolean(targetDocId),
          onlyOpenBranch: Boolean(!people && branchId),
          ...(people && people.rows.length > 1
            ? {
                note: `${people.approximate ? "No exact match. Similar names" : "Several patients fit"}: ${people.rows
                  .map((p) => p.fullName)
                  .join(", ")}. Say which patient each appointment belongs to.`,
              }
            : {}),
          count: rows.length,
          byDateCounts,
          appointments: rows.map((row) => ({
            ...row,
            // Models often get the weekday of a date wrong, so it is worked out here.
            day: showDate(row.appointmentDate),
          })),
        },
      };
    }

    case "search_patients": {
      const query = String(args.query || "").trim();
      if (!query) return { result: { patients: [], count: 0 } };

      const { rows, approximate } = await EvaLookupService.findPatients(
        lookupScope,
        asSpoken(query) ?? query,
        8
      );
      return {
        result: {
          patients: rows,
          count: rows.length,
          ...(approximate && rows.length > 0 ? { note: "No exact match. These names are similar." } : {}),
        },
      };
    }

    case "get_patient_full_record": {
      const restrictPatientsToBranch = Boolean(
        staffAccess &&
          staffAccess.role !== "owner" &&
          staffAccess.canAccessAllClinicPatients === false
      );
      const targetPatId = isUuid(args.patientId) ? args.patientId : openPatientId;

      if (!targetPatId) {
        return { result: { error: "Please select a patient or specify a patient name/UHID." } };
      }

      const recordConds = [
        eq(patients.organizationId, organizationId),
        eq(patients.id, targetPatId),
      ];
      if (restrictPatientsToBranch) {
        recordConds.push(...effectiveBranchFilter(patients.branchId));
      }

      const [patientRow] = await db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          uhid: patients.uhid,
          phone: patients.phone,
          age: patients.age,
          gender: patients.gender,
          bloodGroup: patients.bloodGroup,
          city: patients.city,
          allergies: patients.allergies,
          chronicConditions: patients.chronicConditions,
        })
        .from(patients)
        .where(and(...recordConds))
        .limit(1);

      if (!patientRow) {
        return { result: { error: "Patient not found in this clinic." } };
      }

      const canReadRx = staffAccess
        ? hasPage(staffAccess, "opd") || hasPage(staffAccess, "patients")
        : hasRolePermission(actorRole, "prescription", "read");
      const canReadBilling = staffAccess
        ? canUseEvaTool("list_patient_invoices", staffAccess).allowed
        : hasRolePermission(actorRole, "billing", "read");

      const canReadVisits = staffAccess
        ? canUseEvaTool("list_appointments", staffAccess).allowed || hasPage(staffAccess, "patients")
        : hasRolePermission(actorRole, "appointment", "read");

      const [recentAppts, recentWorkups, recentRx, recentInvoices] = await Promise.all([
        !canReadVisits
          ? Promise.resolve([])
          : db
          .select({
            id: appointments.id,
            appointmentDate: appointments.appointmentDate,
            timeSlot: appointments.timeSlot,
            status: appointments.status,
            chiefComplaints: appointments.chiefComplaints,
            doctorName: doctors.fullName,
          })
          .from(appointments)
          .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
          .where(and(eq(appointments.organizationId, organizationId), eq(appointments.patientId, targetPatId)))
          .orderBy(desc(appointments.appointmentDate))
          .limit(5),
        !canReadRx
          ? Promise.resolve([])
          : db
          .select({
            id: opdConsultations.id,
            consultationDate: opdConsultations.consultationDate,
            workupReason: opdConsultations.workupReason,
            status: opdConsultations.status,
            chiefComplaints: opdConsultations.chiefComplaints,
            diagnoses: opdConsultations.diagnoses,
            advice: opdConsultations.advice,
            followUpDate: opdConsultations.followUpDate,
          })
          .from(opdConsultations)
          .where(
            and(eq(opdConsultations.organizationId, organizationId), eq(opdConsultations.patientId, targetPatId))
          )
          .orderBy(desc(opdConsultations.createdAt))
          .limit(5),
        canReadRx
          ? db
              .select({
                id: prescriptions.id,
                status: prescriptions.status,
                chiefComplaint: prescriptions.chiefComplaint,
                diagnosis: prescriptions.diagnosis,
                itemsJson: prescriptions.itemsJson,
                createdAt: prescriptions.createdAt,
              })
              .from(prescriptions)
              .where(
                and(eq(prescriptions.organizationId, organizationId), eq(prescriptions.patientId, targetPatId))
              )
              .orderBy(desc(prescriptions.createdAt))
              .limit(5)
          : Promise.resolve([]),
        canReadBilling
          ? db
              .select({
                id: invoices.id,
                invoiceNumber: invoices.invoiceNumber,
                status: invoices.status,
                paymentStatus: invoices.paymentStatus,
                grandTotal: invoices.grandTotal,
                balanceDue: invoices.balanceDue,
                createdAt: invoices.createdAt,
              })
              .from(invoices)
              .where(and(eq(invoices.organizationId, organizationId), eq(invoices.patientId, targetPatId)))
              .orderBy(desc(invoices.createdAt))
              .limit(5)
          : Promise.resolve([]),
      ]);

      return {
        result: {
          patient: patientRow,
          recentAppointments: canReadVisits ? recentAppts : NOT_IN_ACCESS,
          recentWorkups: canReadRx ? recentWorkups : NOT_IN_ACCESS,
          recentPrescriptions: canReadRx ? recentRx : NOT_IN_ACCESS,
          recentInvoices: canReadBilling ? recentInvoices : NOT_IN_ACCESS,
        },
      };
    }

    case "get_available_slots": {
      let doctor = namedDoctor;
      let targetDocId = (isUuid(args.doctorId) && args.doctorId) || doctorId || ctx.doctor?.id;
      if (!targetDocId) {
        const only = await lookUpDoctor(organizationId);
        if (only.kind === "none") return { result: { error: only.error } };
        if (only.kind === "choose") return needsChoice(only.choice);
        doctor = only.value;
        targetDocId = only.value.id;
      }
      const date = typeof args.date === "string" && args.date ? args.date : ctx.todayDateStr;
      const { slots, unavailableReason } = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId,
        doctorId: targetDocId,
        date,
        branchId: branchId || undefined,
        maxSlots: 50,
        filterPastSlots: true,
      });
      const time = typeof args.time === "string" ? args.time.padStart(5, "0") : null;
      return {
        result: {
          date,
          day: showDate(date),
          doctor: doctor?.fullName ?? ctx.doctor?.fullName ?? null,
          openCount: slots.length,
          openTimes: slots.slice(0, 16).map((slot) => slot.timeSlot),
          ...(time ? { askedTime: time, askedTimeIsOpen: slots.some((slot) => slot.timeSlot === time) } : {}),
          ...(slots.length === 0 && unavailableReason ? { reason: unavailableReason } : {}),
        },
      };
    }

    case "search_catalog": {
      const query = String(args.query || "").trim();
      if (!query) return { result: { medicines: [], tariffs: [] } };
      const type = String(args.type || "all");
      const [meds, tariffs] = await Promise.all([
        type === "all" || type === "medicines" ? fuzzyMatchMedicines(organizationId, query, 5) : Promise.resolve([]),
        type === "all" || type === "tariffs" ? fuzzyMatchTariffs(organizationId, query, 5) : Promise.resolve([]),
      ]);
      return {
        result: {
          medicines: meds.map((m) => ({
            brandName: m.brandName,
            genericName: m.genericName,
            strength: m.strength,
            score: m.score,
          })),
          tariffs: tariffs.map((t) => ({
            name: t.name,
            category: t.category,
            price: t.price,
            score: t.score,
          })),
        },
      };
    }

    case "list_enquiries": {
      const limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
      const conditions = [
        eq(enquiryTickets.organizationId, organizationId),
        ...effectiveBranchFilter(enquiryTickets.branchId),
      ];
      if (typeof args.status === "string" && args.status) {
        conditions.push(
          eq(
            enquiryTickets.status,
            args.status as "OPEN" | "CALLBACK_DUE" | "IN_PROGRESS" | "CONVERTED" | "WAITLISTED" | "CLOSED_LOST"
          )
        );
      }

      const rows = await db
        .select({
          id: enquiryTickets.id,
          ticketNumber: enquiryTickets.ticketNumber,
          patientName: enquiryTickets.patientName,
          phone: enquiryTickets.phone,
          channel: enquiryTickets.channel,
          status: enquiryTickets.status,
          chiefComplaint: enquiryTickets.chiefComplaint,
          preferredDate: enquiryTickets.preferredDate,
          createdAt: enquiryTickets.createdAt,
        })
        .from(enquiryTickets)
        .where(and(...conditions))
        .orderBy(desc(enquiryTickets.createdAt))
        .limit(limit);

      return { result: { count: rows.length, enquiries: rows } };
    }

    case "list_waitlist": {
      const limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
      const conditions = [
        eq(waitlistEntries.organizationId, organizationId),
        ...effectiveBranchFilter(waitlistEntries.branchId),
      ];
      if (typeof args.status === "string" && args.status) {
        conditions.push(
          eq(waitlistEntries.status, args.status as "WAITING" | "OFFERED" | "CONFIRMED" | "EXPIRED" | "CANCELLED")
        );
      } else {
        conditions.push(inArray(waitlistEntries.status, ["WAITING", "OFFERED"]));
      }

      const rows = await db
        .select({
          id: waitlistEntries.id,
          status: waitlistEntries.status,
          priority: waitlistEntries.priority,
          preferredDateStart: waitlistEntries.preferredDateStart,
          preferredDateEnd: waitlistEntries.preferredDateEnd,
          preferredTimeWindow: waitlistEntries.preferredTimeWindow,
          patientName: patients.fullName,
          patientPhone: patients.phone,
          doctorName: doctors.fullName,
        })
        .from(waitlistEntries)
        .leftJoin(patients, eq(waitlistEntries.patientId, patients.id))
        .leftJoin(doctors, eq(waitlistEntries.preferredDoctorId, doctors.id))
        .where(and(...conditions))
        .orderBy(desc(waitlistEntries.createdAt))
        .limit(limit);

      return { result: { count: rows.length, waitlist: rows } };
    }

    case "list_patient_invoices": {
      const limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
      const targetPatId =
        args.allPatients === true ? null : isUuid(args.patientId) ? args.patientId : openPatientId;
      const conditions = [
        eq(invoices.organizationId, organizationId),
        ...effectiveBranchFilter(invoices.branchId),
      ];
      if (targetPatId) {
        conditions.push(eq(invoices.patientId, targetPatId));
      }
      if (typeof args.paymentStatus === "string" && args.paymentStatus) {
        conditions.push(
          eq(invoices.paymentStatus, args.paymentStatus as "pending" | "partially_paid" | "paid" | "refunded"),
          // Drafts carry "pending" too, but nothing is owed on them yet
          ne(invoices.status, "DRAFT")
        );
      }

      const rows = await db
        .select({
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          patientName: patients.fullName,
          status: invoices.status,
          paymentStatus: invoices.paymentStatus,
          grandTotal: invoices.grandTotal,
          amountPaid: invoices.amountPaid,
          balanceDue: invoices.balanceDue,
          createdAt: invoices.createdAt,
        })
        .from(invoices)
        .leftJoin(patients, eq(invoices.patientId, patients.id))
        .where(and(...conditions))
        .orderBy(desc(invoices.createdAt))
        .limit(limit);

      return {
        result: { of: targetPatId ? "one patient" : "all patients", count: rows.length, invoices: rows },
      };
    }

    case "get_clinic_summary": {
      const apptConds = [
        eq(appointments.organizationId, organizationId),
        eq(appointments.appointmentDate, ctx.todayDateStr),
        ...effectiveBranchFilter(appointments.branchId),
      ];
      const todayAppts = await db
        .select({ status: appointments.status })
        .from(appointments)
        .where(and(...apptConds));

      const statusCounts: Record<string, number> = {};
      for (const a of todayAppts) {
        statusCounts[a.status] = (statusCounts[a.status] || 0) + 1;
      }

      let openEnquiriesCount: number | null = null;
      const canReadEnquiries = staffAccess
        ? canUseEvaTool("list_enquiries", staffAccess).allowed
        : hasRolePermission(actorRole, "enquiry", "read");
      if (canReadEnquiries) {
        const openEnq = await db
          .select({ id: enquiryTickets.id })
          .from(enquiryTickets)
          .where(
            and(
              eq(enquiryTickets.organizationId, organizationId),
              inArray(enquiryTickets.status, ["OPEN", "CALLBACK_DUE"]),
              ...effectiveBranchFilter(enquiryTickets.branchId)
            )
          );
        openEnquiriesCount = openEnq.length;
      }

      let pendingBillingSummary: { count: number; totalDue: number } | null = null;
      const canSeeFinancials =
        staffAccess && staffAccess.role !== "owner"
          ? staffAccess.controls?.canViewFinancials === true
          : hasRolePermission(actorRole, "billing", "read");
      if (canSeeFinancials) {
        const unpaid = await db
          .select({ balanceDue: invoices.balanceDue })
          .from(invoices)
          .where(
            and(
              eq(invoices.organizationId, organizationId),
              // A draft bill is not owed yet
              ne(invoices.status, "DRAFT"),
              inArray(invoices.paymentStatus, ["pending", "partially_paid"]),
              ...effectiveBranchFilter(invoices.branchId)
            )
          )
          .limit(200);
        pendingBillingSummary = {
          count: unpaid.length,
          totalDue: unpaid.reduce((sum, r) => sum + Number(r.balanceDue || 0), 0),
        };
      }

      return {
        result: {
          date: ctx.todayDateStr,
          totalAppointmentsToday: todayAppts.length,
          appointmentsByStatus: statusCounts,
          openEnquiriesCount,
          pendingBillingSummary,
        },
      };
    }

    case "list_staff_members": {
      const q = String(args.query || "").trim().toLowerCase();
      const matches = !q
        ? ctx.staffList
        : ctx.staffList.filter(
            (s) =>
              s.name.toLowerCase().includes(q) ||
              s.role.toLowerCase().includes(q) ||
              (s.designation || "").toLowerCase().includes(q) ||
              (s.department || "").toLowerCase().includes(q)
          );
      return { result: { count: matches.length, staff: matches } };
    }

    case "patch_active_draft": {
      const patch: CopilotDraftPatch = {};
      if (typeof args.chiefComplaint === "string") patch.chiefComplaint = args.chiefComplaint;
      if (typeof args.diagnosis === "string") patch.diagnosis = args.diagnosis;
      if (typeof args.clinicalAdvice === "string") patch.clinicalAdvice = args.clinicalAdvice;
      if (typeof args.followUpDays === "number" && Number.isFinite(args.followUpDays)) {
        patch.followUpDays = Math.max(0, Math.floor(args.followUpDays));
      }
      if (typeof args.followUpInstructions === "string") {
        patch.followUpInstructions = args.followUpInstructions;
      }
      if (Array.isArray(args.addSymptoms)) {
        patch.addSymptoms = args.addSymptoms.map((s) => String(s).trim()).filter(Boolean);
      }
      if (Array.isArray(args.removeSymptoms)) {
        patch.removeSymptoms = args.removeSymptoms.map((s) => String(s).trim()).filter(Boolean);
      }
      if (Array.isArray(args.addMedicines)) {
        patch.addMedicines = args.addMedicines
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
          .map((m) => ({
            brandName: String(m.brandName || "").trim(),
            dosage: typeof m.dosage === "string" ? m.dosage.trim() : "",
            frequency: typeof m.frequency === "string" ? m.frequency.trim() : "",
            durationDays: typeof m.durationDays === "number" ? Math.max(0, Math.floor(m.durationDays)) : 0,
            instructions: typeof m.instructions === "string" ? m.instructions.trim() : "",
          }))
          .filter((m) => m.brandName.length > 0);
      }
      if (Array.isArray(args.removeMedicines)) {
        patch.removeMedicines = args.removeMedicines.map((s) => String(s).trim()).filter(Boolean);
      }
      if (Array.isArray(args.addTherapies)) {
        patch.addTherapies = args.addTherapies
          .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
          .map((t) => ({
            therapyName: String(t.therapyName || "").trim(),
            frequency: typeof t.frequency === "string" ? t.frequency.trim() : "",
            duration: typeof t.duration === "string" ? t.duration.trim() : "",
            instructions: typeof t.instructions === "string" ? t.instructions.trim() : "",
          }))
          .filter((t) => t.therapyName.length > 0);
      }
      if (Array.isArray(args.removeTherapies)) {
        patch.removeTherapies = args.removeTherapies.map((s) => String(s).trim()).filter(Boolean);
      }
      if (Array.isArray(args.addBillableItems)) {
        patch.addBillableItems = args.addBillableItems
          .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object"))
          .map((b) => ({
            description: String(b.description || "").trim(),
            quantity: typeof b.quantity === "number" && b.quantity > 0 ? Math.floor(b.quantity) : 1,
            unitPrice: typeof b.unitPrice === "number" && b.unitPrice >= 0 ? b.unitPrice : 0,
          }))
          .filter((b) => b.description.length > 0);
      }
      if (Array.isArray(args.removeBillableItems)) {
        patch.removeBillableItems = args.removeBillableItems.map((s) => String(s).trim()).filter(Boolean);
      }

      const summary =
        (typeof args.summary === "string" && args.summary.trim()) ||
        "Updated active clinical draft form.";

      return {
        result: { applied: true, summary, patch },
        streamEvent: {
          type: "draft_patch",
          patch,
          summary,
        },
      };
    }

    case "prepare_followup_booking": {
      const targetPatId = isUuid(args.patientId) ? args.patientId : openPatientId;
      if (!targetPatId) return { result: { error: "Which patient should I book?" } };
      const date =
        (typeof args.date === "string" && args.date) ||
        (typeof args.appointmentDate === "string" && args.appointmentDate);
      if (!date) return { result: { error: "Which date should I book?" } };

      let doctor = namedDoctor ?? (ctx.doctor?.id === (doctorId || ctx.doctor?.id) ? ctx.doctor : null);
      if (!doctor) {
        // The doctor of the open visit is the usual choice for a follow-up.
        const visit =
          options.appointmentId && targetPatId === openPatientId
            ? await EvaLookupService.getAppointment(lookupScope, options.appointmentId)
            : null;
        const found = await lookUpDoctor(organizationId, visit?.doctorName ?? undefined);
        if (found.kind === "none") return { result: { error: found.error } };
        if (found.kind === "choose") return needsChoice(found.choice);
        doctor = found.value;
      }

      const { slots, unavailableReason } = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId,
        doctorId: doctor.id,
        date,
        branchId: branchId || undefined,
        maxSlots: 50,
        filterPastSlots: true,
      });
      const asked = typeof args.timeSlot === "string" ? args.timeSlot.padStart(5, "0") : null;
      const timeSlot = asked ?? slots[0]?.timeSlot;
      if (!timeSlot) {
        return {
          result: {
            error: `${doctor.fullName} has no open time on ${showDate(date)}. ${unavailableReason ?? ""}`.trim(),
          },
        };
      }
      const isListed = slots.some((slot) => slot.timeSlot === timeSlot);
      const patientName = namedPatient?.fullName ?? openPatientName ?? "the open patient";
      const payload = {
        patientId: targetPatId,
        patientName,
        doctorId: doctor.id,
        doctorName: doctor.fullName,
        branchId: branchId || null,
        department: doctor.specialty || "General Medicine",
        appointmentDate: date,
        timeSlot,
        chiefComplaints:
          (typeof args.chiefComplaints === "string" && args.chiefComplaints) || "Follow-up consultation",
        summary: `Book ${patientName} with ${doctor.fullName} on ${showDate(date)} at ${timeSlot}.${
          isListed ? "" : " This time is not in the doctor's open times."
        }`,
      };
      return {
        result: { prepared: true, cardType: "BOOK_FOLLOWUP", message: payload.summary },
        streamEvent: { type: "action_card", cardType: "BOOK_FOLLOWUP", payload },
      };
    }

    case "prepare_appointment_status_update":
    case "prepare_reschedule_appointment": {
      const wantedId = isUuid(args.appointmentId) ? args.appointmentId : null;
      let appointmentId = wantedId;
      if (namedPatient) {
        // A visit is only used when it really belongs to the patient who was named.
        const all = await EvaLookupService.listOpenAppointments(
          lookupScope,
          namedPatient.id,
          ctx.todayDateStr
        );
        const sameDate = all.filter((a) => a.appointmentDate === args.currentDate);
        // Somebody who already came is not the visit to move, when a later one is booked.
        const ahead = all.filter((a) => a.status === "scheduled" || a.status === "pending_approval");
        const open =
          sameDate.length > 0
            ? sameDate
            : name === "prepare_reschedule_appointment" && ahead.length > 0
            ? ahead
            : all;
        if (open.length === 0) {
          return { result: { error: `${namedPatient.fullName} has no open appointment.` } };
        }
        // An id chosen by the model does not count, only one that the person tapped.
        const tapped = options.pickedValue ? all.find((a) => a.id === options.pickedValue) : null;
        const chosen = tapped ?? (open.length === 1 ? open[0] : null);
        if (!chosen) {
          return needsChoice({
            question: `Which appointment of ${namedPatient.fullName}?`,
            argument: "appointmentId",
            options: open.slice(0, 5).map((a) => ({
              label: `${showDate(a.appointmentDate)} ${a.timeSlot} · ${a.doctorName ?? "Doctor"}`,
              value: a.id,
            })),
          });
        }
        appointmentId = chosen.id;
      }
      appointmentId ??= options.appointmentId ?? null;
      const visit = appointmentId
        ? await EvaLookupService.getAppointment(lookupScope, appointmentId)
        : null;
      if (!visit) return { result: { error: "Which patient's appointment do you mean?" } };
      const person = visit.patientName || "Patient";
      const current = `${showDate(visit.appointmentDate)} at ${visit.timeSlot}`;
      const shared = {
        appointmentId: visit.id,
        patientName: person,
        doctorName: visit.doctorName || "Doctor",
        appointmentDate: visit.appointmentDate,
        timeSlot: visit.timeSlot,
        currentStatus: visit.status,
        reason: typeof args.reason === "string" ? args.reason.trim() : null,
      };

      if (name === "prepare_appointment_status_update") {
        const nextStatus = String(args.status);
        if (!allowedByRole("appointment", nextStatus === "cancelled" ? "cancel" : "update")) {
          return { result: { error: "Changing appointments is not in your access." } };
        }
        const payload = {
          ...shared,
          nextStatus,
          summary:
            nextStatus === "cancelled"
              ? `Cancel ${person}'s appointment on ${current}.`
              : `Mark ${person}'s appointment on ${current} as ${nextStatus.replace(/_/g, " ")}.`,
        };
        return {
          result: { prepared: true, cardType: "UPDATE_APPOINTMENT_STATUS", message: payload.summary },
          streamEvent: { type: "action_card", cardType: "UPDATE_APPOINTMENT_STATUS", payload },
        };
      }

      const newDate = String(args.date);
      const newTimeSlot =
        typeof args.timeSlot === "string" ? args.timeSlot.padStart(5, "0") : visit.timeSlot;
      const payload = {
        ...shared,
        newDate,
        newTimeSlot,
        summary: `Move ${person}'s appointment from ${current} to ${showDate(newDate)} at ${newTimeSlot}.`,
      };
      return {
        result: { prepared: true, cardType: "RESCHEDULE_APPOINTMENT", message: payload.summary },
        streamEvent: { type: "action_card", cardType: "RESCHEDULE_APPOINTMENT", payload },
      };
    }

    case "open_patient_profile": {
      const targetPatId = isUuid(args.patientId) ? args.patientId : openPatientId;
      if (!targetPatId) return { result: { error: "Whose profile should I open?" } };
      const label = `${namedPatient?.fullName ?? openPatientName ?? "the patient"}'s profile`;
      return {
        result: { navigated: true, page: label },
        streamEvent: {
          type: "page_action",
          action: { type: "NAVIGATE", href: `/patients/${targetPatId}`, pageKey: "patients", label },
        },
      };
    }

    case "preview_block_doctor_slot": {
      let targetDocId = (typeof args.doctorId === "string" && args.doctorId) || doctorId || ctx.doctor?.id;
      if (actorRole === "doctor" && ctx.linkedDoctorId) {
        targetDocId = ctx.linkedDoctorId;
      }
      if (!targetDocId) {
        return { result: { error: "Doctor ID is required to preview slot blocking." } };
      }

      const startAt =
        typeof args.startAt === "string" ? new Date(args.startAt) : new Date(Date.now() + 60 * 60 * 1000);
      const endAt =
        typeof args.endAt === "string" ? new Date(args.endAt) : new Date(startAt.getTime() + 2 * 60 * 60 * 1000);

      try {
        const blockDryRun = await ScheduleService.blockDoctorSlot(organizationId, {
          doctorId: targetDocId,
          startAt,
          endAt,
          reason: (typeof args.reason === "string" && args.reason) || "Doctor leave / surgery preview",
          dryRun: true,
        });

        const payload = {
          doctorId: targetDocId,
          doctorName: ctx.doctor?.fullName || "Assigned Doctor",
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          reason: (typeof args.reason === "string" && args.reason) || "Doctor leave / surgery",
          conflictCount: blockDryRun.conflictCount,
          conflicts: blockDryRun.conflicts,
          requiresConfirmation: true,
        };

        return {
          result: {
            dryRun: true,
            conflictCount: blockDryRun.conflictCount,
            conflicts: blockDryRun.conflicts,
            message: `Simulated slot block. Found ${blockDryRun.conflictCount} conflict(s). Action card presented for confirmation.`,
          },
          streamEvent: {
            type: "action_card",
            cardType: "BLOCK_SLOT",
            payload,
          },
        };
      } catch (err: unknown) {
        return {
          result: { error: err instanceof Error ? err.message : "Failed to simulate slot block." },
        };
      }
    }

    case "prepare_register_patient": {
      const fullName = String(args.fullName || "").trim();
      const phone = String(args.phone || "").trim();
      const gender = String(args.gender || "").toLowerCase();
      if (!fullName || !phone || !["male", "female", "other"].includes(gender)) {
        return {
          result: {
            error: "fullName, phone, and gender (male/female/other) are required to register a patient.",
          },
        };
      }

      const payload = {
        fullName,
        phone,
        gender: gender as "male" | "female" | "other",
        age: typeof args.age === "number" && Number.isFinite(args.age) ? Math.floor(args.age) : null,
        city: typeof args.city === "string" ? args.city.trim() || null : null,
        allergies: Array.isArray(args.allergies) ? args.allergies.map(String).filter(Boolean) : [],
        chronicConditions: Array.isArray(args.chronicConditions)
          ? args.chronicConditions.map(String).filter(Boolean)
          : [],
        branchId: branchId || null,
      };

      return {
        result: {
          prepared: true,
          cardType: "REGISTER_PATIENT",
          payload,
          message: `Prepared patient registration card for ${fullName}. User must confirm to create record.`,
        },
        streamEvent: {
          type: "action_card",
          cardType: "REGISTER_PATIENT",
          payload,
        },
      };
    }

    case "prepare_update_patient": {
      const targetPatId = isUuid(args.patientId) ? args.patientId : openPatientId;
      if (!targetPatId) {
        return { result: { error: "Please select or specify a patient to update." } };
      }

      const [existing] = await db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          uhid: patients.uhid,
          allergies: patients.allergies,
          chronicConditions: patients.chronicConditions,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, targetPatId)))
        .limit(1);

      if (!existing) {
        return { result: { error: "Patient not found in this clinic." } };
      }

      const updates: Record<string, unknown> = {};
      if (typeof args.phone === "string" && args.phone.trim()) updates.phone = args.phone.trim();
      if (typeof args.city === "string" && args.city.trim()) updates.city = args.city.trim();
      if (typeof args.address === "string" && args.address.trim()) updates.address = args.address.trim();
      // These lists are added to. Sending only the new entry must never drop a known allergy.
      if (Array.isArray(args.allergies)) {
        updates.allergies = addAllergies(existing.allergies ?? [], args.allergies.map(String));
      }
      if (Array.isArray(args.chronicConditions)) {
        updates.chronicConditions = Array.from(
          new Set([
            ...(existing.chronicConditions ?? []),
            ...args.chronicConditions.map((c) => String(c).trim()).filter(Boolean),
          ])
        );
      }

      if (Object.keys(updates).length === 0) {
        return { result: { error: "No valid patient fields provided to update." } };
      }

      const payload = {
        patientId: existing.id,
        patientName: existing.fullName,
        patientUhid: existing.uhid,
        updates,
        summary: `Update ${existing.fullName}: ${Object.entries(updates)
          .map(([key, value]) => `${UPDATE_LABELS[key] ?? key} ${Array.isArray(value) ? value.join(", ") : value}`)
          .join("; ")}.`,
      };

      return {
        result: {
          prepared: true,
          cardType: "UPDATE_PATIENT",
          payload,
          message: `Prepared update confirmation card for ${existing.fullName}.`,
        },
        streamEvent: {
          type: "action_card",
          cardType: "UPDATE_PATIENT",
          payload,
        },
      };
    }

    case "prepare_create_enquiry": {
      const patientName = String(args.patientName || "").trim();
      const phone = String(args.phone || "").trim();
      if (!patientName || !phone) {
        return { result: { error: "patientName and phone are required to log an enquiry." } };
      }

      const payload = {
        patientName,
        phone,
        chiefComplaint: typeof args.chiefComplaint === "string" ? args.chiefComplaint.trim() || null : null,
        preferredDate:
          typeof args.preferredDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.preferredDate)
            ? args.preferredDate
            : null,
        channel:
          typeof args.channel === "string" &&
          ["WALK_IN", "WHATSAPP", "PHONE_IVR", "WEBSITE", "GOOGLE", "JUSTDIAL", "SOCIAL_MEDIA"].includes(
            args.channel
          )
            ? args.channel
            : "WALK_IN",
        notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
        branchId: branchId || null,
      };

      return {
        result: {
          prepared: true,
          cardType: "CREATE_ENQUIRY",
          payload,
          message: `Prepared enquiry ticket card for ${patientName}.`,
        },
        streamEvent: {
          type: "action_card",
          cardType: "CREATE_ENQUIRY",
          payload,
        },
      };
    }

    case "prepare_staff_notification": {
      const toStringList = (val: unknown): string[] => {
        if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
        if (typeof val === "string") {
          return val
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
        }
        return [];
      };

      const requestedIds = toStringList(args.recipientUserIds);
      const requestedNames = toStringList(args.recipientNames).map((n) => n.replace(/^@+/, "").toLowerCase());
      const singleQuery = String(args.recipientQuery || args.staffName || args.role || "")
        .replace(/^@+/, "")
        .trim()
        .toLowerCase();

      const matchedMap = new Map<string, CopilotStaffMember>();
      for (const s of ctx.staffList) {
        if (requestedIds.includes(s.userId)) {
          matchedMap.set(s.userId, s);
          continue;
        }
        const hay = `${s.name} ${s.role} ${s.designation || ""} ${s.department || ""}`.toLowerCase();
        if (requestedNames.some((rn) => hay.includes(rn))) {
          matchedMap.set(s.userId, s);
          continue;
        }
        if (singleQuery) {
          if (singleQuery === "all") {
            if (s.userId !== actorUserId) matchedMap.set(s.userId, s);
          } else if (hay.includes(singleQuery)) {
            matchedMap.set(s.userId, s);
          }
        }
      }

      const recipients = Array.from(matchedMap.values());
      if (recipients.length === 0) {
        return {
          result: {
            error: "No matching active staff member found in this clinic.",
            availableStaff: ctx.staffList.map((s) => ({
              userId: s.userId,
              name: s.name,
              role: s.role,
              designation: s.designation,
            })),
          },
        };
      }

      const noteText = String(args.message || "").trim();
      if (!noteText) return { result: { error: "Notification message text is required." } };

      const includePatient = args.includePatientContext !== false && Boolean(ctx.selectedPatient);
      const activePatientId = includePatient && ctx.selectedPatient ? ctx.selectedPatient.id : null;
      const queueMatch = activePatientId
        ? ctx.queue.find((q) => q.patientId === activePatientId)
        : undefined;
      const resolvedApptId = options.appointmentId || queueMatch?.id || null;

      const targetModule = String(args.targetModule || "copilot").toLowerCase();
      let sourcePage = "Doctor AI Copilot";
      let sourcePath = "/dashboard/copilot";
      const qp = new URLSearchParams();
      if (activePatientId) qp.set("patientId", activePatientId);
      if (resolvedApptId) qp.set("appointmentId", resolvedApptId);
      const qs = qp.toString() ? `?${qp.toString()}` : "";

      if (targetModule === "opd") {
        sourcePage = "OPD Workup Form";
        sourcePath = `/opd${qs}`;
      } else if (targetModule === "patient" && activePatientId) {
        sourcePage = "Patient Record";
        sourcePath = `/patients/${activePatientId}`;
      } else if (targetModule === "billing") {
        sourcePage = "Billing & Invoices";
        sourcePath = activePatientId ? `/billing?patientId=${activePatientId}` : "/billing";
      } else {
        sourcePage = "Doctor AI Copilot";
        sourcePath = `/dashboard/copilot${qs}`;
      }

      const cardPayload = {
        recipients: recipients.map((r) => ({
          userId: r.userId,
          name: r.name,
          role: r.role,
          designation: r.designation,
        })),
        recipientUserIds: recipients.map((r) => r.userId),
        message: noteText,
        sourcePage,
        sourcePath,
        patientId: activePatientId,
        patientName: includePatient && ctx.selectedPatient ? ctx.selectedPatient.fullName : null,
        patientUhid: includePatient && ctx.selectedPatient ? ctx.selectedPatient.uhid : null,
        patientPhone:
          includePatient && ctx.selectedPatient
            ? ctx.selectedPatient.phoneE164 || ctx.selectedPatient.phone
            : null,
        appointmentId: resolvedApptId,
        branchId: branchId || null,
        metadataJson: {
          doctorName: ctx.doctor?.fullName || queueMatch?.doctorName || null,
          appointmentDate: ctx.todayDateStr,
          timeSlot: queueMatch?.timeSlot || null,
          tokenNumber: queueMatch?.tokenNumber ?? null,
        },
        isConfirmed: false,
      };

      return {
        result: {
          prepared: true,
          recipientCount: recipients.length,
          recipients: recipients.map((r) => `${r.name} (${r.role})`),
          message: `Prepared staff notification card for ${recipients.map((r) => r.name).join(", ")}.`,
        },
        streamEvent: {
          type: "action_card",
          cardType: "NOTIFY_STAFF",
          payload: cardPayload,
        },
      };
    }

    case "navigate_to_page": {
      const requested = String(args.page || "").trim().toLowerCase();
      if (!requested) {
        return { result: { error: "Target page name is required." } };
      }
      const target = findEvaRoute(requested);
      if (!target) {
        return {
          result: {
            error: `Unknown page '${requested}'. Available: ${EVA_ROUTE_MAP.map((r) => r.key).join(", ")}.`,
          },
        };
      }
      if (
        actorRole !== "owner" &&
        target.key !== "notifications" &&
        Array.isArray(options.allowedPages) &&
        !options.allowedPages.includes(target.page ?? target.key)
      ) {
        return {
          result: {
            error: `Forbidden: Your account does not have access to the '${target.label}' page.`,
          },
        };
      }
      return {
        result: { navigated: true, page: target.label, href: target.href },
        streamEvent: {
          type: "page_action",
          action: {
            type: "NAVIGATE",
            href: target.href,
            pageKey: target.key,
            label: target.label,
          },
        },
      };
    }

    case "select_opd_patient": {
      if (
        !allowedByRole("appointment", "read") ||
        !allowedByRole("patient", "read")
      ) {
        return { result: { error: "Forbidden: Missing appointment/patient read permission." } };
      }
      const q = String(args.query || "").trim();
      const reqApptId = typeof args.appointmentId === "string" ? args.appointmentId : undefined;
      const reqPatId = typeof args.patientId === "string" ? args.patientId : undefined;

      // Match today's queue first. When several patients match, no id is sent, so the
      // screen asks which one was meant instead of opening the first.
      const matched = matchQueuePatient(ctx.queue, {
        appointmentId: reqApptId,
        patientId: reqPatId,
        query: q,
      });
      let queueMatch = matched.kind === "match" ? matched.entry : undefined;
      let query = q;
      const isOpen = Boolean(
        openPatient && (queueMatch?.patientId === openPatient.id || q === openPatient.name)
      );
      const isNumber = !queueMatch && /\d/.test(q);
      if (
        !isOpen &&
        !isNumber &&
        options.isPatientMentioned?.(queueMatch ?? { patientName: q }) === false
      ) {
        // Without a name the screen asks which patient is meant, and keeps the rest for them.
        return {
          result: { selected: false, message: "No patient was named. The screen is asking which one." },
          streamEvent: { type: "page_action", action: { type: "OPD_SELECT_PATIENT" } },
        };
      }
      if (queueMatch && options.spokenText && !isIdentifiedInSpeech(queueMatch, options.spokenText)) {
        const spokenName = spokenPartOfName(queueMatch.patientName || "", options.spokenText);
        if (spokenName && matchQueuePatient(ctx.queue, { query: spokenName }).kind === "ambiguous") {
          queueMatch = undefined;
          query = spokenName;
        }
      }
      if (!queueMatch && query !== q) {
        return {
          result: {
            selected: false,
            error: `More than one patient matches "${query}". The screen is asking which one.`,
          },
          streamEvent: { type: "page_action", action: { type: "OPD_SELECT_PATIENT", query } },
        };
      }

      return {
        result: {
          selected: true,
          patientName: queueMatch?.patientName || q || "Patient",
          appointmentId: queueMatch?.id || reqApptId || null,
          patientId: queueMatch?.patientId || reqPatId || null,
        },
        streamEvent: {
          type: "page_action",
          action: {
            type: "OPD_SELECT_PATIENT",
            appointmentId: queueMatch?.id,
            patientId: queueMatch?.patientId ?? (q ? undefined : reqPatId),
            query: q || undefined,
            patientName: queueMatch?.patientName || q || undefined,
          },
        },
      };
    }

    case "switch_or_add_opd_workup": {
      if (!allowedByRole("prescription", "draft")) {
        return { result: { error: "Forbidden: Your role cannot add or edit OPD workup forms." } };
      }
      const reason = String(args.workupReason || "").trim().toUpperCase();
      if (!isValidWorkupReason(reason)) {
        return {
          result: {
            error: `Invalid workupReason '${reason}'. Valid options: ${OPD_WORKUP_REASONS.join(", ")}.`,
          },
        };
      }
      const label = reason.replace(/_/g, " ");
      return {
        result: { switched: true, workupReason: reason, label },
        streamEvent: {
          type: "page_action",
          action: {
            type: "OPD_SWITCH_WORKUP",
            workupReason: reason,
            label,
          },
        },
      };
    }

    case "patch_opd_workup": {
      if (!allowedByRole("prescription", "draft")) {
        return { result: { error: "Forbidden: Your role cannot edit OPD workup forms." } };
      }
      const patch = args.patch && typeof args.patch === "object" && !Array.isArray(args.patch)
        ? (args.patch as Record<string, unknown>)
        : {};
      const clear = Array.isArray(args.clear) ? args.clear.map(String) : [];
      if (Object.keys(patch).length === 0 && clear.length === 0) {
        return { result: { error: "A non-empty patch or clear list is required." } };
      }
      const rawReason = typeof args.workupReason === "string"
        ? args.workupReason.trim().toUpperCase()
        : undefined;
      const workupReason = rawReason && isValidWorkupReason(rawReason) ? rawReason : undefined;
      const summary = String(args.summary || "Updated OPD workup fields").trim();

      return {
        result: { patched: true, workupReason: workupReason || options.pageContext?.activeWorkupReason || "ACTIVE", summary },
        streamEvent: {
          type: "page_action",
          action: {
            type: "OPD_PATCH_WORKUP",
            workupReason,
            patch: dropUnspokenNone(patch, options.spokenText),
            summary,
            overwrite: args.overwrite === true || asksForChange(options.spokenText),
            ...(clear.length > 0 ? { clear } : {}),
          },
        },
      };
    }

    case "save_opd_workup": {
      if (!allowedByRole("prescription", "draft")) {
        return { result: { error: "Forbidden: Your role cannot save OPD workup forms." } };
      }
      return {
        result: { requested: true, status: "DRAFT" },
        streamEvent: { type: "page_action", action: { type: "OPD_SAVE_WORKUP" } },
      };
    }

    case "open_opd_modal": {
      const modal = String(args.modal || "").trim().toLowerCase();
      if (!isOpdModal(modal)) {
        return { result: { error: `modal must be one of: ${EVA_OPD_MODALS.join(", ")}.` } };
      }
      if (modal === "billing" && !allowedByRole("billing", "read")) {
        return { result: { error: "Forbidden: Your role does not have billing access." } };
      }
      if ((modal === "rx" || modal === "print") && !allowedByRole("prescription", "read")) {
        return { result: { error: "Forbidden: Your role does not have prescription access." } };
      }
      return {
        result: { opened: true, modal },
        streamEvent: {
          type: "page_action",
          action: {
            type: "OPD_OPEN_MODAL",
            modal,
          },
        },
      };
    }

    case "prefill_opd_prescription": {
      if (!allowedByRole("prescription", "draft")) {
        return { result: { error: "Forbidden: Your role cannot draft prescriptions." } };
      }
      const summary = String(args.summary || "Pre-filled prescription draft").trim();
      const medicinesRaw = Array.isArray(args.medicines) ? args.medicines : [];
      const medicines = medicinesRaw
        .map((m) => {
          const rec = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
          const brandName = String(rec.brandName || "").trim();
          if (!brandName) return null;
          return {
            brandName,
            dosage: typeof rec.dosage === "string" && rec.dosage.trim() ? rec.dosage.trim() : undefined,
            frequency: typeof rec.frequency === "string" && rec.frequency.trim() ? rec.frequency.trim() : undefined,
            durationDays:
              typeof rec.durationDays === "number" && Number.isFinite(rec.durationDays) && rec.durationDays > 0
                ? Math.round(rec.durationDays)
                : undefined,
            instructions:
              typeof rec.instructions === "string" && rec.instructions.trim()
                ? rec.instructions.trim()
                : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const therapiesRaw = Array.isArray(args.therapies) ? args.therapies : [];
      const therapies = therapiesRaw
        .map((t) => {
          const rec = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
          const therapyName = String(rec.therapyName || "").trim();
          if (!therapyName) return null;
          return {
            therapyName,
            frequency: typeof rec.frequency === "string" && rec.frequency.trim() ? rec.frequency.trim() : undefined,
            duration: typeof rec.duration === "string" && rec.duration.trim() ? rec.duration.trim() : undefined,
            instructions:
              typeof rec.instructions === "string" && rec.instructions.trim()
                ? rec.instructions.trim()
                : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const symptoms = Array.isArray(args.symptoms)
        ? args.symptoms.map((s) => String(s).trim()).filter(Boolean)
        : undefined;

      return {
        result: { prefilled: true, medicinesCount: medicines.length, therapiesCount: therapies.length },
        streamEvent: {
          type: "page_action",
          action: {
            type: "OPD_PREFILL_RX",
            summary,
            chiefComplaint: typeof args.chiefComplaint === "string" ? args.chiefComplaint.trim() || undefined : undefined,
            diagnosis: typeof args.diagnosis === "string" ? args.diagnosis.trim() || undefined : undefined,
            symptoms: symptoms?.length ? symptoms : undefined,
            clinicalAdvice: typeof args.clinicalAdvice === "string" ? args.clinicalAdvice.trim() || undefined : undefined,
            followUpDays:
              args.followUpDays !== undefined && args.followUpDays !== null && String(args.followUpDays).trim()
                ? String(args.followUpDays).trim()
                : undefined,
            followUpInstructions:
              typeof args.followUpInstructions === "string"
                ? args.followUpInstructions.trim() || undefined
                : undefined,
            remarks: typeof args.remarks === "string" ? args.remarks.trim() || undefined : undefined,
            medicines: medicines.length ? medicines : undefined,
            therapies: therapies.length ? therapies : undefined,
            removeMedicines: nameList(args.removeMedicines),
            removeTherapies: nameList(args.removeTherapies),
            removeSymptoms: nameList(args.removeSymptoms),
          },
        },
      };
    }

    case "fill_screen_fields": {
      const pathname = options.pageContext?.pathname ?? "";
      const pageKey = getPageKeyForPath(pathname);
      if (!pageKey || (staffAccess && !hasPage(staffAccess, pageKey))) {
        return { result: { error: "This page is not enabled in your Staff Access settings." } };
      }
      if (pageKey === "staff") {
        // Logins and permissions decide what Eva itself may do, so they are changed by hand.
        return { result: { error: "Staff accounts and access settings can only be changed by hand." } };
      }
      const fields = Array.isArray(args.fields) ? (args.fields as EvaScreenFill[]) : [];
      return {
        result: { filled: true, fieldsCount: fields.length },
        streamEvent: {
          type: "page_action",
          action: {
            type: "SCREEN_FILL",
            fields,
            overwrite: args.overwrite === true || asksForChange(options.spokenText),
          },
        },
      };
    }

    case "prefill_opd_billing": {
      if (
        !allowedByRole("billing", "draft") &&
        !allowedByRole("billing", "issue")
      ) {
        return { result: { error: "Forbidden: Your role cannot draft or issue bills." } };
      }
      const rawItems = Array.isArray(args.items) ? args.items : [];
      const validCats = new Set(["consultation", "procedure", "diagnostic", "optical", "pharmacy"]);
      const items = rawItems
        .map((it) => {
          const rec = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
          const description = String(rec.description || "").trim();
          if (!description) return null;
          const catStr = String(rec.category || "procedure").toLowerCase();
          return {
            description,
            category: (validCats.has(catStr) ? catStr : "procedure") as
              | "consultation"
              | "procedure"
              | "diagnostic"
              | "optical"
              | "pharmacy",
            quantity:
              typeof rec.quantity === "number" && Number.isFinite(rec.quantity) && rec.quantity > 0
                ? Math.round(rec.quantity)
                : 1,
            unitPrice:
              typeof rec.unitPrice === "number" && Number.isFinite(rec.unitPrice) && rec.unitPrice >= 0
                ? rec.unitPrice
                : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (items.length === 0) {
        return { result: { error: "At least one billable item is required to pre-fill billing." } };
      }

      const validModes = new Set(["cash", "upi", "card", "insurance", "netbanking"]);
      const rawMode = typeof args.paymentMode === "string" ? args.paymentMode.trim().toLowerCase() : "";
      const summary = String(args.summary || `Pre-filled ${items.length} bill item(s)`).trim();

      return {
        result: { prefilled: true, itemsCount: items.length },
        streamEvent: {
          type: "page_action",
          action: {
            type: "OPD_PREFILL_BILLING",
            summary,
            patientQuery:
              typeof args.patientQuery === "string" ? mentionedPatient(args.patientQuery) : undefined,
            addToExisting: args.addToExisting === true,
            items,
            discountPercent:
              typeof args.discountPercent === "number" &&
              Number.isFinite(args.discountPercent) &&
              args.discountPercent >= 0 &&
              args.discountPercent <= 100
                ? args.discountPercent
                : undefined,
            paymentMode: validModes.has(rawMode)
              ? ifSpoken(rawMode as SpokenPaymentMode)
              : undefined,
          },
        },
      };
    }

    case "control_appointments_page": {
      if (
        actorRole !== "owner" &&
        Array.isArray(options.allowedPages) &&
        !options.allowedPages.includes("appointments")
      ) {
        return { result: { error: "Forbidden: Your account does not have access to Appointments." } };
      }
      const openBooking = args.openBooking as
        | { patientQuery?: string; doctorId?: string; timeSlot?: string; date?: string }
        | undefined;
      if (openBooking && !allowedByRole("appointment", "create")) {
        return { result: { error: "Forbidden: Your role cannot book appointments." } };
      }
      return {
        result: { applied: true, module: "appointments" },
        streamEvent: {
          type: "page_action",
          action: {
            type: "APPOINTMENTS_CONTROL",
            workspaceTab: args.workspaceTab as "calendar" | "enquiries" | "waitlist" | "therapy" | undefined,
            therapySubView: args.therapySubView as "grid" | "plans" | undefined,
            selectedDate: typeof args.selectedDate === "string" ? args.selectedDate : undefined,
            doctorId: typeof args.doctorId === "string" ? args.doctorId : undefined,
            openBooking: openBooking && {
              ...openBooking,
              patientQuery: mentionedPatient(openBooking.patientQuery),
            },
          },
        },
      };
    }

    case "control_patients_page": {
      if (
        actorRole !== "owner" &&
        Array.isArray(options.allowedPages) &&
        !options.allowedPages.includes("patients")
      ) {
        return { result: { error: "Forbidden: Your account does not have access to Patients." } };
      }
      const openRegister = args.openRegister as
        | { fullName?: string; phone?: string; age?: string; gender?: string }
        | undefined;
      if (openRegister && !allowedByRole("patient", "create")) {
        return { result: { error: "Forbidden: Your role cannot register patients." } };
      }
      return {
        result: { applied: true, module: "patients" },
        streamEvent: {
          type: "page_action",
          action: {
            type: "PATIENTS_CONTROL",
            searchQuery: typeof args.searchQuery === "string" ? args.searchQuery : undefined,
            kpiFilter: typeof args.kpiFilter === "string" ? args.kpiFilter : undefined,
            openRegister,
          },
        },
      };
    }

    case "control_billing_page": {
      if (
        actorRole !== "owner" &&
        Array.isArray(options.allowedPages) &&
        !options.allowedPages.includes("billing")
      ) {
        return { result: { error: "Forbidden: Your account does not have access to Billing." } };
      }
      const prefillInvoice = args.prefillInvoice as
        | {
            patientQuery?: string;
            items?: SpokenBillItem[];
            addToExisting?: boolean;
            discountPercent?: number;
            paymentMode?: SpokenPaymentMode;
          }
        | undefined;
      if (
        (args.activeTab === "create" || prefillInvoice) &&
        !allowedByRole("billing", "draft") &&
        !allowedByRole("billing", "issue")
      ) {
        return { result: { error: "Forbidden: Your role cannot draft or issue invoices." } };
      }
      return {
        result: { applied: true, module: "billing" },
        streamEvent: {
          type: "page_action",
          action: {
            type: "BILLING_CONTROL",
            activeTab: args.activeTab as "create" | "history" | undefined,
            statusFilter: args.statusFilter as
              | "all"
              | "paid"
              | "partially_paid"
              | "pending"
              | undefined,
            search: typeof args.search === "string" ? args.search : undefined,
            prefillInvoice: prefillInvoice && {
              ...prefillInvoice,
              patientQuery: mentionedPatient(prefillInvoice.patientQuery),
              paymentMode: ifSpoken(prefillInvoice.paymentMode),
            },
          },
        },
      };
    }

    case "control_inventory_page": {
      if (
        actorRole !== "owner" &&
        Array.isArray(options.allowedPages) &&
        !options.allowedPages.includes("inventory")
      ) {
        return { result: { error: "Forbidden: Your account does not have access to Inventory." } };
      }
      if (
        args.openGrn &&
        !allowedByRole("clinic", "update") &&
        !allowedByRole("branch", "manage")
      ) {
        return { result: { error: "Forbidden: Your role cannot open stock-in (GRN) receiving." } };
      }
      return {
        result: { applied: true, module: "inventory" },
        streamEvent: {
          type: "page_action",
          action: {
            type: "INVENTORY_CONTROL",
            searchTerm: typeof args.searchTerm === "string" ? args.searchTerm : undefined,
            categoryFilter: typeof args.categoryFilter === "string" ? args.categoryFilter : undefined,
            stockFilter: typeof args.stockFilter === "string" ? args.stockFilter : undefined,
            openGrn: Boolean(args.openGrn),
          },
        },
      };
    }

    default:
      return { result: { error: `Unknown tool: ${name}` } };
  }
}
