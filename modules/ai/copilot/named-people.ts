import "server-only";
import { matchQueuePatient, soundsLikeName } from "@/lib/eva/patient-match";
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
): Promise<NameLookup<{ id: string; fullName: string; uhid: string | null; age?: number | null }>> {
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

const NEW_PATIENT = "New patient: ";

/** The name in a tapped "New patient: ..." choice. */
export const newPatientName = (value: unknown): string | null =>
  typeof value === "string" && value.toLowerCase().startsWith(NEW_PATIENT.toLowerCase())
    ? value.slice(NEW_PATIENT.length).trim() || null
    : null;

/** Who a booking is for: a registered patient, or the name of a new one. */
export type BookingPatient =
  | { kind: "registered"; id: string; fullName: string }
  | { kind: "new"; fullName: string }
  | { kind: "choose"; choice: NeedsChoice }
  | { kind: "none"; error: string };

/**
 * Finds the patient for a booking. Somebody who is not registered can be booked too, but when
 * a registered patient could be meant, the person decides, so nobody is registered twice.
 */
export async function lookUpBookingPatient(
  scope: EvaLookupScope,
  spoken: string,
  newPatient: {
    /** Null when no name was said, only a number, so there is nobody to register. */
    fullName: string | null;
    age?: number;
    /** The speaker said that this is a new patient. */
    isStated: boolean;
    canRegister: boolean;
  },
  open?: { id: string; name: string } | null
): Promise<BookingPatient> {
  const newName = newPatient.canRegister ? newPatient.fullName : null;
  if (newPatient.isStated && newName) return { kind: "new", fullName: newName };
  const label = `${NEW_PATIENT}${newName}`;
  const orNew = (choice: NeedsChoice): NeedsChoice =>
    newName
      ? { ...choice, options: [...choice.options.slice(0, 4), { label, value: label }] }
      : choice;

  const found = await lookUpPatient(scope, spoken, open);
  if (found.kind === "choose") return { kind: "choose", choice: orNew(found.choice) };
  if (found.kind === "none") {
    if (newName) return { kind: "new", fullName: newName };
    return {
      kind: "none",
      error: newPatient.canRegister
        ? found.error
        : `${found.error} Registering new patients is not enabled in your Staff Access settings, so I cannot book a new one.`,
    };
  }
  const { id, fullName, uhid, age } = found.value;
  // Two people can have the same name. A choice with an MRD number was already made.
  const isNamesake =
    newPatient.age !== undefined &&
    typeof age === "number" &&
    Math.abs(age - newPatient.age) > MAX_AGE_DIFFERENCE &&
    !(uhid && spoken.toLowerCase().includes(uhid.toLowerCase()));
  if (isNamesake) {
    return {
      kind: "choose",
      choice: orNew({
        question: `${fullName} is registered with the age ${age}, not ${newPatient.age}. Who is the appointment for?`,
        argument: "patientQuery",
        options: [{ label: `${fullName} · ${uhid}`, value: `${fullName} · ${uhid}` }],
      }),
    };
  }
  return { kind: "registered", id, fullName };
}

/** Records are often a birthday or two behind. */
const MAX_AGE_DIFFERENCE = 2;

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
  const choose = (question: string, doctors: typeof rows) => ({
    kind: "choose" as const,
    choice: {
      question,
      argument: "doctorName" as const,
      options: doctors.slice(0, 5).map((d) => ({ label: d.fullName, value: d.fullName })),
    },
  });
  if (rows.length === 1) return { kind: "found", value: rows[0] };
  if (rows.length > 1) {
    return choose(spoken ? `More than one doctor fits "${spoken}". Which one?` : "Which doctor?", rows);
  }

  // Speech is written in one spelling and the record can have another one.
  const all = spoken ? (await EvaLookupService.findDoctors(organizationId)).filter((d) => d.isActive) : [];
  if (!spoken || all.length === 0) return { kind: "none", error: "No doctor is set up yet." };
  const alike = all.filter((d) => soundsLikeName(spoken, d.fullName));
  if (alike.length === 1) return { kind: "found", value: alike[0] };
  return alike.length > 1
    ? choose(`More than one doctor fits "${spoken}". Which one?`, alike)
    : choose(`I could not find a doctor called "${spoken}". Which doctor?`, all);
}
