import type { Patient } from "@/types/hms";
import { matchQueuePatient } from "@/lib/eva/patient-match";

/**
 * Looks up a spoken patient name, MRD number or phone number. Returns a patient only when
 * exactly one fits, so a bill or booking is never started for the wrong person.
 */
export async function findPatientByQuery(
  query: string
): Promise<{ patient: Patient } | { error: string }> {
  const spoken = query.trim();
  let found: Patient[];
  try {
    const res = await fetch(
      `/api/crm/patients?query=${encodeURIComponent(spoken)}&limit=5&compact=true`
    );
    const data = await res.json();
    found = Array.isArray(data?.patients) ? (data.patients as Patient[]) : [];
  } catch {
    return { error: "Could not search patients. Check the connection and try again." };
  }
  if (found.length === 0) return { error: `I could not find a patient matching "${spoken}".` };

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
  const patient = match.kind === "match" ? found.find((p) => p.id === match.entry.id) : undefined;
  if (patient) return { patient };
  const names = found.map((p) => [p.fullName, p.uhid].filter(Boolean).join(" ")).join(", ");
  return { error: `More than one patient could be "${spoken}": ${names}. Say the full name or MRD number.` };
}
