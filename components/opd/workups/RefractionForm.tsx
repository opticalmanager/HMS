"use client";

import * as React from "react";
import {
  Copy,
  Eye,
  Grid2x2,
  Loader2,
  Save,
  SlidersHorizontal,
  Stethoscope,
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
  type RefractionData,
} from "@/lib/validations/opd-workup";
import {
  AddRowButton,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  EyeColumnHeader,
  FieldLabel,
  RemoveRowButton,
} from "./ClinicalFormPrimitives";
import { useOpdHighlightPrefix } from "./OpdAiHighlightContext";
import { cn } from "@/lib/utils";
import {
  BASE_ORIENTATIONS,
  COLOR_VISION_OPTIONS,
  DIAGNOSIS_OPTIONS,
  FRAME_MATERIAL_OPTIONS,
  LENS_COATING_OPTIONS,
  LENS_MATERIAL_OPTIONS,
  LENS_TINT_OPTIONS,
  LENS_TYPE_OPTIONS,
  MODE_OF_WEAR_OPTIONS,
  NEAR_OPTIONS,
  NEAR_VISION_SUGGESTIONS,
  PGP_LENS_TYPES,
  PIN_HOLE_OPTIONS,
  RETINO_METHODS,
  SNELLEN_BCVA,
  SNELLEN_FULL,
  SPECIALITY_LENS_OPTIONS,
  SPECIAL_INSTRUCTION_OPTIONS,
  TAC_OPTIONS,
} from "@/lib/opd/workup-options";

function createNextRowId(prefix: string, existingIds: string[]): string {
  const used = new Set(existingIds);
  let idx = existingIds.length + 1;
  while (used.has(`${prefix}-${idx}`)) {
    idx += 1;
  }
  return `${prefix}-${idx}`;
}

interface RefractionFormProps {
  data: RefractionData;
  onChange: (next: RefractionData) => void;
  readOnly?: boolean;
  onSave?: () => void;
  isSaving?: boolean;
}

const STEREOPSIS_SUGGESTIONS = [
  "20 sec",
  "40 sec",
  "50 sec",
  "60 sec",
  "100 sec",
  "200 sec",
  "400 sec",
  "800 sec",
  "Nil",
  "Not Done",
] as const;
const SPH_POWER_SUGGESTIONS = [
  "Plano",
  "0.00",
  "-0.25",
  "-0.50",
  "-0.75",
  "-1.00",
  "-1.25",
  "-1.50",
  "-1.75",
  "-2.00",
  "-2.50",
  "-3.00",
  "-3.50",
  "-4.00",
  "-5.00",
  "-6.00",
  "+0.25",
  "+0.50",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.50",
  "+3.00",
] as const;
const CYL_POWER_SUGGESTIONS = [
  "0.00",
  "-0.25",
  "-0.50",
  "-0.75",
  "-1.00",
  "-1.25",
  "-1.50",
  "-1.75",
  "-2.00",
  "-2.50",
  "-3.00",
  "-3.50",
  "-4.00",
  "+0.25",
  "+0.50",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.50",
  "+3.00",
  "+3.50",
  "+4.00",
] as const;
const AXIS_SUGGESTIONS = [
  "180",
  "90",
  "10",
  "20",
  "30",
  "45",
  "60",
  "75",
  "80",
  "100",
  "110",
  "120",
  "135",
  "150",
  "160",
  "170",
] as const;
const ADD_POWER_SUGGESTIONS = [
  "0.00",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.25",
  "+2.50",
  "+2.75",
  "+3.00",
] as const;
const PRISM_SUGGESTIONS = [
  "0",
  "0.5 PD",
  "1 PD",
  "1.5 PD",
  "2 PD",
  "3 PD",
  "4 PD",
  "5 PD",
  "6 PD",
  "8 PD",
  "10 PD",
] as const;
const REFRACTION_REMARKS_SUGGESTIONS = [
  "Accepted comfortably",
  "Full correction given",
  "Undercorrected for adaptation",
  "Constant wear advised",
  "Distance wear only",
  "Near / reading wear only",
  "Review after cycloplegic refraction",
  "Trial frame accepted",
] as const;
const ISHIHARA_SUGGESTIONS = [
  "21/21",
  "17/17",
  "14/14",
  "12/14",
  "8/14",
  "0/21",
  "Normal",
  "Red-Green Deficient",
  "Not Done",
] as const;
const RETINO_NOTES_SUGGESTIONS = [
  "Dry Retinoscopy",
  "Cycloplegic Retinoscopy",
  "Good glow",
  "Dull reflex",
  "Scissor reflex",
  "Patient cooperative",
] as const;
function SectionCard({
  title,
  action,
  children,
  className,
}: {
  title: string;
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-4 w-1 rounded-full bg-blue-600 shrink-0" />
          <h3 className="text-xs sm:text-[13px] font-bold text-slate-900 tracking-tight truncate">
            {title}
          </h3>
        </div>
        {action ? <div className="flex items-center gap-1.5 shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

const INTERMEDIATE_FIELDS = [
  { key: "ivReAdd", label: "RE Add" },
  { key: "ivLeAdd", label: "LE Add" },
  { key: "ivWorkingDistanceCm", label: "Working Distance (cm)" },
  { key: "ivNotes", label: "Notes" },
] as const;

const FILLED_BUTTON_CLASS = "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40";

const OPTICAL_SPEC_FIELDS = [
  "lensMaterial",
  "lensType",
  "lensTint",
  "lensSurfaceCoating",
  "modeOfWear",
  "frameMaterial",
  "specialityLens",
  "specialInstruction",
  "refractionDiagnosis",
] as const;
function PillSelect({
  value,
  onChange,
  options,
  placeholder = "",
  disabled,
  fieldPath,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly string[];
  placeholder?: string;
  disabled?: boolean;
  fieldPath?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <CompactSelect
      fieldPath={fieldPath}
      value={value}
      disabled={disabled}
      ariaLabel={ariaLabel}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      compact
      className={cn("h-7 rounded-md border-slate-200", className)}
    />
  );
}

export function RefractionForm({
  data,
  onChange,
  readOnly,
  onSave,
  isSaving,
}: RefractionFormProps) {
  const defaults = React.useMemo(
    () => createEmptyWorkupData("REFRACTION") as RefractionData,
    []
  );

  const formData: RefractionData = {
    ...defaults,
    ...data,
    vaRe: { ...defaults.vaRe, ...(data?.vaRe ?? {}) },
    vaLe: { ...defaults.vaLe, ...(data?.vaLe ?? {}) },
    pgpEntries:
      data?.pgpEntries && data.pgpEntries.length > 0
        ? data.pgpEntries
        : defaults.pgpEntries,
    retinoscopyBlocks:
      data?.retinoscopyBlocks && data.retinoscopyBlocks.length > 0
        ? data.retinoscopyBlocks
        : defaults.retinoscopyBlocks,
    fsrRe: { ...defaults.fsrRe, ...(data?.fsrRe ?? {}) },
    fsrLe: { ...defaults.fsrLe, ...(data?.fsrLe ?? {}) },
    gpRe: { ...defaults.gpRe, ...(data?.gpRe ?? {}) },
    gpLe: { ...defaults.gpLe, ...(data?.gpLe ?? {}) },
  };

  const [ishiharaOpen, setIshiharaOpen] = React.useState(false);
  const [retinoCrossOpen, setRetinoCrossOpen] = React.useState(false);
  const [opticalSpecsOpen, setOpticalSpecsOpen] = React.useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = React.useState(false);
  const showIntermediate =
    formData.intermediateVisionOpen ||
    INTERMEDIATE_FIELDS.some((f) => formData[f.key].trim() !== "");

  // These fields sit behind a button, so the button is marked when Eva fills one of them.
  const ishiharaFilled = useOpdHighlightPrefix(["ishiharaRe", "ishiharaLe"]);
  const retinoCrossFilled = useOpdHighlightPrefix(["retinoscopyBlocks"]);
  const opticalSpecsFilled = useOpdHighlightPrefix(OPTICAL_SPEC_FIELDS);

  const updateVaEye = (
    eye: "vaRe" | "vaLe",
    patch: Partial<RefractionData["vaRe"]>
  ) => {
    onChange({
      ...formData,
      [eye]: { ...formData[eye], ...patch },
    });
  };

  const addPgpEntry = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      pgpEntries: [
        ...formData.pgpEntries,
        {
          id: createNextRowId(
            "pgp",
            formData.pgpEntries.map((entry) => entry.id)
          ),
          reSph: "",
          reCyl: "",
          reAxis: "",
          reAdd: "",
          leSph: "",
          leCyl: "",
          leAxis: "",
          leAdd: "",
          lensType: "",
          remarks: "",
        },
      ],
    });
  };

  const removePgpEntry = (idx: number) => {
    if (readOnly || formData.pgpEntries.length <= 1) return;
    onChange({
      ...formData,
      pgpEntries: formData.pgpEntries.filter((_, i) => i !== idx),
    });
  };

  const updatePgpEntry = (
    idx: number,
    patch: Partial<RefractionData["pgpEntries"][number]>
  ) => {
    const next = formData.pgpEntries.map((entry, i) =>
      i === idx ? { ...entry, ...patch } : entry
    );
    onChange({ ...formData, pgpEntries: next });
  };

  const addRetinoBlock = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      retinoscopyBlocks: [
        ...formData.retinoscopyBlocks,
        {
          id: createNextRowId(
            "retino",
            formData.retinoscopyBlocks.map((block) => block.id)
          ),
          re: {
            vPower: "",
            hPower: "",
            vAxis: "",
            hAxis: "",
            method: "",
            sph: "",
            cyl: "",
            axis: "",
            notes: "",
          },
          le: {
            vPower: "",
            hPower: "",
            vAxis: "",
            hAxis: "",
            method: "",
            sph: "",
            cyl: "",
            axis: "",
            notes: "",
          },
        },
      ],
    });
  };

  const removeRetinoBlock = (idx: number) => {
    if (readOnly || formData.retinoscopyBlocks.length <= 1) return;
    onChange({
      ...formData,
      retinoscopyBlocks: formData.retinoscopyBlocks.filter((_, i) => i !== idx),
    });
  };

  const updateRetinoEye = (
    blockIdx: number,
    eye: "re" | "le",
    patch: Partial<RefractionData["retinoscopyBlocks"][number]["re"]>
  ) => {
    const next = formData.retinoscopyBlocks.map((block, i) =>
      i === blockIdx ? { ...block, [eye]: { ...block[eye], ...patch } } : block
    );
    onChange({ ...formData, retinoscopyBlocks: next });
  };

  const handleCopyFsrToGp = () => {
    if (readOnly) return;
    onChange({
      ...formData,
      gpRe: {
        ...formData.fsrRe,
        addVal: formData.fsrRe.addVal.trim() ? formData.fsrRe.addVal : "0.00",
      },
      gpLe: {
        ...formData.fsrLe,
        addVal: formData.fsrLe.addVal.trim() ? formData.fsrLe.addVal : "0.00",
      },
    });
    toast.success("Copied Final Subjective Refraction to Glasses Prescribed.");
  };

  const handleConfirmReset = () => {
    onChange(createEmptyWorkupData("REFRACTION") as RefractionData);
    setResetConfirmOpen(false);
    toast.success("All Refraction form values have been reset.");
  };

  const primaryRetino = formData.retinoscopyBlocks[0];

  const renderRefractionMatrix = (
    prefix: "fsr" | "gp",
    reVal: RefractionData["fsrRe"],
    leVal: RefractionData["fsrLe"],
    onUpdateEye: (
      eye: "re" | "le",
      patch: Partial<RefractionData["fsrRe"]>
    ) => void
  ) => {
    const rows = [
      {
        key: "re" as const,
        eyePath: prefix === "fsr" ? "fsrRe" : "gpRe",
        label: "OD (Right)",
        val: reVal,
        isOd: true,
      },
      {
        key: "le" as const,
        eyePath: prefix === "fsr" ? "fsrLe" : "gpLe",
        label: "OS (Left)",
        val: leVal,
        isOd: false,
      },
    ];

    return (
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[600px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/90 text-[10.5px] font-bold uppercase tracking-wide text-slate-600">
              <th className="w-24 px-2.5 py-1.5 text-left border-r border-slate-200">
                Eye
              </th>
              <th className="px-1.5 py-1.5 text-center">SPH</th>
              <th className="px-1.5 py-1.5 text-center">CYL</th>
              <th className="px-1.5 py-1.5 text-center">AXIS</th>
              <th className="px-1.5 py-1.5 text-center">PRISM</th>
              <th className="px-1.5 py-1.5 text-center min-w-[82px]">BASE</th>
              <th className="px-1.5 py-1.5 text-center min-w-[70px]">BCVA</th>
              <th className="px-1.5 py-1.5 text-center">ADD</th>
              <th className="px-1.5 py-1.5 text-center min-w-[96px]">REMARKS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80">
            {rows.map((r) => (
              <tr key={`${prefix}-${r.key}`} className="bg-white">
                <td
                  className={cn(
                    "px-2.5 py-1.5 font-bold border-r border-slate-200 whitespace-nowrap text-[11.5px]",
                    r.isOd ? "text-blue-700" : "text-violet-700"
                  )}
                >
                  {r.label}
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.sph`}
                    value={r.val.sph}
                    disabled={readOnly}
                    ariaLabel={`${r.label} SPH`}
                    onChange={(v) => onUpdateEye(r.key, { sph: v })}
                    options={SPH_POWER_SUGGESTIONS}
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.cyl`}
                    value={r.val.cyl}
                    disabled={readOnly}
                    ariaLabel={`${r.label} CYL`}
                    onChange={(v) => onUpdateEye(r.key, { cyl: v })}
                    options={CYL_POWER_SUGGESTIONS}
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.axis`}
                    value={r.val.axis}
                    disabled={readOnly}
                    ariaLabel={`${r.label} AXIS`}
                    onChange={(v) => onUpdateEye(r.key, { axis: v })}
                    options={AXIS_SUGGESTIONS}
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.prism`}
                    value={r.val.prism}
                    disabled={readOnly}
                    ariaLabel={`${r.label} PRISM`}
                    onChange={(v) => onUpdateEye(r.key, { prism: v })}
                    options={PRISM_SUGGESTIONS}
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.base`}
                    value={r.val.base}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { base: v })}
                    options={BASE_ORIENTATIONS}
                    placeholder=""
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.bcva`}
                    value={r.val.bcva}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { bcva: v })}
                    options={SNELLEN_BCVA}
                    placeholder=""
                    className="font-semibold"
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.addVal`}
                    value={r.val.addVal}
                    disabled={readOnly}
                    ariaLabel={`${r.label} Add`}
                    onChange={(v) => onUpdateEye(r.key, { addVal: v })}
                    options={ADD_POWER_SUGGESTIONS}
                  />
                </td>
                <td className="p-1">
                  <PillSelect
                    fieldPath={`${r.eyePath}.remarks`}
                    value={r.val.remarks}
                    disabled={readOnly}
                    ariaLabel={`${r.label} Remarks`}
                    onChange={(v) => onUpdateEye(r.key, { remarks: v })}
                    options={REFRACTION_REMARKS_SUGGESTIONS}
                    className="text-left"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Top Header Strip (matches screenshot) */}
      <div className="rounded-xl border border-slate-200/95 bg-white shadow-2xs px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
            <Eye className="h-4.5 w-4.5 text-blue-600" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 tracking-tight truncate">
              Visual Acuity &amp; Prescription
            </h2>
            <p className="text-[11px] text-slate-500 leading-snug truncate">
              Complete eye examination details
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Unit Toggle: Meter / Inch */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500">Unit:</span>
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(["Meter", "Inch"] as const).map((unit) => {
                const active =
                  formData.vaUnit === unit ||
                  (unit === "Meter" &&
                    formData.vaUnit !== "Inch");
                return (
                  <button
                    key={unit}
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      onChange({
                        ...formData,
                        vaUnit: unit,
                      })
                    }
                    className={cn(
                      "px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer disabled:cursor-not-allowed",
                      active
                        ? "bg-white text-blue-700 border border-blue-300 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900 border border-transparent"
                    )}
                  >
                    {unit}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-5 w-px bg-slate-200 hidden sm:block" />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIshiharaOpen(true)}
            className={cn(
              "h-8 text-xs gap-1.5 border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer rounded-lg shadow-2xs",
              ishiharaFilled && FILLED_BUTTON_CLASS
            )}
          >
            <Eye className="h-3.5 w-3.5 text-blue-600" />
            Ishihara Test
            {(formData.ishiharaRe || formData.ishiharaLe) && (
              <span className="ml-0.5 px-1.5 py-0 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px]">
                {formData.ishiharaRe || "—"} / {formData.ishiharaLe || "—"}
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* SECTION 1: VISUAL ACUITY */}
      <SectionCard title="Visual Acuity">
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[780px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold text-slate-700">
                <th className="w-28 px-3 py-2 text-left border-r border-slate-200">
                  Eye
                </th>
                <th className="px-2 py-2 text-center">Distance</th>
                <th className="px-2 py-2 text-center">Near</th>
                <th className="px-2 py-2 text-center">Pin Hole</th>
                <th className="px-2 py-2 text-center min-w-[130px]">Near Vision</th>
                <th className="px-2 py-2 text-center min-w-[110px]">Color Vision</th>
                <th className="px-2 py-2 text-center min-w-[96px]">TAC</th>
                <th className="px-2 py-2 text-center min-w-[104px]">Stereopsis</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {(
                [
                  { eyeKey: "vaRe" as const, label: "OD (Right)", isOd: true },
                  { eyeKey: "vaLe" as const, label: "OS (Left)", isOd: false },
                ] as const
              ).map(({ eyeKey, label, isOd }) => {
                const eyeVal = formData[eyeKey];
                return (
                  <tr key={eyeKey} className="bg-white">
                    <td
                      className={cn(
                        "px-3 py-2 font-bold border-r border-slate-200 whitespace-nowrap",
                        isOd ? "text-blue-700" : "text-violet-700"
                      )}
                    >
                      {label}
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.unaidedDist`}
                        value={eyeVal.unaidedDist}
                        disabled={readOnly}
                        ariaLabel={`${label} Distance`}
                        onChange={(v) => updateVaEye(eyeKey, { unaidedDist: v })}
                        options={SNELLEN_FULL}
                        placeholder=""
                      />
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.unaidedNear`}
                        value={eyeVal.unaidedNear}
                        disabled={readOnly}
                        ariaLabel={`${label} Near`}
                        onChange={(v) => updateVaEye(eyeKey, { unaidedNear: v })}
                        options={NEAR_OPTIONS}
                        placeholder=""
                      />
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.pinhole`}
                        value={eyeVal.pinhole}
                        disabled={readOnly}
                        ariaLabel={`${label} Pin Hole`}
                        onChange={(v) => updateVaEye(eyeKey, { pinhole: v })}
                        options={PIN_HOLE_OPTIONS}
                        placeholder=""
                      />
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.nvVal`}
                        value={eyeVal.nvVal}
                        disabled={readOnly}
                        ariaLabel={`${label} Near Vision`}
                        onChange={(v) => updateVaEye(eyeKey, { nvVal: v })}
                        options={NEAR_VISION_SUGGESTIONS}
                        placeholder="e.g. chart in RE/L"
                      />
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.colorVision`}
                        value={eyeVal.colorVision}
                        disabled={readOnly}
                        ariaLabel={`${label} Color Vision`}
                        onChange={(v) => updateVaEye(eyeKey, { colorVision: v })}
                        options={COLOR_VISION_OPTIONS}
                        placeholder=""
                      />
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.tac`}
                        value={eyeVal.tac}
                        disabled={readOnly}
                        ariaLabel={`${label} TAC`}
                        onChange={(v) => updateVaEye(eyeKey, { tac: v })}
                        options={TAC_OPTIONS}
                        placeholder=""
                      />
                    </td>
                    <td className="p-1.5">
                      <PillSelect
                        fieldPath={`${eyeKey}.stereopsis`}
                        value={eyeVal.stereopsis}
                        disabled={readOnly}
                        ariaLabel={`${label} Stereopsis`}
                        onChange={(v) => updateVaEye(eyeKey, { stereopsis: v })}
                        options={STEREOPSIS_SUGGESTIONS}
                        placeholder="e.g. 40 sec"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* SECTION 2: PGP (PREVIOUS GLASS PRESCRIPTION) */}
      <SectionCard
        title="PGP (Previous Glass Prescription)"
        action={
          !readOnly ? (
            <AddRowButton label="Add PGP" onClick={addPgpEntry} disabled={readOnly} />
          ) : null
        }
      >
        <div className="space-y-2.5">
          {formData.pgpEntries.map((entry, idx) => (
            <div key={entry.id || idx} className="space-y-1.5">
              {idx > 0 && (
                <div className="flex items-center justify-between px-2 py-1 rounded-md bg-slate-50 border border-slate-200">
                  <span className="text-[11px] font-bold text-slate-700">
                    PGP Entry #{idx + 1}
                  </span>
                  {!readOnly && (
                    <RemoveRowButton onClick={() => removePgpEntry(idx)} />
                  )}
                </div>
              )}
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full min-w-[700px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[10.5px] font-bold uppercase tracking-wide text-slate-600">
                      <th className="w-24 px-3 py-1.5 text-left border-r border-slate-200">
                        Eye
                      </th>
                      <th className="px-2 py-1.5 text-center">SPH</th>
                      <th className="px-2 py-1.5 text-center">CYL</th>
                      <th className="px-2 py-1.5 text-center">AXIS</th>
                      <th className="px-2 py-1.5 text-center">ADDITION</th>
                      <th className="px-2 py-1.5 text-center w-44">TYPE OF LENS</th>
                      <th className="px-2 py-1.5 text-center w-52">REMARKS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80">
                    <tr className="bg-white">
                      <td className="px-3 py-1.5 font-bold text-blue-700 border-r border-slate-200 whitespace-nowrap">
                        OD (Right)
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.reSph`}
                          value={entry.reSph}
                          disabled={readOnly}
                          ariaLabel="PGP RE SPH"
                          onChange={(v) => updatePgpEntry(idx, { reSph: v })}
                          options={SPH_POWER_SUGGESTIONS}
                        />
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.reCyl`}
                          value={entry.reCyl}
                          disabled={readOnly}
                          ariaLabel="PGP RE CYL"
                          onChange={(v) => updatePgpEntry(idx, { reCyl: v })}
                          options={CYL_POWER_SUGGESTIONS}
                        />
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.reAxis`}
                          value={entry.reAxis}
                          disabled={readOnly}
                          ariaLabel="PGP RE AXIS"
                          onChange={(v) => updatePgpEntry(idx, { reAxis: v })}
                          options={AXIS_SUGGESTIONS}
                        />
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.reAdd`}
                          value={entry.reAdd}
                          disabled={readOnly}
                          ariaLabel="PGP RE ADD"
                          onChange={(v) => updatePgpEntry(idx, { reAdd: v })}
                          options={ADD_POWER_SUGGESTIONS}
                        />
                      </td>
                      <td rowSpan={2} className="p-1.5 align-middle">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.lensType`}
                          value={entry.lensType}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { lensType: v })}
                          options={PGP_LENS_TYPES}
                          placeholder="- Select -"
                        />
                      </td>
                      <td rowSpan={2} className="p-1.5 align-middle">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.remarks`}
                          value={entry.remarks}
                          disabled={readOnly}
                          ariaLabel="PGP Remarks"
                          onChange={(v) => updatePgpEntry(idx, { remarks: v })}
                          options={REFRACTION_REMARKS_SUGGESTIONS}
                        />
                      </td>
                    </tr>
                    <tr className="bg-white">
                      <td className="px-3 py-1.5 font-bold text-violet-700 border-r border-slate-200 whitespace-nowrap">
                        OS (Left)
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.leSph`}
                          value={entry.leSph}
                          disabled={readOnly}
                          ariaLabel="PGP LE SPH"
                          onChange={(v) => updatePgpEntry(idx, { leSph: v })}
                          options={SPH_POWER_SUGGESTIONS}
                        />
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.leCyl`}
                          value={entry.leCyl}
                          disabled={readOnly}
                          ariaLabel="PGP LE CYL"
                          onChange={(v) => updatePgpEntry(idx, { leCyl: v })}
                          options={CYL_POWER_SUGGESTIONS}
                        />
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.leAxis`}
                          value={entry.leAxis}
                          disabled={readOnly}
                          ariaLabel="PGP LE AXIS"
                          onChange={(v) => updatePgpEntry(idx, { leAxis: v })}
                          options={AXIS_SUGGESTIONS}
                        />
                      </td>
                      <td className="p-1.5">
                        <PillSelect
                          fieldPath={`pgpEntries.${idx}.leAdd`}
                          value={entry.leAdd}
                          disabled={readOnly}
                          ariaLabel="PGP LE ADD"
                          onChange={(v) => updatePgpEntry(idx, { leAdd: v })}
                          options={ADD_POWER_SUGGESTIONS}
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      {/* SECTION 3 (2-COLUMN ROW): RETINOSCOPY + FINAL SUBJECTIVE REFRACTION */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        <div className="xl:col-span-5 flex flex-col">
          <SectionCard
            title="Retinoscopy"
            className="flex-1"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRetinoCrossOpen(true)}
                className={cn(
                  "h-6 px-2 text-[10.5px] gap-1 border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer",
                  retinoCrossFilled && FILLED_BUTTON_CLASS
                )}
                title="Open optical cross meridians & retinoscopy method"
              >
                <Grid2x2 className="h-3 w-3 text-blue-600" />
                Cross / Method
              </Button>
            }
          >
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold text-slate-600">
                    <th className="w-24 px-2.5 py-1.5 text-left border-r border-slate-200">
                      Eye
                    </th>
                    <th className="px-1.5 py-1.5 text-center">Sph</th>
                    <th className="px-1.5 py-1.5 text-center">Cyl</th>
                    <th className="px-1.5 py-1.5 text-center">Axis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  <tr className="bg-white">
                    <td className="px-2.5 py-1.5 font-bold text-blue-700 border-r border-slate-200 whitespace-nowrap text-[11.5px]">
                      OD (Right)
                    </td>
                    <td className="p-1">
                      <PillSelect
                        fieldPath="retinoscopyBlocks.0.re.sph"
                        value={primaryRetino.re.sph}
                        disabled={readOnly}
                        ariaLabel="Retinoscopy RE Sph"
                        onChange={(v) => updateRetinoEye(0, "re", { sph: v })}
                        options={SPH_POWER_SUGGESTIONS}
                      />
                    </td>
                    <td className="p-1">
                      <PillSelect
                        fieldPath="retinoscopyBlocks.0.re.cyl"
                        value={primaryRetino.re.cyl}
                        disabled={readOnly}
                        ariaLabel="Retinoscopy RE Cyl"
                        onChange={(v) => updateRetinoEye(0, "re", { cyl: v })}
                        options={CYL_POWER_SUGGESTIONS}
                      />
                    </td>
                    <td className="p-1">
                      <PillSelect
                        fieldPath="retinoscopyBlocks.0.re.axis"
                        value={primaryRetino.re.axis}
                        disabled={readOnly}
                        ariaLabel="Retinoscopy RE Axis"
                        onChange={(v) => updateRetinoEye(0, "re", { axis: v })}
                        options={AXIS_SUGGESTIONS}
                      />
                    </td>
                  </tr>
                  <tr className="bg-white">
                    <td className="px-2.5 py-1.5 font-bold text-violet-700 border-r border-slate-200 whitespace-nowrap text-[11.5px]">
                      OS (Left)
                    </td>
                    <td className="p-1">
                      <PillSelect
                        fieldPath="retinoscopyBlocks.0.le.sph"
                        value={primaryRetino.le.sph}
                        disabled={readOnly}
                        ariaLabel="Retinoscopy LE Sph"
                        onChange={(v) => updateRetinoEye(0, "le", { sph: v })}
                        options={SPH_POWER_SUGGESTIONS}
                      />
                    </td>
                    <td className="p-1">
                      <PillSelect
                        fieldPath="retinoscopyBlocks.0.le.cyl"
                        value={primaryRetino.le.cyl}
                        disabled={readOnly}
                        ariaLabel="Retinoscopy LE Cyl"
                        onChange={(v) => updateRetinoEye(0, "le", { cyl: v })}
                        options={CYL_POWER_SUGGESTIONS}
                      />
                    </td>
                    <td className="p-1">
                      <PillSelect
                        fieldPath="retinoscopyBlocks.0.le.axis"
                        value={primaryRetino.le.axis}
                        disabled={readOnly}
                        ariaLabel="Retinoscopy LE Axis"
                        onChange={(v) => updateRetinoEye(0, "le", { axis: v })}
                        options={AXIS_SUGGESTIONS}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>

        <div className="xl:col-span-7 flex flex-col">
          <SectionCard title="Final Subjective Refraction" className="flex-1">
            {renderRefractionMatrix(
              "fsr",
              formData.fsrRe,
              formData.fsrLe,
              (eye, patch) => {
                const field = eye === "re" ? "fsrRe" : "fsrLe";
                onChange({
                  ...formData,
                  [field]: { ...formData[field], ...patch },
                });
              }
            )}
          </SectionCard>
        </div>
      </div>

      {/* SECTION 4 (2-COLUMN ROW): GLASSES PRESCRIBED + REMARKS & OPTICAL SPECIFICATIONS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        <div className="xl:col-span-8 flex flex-col">
          <SectionCard
            title="Glasses Prescribed"
            className="flex-1"
            action={
              !readOnly ? (
                <button
                  type="button"
                  onClick={handleCopyFsrToGp}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                  title="Copy Final Subjective Refraction values"
                >
                  <Copy className="h-3 w-3" />
                  Copy FSR
                </button>
              ) : null
            }
          >
            {renderRefractionMatrix(
              "gp",
              formData.gpRe,
              formData.gpLe,
              (eye, patch) => {
                const field = eye === "re" ? "gpRe" : "gpLe";
                onChange({
                  ...formData,
                  [field]: { ...formData[field], ...patch },
                });
              }
            )}
          </SectionCard>
        </div>

        <div className="xl:col-span-4 flex flex-col">
          <SectionCard
            title="Remarks & Optical Specifications"
            className="flex-1 flex flex-col"
            action={
              <div className="flex items-center gap-1.5">
                {formData.refractionDiagnosis && (
                  <span className="inline-flex items-center gap-1 rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 max-w-[120px] truncate">
                    <Stethoscope className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{formData.refractionDiagnosis}</span>
                  </span>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setOpticalSpecsOpen(true)}
                  className={cn(
                    "h-6 px-2 text-[10.5px] gap-1 border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer",
                    opticalSpecsFilled && FILLED_BUTTON_CLASS
                  )}
                  title="Configure lens material, tint, coatings & diagnosis"
                >
                  <SlidersHorizontal className="h-3 w-3 text-blue-600" />
                  Specs / Dx
                </Button>
              </div>
            }
          >
            <CompactTextarea
              fieldPath="dispensingRemarks"
              value={formData.dispensingRemarks}
              disabled={readOnly}
              placeholder="Enter remarks..."
              onChange={(v) =>
                onChange({ ...formData, dispensingRemarks: v })
              }
              rows={4}
              className="flex-1 min-h-[92px] border-slate-200"
            />
          </SectionCard>
        </div>
      </div>

      {/* Intermediate vision only takes space on the form when it was recorded. */}
      {showIntermediate && (
        <SectionCard title="Intermediate Vision">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {INTERMEDIATE_FIELDS.map((field) => (
              <div key={field.key}>
                <FieldLabel>{field.label}</FieldLabel>
                <CompactInput
                  fieldPath={field.key}
                  value={formData[field.key]}
                  disabled={readOnly}
                  onChange={(v) =>
                    onChange({ ...formData, intermediateVisionOpen: true, [field.key]: v })
                  }
                />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Bottom Action Bar (Cancel + Save Record, matching screenshot) */}
      {!readOnly && (
        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => setResetConfirmOpen(true)}
            disabled={isSaving}
            className="h-10 rounded-xl border-slate-200 bg-white text-slate-800 font-semibold text-xs hover:bg-slate-50 cursor-pointer shadow-2xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (onSave) {
                onSave();
              } else {
                toast.success("Refraction values ready — click Save / Finalize below.");
              }
            }}
            disabled={isSaving}
            className="h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs gap-2 cursor-pointer shadow-xs"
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

      {/* Ishihara Color Vision Modal */}
      <Dialog open={ishiharaOpen} onOpenChange={setIshiharaOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Eye className="h-4 w-4 text-blue-600" />
              Ishihara Color Vision Test
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <p className="text-slate-600">
              Record Ishihara pseudoisochromatic plate reading scores for each eye.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>RE Plates Read</FieldLabel>
                <CompactSelect
                  fieldPath="ishiharaRe"
                  value={formData.ishiharaRe}
                  disabled={readOnly}
                  placeholder="e.g. 21/21"
                  options={ISHIHARA_SUGGESTIONS}
                  onChange={(v) => onChange({ ...formData, ishiharaRe: v })}
                />
              </div>
              <div>
                <FieldLabel>LE Plates Read</FieldLabel>
                <CompactSelect
                  fieldPath="ishiharaLe"
                  value={formData.ishiharaLe}
                  disabled={readOnly}
                  placeholder="e.g. 21/21"
                  options={ISHIHARA_SUGGESTIONS}
                  onChange={(v) => onChange({ ...formData, ishiharaLe: v })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              onClick={() => setIshiharaOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Retinoscopy Optical Cross & Method Modal */}
      <Dialog open={retinoCrossOpen} onOpenChange={setRetinoCrossOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 text-sm font-bold text-slate-900 pr-6">
              <span className="flex items-center gap-2">
                <Grid2x2 className="h-4 w-4 text-blue-600" />
                Retinoscopy Optical Cross &amp; Method
              </span>
              {!readOnly && (
                <AddRowButton label="Add Block" onClick={addRetinoBlock} />
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            {formData.retinoscopyBlocks.map((block, idx) => (
              <div
                key={block.id || idx}
                className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    Retinoscopy #{idx + 1}
                  </span>
                  {idx > 0 && !readOnly && (
                    <RemoveRowButton onClick={() => removeRetinoBlock(idx)} />
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(
                    [
                      { eye: "re", code: "OD" as const },
                      { eye: "le", code: "OS" as const },
                    ] as const
                  ).map(({ eye, code }) => {
                    const val = block[eye];
                    return (
                      <div
                        key={eye}
                        className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5"
                      >
                        <EyeColumnHeader eye={code} />

                        <div className="flex flex-wrap items-center justify-center gap-3">
                          <div
                            className="relative w-[186px] h-[94px] shrink-0"
                            aria-label={`${code} Optical Cross`}
                          >
                            <span className="pointer-events-none absolute left-1/2 top-3 bottom-2 w-[2px] -translate-x-1/2 bg-slate-700" />
                            <span className="pointer-events-none absolute top-[52%] left-2 right-3 h-[2px] -translate-y-1/2 bg-slate-700" />

                            <input
                              type="text"
                              data-eva-field={`retinoscopyBlocks.${idx}.${eye}.vPower`}
                              value={val.vPower}
                              disabled={readOnly}
                              placeholder="Power"
                              aria-label="Vertical meridian power"
                              onChange={(e) =>
                                updateRetinoEye(idx, eye, { vPower: e.target.value })
                              }
                              className="absolute top-[18px] left-1/2 -translate-x-[112%] w-[62px] h-6 rounded-md border border-slate-300 bg-white px-1 text-center text-[11px] text-slate-900 caret-slate-900 focus:outline-none focus:border-blue-600 z-10 tabular-nums"
                            />
                            <input
                              type="text"
                              data-eva-field={`retinoscopyBlocks.${idx}.${eye}.hPower`}
                              value={val.hPower}
                              disabled={readOnly}
                              placeholder="Power"
                              aria-label="Horizontal meridian power"
                              onChange={(e) =>
                                updateRetinoEye(idx, eye, { hPower: e.target.value })
                              }
                              className="absolute top-[58%] left-1/2 -translate-x-[112%] w-[62px] h-6 rounded-md border border-slate-300 bg-white px-1 text-center text-[11px] text-slate-900 caret-slate-900 focus:outline-none focus:border-blue-600 z-10 tabular-nums"
                            />
                            <span className="absolute top-0 left-1/2 translate-x-2 inline-flex items-center gap-0.5 z-10">
                              <input
                                type="text"
                                data-eva-field={`retinoscopyBlocks.${idx}.${eye}.vAxis`}
                                value={val.vAxis}
                                disabled={readOnly}
                                placeholder="90"
                                aria-label="Vertical axis degrees"
                                onChange={(e) =>
                                  updateRetinoEye(idx, eye, { vAxis: e.target.value })
                                }
                                className="w-[34px] h-5 rounded border border-slate-300 bg-white px-0.5 text-center text-[10.5px] text-slate-900 caret-slate-900 focus:outline-none focus:border-blue-600 tabular-nums"
                              />
                              <span className="text-[11px] font-bold text-slate-600">&deg;</span>
                            </span>
                            <span className="absolute top-[52%] -right-1 -translate-y-1/2 inline-flex items-center gap-0.5 z-10">
                              <input
                                type="text"
                                data-eva-field={`retinoscopyBlocks.${idx}.${eye}.hAxis`}
                                value={val.hAxis}
                                disabled={readOnly}
                                placeholder="180"
                                aria-label="Horizontal axis degrees"
                                onChange={(e) =>
                                  updateRetinoEye(idx, eye, { hAxis: e.target.value })
                                }
                                className="w-[34px] h-5 rounded border border-slate-300 bg-white px-0.5 text-center text-[10.5px] text-slate-900 caret-slate-900 focus:outline-none focus:border-blue-600 tabular-nums"
                              />
                              <span className="text-[11px] font-bold text-slate-600">&deg;</span>
                            </span>
                          </div>

                          <div className="min-w-[124px]">
                            <FieldLabel>Method</FieldLabel>
                            <CompactSelect
                              fieldPath={`retinoscopyBlocks.${idx}.${eye}.method`}
                              value={val.method}
                              disabled={readOnly}
                              onChange={(v) => updateRetinoEye(idx, eye, { method: v })}
                              options={RETINO_METHODS}
                            />
                          </div>
                        </div>

                        <CompactSelect
                          fieldPath={`retinoscopyBlocks.${idx}.${eye}.notes`}
                          value={val.notes}
                          disabled={readOnly}
                          placeholder="Retinoscopy notes..."
                          options={RETINO_NOTES_SUGGESTIONS}
                          onChange={(v) => updateRetinoEye(idx, eye, { notes: v })}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              onClick={() => setRetinoCrossOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Optical Specifications & Diagnosis Modal */}
      <Dialog open={opticalSpecsOpen} onOpenChange={setOpticalSpecsOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <SlidersHorizontal className="h-4 w-4 text-blue-600" />
              Optical Specifications &amp; Refractive Diagnosis
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { label: "Lens Material", key: "lensMaterial", options: LENS_MATERIAL_OPTIONS },
                { label: "Lens Type", key: "lensType", options: LENS_TYPE_OPTIONS },
                { label: "Lens Tint", key: "lensTint", options: LENS_TINT_OPTIONS },
                { label: "Surface Coating", key: "lensSurfaceCoating", options: LENS_COATING_OPTIONS },
                { label: "Mode of Wear", key: "modeOfWear", options: MODE_OF_WEAR_OPTIONS },
                { label: "Frame Material", key: "frameMaterial", options: FRAME_MATERIAL_OPTIONS },
                { label: "Speciality Lens", key: "specialityLens", options: SPECIALITY_LENS_OPTIONS },
                { label: "Special Instruction", key: "specialInstruction", options: SPECIAL_INSTRUCTION_OPTIONS },
              ].map((row) => (
                <div key={row.key}>
                  <FieldLabel>{row.label}</FieldLabel>
                  <CompactSelect
                    fieldPath={row.key}
                    value={formData[row.key as keyof RefractionData] as string}
                    disabled={readOnly}
                    onChange={(v) => onChange({ ...formData, [row.key]: v })}
                    options={row.options}
                  />
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel>Provisional Refractive Diagnosis</FieldLabel>
                <CompactSelect
                  fieldPath="refractionDiagnosis"
                  value={formData.refractionDiagnosis}
                  disabled={readOnly}
                  placeholder="- Select Diagnosis -"
                  onChange={(v) =>
                    onChange({ ...formData, refractionDiagnosis: v })
                  }
                  options={DIAGNOSIS_OPTIONS}
                />
              </div>
              <div>
                <FieldLabel>Diagnostic Notes</FieldLabel>
                <CompactInput
                  fieldPath="refractionDiagnosisNotes"
                  value={formData.refractionDiagnosisNotes}
                  disabled={readOnly}
                  placeholder="Additional diagnostic notes..."
                  onChange={(v) =>
                    onChange({ ...formData, refractionDiagnosisNotes: v })
                  }
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              onClick={() => setOpticalSpecsOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Values Confirmation Modal */}
      <Dialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900">
              Reset Refraction Form?
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 py-1 leading-relaxed">
            Are you sure you want to clear all entered values on this Refraction form?
          </p>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setResetConfirmOpen(false)}
              className="text-xs cursor-pointer"
            >
              Keep Values
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmReset}
              className="text-xs cursor-pointer"
            >
              Reset Form
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
