/** One line of the audit log, as the page shows it. */
export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  module: string;
  /** What was changed, such as a patient's name or a bill number. */
  subject: string;
  branch: string | null;
  details: Array<{ label: string; before?: string; after: string }>;
}

export const AUDIT_MODULES: Record<string, string> = {
  appointments: "Appointments",
  patients: "Patients",
  opd: "OPD",
  billing: "Billing",
  staff: "Staff access",
  settings: "Settings",
  historical_entry: "Historical entry",
};

const ACTIONS: Record<string, string> = {
  PATIENT_INTAKE: "Patient registered",
  PATIENT_MERGED: "Patient records merged",
  PATIENT_ALLERGIES_CHANGED: "Allergies changed",
  PATIENT_DOCUMENT_ADDED: "Document added",
  PATIENT_DOCUMENT_REMOVED: "Document removed",
  PATIENT_CHECKED_IN: "Patient checked in",
  APPOINTMENT_APPROVED: "Appointment approved",
  APPOINTMENT_REJECTED: "Appointment rejected",
  SLOT_DURATION_OVERRIDE: "Appointment length changed",
  SERIES_EXTENDED: "Therapy sessions added",
  SERIES_CANCELLED: "Therapy sessions cancelled",
  THERAPY_RESCHEDULE_REJECTED: "Reschedule request rejected",
  PRE_VISIT_FORM_SUBMITTED: "Pre-visit form submitted",
  DOCTOR_BREAK_ADDED: "Doctor break added",
  CARE_PLAN_CREATED: "Care plan created",
  CARE_PLAN_UPDATED: "Care plan updated",
  CARE_PLAN_INVOICED: "Care plan billed",
  HISTORICAL_RECORD_IMPORTED: "Past record entered",
  INVOICE_ISSUED: "Bill issued",
  PAYMENT_RECORDED: "Payment recorded",
  PRESCRIPTION_APPROVED: "Prescription approved",
  OPD_DRAFT_REMOVED: "OPD draft form removed",
  STAFF_ADDED: "Staff member added",
  STAFF_ACCESS_CHANGED: "Staff access changed",
  STAFF_REMOVED: "Staff member removed",
  PERSONAL_NUMBER_COMMUNICATION_BLOCKED: "Message to a personal number blocked",
};

/** "newTotalSessions" and "NOTIFICATION_UPDATE_TRIGGER" both become words a person can read. */
export function toWords(value: string): string {
  const words = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function auditActionLabel(action: string): string {
  return ACTIONS[action] ?? toWords(action);
}

export function auditModuleLabel(module: string): string {
  return AUDIT_MODULES[module] ?? toWords(module);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return UUID.test(value) ? "" : value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(show).filter(Boolean).join(", ");
  if (typeof value === "object") {
    return Object.entries(value)
      .map(([key, inner]) => {
        const shown = show(inner);
        return shown ? `${toWords(key)}: ${shown}` : "";
      })
      .filter(Boolean)
      .join("; ");
  }
  return "";
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** A removed form can hold a hundred fields. The full record stays in the database. */
const short = (text: string) => (text.length > 300 ? `${text.slice(0, 300)}…` : text);

/** The stored change in words. Internal ids and empty values are left out. */
export function auditDetails(oldData: unknown, newData: unknown): AuditEntry["details"] {
  const before = record(oldData);
  const after = record(newData);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
    const was = short(show(before[key]));
    const now = short(show(after[key]));
    if (!was && !now) return [];
    if (key in before) return [{ label: toWords(key), before: was || "Empty", after: key in after ? now || "Empty" : "" }];
    return [{ label: toWords(key), after: now }];
  });
}
