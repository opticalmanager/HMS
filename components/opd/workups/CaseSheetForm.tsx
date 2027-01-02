"use client";

import * as React from "react";
import {
  createEmptyWorkupData,
  type CaseSheetData,
} from "@/lib/validations/opd-workup";
import {
  COMPLAINT_SUGGESTIONS,
  DIFFERENTLY_ABLED_OPTIONS,
  DURATION_UNITS,
  EYE_OPTIONS_SHORT,
  EYE_OPTIONS_VERBOSE,
  FAMILY_DISEASES,
  FAMILY_RELATIONS,
  NUTRITIONAL_OPTIONS,
  PAST_ILLNESS_DISEASES,
} from "@/lib/opd/workup-options";
import { AddRowButton, FieldLabel, FormSection } from "./ClinicalFormPrimitives";
import { ClinicalGrid, Field, ResetFormButton, type GridColumn } from "./ClinicalGrid";
import { formFields, nextRowId, removeRow } from "./form-fields";

interface CaseSheetFormProps {
  data: CaseSheetData;
  onChange: (next: CaseSheetData) => void;
  readOnly?: boolean;
}

function computeBmi(heightCms: string, weightKgs: string): string {
  const h = parseFloat(heightCms);
  const w = parseFloat(weightKgs);
  if (Number.isFinite(h) && Number.isFinite(w) && h > 0 && w > 0) {
    const meters = h / 100;
    return (w / (meters * meters)).toFixed(2);
  }
  return "";
}

type ListKey = "chiefComplaints" | "pastIllnesses" | "familyHistoryRows" | "surgeries";

const DURATION_COLUMNS: GridColumn[] = [
  { key: "durationValue", label: "For", w: 60, type: "number" },
  { key: "durationUnit", label: "Unit", w: 80, options: DURATION_UNITS, fallback: "Days" },
];

const LISTS: Record<
  ListKey,
  { idPrefix: string; label: string; blank: Record<string, string>; columns: GridColumn[] }
> = {
  chiefComplaints: {
    idPrefix: "cc",
    label: "Chief complaints",
    blank: { complaint: "", eye: "", durationValue: "", durationUnit: "Days" },
    columns: [
      { key: "complaint", label: "Complaint", min: 200, left: true, options: COMPLAINT_SUGGESTIONS },
      { key: "eye", label: "Eye", w: 72, options: EYE_OPTIONS_VERBOSE },
      ...DURATION_COLUMNS,
    ],
  },
  pastIllnesses: {
    idPrefix: "pi",
    label: "Past illness",
    blank: { disease: "", durationValue: "", durationUnit: "Days" },
    columns: [
      { key: "disease", label: "Past illness", min: 150, left: true, options: PAST_ILLNESS_DISEASES },
      ...DURATION_COLUMNS,
    ],
  },
  familyHistoryRows: {
    idPrefix: "fh",
    label: "Family history",
    blank: { relation: "", disease: "" },
    columns: [
      { key: "relation", label: "Relation", w: 120, left: true, options: FAMILY_RELATIONS },
      { key: "disease", label: "Disease", min: 150, left: true, options: FAMILY_DISEASES },
    ],
  },
  surgeries: {
    idPrefix: "sx",
    label: "Surgeries and lasers",
    blank: { procedure: "", eye: "", date: "", remarks: "" },
    columns: [
      { key: "procedure", label: "Surgery / laser", min: 180, left: true },
      { key: "eye", label: "Eye", w: 72, options: EYE_OPTIONS_SHORT },
      { key: "date", label: "Date", w: 128, type: "date" },
      { key: "remarks", label: "Remarks", min: 180, left: true },
    ],
  },
};

export function CaseSheetForm({ data, onChange, readOnly }: CaseSheetFormProps) {
  const defaults = React.useMemo(
    () => createEmptyWorkupData("CASE_SHEET") as CaseSheetData,
    []
  );
  const formData: CaseSheetData = {
    ...defaults,
    ...data,
    chiefComplaints: data.chiefComplaints?.length ? data.chiefComplaints : defaults.chiefComplaints,
    pastIllnesses: data.pastIllnesses?.length ? data.pastIllnesses : defaults.pastIllnesses,
    familyHistoryRows: data.familyHistoryRows?.length
      ? data.familyHistoryRows
      : defaults.familyHistoryRows,
    surgeries: data.surgeries?.length ? data.surgeries : defaults.surgeries,
    differentlyAbled: data.differentlyAbled || "No",
  };
  const f = formFields(formData, onChange, readOnly);
  const bodyFields = formFields(
    formData,
    (next) => onChange({ ...next, bmi: computeBmi(next.heightCms, next.weightKgs) }),
    readOnly
  );
  const bmi = computeBmi(formData.heightCms, formData.weightKgs) || formData.bmi;

  const addRow = (key: ListKey) =>
    onChange({
      ...formData,
      [key]: [
        ...formData[key],
        { id: nextRowId(LISTS[key].idPrefix, formData[key]), ...LISTS[key].blank },
      ],
    });
  const addButton = (key: ListKey, label: string) =>
    readOnly ? null : <AddRowButton label={label} onClick={() => addRow(key)} />;

  const list = (key: ListKey, framed = true) => {
    const rows: ReadonlyArray<{ id: string }> = formData[key];
    return (
      <ClinicalGrid
        f={f}
        label={LISTS[key].label}
        framed={framed}
        corner="#"
        cornerWidth={28}
        columns={LISTS[key].columns}
        groups={rows.map((row, idx) => ({
          id: row.id || String(idx),
          rows: [{ label: String(idx + 1), at: (col: string) => `${key}.${idx}.${col}` }],
          onRemove: () =>
            onChange({ ...formData, [key]: removeRow(rows, idx, LISTS[key].blank) }),
        }))}
      />
    );
  };

  return (
    <div className="space-y-2.5">
      <FormSection
        title="Chief Complaints"
        action={
          <div className="flex items-center gap-2">
            {addButton("chiefComplaints", "Add complaint")}
            {!readOnly ? (
              <ResetFormButton
                formName="History Sheet"
                onReset={() => onChange(createEmptyWorkupData("CASE_SHEET") as CaseSheetData)}
              />
            ) : null}
          </div>
        }
      >
        {list("chiefComplaints")}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <Field f={f} path="chiefComplaintsNotes" label="Complaint details" area />
          <Field f={f} path="historyPresentIllness" label="History of present illness" area />
        </div>
      </FormSection>

      <FormSection title="Vitals & Assessment">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <Field f={bodyFields} path="heightCms" label="Height" unit="cm" type="number" className="w-28" />
          <Field f={bodyFields} path="weightKgs" label="Weight" unit="kg" type="number" className="w-28" />
          <div className="w-16">
            <FieldLabel className="mb-0.5">BMI</FieldLabel>
            <div
              data-eva-field="bmi"
              className="h-8 max-md:h-11 px-2 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center text-xs font-semibold text-slate-800 tabular-nums"
            >
              {bmi || "–"}
            </div>
          </div>
          <div className="flex items-end gap-1">
            <Field f={f} path="bpSystolic" label="BP systolic" type="number" className="w-20" />
            <span className="pb-2 text-xs text-slate-500">/</span>
            <Field
              f={f}
              path="bpDiastolic"
              label="BP diastolic"
              type="number"
              unit="mmHg"
              className="w-28"
            />
          </div>
          <Field f={f} path="nutritionalAssessment" label="Nutrition" choices={NUTRITIONAL_OPTIONS} />
          <Field
            f={f}
            path="differentlyAbled"
            label="Differently abled"
            choices={DIFFERENTLY_ABLED_OPTIONS}
            fallback="No"
          />
        </div>
      </FormSection>

      <FormSection title="Allergies & Medical History">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <Field
            f={f}
            path="allergies"
            label="Allergies"
            labelClassName="text-rose-700"
            placeholder="Drug, food or other"
            area
          />
          <Field f={f} path="currentTreatment" label="Current treatment" area />
          <Field f={f} path="personalHistory" label="Personal history" area />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
          <div className="space-y-1.5">
            {list("pastIllnesses")}
            <div className="flex items-end gap-2">
              <Field
                f={f}
                path="historyPastIllnessNotes"
                label="Past illness notes"
                area
                className="flex-1"
              />
              {addButton("pastIllnesses", "Add illness")}
            </div>
          </div>
          <div className="space-y-1.5">
            {list("familyHistoryRows")}
            <div className="flex items-end gap-2">
              <Field
                f={f}
                path="familyHistoryNotes"
                label="Family history notes"
                area
                className="flex-1"
              />
              {addButton("familyHistoryRows", "Add relative")}
            </div>
          </div>
        </div>
        <div className="space-y-1.5">
          {list("surgeries")}
          <div className="flex items-end gap-2">
            <Field f={f} path="surgeriesNotes" label="Surgery notes" area className="flex-1" />
            {addButton("surgeries", "Add surgery")}
          </div>
        </div>
      </FormSection>

      <FormSection title="Examination">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <Field f={f} path="generalExamination" label="General" area />
          <Field f={f} path="systemicExamination" label="Systemic" area />
          <Field f={f} path="psychosocialAssessment" label="Psychosocial" area />
        </div>
      </FormSection>
    </div>
  );
}
