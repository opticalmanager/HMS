"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createEmptyWorkupData,
  type CaseSheetData,
} from "@/lib/validations/opd-workup";
import {
  AddRowButton,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  FieldLabel,
  FormSection,
  RemoveRowButton,
} from "./ClinicalFormPrimitives";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";
import { cn } from "@/lib/utils";

interface CaseSheetFormProps {
  data: CaseSheetData;
  onChange: (next: CaseSheetData) => void;
  readOnly?: boolean;
}

const COMPLAINT_SUGGESTIONS = [
  "Diminution of vision",
  "Watering",
  "Redness",
  "Pain",
  "Itching",
  "Discharge",
  "Headache",
  "Foreign body sensation",
] as const;

const DURATION_UNITS = ["Days", "Weeks", "Months", "Years"] as const;

const EYE_OPTIONS_VERBOSE = [
  { value: "RE", label: "RE (Right Eye)" },
  { value: "LE", label: "LE (Left Eye)" },
  { value: "BE", label: "BE (Both Eyes)" },
] as const;

const EYE_OPTIONS_SHORT = ["RE", "LE", "BE"] as const;

const PAST_ILLNESS_DISEASES = [
  "Diabetes Mellitus",
  "Hypertension",
  "Asthma",
  "Cardiac Disease",
  "Thyroid Disorder",
  "Other",
] as const;

const FAMILY_RELATIONS = [
  "Father",
  "Mother",
  "Sibling",
  "Grandparent",
  "Other",
] as const;

const FAMILY_DISEASES = [
  "Diabetes Mellitus",
  "Hypertension",
  "Glaucoma",
  "Cataract",
  "Other",
] as const;

const NUTRITIONAL_OPTIONS = ["Malnourished", "Normal", "Obese"] as const;
const DIFFERENTLY_ABLED_OPTIONS = ["No", "Yes"] as const;

function createNextRowId(prefix: string, existingIds: string[]): string {
  const used = new Set(existingIds);
  let idx = existingIds.length + 1;
  while (used.has(`${prefix}-${idx}`)) {
    idx += 1;
  }
  return `${prefix}-${idx}`;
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

function RadioChoiceGroup({
  value,
  onChange,
  options,
  disabled,
  fieldPath,
  allowClear = false,
}: {
  value: string;
  onChange: (next: string) => void;
  options: readonly string[];
  disabled?: boolean;
  fieldPath: string;
  allowClear?: boolean;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);

  return (
    <div
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "flex flex-wrap gap-2 rounded-lg p-1 transition-colors",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 bg-indigo-50/40"
      )}
    >
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => {
              clear();
              if (active && allowClear) {
                onChange("");
              } else {
                onChange(opt);
              }
            }}
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
              active
                ? "border-blue-300 bg-blue-50/75 text-blue-800 shadow-2xs font-semibold"
                : "border-slate-300/90 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
            )}
          >
            <span
              className={cn(
                "h-3.5 w-3.5 rounded-full border flex items-center justify-center shrink-0 transition-colors",
                active
                  ? "border-blue-600 bg-white"
                  : "border-slate-400 bg-white"
              )}
            >
              {active && <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />}
            </span>
            <span>{opt}</span>
          </button>
        );
      })}
    </div>
  );
}

export function CaseSheetForm({
  data,
  onChange,
  readOnly,
}: CaseSheetFormProps) {
  const [resetOpen, setResetOpen] = React.useState(false);
  const complaintDatalistId = React.useId();

  const defaults = React.useMemo(
    () => createEmptyWorkupData("CASE_SHEET") as CaseSheetData,
    []
  );

  const formData: CaseSheetData = {
    ...defaults,
    ...data,
    chiefComplaints:
      data.chiefComplaints && data.chiefComplaints.length > 0
        ? data.chiefComplaints
        : defaults.chiefComplaints,
    pastIllnesses:
      data.pastIllnesses && data.pastIllnesses.length > 0
        ? data.pastIllnesses
        : defaults.pastIllnesses,
    familyHistoryRows:
      data.familyHistoryRows && data.familyHistoryRows.length > 0
        ? data.familyHistoryRows
        : defaults.familyHistoryRows,
    surgeries:
      data.surgeries && data.surgeries.length > 0
        ? data.surgeries
        : defaults.surgeries,
    differentlyAbled: data.differentlyAbled || "No",
  };

  const derivedBmi =
    computeBmi(formData.heightCms, formData.weightKgs) || formData.bmi || "";

  // ── 1. Chief Complaints helpers ────────────────────────────────────────────
  const updateComplaintRow = (
    idx: number,
    patch: Partial<CaseSheetData["chiefComplaints"][number]>
  ) => {
    const next = formData.chiefComplaints.map((row, i) =>
      i === idx ? { ...row, ...patch } : row
    );
    onChange({ ...formData, chiefComplaints: next });
  };

  const addComplaintRow = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      chiefComplaints: [
        ...formData.chiefComplaints,
        {
          id: createNextRowId(
            "cc",
            formData.chiefComplaints.map((r) => r.id)
          ),
          complaint: "",
          eye: "",
          durationValue: "",
          durationUnit: "Days",
        },
      ],
    });
  };

  const removeComplaintRow = (idx: number) => {
    if (readOnly) return;
    if (formData.chiefComplaints.length <= 1) {
      updateComplaintRow(0, {
        complaint: "",
        eye: "",
        durationValue: "",
        durationUnit: "Days",
      });
      return;
    }
    onChange({
      ...formData,
      chiefComplaints: formData.chiefComplaints.filter((_, i) => i !== idx),
    });
  };

  // ── 4. History of Past Illness helpers ─────────────────────────────────────
  const updatePastIllnessRow = (
    idx: number,
    patch: Partial<CaseSheetData["pastIllnesses"][number]>
  ) => {
    const next = formData.pastIllnesses.map((row, i) =>
      i === idx ? { ...row, ...patch } : row
    );
    onChange({ ...formData, pastIllnesses: next });
  };

  const addPastIllnessRow = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      pastIllnesses: [
        ...formData.pastIllnesses,
        {
          id: createNextRowId(
            "pi",
            formData.pastIllnesses.map((r) => r.id)
          ),
          disease: "",
          durationValue: "",
          durationUnit: "Days",
        },
      ],
    });
  };

  const removePastIllnessRow = (idx: number) => {
    if (readOnly) return;
    if (formData.pastIllnesses.length <= 1) {
      updatePastIllnessRow(0, {
        disease: "",
        durationValue: "",
        durationUnit: "Days",
      });
      return;
    }
    onChange({
      ...formData,
      pastIllnesses: formData.pastIllnesses.filter((_, i) => i !== idx),
    });
  };

  // ── 5. Family History helpers ──────────────────────────────────────────────
  const updateFamilyHistoryRow = (
    idx: number,
    patch: Partial<CaseSheetData["familyHistoryRows"][number]>
  ) => {
    const next = formData.familyHistoryRows.map((row, i) =>
      i === idx ? { ...row, ...patch } : row
    );
    onChange({ ...formData, familyHistoryRows: next });
  };

  const addFamilyHistoryRow = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      familyHistoryRows: [
        ...formData.familyHistoryRows,
        {
          id: createNextRowId(
            "fh",
            formData.familyHistoryRows.map((r) => r.id)
          ),
          relation: "",
          disease: "",
        },
      ],
    });
  };

  const removeFamilyHistoryRow = (idx: number) => {
    if (readOnly) return;
    if (formData.familyHistoryRows.length <= 1) {
      updateFamilyHistoryRow(0, { relation: "", disease: "" });
      return;
    }
    onChange({
      ...formData,
      familyHistoryRows: formData.familyHistoryRows.filter((_, i) => i !== idx),
    });
  };

  // ── 6. Surgeries / Lasers helpers ──────────────────────────────────────────
  const updateSurgeryRow = (
    idx: number,
    patch: Partial<CaseSheetData["surgeries"][number]>
  ) => {
    const next = formData.surgeries.map((row, i) =>
      i === idx ? { ...row, ...patch } : row
    );
    onChange({ ...formData, surgeries: next });
  };

  const addSurgeryRow = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      surgeries: [
        ...formData.surgeries,
        {
          id: createNextRowId(
            "sx",
            formData.surgeries.map((r) => r.id)
          ),
          procedure: "",
          eye: "",
          date: "",
          remarks: "",
        },
      ],
    });
  };

  const removeSurgeryRow = (idx: number) => {
    if (readOnly) return;
    if (formData.surgeries.length <= 1) {
      updateSurgeryRow(0, {
        procedure: "",
        eye: "",
        date: "",
        remarks: "",
      });
      return;
    }
    onChange({
      ...formData,
      surgeries: formData.surgeries.filter((_, i) => i !== idx),
    });
  };

  const handleConfirmReset = () => {
    onChange(createEmptyWorkupData("CASE_SHEET") as CaseSheetData);
    setResetOpen(false);
    toast.success("Case Sheet values cleared");
  };

  return (
    <div className="space-y-3">
      {/* Top Overview Bar (matches General OPD Sheet card aesthetic) */}
      <div className="rounded-xl border border-slate-300/85 bg-white shadow-xs ring-1 ring-slate-900/[0.03] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-4 w-1 rounded-full bg-blue-600 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-slate-900 tracking-tight truncate">
              Case Sheet — Case History
            </h2>
            <p className="text-[11px] text-slate-500 leading-snug">
              Structured ophthalmology case history, vitals &amp; BMI, prior procedures, and systemic review
            </p>
          </div>
        </div>
        {!readOnly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setResetOpen(true)}
            className="h-7 text-[11px] gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </Button>
        )}
      </div>

      {/* 1. Chief Complaints */}
      <FormSection
        title="Chief Complaints"
        action={
          <AddRowButton
            label="Add Row"
            onClick={addComplaintRow}
            disabled={readOnly}
          />
        }
      >
        <div className="space-y-2.5">
          {formData.chiefComplaints.map((row, idx) => (
            <div
              key={row.id}
              className="grid grid-cols-1 md:grid-cols-[2fr_1fr_1.5fr_auto] gap-2.5 items-end"
            >
              <div>
                <FieldLabel>Complaints</FieldLabel>
                <input
                  type="text"
                  list={complaintDatalistId}
                  value={row.complaint}
                  onChange={(e) =>
                    updateComplaintRow(idx, { complaint: e.target.value })
                  }
                  placeholder="e.g., Watering, Diminution of vision"
                  disabled={readOnly}
                  data-eva-field={`chiefComplaints.${idx}.complaint`}
                  className="h-8 w-full rounded-md border border-slate-300/90 bg-white px-2.5 text-xs text-slate-800 shadow-2xs placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-500"
                />
              </div>

              <div>
                <FieldLabel>Eye</FieldLabel>
                <select
                  value={row.eye}
                  onChange={(e) =>
                    updateComplaintRow(idx, { eye: e.target.value })
                  }
                  disabled={readOnly}
                  data-eva-field={`chiefComplaints.${idx}.eye`}
                  className="h-8 w-full rounded-md border border-slate-300/90 bg-white px-2.5 text-xs text-slate-800 shadow-2xs transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-500"
                >
                  <option value="">Select</option>
                  {EYE_OPTIONS_VERBOSE.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <FieldLabel>Duration</FieldLabel>
                <div className="flex items-center gap-1.5">
                  <div className="w-24 shrink-0">
                    <CompactInput
                      type="number"
                      fieldPath={`chiefComplaints.${idx}.durationValue`}
                      value={row.durationValue}
                      onChange={(v) =>
                        updateComplaintRow(idx, { durationValue: v })
                      }
                      placeholder="0"
                      disabled={readOnly}
                    />
                  </div>
                  <CompactSelect
                    fieldPath={`chiefComplaints.${idx}.durationUnit`}
                    value={row.durationUnit || "Days"}
                    onChange={(v) =>
                      updateComplaintRow(idx, { durationUnit: v || "Days" })
                    }
                    options={DURATION_UNITS}
                    placeholder="Unit"
                    disabled={readOnly}
                  />
                </div>
              </div>

              <div className="flex items-end pb-0.5">
                <RemoveRowButton
                  onClick={() => removeComplaintRow(idx)}
                  disabled={readOnly}
                />
              </div>
            </div>
          ))}
        </div>

        <datalist id={complaintDatalistId}>
          {COMPLAINT_SUGGESTIONS.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>

        <div>
          <CompactTextarea
            fieldPath="chiefComplaintsNotes"
            value={formData.chiefComplaintsNotes}
            onChange={(v) =>
              onChange({ ...formData, chiefComplaintsNotes: v })
            }
            placeholder="Additional chief complaint details..."
            disabled={readOnly}
            rows={2}
          />
        </div>
      </FormSection>

      {/* 2. Weight & Height (Vitals) */}
      <FormSection title="Weight & Height">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
          <div>
            <FieldLabel>Height in Cms</FieldLabel>
            <CompactInput
              type="number"
              fieldPath="heightCms"
              value={formData.heightCms}
              onChange={(v) => {
                const nextBmi = computeBmi(v, formData.weightKgs);
                onChange({ ...formData, heightCms: v, bmi: nextBmi });
              }}
              placeholder="e.g., 165"
              unit="cms"
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel>Weight in Kgs</FieldLabel>
            <CompactInput
              type="number"
              fieldPath="weightKgs"
              value={formData.weightKgs}
              onChange={(v) => {
                const nextBmi = computeBmi(formData.heightCms, v);
                onChange({ ...formData, weightKgs: v, bmi: nextBmi });
              }}
              placeholder="e.g., 60"
              unit="kgs"
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel>BMI</FieldLabel>
            <div
              data-eva-field="bmi"
              className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-700 tabular-nums"
            >
              <span>{derivedBmi || "Auto-calculated"}</span>
              {derivedBmi && (
                <span className="text-[10px] font-medium text-slate-500">
                  kg/m²
                </span>
              )}
            </div>
          </div>

          <div>
            <FieldLabel>BP</FieldLabel>
            <div className="flex items-center gap-1.5">
              <CompactInput
                type="number"
                fieldPath="bpSystolic"
                value={formData.bpSystolic}
                onChange={(v) => onChange({ ...formData, bpSystolic: v })}
                placeholder="Sys"
                disabled={readOnly}
              />
              <span className="text-xs font-semibold text-slate-400 shrink-0">
                /
              </span>
              <CompactInput
                type="number"
                fieldPath="bpDiastolic"
                value={formData.bpDiastolic}
                onChange={(v) => onChange({ ...formData, bpDiastolic: v })}
                placeholder="Dia"
                unit="mm of Hg"
                disabled={readOnly}
              />
            </div>
          </div>
        </div>
      </FormSection>

      {/* 3. History of Present Illness */}
      <FormSection title="History of Present Illness">
        <CompactTextarea
          fieldPath="historyPresentIllness"
          value={formData.historyPresentIllness}
          onChange={(v) =>
            onChange({ ...formData, historyPresentIllness: v })
          }
          placeholder="No History Available"
          disabled={readOnly}
          rows={2}
        />
      </FormSection>

      {/* 4. History of Past Illness & 5. Family History */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <FormSection
          title="History of Past Illness"
          action={
            <AddRowButton
              label="Add Row"
              onClick={addPastIllnessRow}
              disabled={readOnly}
            />
          }
        >
          <div className="space-y-2.5">
            {formData.pastIllnesses.map((row, idx) => (
              <div
                key={row.id}
                className="grid grid-cols-1 sm:grid-cols-[1.4fr_1.3fr_auto] gap-2 items-end"
              >
                <div>
                  <FieldLabel>Disease</FieldLabel>
                  <CompactSelect
                    fieldPath={`pastIllnesses.${idx}.disease`}
                    value={row.disease}
                    onChange={(v) =>
                      updatePastIllnessRow(idx, { disease: v })
                    }
                    options={PAST_ILLNESS_DISEASES}
                    placeholder="Select"
                    disabled={readOnly}
                  />
                </div>

                <div>
                  <FieldLabel>Duration</FieldLabel>
                  <div className="flex items-center gap-1.5">
                    <div className="w-20 shrink-0">
                      <CompactInput
                        type="number"
                        fieldPath={`pastIllnesses.${idx}.durationValue`}
                        value={row.durationValue}
                        onChange={(v) =>
                          updatePastIllnessRow(idx, { durationValue: v })
                        }
                        placeholder="0"
                        disabled={readOnly}
                      />
                    </div>
                    <CompactSelect
                      fieldPath={`pastIllnesses.${idx}.durationUnit`}
                      value={row.durationUnit || "Days"}
                      onChange={(v) =>
                        updatePastIllnessRow(idx, {
                          durationUnit: v || "Days",
                        })
                      }
                      options={DURATION_UNITS}
                      placeholder="Unit"
                      disabled={readOnly}
                    />
                  </div>
                </div>

                <div className="flex items-end pb-0.5">
                  <RemoveRowButton
                    onClick={() => removePastIllnessRow(idx)}
                    disabled={readOnly}
                  />
                </div>
              </div>
            ))}
          </div>

          <CompactTextarea
            fieldPath="historyPastIllnessNotes"
            value={formData.historyPastIllnessNotes}
            onChange={(v) =>
              onChange({ ...formData, historyPastIllnessNotes: v })
            }
            placeholder="Not Contributory"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>

        <FormSection
          title="Family History"
          action={
            <AddRowButton
              label="Add Row"
              onClick={addFamilyHistoryRow}
              disabled={readOnly}
            />
          }
        >
          <div className="space-y-2.5">
            {formData.familyHistoryRows.map((row, idx) => (
              <div
                key={row.id}
                className="grid grid-cols-1 sm:grid-cols-[1fr_1.3fr_auto] gap-2 items-end"
              >
                <div>
                  <FieldLabel>Relation</FieldLabel>
                  <CompactSelect
                    fieldPath={`familyHistoryRows.${idx}.relation`}
                    value={row.relation}
                    onChange={(v) =>
                      updateFamilyHistoryRow(idx, { relation: v })
                    }
                    options={FAMILY_RELATIONS}
                    placeholder="Select"
                    disabled={readOnly}
                  />
                </div>

                <div>
                  <FieldLabel>Disease</FieldLabel>
                  <CompactSelect
                    fieldPath={`familyHistoryRows.${idx}.disease`}
                    value={row.disease}
                    onChange={(v) =>
                      updateFamilyHistoryRow(idx, { disease: v })
                    }
                    options={FAMILY_DISEASES}
                    placeholder="Select"
                    disabled={readOnly}
                  />
                </div>

                <div className="flex items-end pb-0.5">
                  <RemoveRowButton
                    onClick={() => removeFamilyHistoryRow(idx)}
                    disabled={readOnly}
                  />
                </div>
              </div>
            ))}
          </div>

          <CompactTextarea
            fieldPath="familyHistoryNotes"
            value={formData.familyHistoryNotes}
            onChange={(v) =>
              onChange({ ...formData, familyHistoryNotes: v })
            }
            placeholder="Not Contributory"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>
      </div>

      {/* 6. Surgeries / Lasers */}
      <FormSection
        title="Surgeries / Lasers"
        action={
          <AddRowButton
            label="Add Row"
            onClick={addSurgeryRow}
            disabled={readOnly}
          />
        }
      >
        <div className="space-y-2.5">
          {formData.surgeries.map((row, idx) => (
            <div
              key={row.id}
              className="grid grid-cols-1 md:grid-cols-[2fr_0.8fr_1.2fr_1.5fr_auto] gap-2.5 items-end"
            >
              <div>
                <FieldLabel>Procedure</FieldLabel>
                <CompactInput
                  fieldPath={`surgeries.${idx}.procedure`}
                  value={row.procedure}
                  onChange={(v) => updateSurgeryRow(idx, { procedure: v })}
                  placeholder="e.g., Cataract Surgery, LASIK"
                  disabled={readOnly}
                />
              </div>

              <div>
                <FieldLabel>Eye</FieldLabel>
                <CompactSelect
                  fieldPath={`surgeries.${idx}.eye`}
                  value={row.eye}
                  onChange={(v) => updateSurgeryRow(idx, { eye: v })}
                  options={EYE_OPTIONS_SHORT}
                  placeholder="Select"
                  disabled={readOnly}
                />
              </div>

              <div>
                <FieldLabel>Date</FieldLabel>
                <CompactInput
                  type="date"
                  fieldPath={`surgeries.${idx}.date`}
                  value={row.date}
                  onChange={(v) => updateSurgeryRow(idx, { date: v })}
                  disabled={readOnly}
                />
              </div>

              <div>
                <FieldLabel>Remarks</FieldLabel>
                <CompactInput
                  fieldPath={`surgeries.${idx}.remarks`}
                  value={row.remarks}
                  onChange={(v) => updateSurgeryRow(idx, { remarks: v })}
                  placeholder="Remarks"
                  disabled={readOnly}
                />
              </div>

              <div className="flex items-end pb-0.5">
                <RemoveRowButton
                  onClick={() => removeSurgeryRow(idx)}
                  disabled={readOnly}
                />
              </div>
            </div>
          ))}
        </div>

        <CompactTextarea
          fieldPath="surgeriesNotes"
          value={formData.surgeriesNotes}
          onChange={(v) => onChange({ ...formData, surgeriesNotes: v })}
          placeholder="No Prior Procedures"
          disabled={readOnly}
          rows={2}
        />
      </FormSection>

      {/* 7. Allergies, 8. Current Treatment, 9. Personal History */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <FormSection title="Allergies">
          <CompactTextarea
            fieldPath="allergies"
            value={formData.allergies}
            onChange={(v) => onChange({ ...formData, allergies: v })}
            placeholder="No Known Allergies"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>

        <FormSection title="Current Treatment">
          <CompactTextarea
            fieldPath="currentTreatment"
            value={formData.currentTreatment}
            onChange={(v) => onChange({ ...formData, currentTreatment: v })}
            placeholder="Nil"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>

        <FormSection title="Personal History">
          <CompactTextarea
            fieldPath="personalHistory"
            value={formData.personalHistory}
            onChange={(v) => onChange({ ...formData, personalHistory: v })}
            placeholder="Not Contributory"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>
      </div>

      {/* 10. Nutritional Assessment & 11. Differently Abled */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <FormSection title="Nutritional Assessment">
          <RadioChoiceGroup
            fieldPath="nutritionalAssessment"
            value={formData.nutritionalAssessment}
            onChange={(v) =>
              onChange({ ...formData, nutritionalAssessment: v })
            }
            options={NUTRITIONAL_OPTIONS}
            disabled={readOnly}
            allowClear
          />
        </FormSection>

        <FormSection title="Differently Abled">
          <RadioChoiceGroup
            fieldPath="differentlyAbled"
            value={formData.differentlyAbled}
            onChange={(v) => onChange({ ...formData, differentlyAbled: v })}
            options={DIFFERENTLY_ABLED_OPTIONS}
            disabled={readOnly}
          />
        </FormSection>
      </div>

      {/* 12. General Examination, 13. Systemic Examination, 14. Psychosocial Assessment */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <FormSection title="General Examination">
          <CompactTextarea
            fieldPath="generalExamination"
            value={formData.generalExamination}
            onChange={(v) =>
              onChange({ ...formData, generalExamination: v })
            }
            placeholder="Within normal limits"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>

        <FormSection title="Systemic Examination">
          <CompactTextarea
            fieldPath="systemicExamination"
            value={formData.systemicExamination}
            onChange={(v) =>
              onChange({ ...formData, systemicExamination: v })
            }
            placeholder="No abnormality detected"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>

        <FormSection title="Psychosocial Assessment">
          <CompactTextarea
            fieldPath="psychosocialAssessment"
            value={formData.psychosocialAssessment}
            onChange={(v) =>
              onChange({ ...formData, psychosocialAssessment: v })
            }
            placeholder="Within normal limits"
            disabled={readOnly}
            rows={2}
          />
        </FormSection>
      </div>

      {/* Reset Confirmation Dialog */}
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900">
              Reset Case Sheet?
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 leading-relaxed">
            This will clear all entered fields in the Case Sheet form (chief complaints, vitals, history, surgeries, and assessments).
          </p>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setResetOpen(false)}
              className="text-xs cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmReset}
              className="text-xs cursor-pointer"
            >
              Reset Values
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
