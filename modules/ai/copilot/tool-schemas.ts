import { z } from "zod";
import { OPD_WORKUP_REASONS } from "@/lib/validations/opd-workup";

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

/** Reads a spoken amount such as 500, "500" or "₹1,200". Anything else is left for Zod to reject. */
function toNumber(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const match = /^(?:₹|rs\.?|inr)?\s*(-?\d+(?:\.\d+)?)\s*(?:%|₹|rs\.?|rupees?|\/-)?$/i.exec(
    value.replace(/,/g, "").trim()
  );
  return match ? Number(match[1]) : value;
}

/** Reads a spoken duration in days: 7, "7 days", "2 weeks" or "1 month". */
function toDays(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const match = /^(\d+(?:\.\d+)?)\s*(days?|d|weeks?|wks?|months?)?$/i.exec(value.trim());
  if (!match) return value;
  const unit = (match[2] || "d").toLowerCase();
  const factor = unit.startsWith("w") ? 7 : unit.startsWith("m") ? 30 : 1;
  return Number(match[1]) * factor;
}

/** Matches a spoken word to one of the allowed values. Unknown words become undefined. */
function oneOf<const T extends readonly [string, ...string[]]>(
  values: T,
  aliases: Record<string, T[number]> = {}
) {
  return z.preprocess((value) => {
    if (typeof value !== "string") return undefined;
    const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
    return values.find((v) => v === key || `${v}s` === key || `${v}es` === key) ?? aliases[key];
  }, z.enum(values).optional());
}

const billCategory = oneOf(["consultation", "procedure", "diagnostic", "optical", "pharmacy"], {
  medicine: "pharmacy",
  medicines: "pharmacy",
  investigation: "diagnostic",
  test: "diagnostic",
  scan: "diagnostic",
  lab: "diagnostic",
});

const paymentModeArg = oneOf(["cash", "upi", "card", "insurance", "netbanking"], {
  gpay: "upi",
  google_pay: "upi",
  phonepe: "upi",
  phone_pe: "upi",
  paytm: "upi",
  credit_card: "card",
  debit_card: "card",
  net_banking: "netbanking",
});

const spokenBillItems = z.array(
  z.object({
    description: z.string().trim().min(1, "Item description is required").max(200),
    category: billCategory,
    quantity: z.preprocess(toNumber, z.number().finite().positive().max(1000).optional()),
    unitPrice: z.preprocess(toNumber, z.number().finite().min(0).max(1000000).optional()),
  })
);

const discountPercentArg = z.preprocess(toNumber, z.number().finite().min(0).max(100).optional());

const medicineDraftItemSchema = z.object({
  brandName: z.string().trim().min(1, "brandName is required").max(160),
  dosage: z.string().trim().max(120).optional(),
  frequency: z.string().trim().max(120).optional(),
  durationDays: z.preprocess(toDays, z.number().finite().positive().max(365).optional()),
  instructions: z.string().trim().max(300).optional(),
});

const therapyDraftItemSchema = z.object({
  therapyName: z.string().trim().min(1, "therapyName is required").max(160),
  frequency: z.string().trim().max(120).optional(),
  duration: z.string().trim().max(120).optional(),
  instructions: z.string().trim().max(300).optional(),
});

const billableDraftItemSchema = z.object({
  description: z.string().trim().min(1, "description is required").max(200),
  quantity: z.number().finite().positive().max(1000).optional(),
  unitPrice: z.number().finite().min(0).max(1000000).optional(),
});

/** A name, MRD number or phone as it was spoken. The server finds the record it belongs to. */
const spokenName = z.string().trim().max(160).optional();

const clockTime = z.string().regex(/^\d{1,2}:\d{2}$/, "Time must be HH:mm");

export const COPILOT_TOOL_SCHEMAS = {
  get_today_queue: z
    .object({
      doctorName: spokenName,
      doctorId: z.string().trim().min(1).optional(),
    })
    .strict(),

  list_appointments: z
    .object({
      patientQuery: spokenName,
      doctorName: spokenName,
      patientId: z.string().trim().min(1).optional(),
      date: dateYmd.optional(),
      fromDate: dateYmd.optional(),
      toDate: dateYmd.optional(),
      allDates: z.boolean().optional(),
      doctorId: z.string().trim().min(1).optional(),
      status: z
        .enum([
          "pending_approval",
          "scheduled",
          "arrived",
          "in_consultation",
          "completed",
          "cancelled",
          "no_show",
        ])
        .optional(),
      limit: z.number().int().min(1).max(60).optional(),
    })
    .strict(),

  search_patients: z
    .object({
      query: z.string().trim().min(1, "query is required").max(160),
    })
    .strict(),

  get_patient_full_record: z
    .object({
      patientQuery: spokenName,
      patientId: z.string().trim().min(1).optional(),
      query: z.string().trim().max(160).optional(),
    })
    .strict(),

  get_available_slots: z
    .object({
      doctorName: spokenName,
      time: clockTime.optional(),
      doctorId: z.string().trim().min(1).optional(),
      date: dateYmd.optional(),
    })
    .strict(),

  search_catalog: z
    .object({
      query: z.string().trim().min(1, "query is required").max(160),
      type: z.enum(["medicines", "tariffs", "all"]).optional(),
    })
    .strict(),

  list_enquiries: z
    .object({
      status: z
        .enum([
          "OPEN",
          "CALLBACK_DUE",
          "IN_PROGRESS",
          "CONVERTED",
          "WAITLISTED",
          "CLOSED_LOST",
        ])
        .optional(),
      limit: z.number().int().min(1).max(20).optional(),
    })
    .strict(),

  list_waitlist: z
    .object({
      status: z
        .enum(["WAITING", "OFFERED", "CONFIRMED", "EXPIRED", "CANCELLED"])
        .optional(),
      limit: z.number().int().min(1).max(20).optional(),
    })
    .strict(),

  list_patient_invoices: z
    .object({
      patientQuery: spokenName,
      allPatients: z.boolean().optional(),
      patientId: z.string().trim().min(1).optional(),
      paymentStatus: z
        .enum(["pending", "partially_paid", "paid", "refunded"])
        .optional(),
      limit: z.number().int().min(1).max(20).optional(),
    })
    .strict(),

  get_clinic_summary: z.object({}).strict(),

  list_staff_members: z
    .object({
      query: z.string().trim().max(120).optional(),
    })
    .strict(),

  patch_active_draft: z
    .object({
      summary: z.string().trim().max(300).optional(),
      chiefComplaint: z.string().max(1000).optional(),
      diagnosis: z.string().max(1000).optional(),
      clinicalAdvice: z.string().max(2000).optional(),
      followUpDays: z.number().finite().min(0).max(365).optional(),
      followUpInstructions: z.string().max(1000).optional(),
      addSymptoms: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
      removeSymptoms: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
      addMedicines: z.array(medicineDraftItemSchema).max(25).optional(),
      removeMedicines: z.array(z.string().trim().min(1).max(160)).max(25).optional(),
      addTherapies: z.array(therapyDraftItemSchema).max(20).optional(),
      removeTherapies: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
      addBillableItems: z.array(billableDraftItemSchema).max(25).optional(),
      removeBillableItems: z.array(z.string().trim().min(1).max(200)).max(25).optional(),
    })
    .strict(),

  prepare_followup_booking: z
    .object({
      patientQuery: spokenName,
      doctorName: spokenName,
      patientId: z.string().trim().min(1).optional(),
      doctorId: z.string().trim().min(1).optional(),
      date: dateYmd.optional(),
      appointmentDate: dateYmd.optional(),
      timeSlot: z.string().regex(/^\d{1,2}:\d{2}$/, "timeSlot must be HH:mm").optional(),
      chiefComplaints: z.string().max(500).optional(),
    })
    .strict(),

  prepare_reschedule_appointment: z
    .object({
      currentDate: dateYmd.optional(),
      appointmentId: z.string().trim().min(1).optional(),
      patientQuery: spokenName,
      date: dateYmd,
      timeSlot: clockTime.optional(),
      reason: z.string().trim().max(300).optional(),
    })
    .strict(),

  open_patient_profile: z
    .object({
      patientQuery: spokenName,
      patientId: z.string().trim().min(1).optional(),
    })
    .strict(),

  prepare_appointment_status_update: z
    .object({
      currentDate: dateYmd.optional(),
      patientQuery: spokenName,
      appointmentId: z.string().trim().min(1).optional(),
      status: z.enum(["arrived", "in_consultation", "completed", "cancelled"]),
      reason: z.string().trim().max(300).optional(),
    })
    .strict(),

  preview_block_doctor_slot: z
    .object({
      doctorName: spokenName,
      doctorId: z.string().trim().min(1).optional(),
      startDate: dateYmd.optional(),
      endDate: dateYmd.optional(),
      startTime: clockTime.optional(),
      endTime: clockTime.optional(),
      wholeDay: z.boolean().optional(),
      reason: z.string().trim().max(300).optional(),
    })
    .strict(),

  prepare_register_patient: z
    .object({
      fullName: z.string().trim().min(2, "fullName is required").max(160),
      phone: z.string().trim().max(32).optional(),
      gender: z.enum(["male", "female", "other"]).optional(),
      age: z.number().finite().min(0).max(120).optional(),
      city: z.string().trim().max(120).optional(),
      allergies: z.array(z.string().trim().min(1)).max(30).optional(),
      chronicConditions: z.array(z.string().trim().min(1)).max(30).optional(),
    })
    .strict(),

  prepare_update_patient: z
    .object({
      patientQuery: spokenName,
      patientId: z.string().trim().min(1).optional(),
      phone: z.string().trim().min(7).max(32).optional(),
      city: z.string().trim().max(120).optional(),
      address: z.string().trim().max(300).optional(),
      allergies: z.array(z.string().trim().min(1)).max(30).optional(),
      chronicConditions: z.array(z.string().trim().min(1)).max(30).optional(),
    })
    .strict(),

  prepare_create_enquiry: z
    .object({
      patientName: z.string().trim().min(2, "patientName is required").max(160),
      phone: z.string().trim().max(32).optional(),
      chiefComplaint: z.string().trim().max(500).optional(),
      preferredDate: dateYmd.optional(),
      channel: z
        .enum([
          "WALK_IN",
          "WHATSAPP",
          "PHONE_IVR",
          "WEBSITE",
          "GOOGLE",
          "JUSTDIAL",
          "SOCIAL_MEDIA",
        ])
        .optional(),
      notes: z.string().trim().max(1000).optional(),
    })
    .strict(),

  prepare_staff_notification: z
    .object({
      recipientNames: z.union([z.array(z.string()), z.string()]).optional(),
      recipientQuery: z.string().trim().max(120).optional(),
      staffName: z.string().trim().max(120).optional(),
      role: z.string().trim().max(80).optional(),
      recipientUserIds: z.union([z.array(z.string()), z.string()]).optional(),
      message: z.string().trim().min(1, "Notification message is required").max(2000),
      targetModule: z.enum(["copilot", "opd", "patient", "billing"]).optional(),
      includePatientContext: z.boolean().optional(),
    })
    .strict(),

  navigate_to_page: z
    .object({
      page: z.string().trim().min(1, "page is required").max(100),
    })
    .strict(),

  select_opd_patient: z
    .object({
      query: z.string().trim().max(160).optional(),
      appointmentId: z.string().trim().min(1).optional(),
      patientId: z.string().trim().min(1).optional(),
    })
    .strict(),

  switch_or_add_opd_workup: z
    .object({
      workupReason: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase())
        .pipe(z.enum(OPD_WORKUP_REASONS)),
    })
    .strict(),

  patch_opd_workup: z
    .object({
      workupReason: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase())
        .pipe(z.enum(OPD_WORKUP_REASONS))
        .optional(),
      summary: z.string().trim().max(300).optional(),
      patch: z.record(z.string(), z.unknown()).optional(),
      overwrite: z.boolean().optional(),
      clear: z.array(z.string().trim().min(1).max(160)).max(40).optional(),
    })
    .strict()
    .refine(
      (args) => Object.keys(args.patch ?? {}).length > 0 || (args.clear?.length ?? 0) > 0,
      "A non-empty patch or clear list is required."
    ),

  save_opd_workup: z.object({}).strict(),

  open_opd_modal: z
    .object({
      modal: z
        .string()
        .trim()
        .transform((v) => v.toLowerCase())
        .pipe(z.enum(["rx", "billing", "print", "allergy", "report", "upload"])),
    })
    .strict(),

  prefill_opd_prescription: z
    .object({
      summary: z.string().trim().max(300).optional(),
      chiefComplaint: z.string().max(1000).optional(),
      diagnosis: z.string().max(1000).optional(),
      symptoms: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
      clinicalAdvice: z.string().max(2000).optional(),
      followUpDays: z.union([z.string(), z.number()]).optional().nullable(),
      followUpInstructions: z.string().max(1000).optional(),
      remarks: z.string().max(1000).optional(),
      medicines: z.array(medicineDraftItemSchema).max(25).optional(),
      therapies: z.array(therapyDraftItemSchema).max(20).optional(),
      removeMedicines: z.array(z.string().trim().min(1).max(160)).max(25).optional(),
      removeTherapies: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
      removeSymptoms: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
    })
    .strict(),

  fill_screen_fields: z
    .object({
      summary: z.string().trim().max(300).optional(),
      fields: z
        .array(
          z.object({
            id: z.string().trim().max(10).optional(),
            label: z.string().trim().max(120).default(""),
            value: z.preprocess(
              (v) => (typeof v === "number" || typeof v === "boolean" ? String(v) : v),
              z.string().trim().max(2000)
            ),
          })
        )
        .min(1)
        .max(60),
      overwrite: z.boolean().optional(),
    })
    .strict(),

  prefill_opd_billing: z
    .object({
      summary: z.string().trim().max(300).optional(),
      patientQuery: z.string().trim().max(160).optional(),
      addToExisting: z.boolean().optional(),
      items: spokenBillItems.min(1, "At least one billable item is required.").max(20),
      discountPercent: discountPercentArg,
      paymentMode: paymentModeArg,
    })
    .strict(),

  control_appointments_page: z
    .object({
      workspaceTab: z
        .enum(["calendar", "enquiries", "waitlist", "therapy"])
        .optional(),
      therapySubView: z.enum(["grid", "plans"]).optional(),
      selectedDate: dateYmd.optional(),
      doctorId: z.string().trim().min(1).optional(),
      openBooking: z
        .object({
          patientQuery: z.string().trim().max(160).optional(),
          doctorId: z.string().trim().min(1).optional(),
          timeSlot: z.string().regex(/^\d{1,2}:\d{2}$/, "timeSlot must be HH:mm").optional(),
          date: dateYmd.optional(),
        })
        .optional(),
    })
    .strict(),

  control_patients_page: z
    .object({
      searchQuery: z.string().trim().max(160).optional(),
      kpiFilter: oneOf(["all", "active", "confirmed", "due"], {
        pending: "due",
        unpaid: "due",
        dues: "due",
      }),
      openRegister: z
        .object({
          fullName: z.string().trim().max(160).optional(),
          phone: z.string().trim().max(32).optional(),
          age: z.union([z.string(), z.number()]).transform((v) => String(v)).optional(),
          gender: z.enum(["male", "female", "other"]).optional(),
        })
        .optional(),
    })
    .strict(),

  control_billing_page: z
    .object({
      activeTab: z.enum(["create", "history"]).optional(),
      statusFilter: z.enum(["all", "paid", "partially_paid", "pending"]).optional(),
      search: z.string().trim().max(160).optional(),
      prefillInvoice: z
        .object({
          patientQuery: z.string().trim().max(160).optional(),
          items: spokenBillItems.max(20).optional(),
          addToExisting: z.boolean().optional(),
          discountPercent: discountPercentArg,
          paymentMode: paymentModeArg,
        })
        .optional(),
    })
    .strict(),

  control_inventory_page: z
    .object({
      searchTerm: z.string().trim().max(160).optional(),
      categoryFilter: oneOf(["all", "frame", "sunglass", "lens", "contact_lens", "accessory"], {
        sunglasses: "sunglass",
        spectacle_frame: "frame",
        spectacle_frames: "frame",
        lenses: "lens",
        contact_lenses: "contact_lens",
        contacts: "contact_lens",
        accessories: "accessory",
      }),
      stockFilter: oneOf(["all", "in_stock", "out_of_stock", "low_stock"], {
        low: "low_stock",
        out: "out_of_stock",
        available: "in_stock",
      }),
      openGrn: z.boolean().optional(),
    })
    .strict(),
} as const;

export type CopilotToolName = keyof typeof COPILOT_TOOL_SCHEMAS;

export interface ToolArgsValidationSuccess {
  success: true;
  data: Record<string, unknown>;
}

export interface ToolArgsValidationFailure {
  success: false;
  error: string;
  issues: Array<{ path: string; message: string }>;
}

/** Models write `null` for "not stated". The schemas use optional fields, which reject null. */
function dropNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropNulls);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, dropNulls(v)])
    );
  }
  return value;
}

/**
 * Validates raw tool args against the tool's strict Zod schema.
 *
 * LLM planners occasionally add stray top-level keys (for example `workupReason`
 * on `prefill_opd_prescription`, or `summary` on `switch_or_add_opd_workup`).
 * A `.strict()` schema would reject the entire command and the doctor's dictation
 * would silently produce zero form changes. We therefore strip ONLY the keys Zod
 * explicitly reports as unrecognized and re-validate once — every known field is
 * still validated strictly, so no unsafe value can slip through.
 */
export function validateCopilotToolArgs(
  toolName: string,
  rawArgs: unknown
): ToolArgsValidationSuccess | ToolArgsValidationFailure {
  const schema = COPILOT_TOOL_SCHEMAS[toolName as CopilotToolName];
  if (!schema) {
    return {
      success: false,
      error: `Unknown tool: ${toolName}`,
      issues: [{ path: "tool", message: `Unknown tool '${toolName}'` }],
    };
  }

  let candidate: unknown = dropNulls(rawArgs ?? {});
  let parsed = schema.safeParse(candidate);

  if (!parsed.success) {
    const unknownKeys = new Set<string>();
    for (const issue of parsed.error.issues) {
      if (issue.code === "unrecognized_keys" && Array.isArray(issue.keys)) {
        for (const key of issue.keys) unknownKeys.add(key);
      }
    }
    if (
      unknownKeys.size > 0 &&
      candidate &&
      typeof candidate === "object" &&
      !Array.isArray(candidate)
    ) {
      const cleaned: Record<string, unknown> = { ...(candidate as Record<string, unknown>) };
      let removed = false;
      for (const key of unknownKeys) {
        if (key in cleaned) {
          delete cleaned[key];
          removed = true;
        }
      }
      if (removed) {
        candidate = cleaned;
        parsed = schema.safeParse(candidate);
      }
    }
  }

  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.join(".") || "args",
      message: issue.message,
    }));
    const first = issues[0];
    return {
      success: false,
      error: `Invalid args for '${toolName}': ${first ? `${first.path} — ${first.message}` : "Validation failed"}`,
      issues,
    };
  }
  return {
    success: true,
    data: parsed.data as Record<string, unknown>,
  };
}
