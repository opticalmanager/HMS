"use client";

export interface DispatchStaffMentionsInput {
  recipientUserIds: string[];
  message: string;
  sourcePage: string;
  sourcePath: string;
  patientId?: string | null;
  patientName?: string | null;
  patientUhid?: string | null;
  patientPhone?: string | null;
  appointmentId?: string | null;
  branchId?: string | null;
  metadataJson?: {
    doctorName?: string | null;
    department?: string | null;
    tokenNumber?: number | null;
    appointmentDate?: string | null;
    timeSlot?: string | null;
    extraNote?: string | null;
  };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function dispatchStaffMentions(
  input: DispatchStaffMentionsInput
): Promise<{ sentCount: number }> {
  const uniqueRecipients = Array.from(
    new Set(input.recipientUserIds.filter((id) => typeof id === "string" && id.trim().length > 0))
  );
  const trimmedMsg = input.message.trim();
  if (uniqueRecipients.length === 0 || !trimmedMsg) {
    return { sentCount: 0 };
  }

  try {
    const res = await fetch("/api/crm/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientUserIds: uniqueRecipients,
        message: trimmedMsg,
        sourcePage: input.sourcePage,
        sourcePath: input.sourcePath,
        patientId: input.patientId && UUID_REGEX.test(input.patientId) ? input.patientId : null,
        patientName: input.patientName || null,
        patientUhid: input.patientUhid || null,
        patientPhone: input.patientPhone || null,
        appointmentId:
          input.appointmentId && UUID_REGEX.test(input.appointmentId)
            ? input.appointmentId
            : null,
        branchId: input.branchId && UUID_REGEX.test(input.branchId) ? input.branchId : null,
        metadataJson: input.metadataJson ?? {},
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return { sentCount: Number(data.count || uniqueRecipients.length) };
    }
    return { sentCount: 0 };
  } catch {
    return { sentCount: 0 };
  }
}
