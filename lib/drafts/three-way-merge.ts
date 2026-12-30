/** A field that two people changed to different values. The first person's own value is kept. */
export interface MergeConflict {
  path: string;
  mine: unknown;
  theirs: unknown;
}

export interface MergeResult<T> {
  value: T;
  conflicts: MergeConflict[];
}

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A blank field can be stored as "", null, false, an empty list, or not at all. */
export function isBlank(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.every(isBlank);
  if (isPlain(value)) return Object.entries(value).every(([key, inner]) => key === "id" || isBlank(inner));
  return false;
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b) || (isBlank(a) && isBlank(b))) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  if (isPlain(a) && isPlain(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
      sameValue(a[key], b[key])
    );
  }
  return false;
}

type Row = Plain & { id: string };

/** Rows such as medicines carry an id, so that two people can each add or change their own. */
function asRows(value: unknown): Row[] | null {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const rows = value.filter((row): row is Row => isPlain(row) && typeof row.id === "string" && row.id !== "");
  return rows.length === value.length && new Set(rows.map((row) => row.id)).size === rows.length
    ? rows
    : null;
}

/**
 * Joins two edits of the same draft. `base` is the version both started from. A field that only
 * one side changed takes that change. When both changed it differently, `mine` stays (or
 * `theirs`, with `prefer`) and the field is reported.
 */
export function mergeThreeWay<T>(
  base: unknown,
  mine: T,
  theirs: T,
  prefer: "mine" | "theirs" = "mine"
): MergeResult<T> {
  const conflicts: MergeConflict[] = [];

  const mergeRows = (from: Row[], own: Row[], other: Row[], path: string): unknown[] => {
    const find = (rows: Row[], id: string) => rows.find((row) => row.id === id);
    const order = [...new Set([...own, ...other].map((row) => row.id))];
    return order.flatMap((id, index) => {
      const [before, left, right] = [find(from, id), find(own, id), find(other, id)];
      if (left && right) return [merge(before, left, right, `${path}[${index}]`)];
      const kept = left ?? right;
      // On one side only. It is either new there, or the other side removed it. A row that was
      // removed on one side and changed on the other stays, because losing it is worse.
      return !before || !sameValue(before, kept) ? [kept] : [];
    });
  };

  const merge = (from: unknown, own: unknown, other: unknown, path: string): unknown => {
    if (sameValue(own, other)) return own;
    if (sameValue(own, from)) return other;
    if (sameValue(other, from)) return own;
    if (isPlain(own) && isPlain(other)) {
      const before = isPlain(from) ? from : {};
      const keys = [...new Set([...Object.keys(own), ...Object.keys(other)])];
      return Object.fromEntries(
        keys.map((key) => [key, merge(before[key], own[key], other[key], path ? `${path}.${key}` : key)])
      );
    }
    const [ownRows, otherRows, baseRows] = [asRows(own), asRows(other), asRows(from)];
    if (ownRows && otherRows) return mergeRows(baseRows ?? [], ownRows, otherRows, path);
    conflicts.push({ path, mine: own, theirs: other });
    return prefer === "mine" ? own : other;
  };

  return { value: merge(base, mine, theirs, "") as T, conflicts };
}
