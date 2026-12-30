import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import {
  clearWorkupFields,
  mergeWorkupPatch,
  normalizeWorkupPatch,
  summarizeWorkupValues,
  WORKUP_SCHEMA_BY_REASON,
} from "@/lib/eva/workup-patch";
import { getFieldChoices, resolveChoice } from "@/lib/eva/workup-choices";
import { findByLabel } from "@/lib/eva/screen-fields";
import { asksForChange } from "@/lib/eva/spoken";
import { findByName, mergeDictatedList, stated } from "@/lib/eva/rx-draft";
import {
  createEmptyWorkupData,
  OPD_WORKUP_REASONS,
  type AnyOpdWorkupData,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";
import { UNLISTED_WORKUP_FIELDS } from "@/lib/opd/workup-options";
import { WORKUP_SCHEMA_SPECS } from "@/modules/ai/copilot/workup-schema-catalog";
import { AlsoRecordedFields } from "@/components/opd/workups/AlsoRecordedFields";
import { CaseSheetForm } from "@/components/opd/workups/CaseSheetForm";
import { GeneralOpdForm } from "@/components/opd/workups/GeneralOpdForm";
import { MyopiaCaseSheetForm } from "@/components/opd/workups/MyopiaCaseSheetForm";
import { OrthopticsBvForm } from "@/components/opd/workups/OrthopticsBvForm";
import { RefractionForm } from "@/components/opd/workups/RefractionForm";
import { RgpLensForm } from "@/components/opd/workups/RgpLensForm";
import { ScleralLensForm } from "@/components/opd/workups/ScleralLensForm";
import { SoftContactLensForm } from "@/components/opd/workups/SoftContactLensForm";

type Rec = Record<string, unknown>;

const FORMS = {
  ORTHOPTICS_BV: OrthopticsBvForm,
  MYOPIA_CASE_SHEET: MyopiaCaseSheetForm,
  RGP_LENS: RgpLensForm,
  SCLERAL_LENS: ScleralLensForm,
  SOFT_CONTACT_LENS: SoftContactLensForm,
  GENERAL_OPD: GeneralOpdForm,
  REFRACTION: RefractionForm,
  CASE_SHEET: CaseSheetForm,
} as unknown as Record<OpdWorkupReason, React.ComponentType<Rec>>;

/** Set by the app, or drawn in a way that is not one box per value. */
const NOT_A_BOX: Partial<Record<OpdWorkupReason, RegExp>> = {
  GENERAL_OPD: /^(historyDetails|customHistoryItems|clinicalHistoryTags|investigations\.0\.checked)/,
  // Behind the Ishihara, Cross / Method and Specs / Dx buttons, so not in the first render.
  REFRACTION:
    /^(vaUnit|pgpDistanceType|intermediateVisionOpen|ishihara|retinoscopyBlocks\.0\.(re|le)\.(method|notes|[vh](Power|Axis))|lens|modeOfWear|frameMaterial|special|refractionDiagnosis)/,
};

/** An older name for the history list, and a choice that no screen shows. */
const NOT_DICTATED = new Set(["clinicalHistoryTags", "pgpDistanceType"]);

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodDefault || schema instanceof z.ZodOptional) {
    return unwrap(schema._def.innerType as z.ZodTypeAny);
  }
  return schema instanceof z.ZodNullable ? unwrap(schema.unwrap()) : schema;
}

/** Something a doctor could say for every field of a form. */
function fullDictation(schema: z.ZodTypeAny, reason: OpdWorkupReason, path = ""): unknown {
  const s = unwrap(schema);
  if (s instanceof z.ZodObject) {
    return Object.fromEntries(
      Object.entries(s.shape as Record<string, z.ZodTypeAny>)
        .filter(([key]) => key !== "id")
        .map(([key, child]) => [key, fullDictation(child, reason, path ? `${path}.${key}` : key)])
    );
  }
  if (s instanceof z.ZodArray) return [fullDictation(s.element, reason, `${path}[0]`)];
  if (s instanceof z.ZodRecord) return { DM: ["since 5 years"] };
  if (s instanceof z.ZodBoolean) return true;
  if (s instanceof z.ZodEnum) return s.options[s.options.length - 1];
  return getFieldChoices(reason, path)?.options.at(-1) ?? "7";
}

function leaves(value: unknown, path = ""): Array<[string, unknown]> {
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  }
  return [[path, value]];
}

function fill(reason: OpdWorkupReason, current: AnyOpdWorkupData, spoken: Rec, overwrite = false) {
  const { patch, unplaced } = normalizeWorkupPatch(reason, spoken);
  const merged = mergeWorkupPatch({
    reason,
    current,
    defaults: createEmptyWorkupData(reason),
    patch,
    overwrite,
  });
  return { ...merged, next: merged.next as Rec, unplaced };
}

for (const reason of OPD_WORKUP_REASONS) {
  test(`Eva forms: every ${reason} field is filled and can be seen on the form`, () => {
    const spoken = fullDictation(WORKUP_SCHEMA_BY_REASON[reason], reason) as Rec;
    const { next, unplaced, conflicts } = fill(reason, createEmptyWorkupData(reason), spoken, true);
    assert.deepEqual(unplaced, []);
    assert.deepEqual(conflicts, []);

    const filled = new Map(leaves(next));
    const lost = leaves(spoken).filter(([path, want]) => {
      if (NOT_A_BOX[reason]?.test(path) || path.startsWith("historyChecklist")) return false;
      const anyRow = new RegExp(`^${path.replace(/\.0(?=\.|$)/g, "\\.\\d+")}$`);
      return ![...filled].some(([p, got]) => anyRow.test(p) && String(got) === String(want));
    });
    assert.deepEqual(lost, []);

    const html = [FORMS[reason], AlsoRecordedFields as unknown as React.ComponentType<Rec>]
      .map((Form) =>
        renderToStaticMarkup(React.createElement(Form, { reason, data: next, onChange: () => {} }))
      )
      .join("");
    const shown = new Set(
      [...html.matchAll(/data-eva-field="([^"]+)"/g)].map((m) => m[1].replace(/\.\d+/g, ".0"))
    );
    const unseen = leaves(spoken)
      .map(([path]) => path)
      .filter((path) => !NOT_A_BOX[reason]?.test(path))
      .filter((path) => !shown.has(path) && !shown.has(path.replace(/\.0$/, "")));
    assert.deepEqual(unseen, []);
  });

  test(`Eva forms: every ${reason} field is described to the assistant`, () => {
    const spec = WORKUP_SCHEMA_SPECS[reason];
    // "insertedTrialsOd/Os" and "vaRe/vaLe" name both eyes at once.
    const described = (key: string) =>
      new RegExp(`\\b${key}\\b`).test(spec) || new RegExp(`\\b${key.replace(/Os$/, "Od")}/Os\\b`).test(spec);
    const missing = Object.keys(
      (WORKUP_SCHEMA_BY_REASON[reason] as z.ZodObject<z.ZodRawShape>).shape
    ).filter((key) => !NOT_DICTATED.has(key) && !described(key));
    assert.deepEqual(missing, []);
  });
}

test("Eva forms: details without their own box are only listed once filled", () => {
  for (const reason of Object.keys(UNLISTED_WORKUP_FIELDS) as OpdWorkupReason[]) {
    const html = renderToStaticMarkup(
      React.createElement(AlsoRecordedFields, {
        reason,
        data: createEmptyWorkupData(reason),
        onChange: () => {},
      })
    );
    assert.equal(html, "", reason);
  }
});

test("Eva forms: spoken values become the way the form writes them", () => {
  const { next } = fill("GENERAL_OPD", createEmptyWorkupData("GENERAL_OPD"), {
    unaided: { odDistance: "6 by 9 partial", osNear: "N 6" },
    prescription: { odSph: "+1", osSph: "-2.5" },
  });
  const { unaided, prescription } = next as { unaided: Rec; prescription: Rec };
  assert.equal(unaided.odDistance, "6/9p");
  assert.equal(unaided.osNear, "N6");
  assert.equal(prescription.odSph, "+1.00");
  assert.equal(prescription.osSph, "-2.50");
});

test("Eva forms: a choice is matched, and a number in it is never changed", () => {
  assert.equal(resolveChoice("yes", ["Yes", "No"]), "Yes");
  assert.equal(resolveChoice("anti reflective", ["Anti Reflective", "Blue Cut"]), "Anti Reflective");
  assert.equal(resolveChoice("6/12", ["6/6", "6/9"]), undefined);
});

test("Eva forms: a field, a list item and a row can each be cleared", () => {
  const reason = "GENERAL_OPD";
  const { next } = fill(reason, createEmptyWorkupData(reason), {
    prescription: { odSph: "-2.00", osSph: "-1.00" },
    historyChecklist: ["DM", "HTN"],
  });
  const result = clearWorkupFields({
    reason,
    current: next,
    defaults: createEmptyWorkupData(reason),
    paths: ["prescription.odSph", "historyChecklist[DM]", "prescription.nothing"],
  });
  const after = result.next as { prescription: Rec; historyChecklist: string[] };
  assert.equal(after.prescription.odSph, "");
  assert.equal(after.prescription.osSph, "-1.00");
  assert.deepEqual(after.historyChecklist, ["HTN"]);
  assert.deepEqual(result.unknown, ["prescription.nothing"]);
});

test("Eva forms: a row is changed by its id and the other rows are kept", () => {
  const reason = "MYOPIA_CASE_SHEET";
  const first = fill(reason, createEmptyWorkupData(reason), {
    axialLengthEntries: [
      { rightEye: "24.1", leftEye: "24.0", date: "2026-01-10" },
      { rightEye: "24.4", leftEye: "24.3", date: "2026-07-10" },
    ],
  }).next as { axialLengthEntries: Rec[] };
  assert.equal(first.axialLengthEntries.length, 2);
  const id = first.axialLengthEntries[1].id;
  const { axialLengthEntries } = fill(
    reason,
    first as unknown as AnyOpdWorkupData,
    { axialLengthEntries: [{ id, rightEye: "24.6" }] },
    true
  ).next as { axialLengthEntries: Rec[] };
  assert.equal(axialLengthEntries.length, 2);
  assert.equal(axialLengthEntries[0].rightEye, "24.1");
  assert.equal(axialLengthEntries[1].rightEye, "24.6");
  assert.equal(axialLengthEntries[1].leftEye, "24.3");
});

test("Eva forms: the values sent with a command leave out blanks", () => {
  const { next } = fill("ORTHOPTICS_BV", createEmptyWorkupData("ORTHOPTICS_BV"), {
    npc: { ouCm1: "8" },
  });
  assert.deepEqual(summarizeWorkupValues(next), { npc: { ouCm1: "8" } });
});

test("Eva prescription: a listed medicine is changed only where something was said", () => {
  const existing = [
    { name: "Moxiflox Eye Drops", dosage: "1 drop", days: 5 },
    { name: "Refresh Tears", dosage: "1 drop", days: 30 },
  ];
  const merge = (spoken: Array<{ name: string; dosage?: string; days?: number }>, remove?: string[]) =>
    mergeDictatedList({
      existing,
      spoken,
      remove,
      nameOf: (i) => i.name,
      spokenNameOf: (s) => s.name,
      update: (item, { dosage, days }) => ({ ...item, ...stated({ dosage, days }) }),
      create: (s) => ({ name: s.name, dosage: s.dosage ?? "", days: s.days ?? 0 }),
    });

  const changed = merge([{ name: "Moxiflox", days: 7 }]);
  assert.deepEqual(changed.items[0], { name: "Moxiflox Eye Drops", dosage: "1 drop", days: 7 });
  assert.equal(changed.added.length, 0);

  const removed = merge([{ name: "Lubrex" }], ["refresh tears", "Timolol"]);
  assert.deepEqual(removed.items.map((i) => i.name), ["Moxiflox Eye Drops", "Lubrex"]);
  assert.deepEqual(removed.notFound, ["Timolol"]);

  // A different strength is a different medicine, and a shared first word is not enough.
  assert.equal(findByName(["Predforte 1%"], "Predforte 0.5%"), -1);
  assert.equal(findByName(["Refresh Tears", "Refresh Gel"], "Refresh"), -1);
});

test("Eva forms: a longer name for a field is understood, but never across eyes", () => {
  const { patch, unplaced } = normalizeWorkupPatch("REFRACTION", {
    vaRe: { amslerGrid: "Normal", notesLeft: "x" },
  });
  assert.deepEqual(patch, { vaRe: { amsler: "Normal" } });
  assert.equal(unplaced.length, 1);
});

test("Eva forms: a filled value is replaced only when a change was asked for", () => {
  for (const text of ["Change the age to 45", "correct the axis to 90", "36 instead of 35"]) {
    assert.equal(asksForChange(text), true, text);
  }
  for (const text of ["no change in vision", "axis 90", "vision is correct"]) {
    assert.equal(asksForChange(text), false, text);
  }
});

test("Eva screen: a label is matched exactly, or by the only one that contains it", () => {
  const fields = ["Patient Full Name *", "Father Name", "Age"].map((label, i) => ({
    id: `f${i}`,
    label,
    type: "text" as const,
    value: "",
  }));
  assert.equal(findByLabel(fields, "patient full name")?.id, "f0");
  assert.equal(findByLabel(fields, "father")?.id, "f1");
  assert.equal(findByLabel(fields, "name"), undefined);
});
