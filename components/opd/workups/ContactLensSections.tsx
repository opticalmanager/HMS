"use client";

import * as React from "react";
import type { RgpLensData, SoftContactLensData } from "@/lib/validations/opd-workup";
import { NEAR_VA_OPTIONS, VA_OPTIONS } from "@/lib/opd/workup-options";
import { AddRowButton, CompactCheckbox, FormSection } from "./ClinicalFormPrimitives";
import { ClinicalGrid, Field, eyeRows, type GridColumn } from "./ClinicalGrid";
import { nextRowId, type FormFields } from "./form-fields";
import { powerColumns } from "./power-columns";

/** The parts that the RGP and the soft lens forms have in common. */

type LensData = RgpLensData | SoftContactLensData;
type TrialKey = "insertedTrialsOd" | "insertedTrialsOs";

const BLANK_TRIAL = {
  baseCurveMm: "",
  sph: "",
  cyl: "",
  axis: "",
  diameterMm: "",
  remarks: "",
  result: "",
};

export function LensTrials<T extends LensData>({
  f,
  data,
  onChange,
  resultOptions,
}: {
  f: FormFields;
  data: T;
  onChange: (next: T) => void;
  resultOptions: readonly string[];
}) {
  const add = (key: TrialKey) =>
    onChange({
      ...data,
      [key]: [...data[key], { id: nextRowId(key, data[key]), ...BLANK_TRIAL }],
    });

  const rowsOf = (key: TrialKey, eye: "OD" | "OS") =>
    data[key].map((trial, idx) => ({
      id: trial.id || `${key}-${idx}`,
      rows: [
        {
          label: data[key].length > 1 ? `${eye} ${idx + 1}` : eye,
          tone: eye === "OD" ? ("od" as const) : ("os" as const),
          at: (col: string) => `${key}.${idx}.${col}`,
        },
      ],
      onRemove:
        data[key].length > 1
          ? () => onChange({ ...data, [key]: data[key].filter((_, i) => i !== idx) })
          : undefined,
    }));

  return (
    <FormSection
      title="Trial Lenses Inserted"
      flush
      action={
        !f.readOnly ? (
          <div className="flex gap-1.5">
            <AddRowButton label="OD trial" onClick={() => add("insertedTrialsOd")} />
            <AddRowButton label="OS trial" onClick={() => add("insertedTrialsOs")} />
          </div>
        ) : null
      }
    >
      <ClinicalGrid
        f={f}
        label="Trial lenses"
        columns={[
          { key: "baseCurveMm", label: "BC", unit: "mm", w: 72 },
          ...powerColumns(""),
          { key: "diameterMm", label: "DIA", unit: "mm", w: 76 },
          { key: "result", label: "Result", w: 120, left: true, options: resultOptions },
          { key: "remarks", label: "Remarks", min: 180, left: true },
        ]}
        groups={[...rowsOf("insertedTrialsOd", "OD"), ...rowsOf("insertedTrialsOs", "OS")]}
      />
    </FormSection>
  );
}

export function OverRefraction({
  f,
  equivalence,
}: {
  f: FormFields;
  /** What the form records under "Spherical equivalent". */
  equivalence: GridColumn[];
}) {
  const acceptance = "Acceptance";
  return (
    <FormSection title="Refraction over Contact Lens" flush>
      <ClinicalGrid
        f={f}
        label="Refraction over contact lens"
        columns={[
          ...powerColumns("overRefraction*.", "Over-refraction"),
          ...powerColumns("overAcceptance*.", acceptance),
          {
            key: "overAcceptance*.bcva",
            label: "BCVA",
            w: 72,
            options: VA_OPTIONS,
            group: acceptance,
          },
          {
            key: "overAcceptance*.nearVision",
            label: "Near",
            w: 64,
            options: NEAR_VA_OPTIONS,
            group: acceptance,
          },
          ...equivalence,
        ].map((col) => ({ ...col, w: undefined, min: col.w }))}
        groups={[{ id: "over", rows: eyeRows("Od", "Os") }]}
      />
    </FormSection>
  );
}

export function LensFinal<T extends LensData>({
  f,
  data,
  onChange,
  columns,
}: {
  f: FormFields;
  data: T;
  onChange: (next: T) => void;
  columns: GridColumn[];
}) {
  return (
    <FormSection title="Final Lens & Advice" flush>
      <ClinicalGrid
        f={f}
        label="Final lens parameters"
        columns={[
          ...columns,
          { key: "finalParameters*.remarks", label: "Remarks", min: 130, area: true },
          { key: "finalParameters*.notes", label: "Notes", min: 130, area: true },
        ]}
        groups={[{ id: "final", rows: eyeRows("Od", "Os") }]}
      />
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 p-2.5 border-t border-slate-300">
        <Field f={f} path="adviceToPatient" label="Advice to patient" area className="flex-1 min-w-60" />
        <div className="h-8 max-md:h-11 flex items-center">
          <CompactCheckbox
            fieldPath="careRegimenExplained"
            label="Care regimen explained"
            checked={data.careRegimenExplained}
            onChange={(checked) => onChange({ ...data, careRegimenExplained: checked })}
            disabled={f.readOnly}
          />
        </div>
      </div>
    </FormSection>
  );
}
