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

/** The words of a name as they are written, without titles. */
function writtenWords(name: string): string[] {
  return name
    .replace(/\b(mr|mrs|ms|master|baby|dr|shri|smt)\b\.?/gi, " ")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
}

const words = (name: string) => writtenWords(name.toLowerCase());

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
  return writtenWords(name).filter((w) => spoken.has(w.toLowerCase())).join(" ") || undefined;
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

const DEVANAGARI_SOUNDS: Record<string, string> = {
  क: "k", ख: "k", ग: "g", घ: "g", च: "c", छ: "c", ज: "j", झ: "j", ट: "t", ठ: "t", ड: "d", ढ: "d",
  ण: "n", त: "t", थ: "t", द: "d", ध: "d", न: "n", प: "p", फ: "f", ब: "b", भ: "b", म: "m", य: "y",
  र: "r", ल: "l", व: "v", श: "s", ष: "s", स: "s", ह: "h",
};

/** The consonants of a word, so that a name written in Hindi letters can be compared. */
function soundsOf(word: string): string {
  if (/[\u0900-\u097F]/.test(word)) {
    const sounds = [...word.normalize("NFC").replace(/ं|ँ/g, "न")]
      .map((letter) => DEVANAGARI_SOUNDS[letter] ?? "")
      .join("");
    return (/^[\u0904-\u0914]/.test(word) ? "a" : "") + sounds;
  }
  const sounds = word
    .replace(/ph/g, "f")
    .replace(/([bcdgjkst])h/g, "$1")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/(.)\1+/g, "$1");
  return (/^[aeiou]/.test(sounds) ? "a" : "") + sounds.replace(/[aeiou]/g, "");
}

/** At most one letter added, dropped or changed. */
function isCloseSpelling(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) {
    return false;
  }
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)
  );
}

const soundsSame = (a: string, b: string) => soundsOf(a).length > 1 && soundsOf(a) === soundsOf(b);

const spokenWords = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];

function isNameSpoken(name: string, text: string): boolean {
  const spoken = spokenWords(text);
  return words(name).some((part) =>
    spoken.some((word) =>
      /[\u0900-\u097F]/.test(word) ? soundsSame(part, word) : isCloseSpelling(part, word)
    )
  );
}

/** Whether every spoken word is in the name, also in another spelling: "Rajeev" and "Rajiv". */
export function soundsLikeName(spoken: string, name: string): boolean {
  const said = words(spoken);
  const parts = words(name);
  return (
    said.length > 0 &&
    said.every((word) => parts.some((part) => isCloseSpelling(part, word) || soundsSame(part, word)))
  );
}

const PLACE_IN_QUEUE =
  /\b(?:next|first|second|third|fourth|fifth|last|previous|agl[aei]|pehl[aei]|d(?:oo|u)sr[aei]|teesr[aei]|aakhri|pichhl[aei])\s+(?:(?:\w+\s+)?(?:patient|person|mareez|mariz)|one)\b|\b(?:patient|number|no\.)\s*#?\s*\d{1,3}\b|#\s*\d{1,3}\b|\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)?\s*(?:o'?clock|wal[aei])?\s*patient\b|(?:अगल|पहल|दूसर|तीसर|आखिर|पिछल)\S*\s+(?:मरीज|मरीज़|पेशेंट)/iu;
const REFERS_BACK =
  /\b(?:he|she|him|his|her|hers|they|them|their|this patient|that patient|same patient|us(?:ka|ki|ke|ko|e)|un(?:ka|ki|ke|ko|he)|is(?:ka|ki|ke|ko|e)|in(?:ka|ki|ke|ko|he))\b|उस|उन|इस|इन/iu;

/**
 * True when the speaker really said who is meant: by name, number, place in the queue, or a
 * word such as "her" for somebody named just before.
 *
 * The language model sees today's queue and can choose a patient although none was named.
 * The findings would then go into the record of the wrong person.
 */
export function isPatientMentioned(
  entry: Omit<QueuePatientEntry, "id" | "patientId">,
  spokenText: string,
  earlierTurns = ""
): boolean {
  const name = entry.patientName || "";
  return (
    isIdentifiedInSpeech({ id: "", patientId: "", ...entry }, spokenText) ||
    PLACE_IN_QUEUE.test(spokenText) ||
    isNameSpoken(name, spokenText) ||
    (REFERS_BACK.test(spokenText) && isNameSpoken(name, earlierTurns))
  );
}
