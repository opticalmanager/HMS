"use client";

import * as React from "react";
import type { SoftContactLensData } from "@/lib/validations/opd-workup";
import {
  COVERAGE_OPTIONS,
  DISPLACEMENT_OPTIONS,
  IMPRESSION_OPTIONS,
  LAG_OPTIONS,
  SOFT_TRIAL_RESULT_OPTIONS,
  VA_OPTIONS,
} from "@/lib/opd/workup-options";
import { FormSection } from "./ClinicalFormPrimitives";
import { ClinicalGrid, eyeRows, type GridColumn } from "./ClinicalGrid";
import { LensFinal, LensTrials, OverRefraction } from "./ContactLensSections";
import { formFields } from "./form-fields";
import { addColumn, powerColumns } from "./power-columns";

interface SoftContactLensFormProps {
  data: SoftContactLensData;
  onChange: (next: SoftContactLensData) => void;
  readOnly?: boolean;
}

const FITTING_COLUMNS: GridColumn[] = [
  { key: "coverage", label: "Coverage", min: 124, options: COVERAGE_OPTIONS, group: "Position" },
  { key: "displacement", label: "Displaced", min: 76, options: DISPLACEMENT_OPTIONS, group: "Position" },
  { key: "centrationXMm", label: "X mm", w: 48, group: "Position" },
  { key: "centrationYMm", label: "Y mm", w: 48, group: "Position" },
  { key: "movementAmountMm", label: "Move mm", w: 52, group: "Movement" },
  { key: "tightnessPercent", label: "Tight %", w: 52, group: "Movement" },
  { key: "lagType", label: "Lag", min: 128, options: LAG_OPTIONS, group: "Movement" },
  { key: "lagMm", label: "Lag mm", w: 48, group: "Movement" },
  { key: "rotationDeg", label: "Deg °", w: 48, group: "Rotation" },
  { key: "rotationDirection", label: "Side", w: 60, choices: ["R", "L"], group: "Rotation" },
  { key: "fluting", label: "Fluting", w: 72, choices: ["No", "Yes"], group: "Fit" },
  { key: "impression", label: "Impression", min: 96, options: IMPRESSION_OPTIONS, group: "Fit" },
].map((col) => ({ ...col, key: `fittingAssessment*.${col.key}` }));

const FINAL_COLUMNS: GridColumn[] = [
  { key: "finalParameters*.baseCurveMm", label: "BC", unit: "mm", w: 72 },
  ...powerColumns("finalParameters*."),
  { key: "finalParameters*.diameterMm", label: "DIA", unit: "mm", w: 76 },
  { key: "finalParameters*.bcva", label: "BCVA", w: 72, options: VA_OPTIONS },
  addColumn("finalParameters*.addNearValue", "Near add"),
];

export function SoftContactLensForm({ data, onChange, readOnly }: SoftContactLensFormProps) {
  const f = formFields(data, onChange, readOnly);
  return (
    <div className="space-y-2.5">
      <LensTrials f={f} data={data} onChange={onChange} resultOptions={SOFT_TRIAL_RESULT_OPTIONS} />
      <FormSection title="Fitting Assessment" flush>
        <ClinicalGrid
          f={f}
          label="Fitting assessment"
          columns={FITTING_COLUMNS}
          groups={[{ id: "fit", rows: eyeRows("Od", "Os") }]}
        />
      </FormSection>
      <OverRefraction
        f={f}
        equivalence={powerColumns("sphericalEquivalence*.", "Spherical equivalent")}
      />
      <LensFinal f={f} data={data} onChange={onChange} columns={FINAL_COLUMNS} />
    </div>
  );
}
