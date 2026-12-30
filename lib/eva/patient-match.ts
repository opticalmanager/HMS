export interface QueuePatientEntry {
  id: string;
  patientId: string;
  patientName?: string | null;
  patientUhid?: string | null;
  patientPhone?: string | null;
  tokenNumber?: string | number | null;
}

export type PatientMatch<T> =
  | { kind: "match"; entry: T }
  | { kind: "ambiguous"; entries: T[] }
  | { kind: "none" };

function words(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|master|baby|dr|shri|smt)\b\.?/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Finds the patient a speaker meant in a list of appointments.
 *
 * Opening the wrong record is a clinical risk, so two different patients that fit equally
 * well are returned as `ambiguous` and never resolved by picking the first. Entries must be
 * ordered with the most relevant appointment first, because one patient can have several.
 */
export function matchQueuePatient<T extends QueuePatientEntry>(
  entries: T[],
  target: { appointmentId?: string; patientId?: string; query?: string },
  options: { tokenEntries?: T[] } = {}
): PatientMatch<T> {
  if (target.appointmentId) {
    const entry = entries.find((e) => e.id === target.appointmentId);
    if (entry) return { kind: "match", entry };
  }
  if (target.patientId) {
    const entry = entries.find((e) => e.patientId === target.patientId);
    if (entry) return { kind: "match", entry };
  }

  const query = (target.query || "").trim();
  if (!query) return { kind: "none" };

  const resolve = (found: T[]): PatientMatch<T> | null => {
    const byPatient = new Map<string, T>();
    for (const e of found) if (!byPatient.has(e.patientId)) byPatient.set(e.patientId, e);
    const unique = [...byPatient.values()];
    if (unique.length === 0) return null;
    return unique.length === 1
      ? { kind: "match", entry: unique[0] }
      : { kind: "ambiguous", entries: unique };
  };

  const lower = query.toLowerCase();
  const byMrd = resolve(entries.filter((e) => (e.patientUhid || "").toLowerCase() === lower));
  if (byMrd) return byMrd;

  // Token numbers repeat every day, so they only count within the day on screen.
  const token = /^(?:#|token(?:\s+(?:no\.?|number))?\s*)?(\d{1,3})$/i.exec(query)?.[1];
  if (token) {
    const pool = options.tokenEntries ?? entries;
    return (
      resolve(pool.filter((e) => String(e.tokenNumber ?? "").replace(/^#/, "") === token)) ?? {
        kind: "none",
      }
    );
  }

  const digits = query.replace(/\D/g, "");
  if (digits.length >= 6 && /^[\d\s+()-]+$/.test(query)) {
    return (
      resolve(
        entries.filter((e) => (e.patientPhone || "").replace(/\D/g, "").endsWith(digits.slice(-10)))
      ) ?? { kind: "none" }
    );
  }

  const wanted = words(query);
  if (wanted.length === 0) return { kind: "none" };
  const named = entries.map((e) => ({ e, parts: words(e.patientName || "") }));
  return (
    resolve(named.filter(({ parts }) => parts.join(" ") === wanted.join(" ")).map(({ e }) => e)) ??
    resolve(named.filter(({ parts }) => wanted.every((w) => parts.includes(w))).map(({ e }) => e)) ??
    resolve(
      named
        .filter(({ parts }) => wanted.every((w) => w.length >= 3 && parts.some((p) => p.startsWith(w))))
        .map(({ e }) => e)
    ) ?? { kind: "none" }
  );
}

/**
 * Returns the part of a patient's name that was really spoken, or undefined if none was.
 *
 * The language model sees the whole queue and completes "Rahul" to one of several Rahuls.
 * Matching again on the spoken words alone lets the screen ask which one was meant.
 */
export function spokenPartOfName(name: string, spokenText: string): string | undefined {
  const spoken = new Set(words(spokenText));
  return words(name).filter((w) => spoken.has(w)).join(" ") || undefined;
}

/** True when the speaker gave an MRD number, token or phone, which settles who was meant. */
export function isIdentifiedInSpeech(entry: QueuePatientEntry, spokenText: string): boolean {
  const text = spokenText.toLowerCase();
  if (entry.patientUhid && text.includes(entry.patientUhid.toLowerCase())) return true;
  const phone = (entry.patientPhone || "").replace(/\D/g, "").slice(-10);
  if (phone.length === 10 && text.replace(/\D/g, "").includes(phone)) return true;
  const token = /\btoken\s*(?:no\.?|number)?\s*#?\s*(\d{1,3})\b/.exec(text)?.[1];
  return token !== undefined && token === String(entry.tokenNumber ?? "").replace(/^#/, "");
}
