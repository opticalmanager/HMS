"use client";

import * as React from "react";
import type { ScleralLensData } from "@/lib/validations/opd-workup";
import {
  HAPTIC_OPTIONS,
  NEAR_VA_OPTIONS,
  PRESENT_ABSENT,
  VAULT_OPTIONS,
  VA_OPTIONS,
  VISION_UNIT_OPTIONS,
  WEARING_HRS_OPTIONS,
  YES_NO,
} from "@/lib/opd/workup-options";
import { AddRowButton, CompactSelect, FormSection } from "./ClinicalFormPrimitives";
import { ClinicalGrid, Field, eyeRows, type GridColumn, type GridRow } from "./ClinicalGrid";
import { formFields, nextRowId } from "./form-fields";
import { powerColumns } from "./power-columns";

interface ScleralLensFormProps {
  data: ScleralLensData;
  onChange: (next: ScleralLensData) => void;
  readOnly?: boolean;
}

const BLANK_TRIAL_EYE = {
  lensNumber: "",
  vault: "",
  dia: "",
  baseCurve: "",
  power: "",
  eccentricity: "",
  hapticInnerSurface: "",
  hapticOuterSurface: "",
  toricity: "",
  impression: "",
};

const TRIAL_COLUMNS: GridColumn[] = [
  { key: "*.lensNumber", label: "Lens no.", min: 76 },
  { key: "*.baseCurve", label: "Base curve", min: 76 },
  { key: "*.power", label: "Power", min: 68 },
  { key: "*.dia", label: "DIA", min: 60 },
  { key: "*.vault", label: "Vault", min: 68 },
  { key: "*.eccentricity", label: "Eccentricity", min: 84 },
  { key: "*.toricity", label: "Toricity", min: 72 },
  { key: "*.hapticInnerSurface", label: "Haptic inner", min: 84 },
  { key: "*.hapticOuterSurface", label: "Haptic outer", min: 84 },
  { key: "*.impression", label: "Impression", min: 150, left: true },
];

const VISION_COLUMNS: GridColumn[] = [
  { key: "distanceVision*", label: "Distance", min: 84, options: VA_OPTIONS, group: "Vision with lens" },
  { key: "nearVision*", label: "Near", min: 84, options: NEAR_VA_OPTIONS, group: "Vision with lens" },
  ...[
    ...powerColumns("overAcceptance*.", "Over-acceptance"),
    { key: "overAcceptance*.bcva", label: "BCVA", w: 72, options: VA_OPTIONS, group: "Over-acceptance" },
    {
      key: "overAcceptance*.addNear",
      label: "Add / near",
      w: 84,
      options: NEAR_VA_OPTIONS,
      group: "Over-acceptance",
    },
  ].map((col) => ({ ...col, w: undefined, min: col.w })),
];

const finding = (field: string, label: string): GridRow => ({
  label,
  at: (eye) => `fittingAssessment${eye}.${field}`,
});

/** One row per finding: a check-list is read down, and compared between the eyes. */
const LENS_FINDINGS: GridRow[] = [
  {
    ...finding("vault", "Vault"),
    options: { Od: VAULT_OPTIONS, Os: VAULT_OPTIONS },
  },
  {
    ...finding("haptic", "Haptic"),
    options: { Od: HAPTIC_OPTIONS, Os: HAPTIC_OPTIONS },
  },
];
const SIGNS_LEFT: GridRow[] = [
  finding("mhc", "MHC"),
  finding("edgeLift", "Edge lift"),
  finding("impingement", "Impingement"),
  finding("lensMovement", "Lens movement"),
];
const SIGNS_RIGHT: GridRow[] = [
  finding("conjunctivalCrowding", "Conjunctival crowding"),
  finding("frontSurfaceDebris", "Front surface debris"),
  finding("debriCollection", "Debris collection"),
];

const OUTCOME_COLUMNS: GridColumn[] = [
  { key: "cornea*Notes", label: "Cornea findings", min: 170, area: true },
  { key: "impressionOfFit*", label: "Impression of the fit", min: 170, area: true },
  { key: "finalAdjustment*", label: "Final lens adjustment", min: 170, area: true },
  { key: "remarks*", label: "Remarks", min: 140, area: true },
];

export function ScleralLensForm({ data, onChange, readOnly }: ScleralLensFormProps) {
  const f = formFields(data, onChange, readOnly);
  const eyeColumns = (extra: Partial<GridColumn>): GridColumn[] => [
    { key: "Od", label: "OD (right)", min: 112, ...extra },
    { key: "Os", label: "OS (left)", min: 112, ...extra },
  ];

  return (
    <div className="space-y-2.5">
      <FormSection title="Wearing & Care History">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-[104px_104px_88px_88px_112px_112px_1fr] gap-2.5 items-end">
          <Field f={f} path="averageWearingTimeHrs" label="Average wear (h)" options={WEARING_HRS_OPTIONS} />
          <Field f={f} path="wakingWearingTimeHrs" label="Waking wear (h)" options={WEARING_HRS_OPTIONS} />
          <Field f={f} path="ageOfContactLensYears" label="Lens age" unit="yrs" />
          <Field f={f} path="ageOfContactLensMonths" label="and" unit="mos" />
          <Field f={f} path="usageOfSaline" label="Uses saline" choices={YES_NO} />
          <Field f={f} path="historySleepingWithCl" label="Sleeps with lens" choices={YES_NO} />
          <Field f={f} path="dailyCleaner" label="Daily cleaner" className="max-lg:col-span-2" />
        </div>
        <Field f={f} path="wearingRemarks" label="Wearing remarks" area />
      </FormSection>

      <FormSection
        title="Trial Lens Parameters"
        flush
        action={
          !readOnly ? (
            <AddRowButton
              label="Add Trial"
              onClick={() =>
                onChange({
                  ...data,
                  parameterTrials: [
                    ...data.parameterTrials,
                    {
                      id: nextRowId("scl", data.parameterTrials),
                      od: { ...BLANK_TRIAL_EYE },
                      os: { ...BLANK_TRIAL_EYE },
                    },
                  ],
                })
              }
            />
          ) : null
        }
      >
        <ClinicalGrid
          f={f}
          label="Trial lens parameters"
          columns={TRIAL_COLUMNS}
          groups={data.parameterTrials.map((trial, idx) => ({
            id: trial.id || String(idx),
            rows: eyeRows(
              "od",
              "os",
              `parameterTrials.${idx}.`,
              data.parameterTrials.length > 1 ? ` #${idx + 1}` : ""
            ),
            onRemove:
              data.parameterTrials.length > 1
                ? () =>
                    onChange({
                      ...data,
                      parameterTrials: data.parameterTrials.filter((_, i) => i !== idx),
                    })
                : undefined,
          }))}
        />
      </FormSection>

      <FormSection
        title="Vision & Over-acceptance"
        flush
        action={
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-600">Unit</span>
            <CompactSelect
              className="w-28"
              ariaLabel="Vision unit"
              fieldPath="visionUnit"
              value={data.visionUnit}
              onChange={(v) => f.set("visionUnit", v)}
              options={VISION_UNIT_OPTIONS}
              disabled={readOnly}
            />
          </div>
        }
      >
        <ClinicalGrid
          f={f}
          label="Vision and over-acceptance"
          columns={VISION_COLUMNS}
          groups={[{ id: "vision", rows: eyeRows("Od", "Os") }]}
        />
      </FormSection>

      <FormSection title="Fitting Assessment">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-start">
          <ClinicalGrid
            f={f}
            framed
            label="Vault and haptic"
            corner="Lens"
            cornerWidth={64}
            columns={eyeColumns({ options: [], min: 100 })}
            groups={[{ id: "lens", rows: LENS_FINDINGS }]}
          />
          {[SIGNS_LEFT, SIGNS_RIGHT].map((rows, i) => (
            <ClinicalGrid
              key={i}
              f={f}
              framed
              label="Fitting signs"
              corner="Sign"
              cornerWidth={100}
              columns={eyeColumns({ choices: PRESENT_ABSENT })}
              groups={[{ id: "signs", rows }]}
            />
          ))}
        </div>
      </FormSection>

      <FormSection title="Cornea, Impression & Plan" flush>
        <ClinicalGrid
          f={f}
          label="Cornea, impression and final adjustment"
          columns={OUTCOME_COLUMNS}
          groups={[{ id: "outcome", rows: eyeRows("Od", "Os") }]}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 p-2.5 border-t border-slate-300">
          <Field f={f} path="preOrderTrainingSession" label="Pre-order training session" area />
          <Field f={f} path="advice" label="Advice" area />
        </div>
      </FormSection>
    </div>
  );
}
