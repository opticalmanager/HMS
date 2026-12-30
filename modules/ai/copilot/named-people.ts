import "server-only";
import { matchQueuePatient } from "@/lib/eva/patient-match";
import {
  EvaLookupService,
  type EvaLookupScope,
  type EvaPatientRow,
} from "@/services/domain/eva-lookup-service";

/** Several records fit what was said. The person picks one, EVA never does. */
export interface NeedsChoice {
  question: string;
  /** The tool argument that the picked `value` goes into. */
  argument: "patientQuery" | "doctorName" | "appointmentId";
  options: Array<{ label: string; value: string }>;
}

export type NameLookup<T> =
  | { kind: "found"; value: T }
  | { kind: "choose"; choice: NeedsChoice }
  | { kind: "none"; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

const patientLabel = (p: EvaPatientRow) => `${p.fullName} · ${p.uhid}`;

/** One patient for a spoken name. Similar names and close spellings are offered as choices. */
export async function lookUpPatient(
  scope: EvaLookupScope,
  spoken: string,
  open?: { id: string; name: string } | null
): Promise<NameLookup<{ id: string; fullName: string; uhid: string | null }>> {
  if (open) {
    const entry = { id: open.id, patientId: open.id, patientName: open.name };
    if (matchQueuePatient([entry], { query: spoken }).kind === "match") {
      return { kind: "found", value: { id: open.id, fullName: open.name, uhid: null } };
    }
  }
  const { rows, approximate } = await EvaLookupService.findPatients(scope, spoken);
  if (rows.length === 0) {
    return { kind: "none", error: `I could not find a patient called "${spoken}".` };
  }
  const exact = rows.filter((p) => p.fullName.toLowerCase() === spoken.trim().toLowerCase());
  const single = exact.length === 1 ? exact[0] : rows.length === 1 && !approximate ? rows[0] : null;
  if (single) return { kind: "found", value: single };
  return {
    kind: "choose",
    choice: {
      question: approximate
        ? `I did not find "${spoken}". Did you mean one of these?`
        : `More than one patient fits "${spoken}". Which one?`,
      argument: "patientQuery",
      options: rows.slice(0, 5).map((p) => ({ label: patientLabel(p), value: patientLabel(p) })),
    },
  };
}

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];

/**
 * Patients whose name is spoken in a request although another patient is open. Forms are
 * filled for the open patient, so a missed name would put data into the wrong record.
 */
export function namedOtherPatients(
  names: string[],
  request: string,
  openName: string | null | undefined
): string[] {
  const spoken = new Set(wordsOf(request));
  const open = new Set(wordsOf(openName ?? ""));
  return names.filter((name) =>
    wordsOf(name).some((word) => word.length > 2 && spoken.has(word) && !open.has(word))
  );
}

export async function lookUpDoctor(
  organizationId: string,
  spoken?: string
): Promise<NameLookup<{ id: string; fullName: string; specialty: string }>> {
  const rows = await EvaLookupService.findDoctors(organizationId, spoken);
  if (rows.length === 1) return { kind: "found", value: rows[0] };
  if (rows.length === 0) {
    return {
      kind: "none",
      error: spoken ? `I could not find a doctor called "${spoken}".` : "No doctor is set up yet.",
    };
  }
  return {
    kind: "choose",
    choice: {
      question: spoken ? `More than one doctor fits "${spoken}". Which one?` : "Which doctor?",
      argument: "doctorName",
      options: rows.slice(0, 5).map((d) => ({ label: d.fullName, value: d.fullName })),
    },
  };
}
