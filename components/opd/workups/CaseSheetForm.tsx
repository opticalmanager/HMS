"use client";

import * as React from "react";
import {
  Accessibility,
  Activity,
  AlertTriangle,
  Apple,
  Eye,
  HeartPulse,
  Loader2,
  PenTool,
  Pill,
  Plus,
  PlusCircle,
  PlusSquare,
  RotateCcw,
  Save,
  Scale,
  Stethoscope,
  User,
  UserCheck,
  Users,
} from "lucide-react";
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
  CompactInput,
  CompactSelect,
  CompactTextarea,
  FieldLabel,
  RemoveRowButton,
} from "./ClinicalFormPrimitives";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";
import { cn } from "@/lib/utils";

interface CaseSheetFormProps {
  data: CaseSheetData;
  onChange: (next: CaseSheetData) => void;
  readOnly?: boolean;
  onSave?: () => void;
  isSaving?: boolean;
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

function HistoryCard({
  title,
  icon,
  action,
  children,
  className,
}: {
  title: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-slate-200/95 bg-white shadow-2xs p-3 space-y-2.5",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-blue-600 shrink-0">{icon}</span>
          <h3 className="text-xs sm:text-[13px] font-bold text-slate-900 tracking-tight truncate">
            {title}
          </h3>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

function SmallAddButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 hover:border-blue-300 disabled:opacity-50 cursor-pointer transition-colors shadow-2xs"
    >
      <Plus className="h-3 w-3" />
      Add
    </button>
  );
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
        "flex flex-wrap gap-3 py-0.5 rounded-lg transition-colors",
        isHighlighted && "ring-2 ring-indigo-400/40 bg-indigo-50/40 p-1"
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
              "inline-flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
              active ? "text-slate-900 font-semibold" : "text-slate-700 hover:text-slate-950"
            )}
          >
            <span
              className={cn(
                "h-4 w-4 rounded-full border flex items-center justify-center shrink-0 transition-colors",
                active ? "border-blue-600 bg-white" : "border-slate-300 bg-white"
              )}
            >
              {active && <span className="h-2 w-2 rounded-full bg-blue-600" />}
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
  onSave,
  isSaving,
}: CaseSheetFormProps) {
  const [resetOpen, setResetOpen] = React.useState(false);
  const [showPastRows, setShowPastRows] = React.useState(false);
  const [showFamilyRows, setShowFamilyRows] = React.useState(false);
  const [showSurgeryRows, setShowSurgeryRows] = React.useState(false);
  const [showBpFields, setShowBpFields] = React.useState(false);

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

  const hasFilledPastRows =
    showPastRows ||
    formData.pastIllnesses.length > 1 ||
    formData.pastIllnesses.some((r) => Boolean(r.disease?.trim() || r.durationValue?.trim()));

  const hasFilledFamilyRows =
    showFamilyRows ||
    formData.familyHistoryRows.length > 1 ||
    formData.familyHistoryRows.some((r) => Boolean(r.relation?.trim() || r.disease?.trim()));

  const hasFilledSurgeryRows =
    showSurgeryRows ||
    formData.surgeries.length > 1 ||
    formData.surgeries.some((r) =>
      Boolean(r.procedure?.trim() || r.eye?.trim() || r.date?.trim() || r.remarks?.trim())
    );

  const hasBpData =
    showBpFields || Boolean(formData.bpSystolic?.trim() || formData.bpDiastolic?.trim());

  // ── 1. Chief Complaints helper (single chief complaint row) ────────────────
  const primaryComplaint = React.useMemo(() => {
    const first = formData.chiefComplaints[0] || {
      id: "cc-1",
      complaint: "",
      eye: "",
      durationValue: "",
      durationUnit: "Days",
    };
    if (formData.chiefComplaints.length <= 1) return first;
    const mergedComplaints = formData.chiefComplaints
      .map((r) => r.complaint?.trim())
      .filter(Boolean)
      .join(", ");
    return {
      ...first,
      complaint: mergedComplaints || first.complaint,
    };
  }, [formData.chiefComplaints]);

  const updatePrimaryComplaint = (
    patch: Partial<CaseSheetData["chiefComplaints"][number]>
  ) => {
    onChange({
      ...formData,
      chiefComplaints: [{ ...primaryComplaint, ...patch }],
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
    if (!hasFilledPastRows) {
      setShowPastRows(true);
      return;
    }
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
      setShowPastRows(false);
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
    if (!hasFilledFamilyRows) {
      setShowFamilyRows(true);
      return;
    }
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
      setShowFamilyRows(false);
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
    if (!hasFilledSurgeryRows) {
      setShowSurgeryRows(true);
      return;
    }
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
      setShowSurgeryRows(false);
      return;
    }
    onChange({
      ...formData,
      surgeries: formData.surgeries.filter((_, i) => i !== idx),
    });
  };

  const handleConfirmReset = () => {
    onChange(createEmptyWorkupData("CASE_SHEET") as CaseSheetData);
    setShowPastRows(false);
    setShowFamilyRows(false);
    setShowSurgeryRows(false);
    setShowBpFields(false);
    setResetOpen(false);
    toast.success("History Sheet values cleared");
  };

  return (
    <div className="space-y-3">
      {/* Top Header Strip (matches screenshot) */}
      <div className="rounded-xl border border-slate-200/95 bg-white shadow-2xs px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Eye className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 tracking-tight truncate">
              History Sheet – Case History
            </h2>
            <p className="text-[11px] text-slate-500 leading-snug truncate">
              Patient Medical &amp; Ocular History
            </p>
          </div>
        </div>
        {!readOnly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setResetOpen(true)}
            className="h-8 text-xs gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer rounded-lg shadow-2xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        )}
      </div>

      {/* 1. Chief Complaints (single row) */}
      <HistoryCard
        title="Chief Complaints"
        icon={<User className="h-4 w-4" />}
      >
        <div className="grid grid-cols-1 md:grid-cols-[2.4fr_1.1fr_0.75fr_0.9fr] gap-2.5 items-end">
          <div>
            <FieldLabel className="text-[11px] font-medium text-slate-500">
              Complaints
            </FieldLabel>
            <CompactSelect
              fieldPath="chiefComplaints.0.complaint"
              value={primaryComplaint.complaint}
              onChange={(v) => updatePrimaryComplaint({ complaint: v })}
              options={COMPLAINT_SUGGESTIONS}
              placeholder="Complaints"
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel className="text-[11px] font-medium text-slate-700">
              Eye
            </FieldLabel>
            <CompactSelect
              fieldPath="chiefComplaints.0.eye"
              value={primaryComplaint.eye}
              onChange={(v) => updatePrimaryComplaint({ eye: v })}
              options={EYE_OPTIONS_VERBOSE}
              placeholder="RE / LE / BE"
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel className="text-[11px] font-medium text-slate-700">
              Duration
            </FieldLabel>
            <CompactInput
              type="number"
              fieldPath="chiefComplaints.0.durationValue"
              value={primaryComplaint.durationValue}
              onChange={(v) =>
                updatePrimaryComplaint({ durationValue: v })
              }
              placeholder="0"
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel className="text-[11px] font-medium text-slate-700">
              Days
            </FieldLabel>
            <CompactSelect
              fieldPath="chiefComplaints.0.durationUnit"
              value={primaryComplaint.durationUnit || "Days"}
              onChange={(v) =>
                updatePrimaryComplaint({ durationUnit: v || "Days" })
              }
              options={DURATION_UNITS}
              placeholder="Days"
              disabled={readOnly}
            />
          </div>
        </div>

        <CompactTextarea
          fieldPath="chiefComplaintsNotes"
          value={formData.chiefComplaintsNotes}
          onChange={(v) =>
            onChange({ ...formData, chiefComplaintsNotes: v })
          }
          placeholder="Additional details..."
          disabled={readOnly}
          rows={2}
          className="border-slate-200"
        />
      </HistoryCard>

      {/* 2. Weight & Height + 3. History of Present Illness */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch">
        <HistoryCard
          title="Weight & Height"
          icon={<Scale className="h-4 w-4" />}
          action={
            !readOnly ? (
              <button
                type="button"
                onClick={() => setShowBpFields((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer transition-colors",
                  hasBpData
                    ? "border-blue-300 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <HeartPulse className="h-3 w-3" />
                BP
              </button>
            ) : null
          }
        >
          <div className="grid grid-cols-3 gap-2.5 items-end">
            <div>
              <FieldLabel className="text-[11px] font-medium text-slate-700">
                Height (Cms)
              </FieldLabel>
              <CompactInput
                type="number"
                fieldPath="heightCms"
                value={formData.heightCms}
                onChange={(v) => {
                  const nextBmi = computeBmi(v, formData.weightKgs);
                  onChange({ ...formData, heightCms: v, bmi: nextBmi });
                }}
                placeholder="e.g., 165"
                disabled={readOnly}
              />
            </div>

            <div>
              <FieldLabel className="text-[11px] font-medium text-slate-700">
                Weight (Kgs)
              </FieldLabel>
              <CompactInput
                type="number"
                fieldPath="weightKgs"
                value={formData.weightKgs}
                onChange={(v) => {
                  const nextBmi = computeBmi(formData.heightCms, v);
                  onChange({ ...formData, weightKgs: v, bmi: nextBmi });
                }}
                placeholder="e.g., 60"
                disabled={readOnly}
              />
            </div>

            <div>
              <FieldLabel className="text-[11px] font-medium text-slate-700">
                BMI
              </FieldLabel>
              <div
                data-eva-field="bmi"
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/90 flex items-center text-xs font-medium text-slate-600 tabular-nums"
              >
                {derivedBmi || "Auto"}
              </div>
            </div>
          </div>

          {hasBpData && (
            <div className="pt-1 flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600 shrink-0">
                BP (mmHg):
              </span>
              <div className="w-20">
                <CompactInput
                  type="number"
                  fieldPath="bpSystolic"
                  value={formData.bpSystolic}
                  onChange={(v) => onChange({ ...formData, bpSystolic: v })}
                  placeholder="Sys"
                  disabled={readOnly}
                />
              </div>
              <span className="text-xs font-semibold text-slate-400">/</span>
              <div className="w-20">
                <CompactInput
                  type="number"
                  fieldPath="bpDiastolic"
                  value={formData.bpDiastolic}
                  onChange={(v) => onChange({ ...formData, bpDiastolic: v })}
                  placeholder="Dia"
                  disabled={readOnly}
                />
              </div>
            </div>
          )}
        </HistoryCard>

        <HistoryCard
          title="History of Present Illness"
          icon={<PlusSquare className="h-4 w-4" />}
          className="flex flex-col"
        >
          <CompactTextarea
            fieldPath="historyPresentIllness"
            value={formData.historyPresentIllness}
            onChange={(v) =>
              onChange({ ...formData, historyPresentIllness: v })
            }
            placeholder="Enter details..."
            disabled={readOnly}
            rows={2}
            className="flex-1 min-h-[60px] border-slate-200"
          />
        </HistoryCard>
      </div>

      {/* 4. Past Illness + 5. Family History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        <HistoryCard
          title="Past Illness"
          icon={<PlusCircle className="h-4 w-4" />}
          action={
            !readOnly ? (
              <SmallAddButton onClick={addPastIllnessRow} disabled={readOnly} />
            ) : null
          }
        >
          {hasFilledPastRows && (
            <div className="space-y-2">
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
          )}

          <CompactTextarea
            fieldPath="historyPastIllnessNotes"
            value={formData.historyPastIllnessNotes}
            onChange={(v) =>
              onChange({ ...formData, historyPastIllnessNotes: v })
            }
            placeholder="Not Contributory"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>

        <HistoryCard
          title="Family History"
          icon={<Users className="h-4 w-4" />}
          action={
            !readOnly ? (
              <SmallAddButton onClick={addFamilyHistoryRow} disabled={readOnly} />
            ) : null
          }
        >
          {hasFilledFamilyRows && (
            <div className="space-y-2">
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
          )}

          <CompactTextarea
            fieldPath="familyHistoryNotes"
            value={formData.familyHistoryNotes}
            onChange={(v) =>
              onChange({ ...formData, familyHistoryNotes: v })
            }
            placeholder="Not Contributory"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>
      </div>

      {/* 6. Surgeries / Lasers */}
      <HistoryCard
        title="Surgeries / Lasers"
        icon={<PenTool className="h-4 w-4" />}
        action={
          !readOnly ? (
            <SmallAddButton onClick={addSurgeryRow} disabled={readOnly} />
          ) : null
        }
      >
        {hasFilledSurgeryRows && (
          <div className="space-y-2">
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
        )}

        <CompactTextarea
          fieldPath="surgeriesNotes"
          value={formData.surgeriesNotes}
          onChange={(v) => onChange({ ...formData, surgeriesNotes: v })}
          placeholder="Enter details..."
          disabled={readOnly}
          rows={2}
          className="border-slate-200"
        />
      </HistoryCard>

      {/* 7. Allergies, 8. Current Treatment, 9. Personal History */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <HistoryCard title="Allergies" icon={<AlertTriangle className="h-4 w-4" />}>
          <CompactTextarea
            fieldPath="allergies"
            value={formData.allergies}
            onChange={(v) => onChange({ ...formData, allergies: v })}
            placeholder="No Known Allergies"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>

        <HistoryCard title="Current Treatment" icon={<Pill className="h-4 w-4" />}>
          <CompactTextarea
            fieldPath="currentTreatment"
            value={formData.currentTreatment}
            onChange={(v) => onChange({ ...formData, currentTreatment: v })}
            placeholder="Nil"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>

        <HistoryCard title="Personal History" icon={<UserCheck className="h-4 w-4" />}>
          <CompactTextarea
            fieldPath="personalHistory"
            value={formData.personalHistory}
            onChange={(v) => onChange({ ...formData, personalHistory: v })}
            placeholder="Not Contributory"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>
      </div>

      {/* 10. Nutritional Assessment & 11. Differently Abled */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <HistoryCard title="Nutritional Assessment" icon={<Apple className="h-4 w-4" />}>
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
        </HistoryCard>

        <HistoryCard title="Differently Abled" icon={<Accessibility className="h-4 w-4" />}>
          <RadioChoiceGroup
            fieldPath="differentlyAbled"
            value={formData.differentlyAbled}
            onChange={(v) => onChange({ ...formData, differentlyAbled: v })}
            options={DIFFERENTLY_ABLED_OPTIONS}
            disabled={readOnly}
          />
        </HistoryCard>
      </div>

      {/* 12. General Examination, 13. Systemic Examination, 14. Psychosocial Assessment */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <HistoryCard title="General Examination" icon={<Stethoscope className="h-4 w-4" />}>
          <CompactTextarea
            fieldPath="generalExamination"
            value={formData.generalExamination}
            onChange={(v) =>
              onChange({ ...formData, generalExamination: v })
            }
            placeholder="Within normal limits"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>

        <HistoryCard title="Systemic Examination" icon={<HeartPulse className="h-4 w-4" />}>
          <CompactTextarea
            fieldPath="systemicExamination"
            value={formData.systemicExamination}
            onChange={(v) =>
              onChange({ ...formData, systemicExamination: v })
            }
            placeholder="No abnormality detected"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>

        <HistoryCard title="Psychosocial Assessment" icon={<Activity className="h-4 w-4" />}>
          <CompactTextarea
            fieldPath="psychosocialAssessment"
            value={formData.psychosocialAssessment}
            onChange={(v) =>
              onChange({ ...formData, psychosocialAssessment: v })
            }
            placeholder="Within normal limits"
            disabled={readOnly}
            rows={2}
            className="border-slate-200"
          />
        </HistoryCard>
      </div>

      {/* Bottom Right Save Record Button (matches screenshot) */}
      {!readOnly && onSave && (
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="h-10 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs gap-2 cursor-pointer shadow-xs"
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Record
          </Button>
        </div>
      )}

      {/* Reset Confirmation Dialog */}
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900">
              Reset History Sheet?
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 leading-relaxed">
            This will clear all entered fields in the History Sheet form (chief complaints, vitals, history, surgeries, and assessments).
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
