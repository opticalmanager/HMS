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
