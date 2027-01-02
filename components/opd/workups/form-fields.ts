/**
 * Reads and writes one value of an OPD workup form by its path, such as
 * "fsrRe.sph" or "insertedTrialsOd.0.axis". Keep this file free of React.
 */
export interface FormFields {
  readOnly: boolean;
  get: (path: string) => string;
  set: (path: string, value: string) => void;
}

export function getPath(data: unknown, path: string): string {
  const value = path
    .split(".")
    .reduce<unknown>(
      (at, key) => (at && typeof at === "object" ? (at as Record<string, unknown>)[key] : undefined),
      data
    );
  return typeof value === "string" ? value : "";
}

function write(at: unknown, [key, ...rest]: string[], value: string): unknown {
  const child = (at as Record<string, unknown> | undefined)?.[key];
  const next = rest.length > 0 ? write(child, rest, value) : value;
  if (Array.isArray(at)) return at.map((item, i) => (i === Number(key) ? next : item));
  return { ...(at as Record<string, unknown> | undefined), [key]: next };
}

/** A copy of `data` with one value changed. Everything not on the path is kept as it is. */
export function setPath<T extends object>(data: T, path: string, value: string): T {
  return write(data, path.split("."), value) as T;
}

export function formFields<T extends object>(
  data: T,
  onChange: (next: T) => void,
  readOnly?: boolean
): FormFields {
  return {
    readOnly: Boolean(readOnly),
    get: (path) => getPath(data, path),
    set: (path, value) => onChange(setPath(data, path, value)),
  };
}

export function nextRowId(prefix: string, rows: ReadonlyArray<{ id: string }>): string {
  const used = new Set(rows.map((row) => row.id));
  let n = rows.length + 1;
  while (used.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

/** Removes a row. The last one is emptied instead, so that there is always a row to type in. */
export function removeRow<T extends { id: string }>(
  rows: readonly T[],
  idx: number,
  blank: Omit<T, "id">
): T[] {
  if (rows.length <= 1) return [{ ...blank, id: rows[0]?.id ?? "row-1" } as T];
  return rows.filter((_, i) => i !== idx);
}

/** True when a row, or an eye inside it, holds something other than its id. */
export function hasContent(value: unknown, key = ""): boolean {
  if (value && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => hasContent(v, k));
  }
  return key !== "id" && typeof value === "string" && value.trim() !== "";
}
