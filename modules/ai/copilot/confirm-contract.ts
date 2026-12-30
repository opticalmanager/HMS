import { z } from "zod";

/**
 * Client-safe, single source of truth for Copilot action-card confirmations.
 * Used by:
 * - POST /api/crm/copilot/actions/confirm (server validation)
 * - EvaFloatingChatCard.tsx (floating assistant confirmation)
 * - CopilotWorkspace.tsx (dedicated /dashboard/copilot confirmation)
 *
 * IMPORTANT: Do NOT import any `server-only` module from this file.
 */

export const confirmBlockSlotSchema = z.object({
  action: z.literal("CONFIRM_BLOCK_SLOT"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  startAt: z.string(),
  endAt: z.string(),
  reason: z.string().optional().nullable(),
  notifyAffectedPatients: z.boolean().optional().default(true),
});

export const confirmBookFollowupSchema = z.object({
  action: z.literal("CONFIRM_BOOK_FOLLOWUP"),
  patientId: z.string().uuid("Invalid patient UUID"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid().optional().nullable(),
  department: z.string().default("General Medicine"),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format must be YYYY-MM-DD"),
  timeSlot: z.string().regex(/^\d{1,2}:\d{2}$/, "Format must be HH:mm"),
  chiefComplaints: z.string().optional().nullable(),
});

export const confirmRegisterPatientSchema = z.object({
  action: z.literal("CONFIRM_REGISTER_PATIENT"),
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(32),
  gender: z.enum(["male", "female", "other"]),
  age: z.number().int().min(0).max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  allergies: z.array(z.string()).optional().default([]),
  chronicConditions: z.array(z.string()).optional().default([]),
  branchId: z.string().uuid().optional().nullable(),
});

export const confirmUpdatePatientSchema = z.object({
  action: z.literal("CONFIRM_UPDATE_PATIENT"),
  patientId: z.string().uuid("Invalid patient UUID"),
  updates: z.object({
    phone: z.string().trim().min(7).max(32).optional(),
    city: z.string().trim().max(120).optional(),
    address: z.string().trim().max(300).optional(),
    allergies: z.array(z.string()).optional(),
    chronicConditions: z.array(z.string()).optional(),
  }),
});

export const confirmAppointmentStatusSchema = z.object({
  action: z.literal("CONFIRM_APPOINTMENT_STATUS"),
  appointmentId: z.string().uuid("Invalid appointment UUID"),
  nextStatus: z.enum(["arrived", "in_consultation", "completed", "cancelled"]),
  reason: z.string().trim().max(300).optional().nullable(),
});

export const confirmRescheduleAppointmentSchema = z.object({
  action: z.literal("CONFIRM_RESCHEDULE_APPOINTMENT"),
  appointmentId: z.string().uuid("Invalid appointment UUID"),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format must be YYYY-MM-DD"),
  timeSlot: z.string().regex(/^\d{2}:\d{2}$/, "Format must be HH:mm"),
  reason: z.string().trim().max(300).optional().nullable(),
});

export const confirmCreateEnquirySchema = z.object({
  action: z.literal("CONFIRM_CREATE_ENQUIRY"),
  patientName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(32),
  chiefComplaint: z.string().trim().max(500).optional().nullable(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  channel: z
    .enum(["WALK_IN", "WHATSAPP", "PHONE_IVR", "WEBSITE", "GOOGLE", "JUSTDIAL", "SOCIAL_MEDIA"])
    .optional()
    .default("WALK_IN"),
  notes: z.string().trim().max(1000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
});

export const confirmNotifyStaffSchema = z.object({
  action: z.literal("CONFIRM_NOTIFY_STAFF"),
  recipientUserIds: z.array(z.string().min(1)).min(1).max(20),
  message: z.string().trim().min(1, "Notification message is required").max(2000),
  sourcePage: z.string().trim().min(1).max(80).default("Doctor AI Copilot"),
  sourcePath: z.string().trim().min(1).max(300).default("/dashboard/copilot"),
  patientId: z.string().uuid().optional().nullable(),
  patientName: z.string().trim().max(160).optional().nullable(),
  patientUhid: z.string().trim().max(64).optional().nullable(),
  patientPhone: z.string().trim().max(32).optional().nullable(),
  appointmentId: z.string().uuid().optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  metadataJson: z
    .object({
      doctorName: z.string().nullable().optional(),
      department: z.string().nullable().optional(),
      tokenNumber: z.number().int().nullable().optional(),
      appointmentDate: z.string().nullable().optional(),
      timeSlot: z.string().nullable().optional(),
      extraNote: z.string().nullable().optional(),
    })
    .optional()
    .nullable(),
});

export const confirmActionSchema = z.discriminatedUnion("action", [
  confirmBlockSlotSchema,
  confirmBookFollowupSchema,
  confirmNotifyStaffSchema,
  confirmRegisterPatientSchema,
  confirmUpdatePatientSchema,
  confirmAppointmentStatusSchema,
  confirmRescheduleAppointmentSchema,
  confirmCreateEnquirySchema,
]);

export type ConfirmActionPayload = z.input<typeof confirmActionSchema>;
export type ValidatedConfirmAction = z.output<typeof confirmActionSchema>;

export interface ActionCardInput {
  cardType: string;
  payload: Record<string, unknown>;
}

/**
 * Maps an emitted action card `{ cardType, payload }` into the exact flat
 * top-level JSON object expected by `confirmActionSchema` and
 * `POST /api/crm/copilot/actions/confirm`.
 */
export function mapActionCardToConfirmPayload(
  card: ActionCardInput,
  options?: { fallbackBranchId?: string | null }
): ConfirmActionPayload {
  const payload = card.payload ?? {};
  const fallbackBranchId = options?.fallbackBranchId ?? null;

  switch (card.cardType) {
    case "BLOCK_SLOT":
      return {
        action: "CONFIRM_BLOCK_SLOT",
        doctorId: String(payload.doctorId ?? ""),
        startAt: String(payload.startAt ?? ""),
        endAt: String(payload.endAt ?? ""),
        reason: typeof payload.reason === "string" ? payload.reason : null,
        notifyAffectedPatients:
          typeof payload.notifyAffectedPatients === "boolean"
            ? payload.notifyAffectedPatients
            : true,
      };

    case "NOTIFY_STAFF":
      return {
        action: "CONFIRM_NOTIFY_STAFF",
        recipientUserIds: Array.isArray(payload.recipientUserIds)
          ? payload.recipientUserIds.map(String)
          : [],
        message: String(payload.message ?? ""),
        sourcePage:
          typeof payload.sourcePage === "string" && payload.sourcePage.trim()
            ? payload.sourcePage
            : "Doctor AI Copilot",
        sourcePath:
          typeof payload.sourcePath === "string" && payload.sourcePath.trim()
            ? payload.sourcePath
            : "/dashboard/copilot",
        patientId: typeof payload.patientId === "string" ? payload.patientId : null,
        patientName: typeof payload.patientName === "string" ? payload.patientName : null,
        patientUhid: typeof payload.patientUhid === "string" ? payload.patientUhid : null,
        patientPhone: typeof payload.patientPhone === "string" ? payload.patientPhone : null,
        appointmentId:
          typeof payload.appointmentId === "string" ? payload.appointmentId : null,
        branchId:
          typeof payload.branchId === "string" ? payload.branchId : fallbackBranchId,
        metadataJson:
          payload.metadataJson && typeof payload.metadataJson === "object"
            ? (payload.metadataJson as ConfirmActionPayload extends {
                metadataJson?: infer M;
              }
                ? M
                : never)
            : {},
      };

    case "REGISTER_PATIENT":
      return {
        action: "CONFIRM_REGISTER_PATIENT",
        fullName: String(payload.fullName ?? ""),
        phone: String(payload.phone ?? ""),
        gender:
          payload.gender === "male" || payload.gender === "female" || payload.gender === "other"
            ? payload.gender
            : "other",
        age: typeof payload.age === "number" ? payload.age : null,
        city: typeof payload.city === "string" ? payload.city : null,
        allergies: Array.isArray(payload.allergies) ? payload.allergies.map(String) : [],
        chronicConditions: Array.isArray(payload.chronicConditions)
          ? payload.chronicConditions.map(String)
          : [],
        branchId:
          typeof payload.branchId === "string" ? payload.branchId : fallbackBranchId,
      };

    case "UPDATE_PATIENT":
      return {
        action: "CONFIRM_UPDATE_PATIENT",
        patientId: String(payload.patientId ?? ""),
        updates:
          payload.updates && typeof payload.updates === "object"
            ? (payload.updates as {
                phone?: string;
                city?: string;
                address?: string;
                allergies?: string[];
                chronicConditions?: string[];
              })
            : {},
      };

    case "UPDATE_APPOINTMENT_STATUS":
      return {
        action: "CONFIRM_APPOINTMENT_STATUS",
        appointmentId: String(payload.appointmentId ?? ""),
        nextStatus:
          payload.nextStatus === "arrived" ||
          payload.nextStatus === "in_consultation" ||
          payload.nextStatus === "completed" ||
          payload.nextStatus === "cancelled"
            ? payload.nextStatus
            : "arrived",
        reason: typeof payload.reason === "string" ? payload.reason : null,
      };

    case "RESCHEDULE_APPOINTMENT":
      return {
        action: "CONFIRM_RESCHEDULE_APPOINTMENT",
        appointmentId: String(payload.appointmentId ?? ""),
        appointmentDate: String(payload.newDate ?? ""),
        timeSlot: String(payload.newTimeSlot ?? ""),
        reason: typeof payload.reason === "string" ? payload.reason : null,
      };

    case "CREATE_ENQUIRY": {
      const validChannels = new Set([
        "WALK_IN",
        "WHATSAPP",
        "PHONE_IVR",
        "WEBSITE",
        "GOOGLE",
        "JUSTDIAL",
        "SOCIAL_MEDIA",
      ]);
      const rawChannel = typeof payload.channel === "string" ? payload.channel : "WALK_IN";
      return {
        action: "CONFIRM_CREATE_ENQUIRY",
        patientName: String(payload.patientName ?? ""),
        phone: String(payload.phone ?? ""),
        chiefComplaint:
          typeof payload.chiefComplaint === "string" ? payload.chiefComplaint : null,
        preferredDate:
          typeof payload.preferredDate === "string" ? payload.preferredDate : null,
        channel: (validChannels.has(rawChannel)
          ? rawChannel
          : "WALK_IN") as z.input<typeof confirmCreateEnquirySchema>["channel"],
        notes: typeof payload.notes === "string" ? payload.notes : null,
        branchId:
          typeof payload.branchId === "string" ? payload.branchId : fallbackBranchId,
      };
    }

    case "BOOK_FOLLOWUP":
    default:
      return {
        action: "CONFIRM_BOOK_FOLLOWUP",
        patientId: String(payload.patientId ?? ""),
        doctorId: String(payload.doctorId ?? ""),
        branchId:
          typeof payload.branchId === "string" ? payload.branchId : fallbackBranchId,
        department:
          typeof payload.department === "string" && payload.department.trim()
            ? payload.department
            : "General Medicine",
        appointmentDate: String(payload.appointmentDate ?? ""),
        timeSlot: String(payload.timeSlot ?? ""),
        chiefComplaints:
          typeof payload.chiefComplaints === "string" ? payload.chiefComplaints : null,
      };
  }
}
