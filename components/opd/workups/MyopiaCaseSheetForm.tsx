"use client";

import * as React from "react";
import type { MyopiaCaseSheetData } from "@/lib/validations/opd-workup";
import {
  ANTI_MYOPIA_STRATEGIES,
  PARENT_MYOPIA_OPTIONS,
  SIBLING_MYOPIA_OPTIONS,
  THORINGTON_OPTIONS,
  TIME_UNIT_OPTIONS,
  VA_OPTIONS,
  VIEWING_DISTANCE_OPTIONS,
  YES_NO_NA,
} from "@/lib/opd/workup-options";
import {
  AddRowButton,
  BASE_SUGGESTIONS,
  FormSection,
  PRISM_SUGGESTIONS,
} from "./ClinicalFormPrimitives";
import {
  ClinicalGrid,
  Field,
  eyeRows,
  type GridColumn,
  type GridGroup,
  type GridRow,
} from "./ClinicalGrid";
import { formFields, nextRowId } from "./form-fields";
import { addColumn, powerColumns } from "./power-columns";

interface MyopiaCaseSheetFormProps {
  data: MyopiaCaseSheetData;
  onChange: (next: MyopiaCaseSheetData) => void;
  readOnly?: boolean;
}

const POWER_COLUMNS: GridColumn[] = [
  ...powerColumns(""),
  addColumn("addNear"),
  { key: "prism", label: "PRISM", w: 72, options: PRISM_SUGGESTIONS },
  { key: "base", label: "BASE", w: 92, options: BASE_SUGGESTIONS },
  { key: "bcva", label: "BCVA", w: 72, options: VA_OPTIONS },
  { key: "remarks", label: "Remarks", min: 150, left: true },
];

/** Past powers keep only these, named "rightSph", "leftAxis" and so on. */
const PAST_KEYS: Record<string, string> = {
  sph: "Sph",
  cyl: "Cyl",
  axis: "Axis",
  remarks: "Remarks",
};

const LIFESTYLE_ROWS: GridRow[] = [
  { label: "Outdoors, weekdays", at: (key) => `lifestyle.outdoorWeekdays${key}` },
  { label: "Outdoors, weekends", at: (key) => `lifestyle.outdoorWeekends${key}` },
  { label: "Near work, weekdays", at: (key) => `lifestyle.nearWorkWeekdays${key}` },
  { label: "Near work, weekends", at: (key) => `lifestyle.nearWorkWeekends${key}` },
];

const PHORIA_ROWS: GridRow[] = [
  { label: "Lead / lag", at: (key) => `others.leadLag${key}` },
  {
    label: "Phoria, distance",
    at: (key) => (key === "Value" ? null : `others.phoriaDistance${key}`),
  },
  { label: "Phoria, near", at: (key) => (key === "Value" ? null : `others.phoriaNear${key}`) },
];

export function MyopiaCaseSheetForm({ data, onChange, readOnly }: MyopiaCaseSheetFormProps) {
  const f = formFields(data, onChange, readOnly);

  const powers: GridGroup[] = [
    {
      id: "current",
      title: "Current",
      at: (key) => `currentSpectaclePower.${key}`,
      rows: eyeRows("rightEye", "leftEye").map((row) => ({
        ...row,
        at: (key) => `currentSpectaclePower.${row.at("*")}.${key}`,
      })),
    },
    ...data.historicalSpectaclePowers.map((entry, idx) => ({
      id: entry.id || String(idx),
      title: `Previous ${idx + 1}`,
      at: (key: string) => `historicalSpectaclePowers.${idx}.${key}`,
      rows: eyeRows("right", "left").map((row) => ({
        ...row,
        at: (key: string) =>
          PAST_KEYS[key]
            ? `historicalSpectaclePowers.${idx}.${row.at("*")}${PAST_KEYS[key]}`
            : null,
      })),
      onRemove:
        data.historicalSpectaclePowers.length > 1
          ? () =>
              onChange({
                ...data,
                historicalSpectaclePowers: data.historicalSpectaclePowers.filter(
                  (_, i) => i !== idx
                ),
              })
          : undefined,
    })),
  ];

  return (
    <div className="space-y-2.5">
      <FormSection title="Myopia History">
        <div className="grid grid-cols-3 md:grid-cols-[110px_130px_130px_1fr] gap-2.5 items-start">
          <Field f={f} path="ageOfApparentOnsetYears" label="Age at onset" unit="yrs" />
          <Field f={f} path="usingSpectaclesSinceYears" label="Glasses for" unit="yrs" />
          <Field f={f} path="usingContactLensYears" label="Contact lens for" unit="yrs" />
          <Field
            f={f}
            path="notes"
            label="Clinical notes"
            area
            className="col-span-3 md:col-span-1"
          />
        </div>
      </FormSection>

      <FormSection
        title="Spectacle Powers"
        flush
        action={
          !readOnly ? (
            <AddRowButton
              label="Add previous power"
              onClick={() =>
                onChange({
                  ...data,
                  historicalSpectaclePowers: [
                    ...data.historicalSpectaclePowers,
                    {
                      id: nextRowId("spec", data.historicalSpectaclePowers),
                      date: "",
                      rightSph: "",
                      rightCyl: "",
                      rightAxis: "",
                      rightRemarks: "",
                      leftSph: "",
                      leftCyl: "",
                      leftAxis: "",
                      leftRemarks: "",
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
          label="Current and previous spectacle powers"
          lead={[{ key: "date", label: "Date", w: 124, type: "date" }]}
          columns={POWER_COLUMNS}
          groups={powers}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 p-2.5 border-t border-slate-300">
          <Field
            f={f}
            path="antiMyopiaStrategy"
            label="Myopia control in use"
            options={ANTI_MYOPIA_STRATEGIES}
          />
          <Field f={f} path="antiMyopiaComments" label="Comments on myopia control" />
        </div>
      </FormSection>

      <FormSection title="Family History of Myopia" flush>
        <ClinicalGrid
          f={f}
          label="Family history of myopia"
          corner="Relatives"
          cornerWidth={136}
          columns={[
            { key: "Count", label: "How many", w: 80 },
            { key: "Type", label: "Who", w: 150, left: true, options: PARENT_MYOPIA_OPTIONS },
            { key: "Notes", label: "Powers and notes", min: 200, left: true },
          ]}
          groups={[
            {
              id: "family",
              rows: [
                { label: "Parents", at: (key) => `familyHistory.myopicParents${key}` },
                {
                  label: "Siblings / cousins",
                  at: (key) => `familyHistory.myopicSiblings${key}`,
                  options: { Type: SIBLING_MYOPIA_OPTIONS },
                },
              ],
            },
          ]}
        />
      </FormSection>

      <FormSection title="Lifestyle & Environment">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
          <ClinicalGrid
            f={f}
            framed
            label="Time outdoors and near work per day"
            corner="Time per day"
            cornerWidth={140}
            columns={[
              { key: "Value", label: "Time", w: 60 },
              { key: "Unit", label: "Unit", w: 80, options: TIME_UNIT_OPTIONS },
              { key: "Notes", label: "Notes", min: 120, left: true },
            ]}
            groups={[{ id: "time", rows: LIFESTYLE_ROWS }]}
          />
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
            <Field
              f={f}
              path="lifestyle.viewingDistanceType"
              label="Viewing distance"
              options={VIEWING_DISTANCE_OPTIONS}
            />
            <Field f={f} path="lifestyle.viewingDistanceCm" label="Measured" unit="cm" />
            <Field f={f} path="lifestyle.hobbyOfReading" label="Reads as a hobby" choices={YES_NO_NA} />
            <Field
              f={f}
              path="lifestyle.readsWritesBeforeBed"
              label="Reads or writes before bed"
              choices={YES_NO_NA}
            />
            <Field
              f={f}
              path="lifestyle.usesSmartphoneBeforeSleep"
              label="Smartphone before sleep"
              choices={YES_NO_NA}
            />
            <Field
              f={f}
              path="lifestyle.bedLightOnWhileSleeping"
              label="Light on while sleeping"
              choices={YES_NO_NA}
            />
            <Field
              f={f}
              path="lifestyle.sleepQuality"
              label="Sleep quality"
              className="col-span-2"
            />
          </div>
        </div>
      </FormSection>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-2.5 items-stretch">
        <FormSection
          title="Axial Length"
          flush
          action={
            !readOnly ? (
              <AddRowButton
                label="Add Biometry"
                onClick={() =>
                  onChange({
                    ...data,
                    axialLengthEntries: [
                      ...data.axialLengthEntries,
                      {
                        id: nextRowId("ax", data.axialLengthEntries),
                        rightEye: "",
                        leftEye: "",
                        date: "",
                        comments: "",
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
            label="Axial length"
            corner="#"
            cornerWidth={28}
            columns={[
              { key: "date", label: "Date", w: 128, type: "date" },
              { key: "rightEye", label: "OD", unit: "mm", w: 84 },
              { key: "leftEye", label: "OS", unit: "mm", w: 84 },
              { key: "comments", label: "Comments", min: 140, left: true },
            ]}
            groups={data.axialLengthEntries.map((entry, idx) => ({
              id: entry.id || String(idx),
              rows: [
                { label: String(idx + 1), at: (key: string) => `axialLengthEntries.${idx}.${key}` },
              ],
              onRemove:
                data.axialLengthEntries.length > 1
                  ? () =>
                      onChange({
                        ...data,
                        axialLengthEntries: data.axialLengthEntries.filter((_, i) => i !== idx),
                      })
                  : undefined,
            }))}
          />
        </FormSection>

        <FormSection title="Relative Peripheral Refraction" flush>
          <ClinicalGrid
            f={f}
            label="Relative peripheral refraction"
            columns={[
              { key: "temporal*", label: "Temporal", min: 90 },
              { key: "nasal*", label: "Nasal", min: 90 },
            ]}
            groups={[
              { id: "rpr", rows: eyeRows("Right", "Left", "relativePeripheralRefraction.") },
            ]}
          />
        </FormSection>
      </div>

      <FormSection title="Accommodation & Phoria (Thorington)">
        <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-2.5 items-start">
          <ClinicalGrid
            f={f}
            framed
            label="Accommodation and phoria"
            corner="Test"
            cornerWidth={120}
            columns={[
              { key: "Type", label: "Finding", w: 128, left: true, options: THORINGTON_OPTIONS },
              { key: "Value", label: "Value", unit: "D", w: 72 },
              { key: "Notes", label: "Notes", min: 140, left: true },
            ]}
            groups={[{ id: "phoria", rows: PHORIA_ROWS }]}
          />
          <Field f={f} path="others.miscellaneous" label="Miscellaneous" area />
        </div>
      </FormSection>
    </div>
  );
}
