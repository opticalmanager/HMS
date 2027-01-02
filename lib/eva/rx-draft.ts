import type { CachedRxDraftItem, CachedRxDraftTherapy } from "@/utils/opd-workup-cache";

/**
 * Merges a dictated prescription into the one on screen. A medicine that is already listed
 * is changed only where something was said about it, so "make Moxiflox 7 days" keeps its
 * dosage and frequency.
 */

function normalize(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9.%]+/g, " ").trim();
}

/** Index of the entry a spoken name means: the exact name, or the only one it is part of. */
export function findByName(names: string[], spoken: string): number {
  const wanted = normalize(spoken);
  if (!wanted) return -1;
  const listed = names.map(normalize);
  const exact = listed.indexOf(wanted);
  if (exact >= 0) return exact;
  const partOf = (a: string, b: string) => ` ${b} `.startsWith(` ${a} `);
  const close = listed.flatMap((name, i) =>
    name && (partOf(wanted, name) || partOf(name, wanted)) ? [i] : []
  );
  return close.length === 1 ? close[0] : -1;
}

export function mergeDictatedList<TItem, TSpoken>(params: {
  existing: TItem[];
  spoken: TSpoken[] | undefined;
  remove: string[] | undefined;
  nameOf: (item: TItem) => string;
  spokenNameOf: (spoken: TSpoken) => string;
  /** The stated changes only. */
  update: (item: TItem, spoken: TSpoken) => TItem;
  create: (spoken: TSpoken, index: number) => TItem;
}): { items: TItem[]; added: TItem[]; updated: TItem[]; notFound: string[] } {
  const { nameOf, spokenNameOf } = params;
  let items = [...params.existing];
  const notFound: string[] = [];
  for (const name of params.remove ?? []) {
    const at = findByName(items.map(nameOf), name);
    if (at < 0) notFound.push(name);
    else items = items.filter((_, i) => i !== at);
  }
  const added: TItem[] = [];
  const updated: TItem[] = [];
  (params.spoken ?? []).forEach((spoken, index) => {
    const at = findByName(items.map(nameOf), spokenNameOf(spoken));
    if (at >= 0) {
      items[at] = params.update(items[at], spoken);
      updated.push(items[at]);
    } else {
      const item = params.create(spoken, index);
      items.push(item);
      added.push(item);
    }
  });
  return { items, added, updated, notFound };
}

/** Drops the keys that were not stated, so spreading the result changes nothing else. */
export function stated<T extends object>(values: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== 0)
  ) as Partial<T>;
}

export interface EvaRxPrefillSeed {
  nonce: string;
  chiefComplaint?: string;
  diagnosis?: string;
  symptoms?: string[];
  clinicalAdvice?: string;
  followUpDays?: string;
  followUpInstructions?: string;
  remarks?: string;
  medicines?: Array<{
    brandName: string;
    dosage?: string;
    frequency?: string;
    durationDays?: number;
    instructions?: string;
  }>;
  therapies?: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
  removeMedicines?: string[];
  removeTherapies?: string[];
  removeSymptoms?: string[];
}

/** Adds, changes and removes only what was dictated. */
export function applyRxSeed(
  seed: Omit<EvaRxPrefillSeed, "nonce">,
  current: {
    symptoms: string[];
    items: CachedRxDraftItem[];
    therapies: CachedRxDraftTherapy[];
  }
) {
  const now = Date.now();
  const dropped = new Set((seed.removeSymptoms ?? []).map((s) => s.toLowerCase()));
  return {
    symptoms: Array.from(
      new Set([
        ...current.symptoms.filter((s) => !dropped.has(s.toLowerCase())),
        ...(seed.symptoms ?? []),
      ])
    ),
    medicines: mergeDictatedList({
      existing: current.items,
      spoken: seed.medicines,
      remove: seed.removeMedicines,
      nameOf: (item) => item.spokenName,
      spokenNameOf: (m) => m.brandName,
      update: (item, { dosage, frequency, durationDays, instructions }) => ({
        ...item,
        ...stated({ dosage, frequency, durationDays, instructions }),
      }),
      create: (m, idx): CachedRxDraftItem => ({
        id: `eva-med-${now}-${idx}`,
        spokenName: m.brandName,
        dosage: m.dosage || "",
        frequency: m.frequency || "",
        // 0 means the doctor did not say it. It is shown as missing and must be entered.
        durationDays: m.durationDays || 0,
        instructions: m.instructions || "",
      }),
    }),
    therapies: mergeDictatedList({
      existing: current.therapies,
      spoken: seed.therapies,
      remove: seed.removeTherapies,
      nameOf: (item) => item.therapyName,
      spokenNameOf: (t) => t.therapyName,
      update: (item, { frequency, duration, instructions }) => ({
        ...item,
        ...stated({ frequency, duration, instructions }),
        // Now it is the doctor's own line, which the OPD form no longer changes.
        fromOpd: undefined,
      }),
      create: (t, idx): CachedRxDraftTherapy => ({
        id: `eva-th-${now}-${idx}`,
        therapyName: t.therapyName,
        frequency: t.frequency || "",
        duration: t.duration || "",
        instructions: t.instructions || "",
      }),
    }),
  };
}
