import { z } from "zod";

/**
 * Client-safe, single source of truth for Copilot action-card confirmations.
 * Used by:
 * - POST /api/crm/copilot/actions/confirm (server validation)
 * - EvaMessageList.tsx (the card with its button)
 *
 * Only actions without a built-in form are confirmed on a card. Everything else opens its
 * form, see `lib/eva/form-request.ts`.
 *
 * IMPORTANT: Do NOT import any `server-only` module from this file.
 */

export const confirmAppointmentStatusSchema = z.object({
  action: z.literal("CONFIRM_APPOINTMENT_STATUS"),
  appointmentId: z.string().uuid("Invalid appointment UUID"),
  nextStatus: z.enum(["arrived", "in_consultation", "completed", "cancelled"]),
  reason: z.string().trim().max(300).optional().nullable(),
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
  confirmNotifyStaffSchema,
  confirmAppointmentStatusSchema,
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
 * `POST /api/crm/copilot/actions/confirm`. Null when the card has no such action.
 */
export function mapActionCardToConfirmPayload(
  card: ActionCardInput,
  options?: { fallbackBranchId?: string | null }
): ConfirmActionPayload | null {
  const payload = card.payload ?? {};
  const fallbackBranchId = options?.fallbackBranchId ?? null;

  switch (card.cardType) {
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

    default:
      return null;
  }
}
