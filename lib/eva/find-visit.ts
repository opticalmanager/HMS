import type { EvaPatientChoice } from "@/components/copilot/EvaAssistantProvider";
import { matchQueuePatient, type QueuePatientEntry } from "@/lib/eva/patient-match";
import type { Appointment, Patient } from "@/types/hms";
import { mapDbAppointmentToUi } from "@/utils/appointment-time";

export interface VisitTarget {
  appointmentId?: string;
  patientId?: string;
  /** The name, MRD number, phone number or token as spoken. */
  query?: string;
}

export type VisitSearch<T> =
  | { visit: T | Appointment }
  /** Registered, but without any appointment. */
  | { patient: Pick<Patient, "id" | "fullName"> }
  | { error: string; choices?: EvaPatientChoice[]; notFound?: true };

/**
 * Finds the visit a person means. The lists on screen are searched in order, then the
 * server. A close spelling is offered as a choice and never opened directly.
 */
export async function findVisit<T extends QueuePatientEntry>(
  target: VisitTarget,
  lists: T[][]
): Promise<VisitSearch<T>> {
  const spoken = (target.query ?? "").trim();
  // A token number belongs to the first list, which is the day on screen.
  const tokenEntries = lists[0] ?? [];
  for (const list of lists) {
    const match = matchQueuePatient(list, { ...target, query: spoken }, { tokenEntries });
    if (match.kind === "match") return { visit: match.entry };
    if (match.kind === "ambiguous") {
      return {
        error: `More than one patient matches "${spoken}". Which one should I open?`,
        choices: match.entries.slice(0, 5).map((a) => ({
          label: [a.patientName, a.patientUhid, "timeSlot" in a ? a.timeSlot : null]
            .filter(Boolean)
            .join(" · "),
          appointmentId: a.id,
        })),
      };
    }
  }

  try {
    if (target.appointmentId) {
      const res = await fetch(`/api/crm/appointments/${encodeURIComponent(target.appointmentId)}`);
      const data = await res.json().catch(() => ({}));
      if (data?.success && data.appointment) return { visit: mapDbAppointmentToUi(data.appointment) };
    }

    let patient: Pick<Patient, "id" | "fullName"> | null = target.patientId
      ? { id: target.patientId, fullName: spoken }
      : null;
    if (!patient && spoken && !/^#?\d{1,3}$/.test(spoken)) {
      const res = await fetch(
        `/api/crm/patients?query=${encodeURIComponent(spoken)}&limit=5&compact=true`
      );
      const data = await res.json().catch(() => ({}));
      const found: Patient[] = Array.isArray(data?.patients) ? data.patients : [];
      const match = matchQueuePatient(
        found.map((p) => ({
          id: p.id,
          patientId: p.id,
          patientName: p.fullName,
          patientUhid: p.uhid,
          patientPhone: p.phone,
        })),
        { query: spoken }
      );
      if (match.kind === "match") {
        patient = { id: match.entry.patientId, fullName: match.entry.patientName ?? spoken };
      } else if (found.length > 0) {
        return {
          error: `I found these patients for "${spoken}". Which one should I open?`,
          choices: found.map((p) => ({
            label: [p.fullName, p.uhid].filter(Boolean).join(" · "),
            patientId: p.id,
          })),
        };
      }
    }

    if (patient) {
      const res = await fetch(
        `/api/crm/appointments?patientId=${encodeURIComponent(patient.id)}&limit=5&sort=recent`
      );
      const data = await res.json().catch(() => ({}));
      return Array.isArray(data?.appointments) && data.appointments.length > 0
        ? { visit: mapDbAppointmentToUi(data.appointments[0]) }
        : { patient };
    }
  } catch {
    return { error: "Could not search patients. Check the connection and try again." };
  }
  return { error: `I could not find a patient matching "${spoken}".`, notFound: true };
}
