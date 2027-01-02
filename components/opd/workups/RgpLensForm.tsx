"use client";

import * as React from "react";
import type { RgpLensData } from "@/lib/validations/opd-workup";
import {
  CENTRATION_OPTIONS,
  DIRECTION_OPTIONS,
  MOVEMENT_TYPE_OPTIONS,
  NEAR_VA_OPTIONS,
  POSITION_OPTIONS,
  RGP_TRIAL_RESULT_OPTIONS,
  SPEED_OPTIONS,
  STABILITY_OPTIONS,
  VA_OPTIONS,
  YES_NO,
} from "@/lib/opd/workup-options";
import { FormSection, SPH_SUGGESTIONS } from "./ClinicalFormPrimitives";
import { ClinicalGrid, eyeRows, type GridColumn } from "./ClinicalGrid";
import { LensFinal, LensTrials, OverRefraction } from "./ContactLensSections";
import { formFields } from "./form-fields";
import { addColumn } from "./power-columns";

interface RgpLensFormProps {
  data: RgpLensData;
  onChange: (next: RgpLensData) => void;
  readOnly?: boolean;
}

const MODES = [
  { value: "dynamic", label: "Dynamic" },
  { value: "static", label: "Static" },
];

const FITTING_COLUMNS: GridColumn[] = [
  { key: "mode", label: "Fitting", w: 124, choices: MODES, fallback: "dynamic", group: "Lens" },
  { key: "position", label: "Position", min: 84, options: POSITION_OPTIONS, group: "Lens" },
  { key: "stability", label: "Stability", min: 84, options: STABILITY_OPTIONS, group: "Lens" },
  { key: "centration", label: "Centration", min: 136, options: CENTRATION_OPTIONS, group: "Lens" },
  {
    key: "opticZoneCoveringPupil",
    label: "OZ covers pupil",
    w: 104,
    choices: YES_NO,
    group: "Lens",
  },
  { key: "movementType", label: "Type", min: 80, options: MOVEMENT_TYPE_OPTIONS, group: "Movement" },
  { key: "movementAmountMm", label: "Amount", unit: "mm", w: 88, group: "Movement" },
  { key: "movementSpeed", label: "Speed", min: 80, options: SPEED_OPTIONS, group: "Movement" },
  {
    key: "movementDirection",
    label: "Direction",
    min: 88,
    options: DIRECTION_OPTIONS,
    group: "Movement",
  },
].map((col) => ({ ...col, key: `fittingAssessment*.${col.key}` }));

const EQUIVALENCE_COLUMNS: GridColumn[] = [
  { key: "sph", label: "SPH", w: 72, options: SPH_SUGGESTIONS },
  { key: "bcva", label: "BCVA", w: 72, options: VA_OPTIONS },
  { key: "nearVision", label: "Near", w: 64, options: NEAR_VA_OPTIONS },
].map((col) => ({
  ...col,
  key: `sphericalEquivalence*.${col.key}`,
  group: "Spherical equivalent",
}));

const FINAL_COLUMNS: GridColumn[] = [
  { key: "finalParameters*.baseCurveMm", label: "BC", unit: "mm", w: 72 },
  { key: "finalParameters*.power", label: "Power", w: 68 },
  { key: "finalParameters*.diaMm", label: "DIA", unit: "mm", w: 76 },
  { key: "finalParameters*.ozMm", label: "OZ", unit: "mm", w: 72 },
  { key: "finalParameters*.pcr1", label: "PCR 1", w: 60 },
  { key: "finalParameters*.pcr2", label: "PCR 2", w: 60 },
  { key: "finalParameters*.tint", label: "Tint", w: 76 },
  { key: "finalParameters*.bcva", label: "BCVA", w: 68, options: VA_OPTIONS },
  addColumn("finalParameters*.addNearValue", "Near add"),
];

export function RgpLensForm({ data, onChange, readOnly }: RgpLensFormProps) {
  const f = formFields(data, onChange, readOnly);
  return (
    <div className="space-y-2.5">
      <LensTrials f={f} data={data} onChange={onChange} resultOptions={RGP_TRIAL_RESULT_OPTIONS} />
      <FormSection title="Fitting Assessment" flush>
        <ClinicalGrid
          f={f}
          label="Fitting assessment"
          columns={FITTING_COLUMNS}
          groups={[{ id: "fit", rows: eyeRows("Od", "Os") }]}
        />
      </FormSection>
      <OverRefraction f={f} equivalence={EQUIVALENCE_COLUMNS} />
      <LensFinal f={f} data={data} onChange={onChange} columns={FINAL_COLUMNS} />
    </div>
  );
}
