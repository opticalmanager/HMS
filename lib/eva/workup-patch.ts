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
import { HISTORY_CHECKBOX_ITEMS } from "@/lib/opd/workup-options";
import { getFieldChoices, resolveChoice } from "./workup-choices";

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

/**
 * People say how long they have had myopia, and the form asks for the age it began. The age
 * is worked out here, from the patient's recorded age, and the sum is shown to the person.
 */
export function workOutOnsetAge(
  patch: Rec,
  patientAge: number | null | undefined
): { patch: Rec; note: string } {
  const { myopiaSinceYears: spoken, ...rest } = patch;
  const years = Number(String(spoken ?? "").match(/\d+(?:\.\d+)?/)?.[0] ?? Number.NaN);
  if (!Number.isFinite(years) || rest.ageOfApparentOnsetYears) return { patch: rest, note: "" };
  const age = patientAge ? patientAge - years : -1;
  if (age >= 0) {
    return {
      patch: { ...rest, ageOfApparentOnsetYears: String(age) },
      note: `Age at onset ${age} (${patientAge} years old now, myopia for ${years})`,
    };
  }
  const sentence = `Myopia for ${years} years.`;
  return {
    patch: { ...rest, notes: [rest.notes, sentence].filter(Boolean).join(" ") },
    note: patientAge
      ? `Myopia for ${years} years does not fit the patient's age of ${patientAge}, so it is in the notes`
      : "The patient's age is not recorded, so the age at onset is still empty",
  };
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
  [/^(dm|diabet\w*( mellitus)?|sugar)$/i, "DM"],
  [/^(ocular |eye |past )?surger(y|ies)$/i, "Surgery"],
  [/^(htn|hypertensi\w*|high bp|bp|high blood pressure)$/i, "HTN"],
  [/^(thyroid|hypothyroid\w*|hyperthyroid\w*)$/i, "Thyroid"],
  [/^migraines?$/i, "Migraine"],
  [/^stroke$/i, "Stroke"],
  [/^(tbi|traumatic brain injury|head injury)$/i, "TBI"],
];

/**
 * Spoken values that only differ from the form in how they are written:
 * "6 by 9 partial" is "6/9p", and "+1" is "+1.00".
 */
function tidyClinicalValue(key: string, value: string): string {
  const text = value.replace(/[\u2212\u2013](?=\s*\d)/g, "-").trim();
  if (/(sph|cyl|power|add|addVal|nra|pra)$/i.test(key)) {
    const power = /^([+-])\s*(\d{1,2}(?:\.\d{1,2})?)\s*(?:ds|dc|d)?$/i.exec(text);
    if (power) return `${power[1]}${Number(power[2]).toFixed(2)}`;
  }
  const snellen = /^(6|20)\s*(?:\/|by|upon)\s*(\d{1,3})\s*(p|partial)?$/i.exec(text);
  if (snellen) return `${snellen[1]}/${snellen[2]}${snellen[3] ? "p" : ""}`;
  const near = /^n\s*[.-]?\s*(\d{1,2})$/i.exec(text);
  if (near) return `N${Number(near[1])}`;
  return text;
}

/** The General OPD form has no "years" unit, so spoken years become months. */
function convertGeneralOpdYears(patch: Rec): void {
  const unit = typeof patch.durationUnit === "string" ? patch.durationUnit.trim() : "";
  if (!/^(years?|yrs?)$/i.test(unit)) return;
  const years = Number(patch.durationValue);
  if (!Number.isFinite(years) || years <= 0) return;
  patch.durationValue = String(Math.round(years * 12));
  patch.durationUnit = "months";
}

const EYE_WORD = /left|right|od|os|ou|re|le/i;

/** The form's own key for a model key: the same key, or a longer name such as "amslerGrid". */
function findShapeKey(shape: z.ZodRawShape, key: string): string | undefined {
  if (key in shape) return key;
  const wanted = key.toLowerCase();
  const keys = Object.keys(shape);
  const same = keys.find((k) => k.toLowerCase() === wanted);
  if (same) return same;
  const longer = keys.filter(
    (k) =>
      k.length >= 5 &&
      wanted.startsWith(k.toLowerCase()) &&
      !EYE_WORD.test(key.slice(k.length))
  );
  return longer.length === 1 ? longer[0] : undefined;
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
      // A single value wrapped in an object, such as {"distanceVisionOd": "6/9"}.
      if (isRec(value) && Object.keys(value).length === 1) {
        return coerce(schema, Object.values(value)[0], path);
      }
      let text: string;
      if (typeof value === "string") text = value;
      else if (typeof value === "number") text = String(value);
      else if (typeof value === "boolean") text = value ? "Yes" : "No";
      else if (Array.isArray(value) && value.every((v) => typeof v !== "object")) text = value.join(", ");
      else {
        unplaced.push({ path, value: display(value) });
        return undefined;
      }
      const leaf = path.replace(/\[\d+\]$/, "").split(".").pop() ?? "";
      text = tidyClinicalValue(leaf, text);
      if (!text) return undefined;
      const choices = getFieldChoices(reason, path);
      if (!choices) return text;
      const match = resolveChoice(text, choices.options);
      if (match) return match;
      if (!choices.strict) return text;
      // The form shows this field as buttons, so any other text would be invisible.
      unplaced.push({ path, value: text });
      return undefined;
    }
    if (inner instanceof z.ZodEnum) {
      const match = resolveChoice(String(value), inner.options as string[]);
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
    if (inner instanceof z.ZodRecord && isRec(value)) {
      // {"Surgery": "Cataract"} means one entry in the Surgery list.
      value = Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : [display(v)]])
      );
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
      const shapeKey = findShapeKey(shape, key);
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
    // The form has no box for tags. The history list next to it holds the same facts.
    const itemName = (text: string) =>
      HISTORY_ALIASES.find(([re]) => re.test(text))?.[1] ??
      resolveChoice(text, HISTORY_CHECKBOX_ITEMS) ??
      text;
    const details = isRec(out.historyDetails) ? out.historyDetails : null;
    if (details) {
      out.historyDetails = Object.fromEntries(
        Object.entries(details).map(([name, list]) => [itemName(name), list])
      );
    }
    const history = [
      out.historyChecklist,
      out.clinicalHistoryTags,
      details ? Object.keys(details) : [],
    ].flatMap((list) => (Array.isArray(list) ? list.map(String) : []));
    delete out.clinicalHistoryTags;
    if (history.length > 0) {
      const items = history.map(itemName);
      out.historyChecklist = [...new Set(items)];
      // An item outside the printed list only shows on the form when it is also a custom item.
      const standard = new Set<string>([...HISTORY_CHECKBOX_ITEMS, "Others"]);
      const custom = items.filter((item) => !standard.has(item));
      if (custom.length > 0) {
        const stated = Array.isArray(out.customHistoryItems) ? out.customHistoryItems : [];
        out.customHistoryItems = [...new Set([...stated, ...custom])];
      }
    }
    if (typeof out.historyOthers === "string") {
      const list = Array.isArray(out.historyChecklist) ? out.historyChecklist : [];
      out.historyChecklist = [...new Set([...list, "Others"])];
    }
  }
  if (reason === "REFRACTION" && !("intermediateVisionOpen" in out)) {
    if (["ivReAdd", "ivLeAdd", "ivWorkingDistanceCm", "ivNotes"].some((key) => key in out)) {
      out.intermediateVisionOpen = true;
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

/** The eye a row field belongs to: "rightSph", "le.sph" and "od.vault" each name one. */
function eyeOf(path: string): "right" | "left" | null {
  if (/^(right|re|od)(?=[A-Z.]|$)/.test(path)) return "right";
  if (/^(left|le|os)(?=[A-Z.]|$)/.test(path)) return "left";
  return null;
}

function completesOtherEye(existing: unknown, incoming: Rec): boolean {
  const leaves = changedLeaves(undefined, incoming, []);
  const eyes = new Set(leaves.map(eyeOf));
  if (eyes.size !== 1 || eyes.has(null)) return false;
  const taken = changedLeaves(undefined, isRec(existing) ? existing : {}, []);
  return !taken.some((path) => eyes.has(eyeOf(path)));
}

function mergeRows(
  element: z.ZodTypeAny,
  existing: unknown[],
  incoming: unknown[],
  overwrite: boolean,
  defaultRows: unknown[]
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

  // A form's first row starts with defaults, such as the unit "Days", and is still blank.
  const blank = isRec(defaultRows[0])
    ? mergeDeep(blankFor(element) as Rec, { ...defaultRows[0], id: "" })
    : (blankFor(element) as Rec);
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
    // "Left eye 24.5" after "right eye 24.2" completes the same row.
    const last = rows.findLastIndex(
      (r) => stripId(isRec(r) ? mergeDeep(blank, r) : r) !== blankKey
    );
    if (last >= 0 && completesOtherEye(rows[last], item as Rec)) {
      const rest = { ...(item as Rec) };
      delete rest.id;
      rows[last] = mergeDeep(rows[last] as Rec, rest);
      continue;
    }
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
 * The Case Sheet shows one complaint line. Further complaints are joined into it, and what
 * was said about their eye or duration goes to the notes, so that nothing is hidden.
 */
function joinComplaints(sheet: Rec): void {
  const rows = Array.isArray(sheet.chiefComplaints) ? sheet.chiefComplaints.filter(isRec) : [];
  if (rows.length < 2) return;
  const text = (v: unknown) => String(v ?? "").trim();
  const first = rows[0];
  const notes = text(sheet.chiefComplaintsNotes);
  const details = rows.slice(1).flatMap((row) => {
    const duration = text(row.durationValue)
      ? `${text(row.durationValue)} ${text(row.durationUnit) || "Days"}`.toLowerCase()
      : "";
    const extra = [text(row.eye), duration].filter(Boolean).join(", ");
    return text(row.complaint) && extra ? [`${text(row.complaint)}: ${extra}`] : [];
  });
  sheet.chiefComplaints = [
    { ...first, complaint: rows.map((r) => text(r.complaint)).filter(Boolean).join(", ") },
  ];
  if (details.length > 0) sheet.chiefComplaintsNotes = [notes, ...details].filter(Boolean).join("\n");
}

/** Paths of the filled values in `next` that `prev` did not have. */
function changedLeaves(prev: unknown, next: Rec, prefix: string[]): string[] {
  const before = isRec(prev) ? prev : {};
  return Object.entries(next).flatMap(([key, value]) => {
    if (key === "id") return [];
    if (isRec(value)) return changedLeaves(before[key], value, [...prefix, key]);
    const filled = typeof value === "string" ? value.trim() !== "" : Boolean(value);
    return filled && value !== before[key] ? [[...prefix, key].join(".")] : [];
  });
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
    prefix: string[],
    conflictOut: Rec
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
        const nestedConflicts: Rec = {};
        result[key] = mergeObject(
          nested,
          isRec(base[key]) ? (base[key] as Rec) : {},
          isRec(defaults[key]) ? (defaults[key] as Rec) : {},
          value,
          path,
          nestedConflicts
        );
        if (Object.keys(nestedConflicts).length > 0) conflictOut[key] = nestedConflicts;
        continue;
      }

      const field = unwrap(shape[key]);
      if (field instanceof z.ZodArray && Array.isArray(value)) {
        const element = field.element as z.ZodTypeAny;
        const rowShape = getShape(element);
        const prev = Array.isArray(base[key]) ? (base[key] as unknown[]) : [];
        const rows = [...prev];
        const added: unknown[] = [];
        const rowConflicts: Rec[] = [];
        for (const item of value) {
          // A row that names an existing id changes that row. Any other row is a new one.
          const id = rowShape && isRec(item) ? String(item.id ?? "") : "";
          const at = id ? rows.findIndex((r) => isRec(r) && String(r.id ?? "") === id) : -1;
          if (at < 0 || !rowShape) {
            added.push(item);
            continue;
          }
          const change = { ...(item as Rec) };
          delete change.id;
          const conflict: Rec = {};
          rows[at] = mergeObject(
            rowShape,
            rows[at] as Rec,
            blankFor(element) as Rec,
            change,
            [...path, String(at)],
            conflict
          );
          if (Object.keys(conflict).length > 0) rowConflicts.push({ id, ...conflict });
        }
        if (rowConflicts.length > 0) conflictOut[key] = rowConflicts;
        const nextRows =
          added.length > 0
            ? mergeRows(
                element,
                rows,
                added,
                overwrite,
                Array.isArray(defaults[key]) ? (defaults[key] as unknown[]) : []
              )
            : rows;
        result[key] = nextRows;
        if (added.length > 0) {
          appliedPaths.push(path.join("."));
          nextRows.forEach((row, i) => {
            if (isRec(row)) appliedPaths.push(...changedLeaves(rows[i], row, [...path, String(i)]));
          });
        }
        continue;
      }

      if (field instanceof z.ZodRecord && isRec(value)) {
        const lists: Rec = { ...(isRec(base[key]) ? (base[key] as Rec) : {}) };
        for (const [name, items] of Object.entries(value)) {
          const prev = Array.isArray(lists[name]) ? (lists[name] as unknown[]) : [];
          lists[name] = [...new Set([...prev, ...(Array.isArray(items) ? items : [items])])];
        }
        result[key] = lists;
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
          conflictOut[key] = value;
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
    [],
    conflictPatch
  );
  if (params.reason === "CASE_SHEET") joinComplaints(next);
  return { next: next as T, appliedPaths, conflicts, conflictPatch };
}

/**
 * Empties the fields the doctor asked to remove. A path is written like the form data:
 * `prescription.odSph`, `axialLengthEntries[<row id>]` for a whole row, or
 * `historyChecklist[DM]` for one item of a list. Paths that do not exist are returned.
 */
export function clearWorkupFields<T>(params: {
  reason: OpdWorkupReason;
  current: T;
  defaults: unknown;
  paths: string[];
}): { next: T; cleared: string[]; unknown: string[] } {
  const next = structuredClone(params.current) as Rec;
  const cleared: string[] = [];
  const unknown: string[] = [];

  const findItem = (list: unknown[], wanted: string): number => {
    const target = wanted.trim().toLowerCase();
    const alias = HISTORY_ALIASES.find(([re]) => re.test(target))?.[1].toLowerCase();
    return list.findIndex((item) => {
      const names = isRec(item) ? [item.id, item.name] : [item];
      return names.some((n) => {
        const text = String(n ?? "").toLowerCase();
        return text !== "" && (text === target || text === alias);
      });
    });
  };

  const clearAt = (path: string): boolean => {
    const segments = path.split(/[.[\]]+/).map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0 || segments.some((s) => UNSAFE_KEYS.has(s))) return false;
    let schema: z.ZodTypeAny = WORKUP_SCHEMA_BY_REASON[params.reason];
    let node: unknown = next;
    let blank: unknown = params.defaults;
    for (let i = 0; i < segments.length; i++) {
      const isLast = i === segments.length - 1;
      const shape = getShape(schema);
      if (shape && isRec(node)) {
        const key = Object.keys(shape).find((k) => k.toLowerCase() === segments[i].toLowerCase());
        if (!key) return false;
        const blankValue = isRec(blank) && key in blank ? blank[key] : blankFor(shape[key]);
        if (isLast) {
          node[key] = structuredClone(blankValue);
          return true;
        }
        schema = shape[key];
        node = node[key];
        blank = blankValue;
        continue;
      }
      const inner = unwrap(schema);
      if (!(inner instanceof z.ZodArray) || !Array.isArray(node)) return false;
      const at = findItem(node, segments[i]);
      if (at < 0) return false;
      const element = inner.element as z.ZodTypeAny;
      if (isLast) {
        const removed = node[at];
        if (isRec(removed) && !("id" in removed)) node[at] = blankFor(element);
        else node.splice(at, 1);
        return true;
      }
      schema = element;
      blank = blankFor(element);
      node = node[at];
    }
    return false;
  };

  for (const path of params.paths) {
    if (clearAt(path)) {
      cleared.push(path);
      // A custom history item is listed twice: as an item of its own and as ticked.
      const item = /^historyChecklist\[(.+)\]$/i.exec(path);
      if (item) clearAt(`customHistoryItems[${item[1]}]`);
    } else {
      unknown.push(path);
    }
  }
  return { next: next as T, cleared, unknown };
}

const MAX_VALUES_CHARS = 6000;

/**
 * The filled values of a form, without its blanks, so that Eva can answer and act on
 * "copy the right eye to the left" or "change the second trial".
 */
export function summarizeWorkupValues(data: unknown): Record<string, unknown> {
  const prune = (value: unknown): unknown => {
    if (typeof value === "string") return value.trim() || undefined;
    if (typeof value === "number") return value;
    if (typeof value === "boolean") return value || undefined;
    if (Array.isArray(value)) {
      const list = value.map(prune).filter((v) => v !== undefined);
      return list.length > 0 ? list : undefined;
    }
    if (!isRec(value)) return undefined;
    const entries = Object.entries(value)
      .map(([k, v]) => [k, prune(v)] as const)
      .filter(([, v]) => v !== undefined);
    return entries.some(([k]) => k !== "id") ? Object.fromEntries(entries) : undefined;
  };
  const pruned = prune(data);
  const summary: Record<string, unknown> = {};
  let size = 0;
  for (const [key, value] of Object.entries(isRec(pruned) ? pruned : {})) {
    size += JSON.stringify(value).length + key.length;
    if (size > MAX_VALUES_CHARS) break;
    summary[key] = value;
  }
  return summary;
}

/** Names the buttons that some just-filled refraction fields sit behind. */
export function describeHiddenRefractionFields(appliedPaths: string[]): string {
  const places: Array<[RegExp, string]> = [
    [/^ishihara/, "Ishihara Test"],
    [/^retinoscopyBlocks\.(\d+\.(re|le)\.(method|notes|[vh](Power|Axis))|[1-9])/, "Cross / Method"],
    [/^(lens(Material|Type|Tint|SurfaceCoating)|modeOfWear|frameMaterial|special|refractionDiagnosis)/, "Specs / Dx"],
  ];
  const buttons = places
    .filter(([re]) => appliedPaths.some((path) => re.test(path)))
    .map(([, name]) => `"${name}"`);
  return buttons.length > 0 ? `Some values are behind the ${buttons.join(" and ")} button.` : "";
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
