import { z } from "zod";
import {
  caseSheetSchema,
  generalOpdSchema,
  myopiaCaseSheetSchema,
  orthopticsBvSchema,
  refractionSchema,
  rgpLensSchema,
  scleralLensSchema,
  softContactLensSchema,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";

/**
 * Deterministic clean-up and merge of AI-dictated OPD workup patches.
 *
 * The language model writes field values as JSON. This module is the only place that
 * decides which of those values reach a clinical form, so that every spoken value is
 * either applied, reported as a conflict, or reported as unplaced. Nothing is dropped
 * silently.
 */

export const WORKUP_SCHEMA_BY_REASON: Record<OpdWorkupReason, z.ZodTypeAny> = {
  ORTHOPTICS_BV: orthopticsBvSchema,
  MYOPIA_CASE_SHEET: myopiaCaseSheetSchema,
  RGP_LENS: rgpLensSchema,
  SCLERAL_LENS: scleralLensSchema,
  SOFT_CONTACT_LENS: softContactLensSchema,
  GENERAL_OPD: generalOpdSchema,
  REFRACTION: refractionSchema,
  CASE_SHEET: caseSheetSchema,
};

type Rec = Record<string, unknown>;

export interface UnplacedField {
  path: string;
  value: string;
}

export interface FieldConflict {
  path: string;
  existingValue: string;
  proposedValue: string;
}

function isRec(val: unknown): val is Rec {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  while (
    current instanceof z.ZodDefault ||
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable
  ) {
    current = current._def.innerType as z.ZodTypeAny;
  }
  return current;
}

function getShape(schema: z.ZodTypeAny): z.ZodRawShape | null {
  const inner = unwrap(schema);
  return inner instanceof z.ZodObject ? (inner.shape as z.ZodRawShape) : null;
}

/** Produces a fully populated blank value so appended rows never have missing inputs. */
function blankFor(schema: z.ZodTypeAny): unknown {
  const shape = getShape(schema);
  if (shape) {
    return Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, blankFor(s)]));
  }
  const parsed = schema.safeParse(undefined);
  if (parsed.success) return parsed.data;
  const inner = unwrap(schema);
  if (inner instanceof z.ZodString) return "";
  if (inner instanceof z.ZodArray) return [];
  if (inner instanceof z.ZodBoolean) return false;
  return undefined;
}

/** Index of leaf name -> path for fields whose name occurs exactly once in the form. */
function uniqueFieldIndex(shape: z.ZodRawShape): Map<string, string[]> {
  const seen = new Map<string, string[] | null>();
  const visit = (s: z.ZodRawShape, prefix: string[]) => {
    for (const [key, field] of Object.entries(s)) {
      const path = [...prefix, key];
      const id = key.toLowerCase();
      seen.set(id, seen.has(id) ? null : path);
      const nested = getShape(field);
      if (nested) visit(nested, path);
    }
  };
  visit(shape, []);
  const out = new Map<string, string[]>();
  for (const [k, v] of seen) if (v) out.set(k, v);
  return out;
}

function setPath(target: Rec, path: string[], value: unknown): void {
  let node = target;
  for (const key of path.slice(0, -1)) {
    if (!isRec(node[key])) node[key] = {};
    node = node[key] as Rec;
  }
  const last = path[path.length - 1];
  const prev = node[last];
  node[last] = isRec(prev) && isRec(value) ? { ...prev, ...value } : value;
}

function display(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value) ?? "";
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Splits malformed or dotted keys, such as `unaided:{odDistance` or `unaided.odDistance`,
 * back into a nested object.
 */
function repairKeys(patch: Rec): Rec {
  const out: Rec = {};
  for (const [rawKey, rawValue] of Object.entries(patch)) {
    if (rawValue === undefined || rawValue === null) continue;
    const segments = rawKey.split(/[^A-Za-z0-9_]+/).filter(Boolean);
    if (segments.length === 0 || segments.some((s) => UNSAFE_KEYS.has(s))) continue;
    setPath(out, segments, isRec(rawValue) ? repairKeys(rawValue) : rawValue);
  }
  return out;
}

const HISTORY_ALIASES: Array<[RegExp, string]> = [
  [/^(dm|diabet\w*|sugar)$/i, "DM"],
  [/^(htn|hypertensi\w*|high bp|bp|high blood pressure)$/i, "HTN"],
  [/^(thyroid|hypothyroid\w*|hyperthyroid\w*)$/i, "Thyroid"],
  [/^migraines?$/i, "Migraine"],
  [/^stroke$/i, "Stroke"],
  [/^(tbi|traumatic brain injury|head injury)$/i, "TBI"],
];

const CLINICAL_HISTORY_TAGS = [
  "No prior ocular surgery",
  "Spectacle wearer",
  "Contact lens wearer",
  "Family history of glaucoma",
  "Hypertensive",
  "Diabetic",
  "No known drug allergies",
];

/** The General OPD form has no "years" unit, so spoken years become months. */
function convertGeneralOpdYears(patch: Rec): void {
  const unit = typeof patch.durationUnit === "string" ? patch.durationUnit.trim() : "";
  if (!/^(years?|yrs?)$/i.test(unit)) return;
  const years = Number(patch.durationValue);
  if (!Number.isFinite(years) || years <= 0) return;
  patch.durationValue = String(Math.round(years * 12));
  patch.durationUnit = "months";
}

/**
 * Maps a raw model patch onto the target form: repairs keys, relocates fields that were
 * placed at the wrong level, and converts value types. Anything that cannot be mapped is
 * returned in `unplaced`.
 */
export function normalizeWorkupPatch(
  reason: OpdWorkupReason,
  rawPatch: Rec
): { patch: Rec; unplaced: UnplacedField[] } {
  const rootSchema = WORKUP_SCHEMA_BY_REASON[reason];
  const rootShape = getShape(rootSchema)!;
  const index = uniqueFieldIndex(rootShape);
  const unplaced: UnplacedField[] = [];
  const out: Rec = {};
  const relocated: Array<{ path: string[]; value: unknown; from: string }> = [];

  const coerce = (schema: z.ZodTypeAny, value: unknown, path: string): unknown => {
    if (value === null || value === undefined) return undefined;
    const inner = unwrap(schema);

    const shape = getShape(inner);
    if (shape) {
      if (!isRec(value)) {
        unplaced.push({ path, value: display(value) });
        return undefined;
      }
      return walk(shape, value, path);
    }
    if (inner instanceof z.ZodArray) {
      const element = inner.element as z.ZodTypeAny;
      const list = Array.isArray(value)
        ? value
        : typeof value === "string" && unwrap(element) instanceof z.ZodString
        ? value.split(",")
        : [value];
      const items = list
        .map((item, i) => coerce(element, item, `${path}[${i}]`))
        .filter((item) => item !== undefined && item !== "" && !(isRec(item) && Object.keys(item).length === 0));
      return items.length > 0 ? items : undefined;
    }
    if (inner instanceof z.ZodString) {
      if (typeof value === "string") return value.trim() || undefined;
      if (typeof value === "number") return String(value);
      if (typeof value === "boolean") return value ? "Yes" : "No";
      if (Array.isArray(value) && value.every((v) => typeof v !== "object")) return value.join(", ");
      unplaced.push({ path, value: display(value) });
      return undefined;
    }
    if (inner instanceof z.ZodEnum) {
      const options = inner.options as string[];
      const norm = (s: string) => s.trim().toLowerCase().replace(/s$/, "");
      const match = options.find((o) => norm(o) === norm(String(value)));
      if (match) return match;
      unplaced.push({ path, value: display(value) });
      return undefined;
    }
    if (inner instanceof z.ZodBoolean) {
      if (typeof value === "boolean") return value;
      if (/^(true|yes|y|1|done)$/i.test(String(value).trim())) return true;
      if (/^(false|no|n|0)$/i.test(String(value).trim())) return false;
      unplaced.push({ path, value: display(value) });
      return undefined;
    }
    const parsed = inner.safeParse(value);
    if (parsed.success) return parsed.data;
    unplaced.push({ path, value: display(value) });
    return undefined;
  };

  const walk = (shape: z.ZodRawShape, value: Rec, prefix: string): Rec => {
    const result: Rec = {};
    for (const [key, fieldValue] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      const shapeKey =
        key in shape ? key : Object.keys(shape).find((k) => k.toLowerCase() === key.toLowerCase());
      if (shapeKey) {
        const coerced = coerce(shape[shapeKey], fieldValue, path);
        if (coerced !== undefined && !(isRec(coerced) && Object.keys(coerced).length === 0)) {
          result[shapeKey] = coerced;
        }
        continue;
      }
      // Rows inside lists have no unique location to move a stray field to.
      const target = prefix.includes("[") ? undefined : index.get(key.toLowerCase());
      if (target) relocated.push({ path: target, value: fieldValue, from: path });
      else unplaced.push({ path, value: display(fieldValue) });
    }
    return result;
  };

  const repaired = repairKeys(rawPatch);
  if (reason === "GENERAL_OPD") convertGeneralOpdYears(repaired);
  Object.assign(out, walk(rootShape, repaired, ""));

  for (const item of relocated.splice(0)) {
    let schema: z.ZodTypeAny = rootSchema;
    for (const key of item.path) schema = getShape(schema)![key];
    const coerced = coerce(schema, item.value, item.path.join("."));
    if (coerced !== undefined) setPath(out, item.path, coerced);
  }
  for (const leftover of relocated) {
    unplaced.push({ path: leftover.from, value: display(leftover.value) });
  }

  if (reason === "GENERAL_OPD") {
    if (Array.isArray(out.historyChecklist)) {
      out.historyChecklist = out.historyChecklist.map((item) => {
        const text = String(item).trim();
        return HISTORY_ALIASES.find(([re]) => re.test(text))?.[1] ?? text;
      });
    }
    if (Array.isArray(out.clinicalHistoryTags)) {
      out.clinicalHistoryTags = out.clinicalHistoryTags.map((item) => {
        const text = String(item).trim();
        return CLINICAL_HISTORY_TAGS.find((t) => t.toLowerCase() === text.toLowerCase()) ?? text;
      });
    }
  }

  return { patch: out, unplaced };
}

/**
 * Fields that only make sense together. A duration is a number and its unit, and a lens
 * power is sphere, cylinder and axis. Applying half of a group would create a value that
 * neither the existing notes nor the doctor stated.
 */
function groupOf(key: string): string | null {
  const power = /^(.*?)(sph|cyl|axis|power)$/i.exec(key);
  if (power) return `power:${power[1].toLowerCase()}`;
  const amount = /^(.*?)(value|unit)$/i.exec(key);
  if (amount) return `amount:${amount[1].toLowerCase()}`;
  return null;
}

function stripId(row: unknown): string {
  if (!isRec(row)) return JSON.stringify(row);
  const rest = { ...row };
  delete rest.id;
  return JSON.stringify(rest);
}

function mergeDeep(base: Rec, patch: Rec): Rec {
  const result: Rec = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    result[key] = isRec(result[key]) && isRec(value) ? mergeDeep(result[key] as Rec, value) : value;
  }
  return result;
}

function mergeRows(
  element: z.ZodTypeAny,
  existing: unknown[],
  incoming: unknown[],
  overwrite: boolean
): unknown[] {
  if (!getShape(element)) {
    const seen = new Set(existing.map((v) => String(v).toLowerCase()));
    return [
      ...existing,
      ...incoming.filter((v) => {
        const id = String(v).toLowerCase();
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    ];
  }

  const blank = blankFor(element) as Rec;
  const blankKey = stripId(blank);
  const rows = [...existing];
  // A correction such as "change the axial length to 24.6" targets the only filled row.
  const filled = rows.filter((r) => stripId(isRec(r) ? mergeDeep(blank, r) : r) !== blankKey);
  if (overwrite && filled.length === 1 && incoming.length === 1 && isRec(filled[0])) {
    const change = { ...(incoming[0] as Rec) };
    delete change.id;
    rows[rows.indexOf(filled[0])] = mergeDeep(filled[0], change);
    return rows;
  }

  const usedIds = new Set(rows.map((r) => (isRec(r) ? String(r.id ?? "") : "")));
  for (const item of incoming) {
    const row = mergeDeep(blank, item as Rec);
    if ("checked" in blank && !("checked" in (item as Rec)) && row.name) row.checked = true;
    if (rows.some((r) => stripId(r) === stripId(row))) continue;
    const slot = rows.findIndex(
      (r) => stripId(isRec(r) ? mergeDeep(blank, r) : r) === blankKey
    );
    if ("id" in blank) {
      const slotId = slot >= 0 ? String((rows[slot] as Rec).id ?? "") : "";
      let id = slotId || String(row.id || "") || "eva-1";
      for (let n = 1; !slotId && usedIds.has(id); n++) id = `eva-${n}`;
      usedIds.add(id);
      row.id = id;
    }
    if (slot >= 0) rows[slot] = row;
    else rows.push(row);
  }
  return rows;
}

/**
 * Merges a normalized patch into the current form.
 *
 * Values the doctor already entered are kept and reported as conflicts, unless `overwrite`
 * is set because the doctor explicitly dictated a correction. A form's untouched default,
 * such as the "days" unit, is not a doctor-entered value.
 */
export function mergeWorkupPatch<T>(params: {
  reason: OpdWorkupReason;
  current: T;
  defaults: unknown;
  patch: Rec;
  overwrite?: boolean;
}): { next: T; appliedPaths: string[]; conflicts: FieldConflict[]; conflictPatch: Rec } {
  const appliedPaths: string[] = [];
  const conflicts: FieldConflict[] = [];
  const conflictPatch: Rec = {};
  const overwrite = params.overwrite === true;

  const mergeObject = (
    shape: z.ZodRawShape,
    base: Rec,
    defaults: Rec,
    patch: Rec,
    prefix: string[]
  ): Rec => {
    const result: Rec = { ...base };
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

    const blockedGroups = new Set<string>();
    if (!overwrite) {
      for (const [key, value] of Object.entries(patch)) {
        const group = groupOf(key);
        if (!group || typeof value !== "string") continue;
        const groupKeys = Object.keys(shape).filter((k) => groupOf(k) === group);
        const hasEntry = groupKeys.some((k) => text(base[k]) && text(base[k]) !== text(defaults[k]));
        if (hasEntry && text(base[key]) && text(base[key]) !== value.trim()) blockedGroups.add(group);
      }
    }

    for (const [key, value] of Object.entries(patch)) {
      const path = [...prefix, key];
      const nested = getShape(shape[key]);
      if (nested && isRec(value)) {
        result[key] = mergeObject(
          nested,
          isRec(base[key]) ? (base[key] as Rec) : {},
          isRec(defaults[key]) ? (defaults[key] as Rec) : {},
          value,
          path
        );
        continue;
      }

      const field = unwrap(shape[key]);
      if (field instanceof z.ZodArray && Array.isArray(value)) {
        const prev = Array.isArray(base[key]) ? (base[key] as unknown[]) : [];
        result[key] = mergeRows(field.element as z.ZodTypeAny, prev, value, overwrite);
        appliedPaths.push(path.join("."));
        continue;
      }

      const existing = text(base[key]);
      const proposed = text(value);
      const group = groupOf(key);
      const differs = Boolean(existing) && Boolean(proposed) && existing !== proposed;
      const isDefault = existing === text(defaults[key]);
      const blocked = group !== null && blockedGroups.has(group);
      if (!overwrite && typeof value === "string" && ((differs && !isDefault) || blocked)) {
        if (existing !== proposed) {
          conflicts.push({ path: path.join("."), existingValue: existing, proposedValue: proposed });
          setPath(conflictPatch, path, value);
        }
        continue;
      }
      result[key] = value;
      appliedPaths.push(path.join("."));
    }
    return result;
  };

  const next = mergeObject(
    getShape(WORKUP_SCHEMA_BY_REASON[params.reason])!,
    isRec(params.current) ? params.current : {},
    isRec(params.defaults) ? params.defaults : {},
    params.patch,
    []
  );
  return { next: next as T, appliedPaths, conflicts, conflictPatch };
}

/** "prescription.odSph" -> "prescription od sph", for messages a doctor reads. */
export function describeFieldPath(path: string): string {
  return path
    .replace(/\[\d+\]/g, "")
    .replace(/[._]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
}
