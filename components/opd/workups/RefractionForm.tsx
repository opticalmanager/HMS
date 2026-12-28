"use client";

import * as React from "react";
import { RotateCcw, Stethoscope, Eye, Copy } from "lucide-react";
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
  FormSection,
  RemoveRowButton,
} from "./ClinicalFormPrimitives";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";
import { cn } from "@/lib/utils";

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
}

const SNELLEN_FULL = [
  "6/3",
  "6/4",
  "6/5",
  "6/6",
  "6/6p",
  "6/9",
  "6/9p",
  "6/12",
  "6/12p",
  "6/18",
  "6/18p",
  "6/24",
  "6/24p",
  "6/36",
  "6/36p",
  "6/60",
  "CF",
  "HM",
  "PL",
  "No PL",
] as const;

const SNELLEN_BCVA = [
  "6/3",
  "6/4",
  "6/5",
  "6/6",
  "6/6p",
  "6/9",
  "6/9p",
  "6/12",
  "6/12p",
  "6/18",
  "6/18p",
  "6/24",
  "6/24p",
  "6/36",
  "6/36p",
  "6/60",
] as const;

const PIN_HOLE_OPTIONS = ["NI", ...SNELLEN_BCVA] as const;

const NEAR_OPTIONS = [
  "N 02",
  "N 2.5",
  "N 03",
  "N 04",
  "N 05",
  "N 06",
  "N 08",
  "N 10",
  "N 12",
  "N 14",
  "N 16",
  "N 18",
  "N 20",
  "N 24",
  "N 30",
  "N 32",
  "N 36",
  "N 40",
  "N 50",
  "N 60",
  "N 80",
  "Defer",
] as const;

const RS_OPTIONS = ["RS 1", "RS 2", "RS 3", "RS 4", "Not Done"] as const;
const CHART_OPTIONS = ["Snellen", "Jaeger", "LogMAR", "Roman"] as const;
const COLOR_VISION_OPTIONS = ["Normal", "Defective", "Not Done"] as const;
const TAC_OPTIONS = ["Normal", "Abnormal", "Not Done"] as const;
const PGP_LENS_TYPES = [
  "Single Vision - Distance",
  "Single Vision - Near",
  "Bifocal",
  "Progressive",
] as const;
const RETINO_METHODS = [
  "Dry",
  "Atropine",
  "Homatropine",
  "Tropicamide",
  "Cyclopentolate",
  "AR",
] as const;
const BASE_ORIENTATIONS = [
  "Base Up",
  "Base Down",
  "Base In",
  "Base Out",
] as const;

const LENS_MATERIAL_OPTIONS = [
  "CR-39",
  "Polycarbonate",
  "High Index 1.67",
  "High Index 1.74",
  "Trivex",
  "Glass",
] as const;
const LENS_TYPE_OPTIONS = [
  "Single Vision",
  "Bifocal",
  "Kryptok",
  "D-Bifocal",
  "Progressive",
  "Executive",
] as const;
const LENS_TINT_OPTIONS = [
  "Clear",
  "Photochromic",
  "Grey",
  "Brown",
  "Green",
  "Blue Block",
] as const;
const LENS_COATING_OPTIONS = [
  "Hard Coat",
  "Anti-Reflective (ARC)",
  "Blue Cut",
  "Hydrophobic",
  "UV 400",
] as const;
const MODE_OF_WEAR_OPTIONS = [
  "Constant",
  "Distance Only",
  "Near / Reading Only",
  "Computer / Task",
] as const;
const FRAME_MATERIAL_OPTIONS = [
  "Full Rim Plastic / Acetate",
  "Full Rim Metal",
  "Supra / Semi-Rimless",
  "Rimless",
  "Titanium",
] as const;
const SPECIALITY_LENS_OPTIONS = [
  "None",
  "Myopia Control (DIMS/HAL)",
  "Prism Lens",
  "Low Vision Aid",
  "Sports Protective",
] as const;
const SPECIAL_INSTRUCTION_OPTIONS = [
  "None",
  "High Index Recommended",
  "Edge Polish",
  "Aspheric Design",
  "Check Vertex Distance",
] as const;

const DIAGNOSIS_OPTIONS = [
  "Emmetropia",
  "Simple Myopia",
  "Compound Myopic Astigmatism",
  "Hypermetropia",
  "Presbyopia",
] as const;

function TableCellInput({
  value,
  onChange,
  placeholder,
  disabled,
  fieldPath,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  fieldPath?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <input
      type="text"
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => {
        clear();
        onChange(e.target.value);
      }}
      className={cn(
        "h-7 w-full rounded-md border border-slate-300/90 bg-white px-2 text-xs text-slate-800 shadow-2xs transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-500 tabular-nums",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    />
  );
}

function TableCellSelect({
  value,
  onChange,
  options,
  placeholder = "-Select-",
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
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <select
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => {
        clear();
        onChange(e.target.value);
      }}
      className={cn(
        "h-7 w-full rounded-md border border-slate-300/90 bg-white px-2 text-xs text-slate-800 shadow-2xs transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-500 cursor-pointer",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

export function RefractionForm({
  data,
  onChange,
  readOnly,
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
  const [diagnosisOpen, setDiagnosisOpen] = React.useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = React.useState(false);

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

  const renderVaEyeCard = (eyeKey: "vaRe" | "vaLe", eyeCode: "OD" | "OS") => {
    const eyeVal = formData[eyeKey];
    const isOd = eyeCode === "OD";
    const chartSuffix = isOd ? "chart in RE" : "chart in LE";

    return (
      <div className="rounded-lg border border-slate-300/85 bg-white overflow-hidden">
        <div
          className={cn(
            "px-3 py-1.5 border-b border-slate-200 flex items-center gap-2",
            isOd ? "bg-blue-50/60" : "bg-indigo-50/60"
          )}
        >
          <span
            className={cn(
              "px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase border",
              isOd
                ? "bg-blue-50 text-blue-700 border-blue-300/80"
                : "bg-indigo-50 text-indigo-700 border-indigo-300/80"
            )}
          >
            {eyeCode}
          </span>
          <span className="text-xs font-bold text-slate-800">
            {isOd ? "Right Eye (RE)" : "Left Eye (LE)"}
          </span>
        </div>

        <table className="w-full border-collapse text-xs">
          <tbody className="divide-y divide-slate-200">
            <tr>
              <th className="w-28 text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Unaided
              </th>
              <td className="px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500">
                    Distance
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.unaidedDist`}
                    value={eyeVal.unaidedDist}
                    disabled={readOnly}
                    onChange={(v) => updateVaEye(eyeKey, { unaidedDist: v })}
                    options={SNELLEN_FULL}
                    className="w-auto min-w-[84px]"
                  />
                  <span className="text-[11px] font-medium text-slate-500 ml-1">
                    Near
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.unaidedNear`}
                    value={eyeVal.unaidedNear}
                    disabled={readOnly}
                    onChange={(v) => updateVaEye(eyeKey, { unaidedNear: v })}
                    options={NEAR_OPTIONS}
                    className="w-auto min-w-[80px]"
                  />
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Aided (Glasses)
              </th>
              <td className="px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500">
                    Distance
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.aidedGlassesDist`}
                    value={eyeVal.aidedGlassesDist}
                    disabled={readOnly}
                    onChange={(v) =>
                      updateVaEye(eyeKey, { aidedGlassesDist: v })
                    }
                    options={SNELLEN_FULL}
                    className="w-auto min-w-[84px]"
                  />
                  <span className="text-[11px] font-medium text-slate-500 ml-1">
                    Near
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.aidedGlassesNear`}
                    value={eyeVal.aidedGlassesNear}
                    disabled={readOnly}
                    onChange={(v) =>
                      updateVaEye(eyeKey, { aidedGlassesNear: v })
                    }
                    options={NEAR_OPTIONS}
                    className="w-auto min-w-[80px]"
                  />
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Aided (CL)
              </th>
              <td className="px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500">
                    Distance
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.aidedClDist`}
                    value={eyeVal.aidedClDist}
                    disabled={readOnly}
                    onChange={(v) => updateVaEye(eyeKey, { aidedClDist: v })}
                    options={SNELLEN_FULL}
                    className="w-auto min-w-[84px]"
                  />
                  <span className="text-[11px] font-medium text-slate-500 ml-1">
                    Near
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.aidedClNear`}
                    value={eyeVal.aidedClNear}
                    disabled={readOnly}
                    onChange={(v) => updateVaEye(eyeKey, { aidedClNear: v })}
                    options={NEAR_OPTIONS}
                    className="w-auto min-w-[80px]"
                  />
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Pin Hole
              </th>
              <td className="px-2 py-1.5">
                <TableCellSelect
                  fieldPath={`${eyeKey}.pinhole`}
                  value={eyeVal.pinhole}
                  disabled={readOnly}
                  onChange={(v) => updateVaEye(eyeKey, { pinhole: v })}
                  options={PIN_HOLE_OPTIONS}
                  className="w-auto min-w-[92px]"
                />
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Near Vision
              </th>
              <td className="px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <TableCellSelect
                    fieldPath={`${eyeKey}.nvVal`}
                    value={eyeVal.nvVal}
                    disabled={readOnly}
                    ariaLabel={`${eyeCode} Near Vision`}
                    onChange={(v) => updateVaEye(eyeKey, { nvVal: v })}
                    options={NEAR_OPTIONS}
                    className="w-auto min-w-[80px]"
                  />
                  <span className="text-[11px] font-medium text-slate-500">
                    RS
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.nvRs`}
                    value={eyeVal.nvRs}
                    disabled={readOnly}
                    ariaLabel={`${eyeCode} RS`}
                    onChange={(v) => updateVaEye(eyeKey, { nvRs: v })}
                    options={RS_OPTIONS}
                    className="w-auto min-w-[84px]"
                  />
                  <span className="text-[11px] font-medium text-slate-500">
                    at
                  </span>
                  <TableCellInput
                    fieldPath={`${eyeKey}.nvCms`}
                    value={eyeVal.nvCms}
                    disabled={readOnly}
                    ariaLabel={`${eyeCode} distance in cms`}
                    onChange={(v) => updateVaEye(eyeKey, { nvCms: v })}
                    className="w-12 text-center"
                  />
                  <span className="text-[11px] font-medium text-slate-500">
                    cms with
                  </span>
                  <TableCellSelect
                    fieldPath={`${eyeKey}.nvChart`}
                    value={eyeVal.nvChart}
                    disabled={readOnly}
                    ariaLabel={`${eyeCode} chart`}
                    onChange={(v) => updateVaEye(eyeKey, { nvChart: v })}
                    options={CHART_OPTIONS}
                    className="w-auto min-w-[88px]"
                  />
                  <span className="text-[11px] text-slate-500">
                    {chartSuffix}
                  </span>
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Color Vision
              </th>
              <td className="px-2 py-1.5">
                <TableCellSelect
                  fieldPath={`${eyeKey}.colorVision`}
                  value={eyeVal.colorVision}
                  disabled={readOnly}
                  onChange={(v) => updateVaEye(eyeKey, { colorVision: v })}
                  options={COLOR_VISION_OPTIONS}
                  className="w-auto min-w-[120px]"
                />
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                TAC
              </th>
              <td className="px-2 py-1.5">
                <TableCellSelect
                  fieldPath={`${eyeKey}.tac`}
                  value={eyeVal.tac}
                  disabled={readOnly}
                  onChange={(v) => updateVaEye(eyeKey, { tac: v })}
                  options={TAC_OPTIONS}
                  className="w-auto min-w-[120px]"
                />
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Stereopsis
              </th>
              <td className="px-2 py-1.5">
                <TableCellInput
                  fieldPath={`${eyeKey}.stereopsis`}
                  value={eyeVal.stereopsis}
                  disabled={readOnly}
                  onChange={(v) => updateVaEye(eyeKey, { stereopsis: v })}
                  placeholder="e.g., 40 sec of arc"
                />
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Amsler Grid
              </th>
              <td className="px-2 py-1.5">
                <TableCellInput
                  fieldPath={`${eyeKey}.amsler`}
                  value={eyeVal.amsler}
                  disabled={readOnly}
                  onChange={(v) => updateVaEye(eyeKey, { amsler: v })}
                  placeholder="e.g., Normal / Metamorphopsia"
                />
              </td>
            </tr>
            <tr>
              <th className="text-left text-[11px] font-semibold text-slate-700 px-2.5 py-1.5 bg-slate-50/90 border-r border-slate-200 whitespace-nowrap">
                Miscellaneous
              </th>
              <td className="px-2 py-1.5">
                <TableCellInput
                  fieldPath={`${eyeKey}.misc`}
                  value={eyeVal.misc}
                  disabled={readOnly}
                  onChange={(v) => updateVaEye(eyeKey, { misc: v })}
                  placeholder="Notes"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  const renderRefractionMatrix = (
    prefix: "fsr" | "gp",
    reVal: RefractionData["fsrRe"],
    leVal: RefractionData["fsrLe"],
    onUpdateEye: (
      eye: "re" | "le",
      patch: Partial<RefractionData["fsrRe"]>
    ) => void
  ) => {
    const rows: Array<{
      key: "re" | "le";
      eyePath: string;
      label: string;
      val: RefractionData["fsrRe"];
      isOd: boolean;
    }> = [
      {
        key: "re",
        eyePath: prefix === "fsr" ? "fsrRe" : "gpRe",
        label: "OD (Right)",
        val: reVal,
        isOd: true,
      },
      {
        key: "le",
        eyePath: prefix === "fsr" ? "fsrLe" : "gpLe",
        label: "OS (Left)",
        val: leVal,
        isOd: false,
      },
    ];

    return (
      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
        <table className="w-full min-w-[780px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100/90 text-[11px] font-bold uppercase tracking-wide text-slate-700">
              <th className="w-24 px-2.5 py-1.5 text-left border-r border-slate-200">
                Eye
              </th>
              <th className="px-2 py-1.5 text-center border-r border-slate-200">
                Sph
              </th>
              <th className="px-2 py-1.5 text-center border-r border-slate-200">
                Cyl
              </th>
              <th className="px-2 py-1.5 text-center border-r border-slate-200">
                Axis
              </th>
              <th className="px-2 py-1.5 text-center border-r border-slate-200">
                Prism
              </th>
              <th className="px-2 py-1.5 text-center min-w-[118px] border-r border-slate-200">
                Base
              </th>
              <th className="px-2 py-1.5 text-center min-w-[90px] border-r border-slate-200">
                BCVA
              </th>
              <th className="px-2 py-1.5 text-center border-r border-slate-200">
                Add (Near Vision)
              </th>
              <th className="px-2 py-1.5 text-center min-w-[150px]">
                Remarks
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((r) => (
              <tr key={`${prefix}-${r.key}`} className="bg-white">
                <td
                  className={cn(
                    "px-2.5 py-1.5 font-bold border-r border-slate-200 whitespace-nowrap",
                    r.isOd
                      ? "text-blue-700 bg-blue-50/40"
                      : "text-indigo-700 bg-indigo-50/40"
                  )}
                >
                  {r.label}
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <TableCellInput
                    fieldPath={`${r.eyePath}.sph`}
                    value={r.val.sph}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { sph: v })}
                    placeholder="+/-0.00"
                    className="text-center"
                  />
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <TableCellInput
                    fieldPath={`${r.eyePath}.cyl`}
                    value={r.val.cyl}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { cyl: v })}
                    placeholder="-0.00"
                    className="text-center"
                  />
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <TableCellInput
                    fieldPath={`${r.eyePath}.axis`}
                    value={r.val.axis}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { axis: v })}
                    placeholder="0-180°"
                    className="text-center"
                  />
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <TableCellInput
                    fieldPath={`${r.eyePath}.prism`}
                    value={r.val.prism}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { prism: v })}
                    className="text-center"
                  />
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <TableCellSelect
                    fieldPath={`${r.eyePath}.base`}
                    value={r.val.base}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { base: v })}
                    options={BASE_ORIENTATIONS}
                    placeholder="-Orientation-"
                  />
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <TableCellSelect
                    fieldPath={`${r.eyePath}.bcva`}
                    value={r.val.bcva}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { bcva: v })}
                    options={SNELLEN_BCVA}
                    className="font-semibold"
                  />
                </td>
                <td className="p-1.5 border-r border-slate-200">
                  <div className="flex items-center gap-1">
                    <TableCellInput
                      fieldPath={`${r.eyePath}.addVal`}
                      value={r.val.addVal}
                      disabled={readOnly}
                      ariaLabel={`${r.label} Add value`}
                      onChange={(v) => onUpdateEye(r.key, { addVal: v })}
                      placeholder="+0.00"
                      className="w-16 text-center"
                    />
                    <TableCellSelect
                      fieldPath={`${r.eyePath}.addNv`}
                      value={r.val.addNv}
                      disabled={readOnly}
                      ariaLabel={`${r.label} Add near vision`}
                      onChange={(v) => onUpdateEye(r.key, { addNv: v })}
                      options={NEAR_OPTIONS}
                      className="min-w-[78px] flex-1"
                    />
                  </div>
                </td>
                <td className="p-1.5">
                  <TableCellInput
                    fieldPath={`${r.eyePath}.remarks`}
                    value={r.val.remarks}
                    disabled={readOnly}
                    onChange={(v) => onUpdateEye(r.key, { remarks: v })}
                    placeholder="Remarks"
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
      {/* SECTION 1: VISUAL ACUITY */}
      <FormSection
        title="Visual Acuity"
        subtitle="Unaided, aided (glasses / CL), pinhole, near vision, color vision, TAC & stereopsis"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">
                Unit:
              </span>
              <select
                data-eva-field="vaUnit"
                value={formData.vaUnit}
                disabled={readOnly}
                aria-label="Visual Acuity Unit"
                onChange={(e) =>
                  onChange({
                    ...formData,
                    vaUnit: (e.target.value || "Meter") as RefractionData["vaUnit"],
                  })
                }
                className="h-7 rounded-md border border-slate-300/90 bg-white px-2 text-xs font-medium text-slate-800 shadow-2xs cursor-pointer focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50"
              >
                <option value="Meter">Meter</option>
                <option value="Feet">Feet</option>
                <option value="LogMAR">LogMAR</option>
              </select>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIshiharaOpen(true)}
              className="h-7 text-[11px] gap-1.5 border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer shadow-2xs"
            >
              <Eye className="h-3 w-3 text-blue-600" />
              Ishihara Test
              {(formData.ishiharaRe || formData.ishiharaLe) && (
                <span className="ml-0.5 px-1.5 py-0 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px]">
                  {formData.ishiharaRe || "—"} / {formData.ishiharaLe || "—"}
                </span>
              )}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {renderVaEyeCard("vaRe", "OD")}
          {renderVaEyeCard("vaLe", "OS")}
        </div>
      </FormSection>

      {/* SECTION 2: PGP */}
      <FormSection
        title="PGP (Previous Glass Prescription)"
        subtitle="Current glasses parameters and lens type"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">
                Distance:
              </span>
              <select
                data-eva-field="pgpDistanceType"
                value={formData.pgpDistanceType}
                disabled={readOnly}
                aria-label="PGP Distance Type"
                onChange={(e) =>
                  onChange({
                    ...formData,
                    pgpDistanceType: (e.target.value ||
                      "Distance") as RefractionData["pgpDistanceType"],
                  })
                }
                className="h-7 rounded-md border border-slate-300/90 bg-white px-2 text-xs font-medium text-slate-800 shadow-2xs cursor-pointer focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50"
              >
                <option value="Distance">Distance</option>
                <option value="Near">Near</option>
                <option value="Bifocal">Bifocal</option>
                <option value="Progressive">Progressive</option>
              </select>
            </div>
            <AddRowButton
              label="Add PGP"
              onClick={addPgpEntry}
              disabled={readOnly}
            />
          </div>
        }
      >
        <div className="space-y-3">
          {formData.pgpEntries.map((entry, idx) => (
            <div key={entry.id || idx} className="space-y-1.5">
              {idx > 0 && (
                <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200">
                  <span className="text-[11px] font-bold text-slate-700">
                    PGP Entry #{idx + 1}
                  </span>
                  {!readOnly && (
                    <RemoveRowButton onClick={() => removePgpEntry(idx)} />
                  )}
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
                <table className="w-full min-w-[660px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-100/90 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                      <th className="w-24 px-2.5 py-1.5 text-left border-r border-slate-200">
                        Eye
                      </th>
                      <th className="px-2 py-1.5 text-center border-r border-slate-200">
                        Sph
                      </th>
                      <th className="px-2 py-1.5 text-center border-r border-slate-200">
                        Cyl
                      </th>
                      <th className="px-2 py-1.5 text-center border-r border-slate-200">
                        Axis
                      </th>
                      <th className="px-2 py-1.5 text-center border-r border-slate-200">
                        Addition
                      </th>
                      <th className="px-2 py-1.5 text-center w-44 border-r border-slate-200">
                        Type of Lens
                      </th>
                      <th className="px-2 py-1.5 text-center w-56">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr className="bg-white">
                      <td className="px-2.5 py-1.5 font-bold text-blue-700 bg-blue-50/40 border-r border-slate-200 whitespace-nowrap">
                        OD (Right)
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.reSph`}
                          value={entry.reSph}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { reSph: v })}
                          className="text-center"
                        />
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.reCyl`}
                          value={entry.reCyl}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { reCyl: v })}
                          className="text-center"
                        />
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.reAxis`}
                          value={entry.reAxis}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { reAxis: v })}
                          className="text-center"
                        />
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.reAdd`}
                          value={entry.reAdd}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { reAdd: v })}
                          className="text-center"
                        />
                      </td>
                      <td
                        rowSpan={2}
                        className="p-1.5 border-r border-slate-200 align-middle"
                      >
                        <TableCellSelect
                          fieldPath={`pgpEntries.${idx}.lensType`}
                          value={entry.lensType}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { lensType: v })}
                          options={PGP_LENS_TYPES}
                          placeholder="- Select -"
                        />
                      </td>
                      <td rowSpan={2} className="p-1.5 align-middle">
                        <CompactTextarea
                          fieldPath={`pgpEntries.${idx}.remarks`}
                          rows={2}
                          value={entry.remarks}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { remarks: v })}
                          placeholder="PGP notes..."
                        />
                      </td>
                    </tr>
                    <tr className="bg-white">
                      <td className="px-2.5 py-1.5 font-bold text-indigo-700 bg-indigo-50/40 border-r border-slate-200 whitespace-nowrap">
                        OS (Left)
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.leSph`}
                          value={entry.leSph}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { leSph: v })}
                          className="text-center"
                        />
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.leCyl`}
                          value={entry.leCyl}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { leCyl: v })}
                          className="text-center"
                        />
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.leAxis`}
                          value={entry.leAxis}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { leAxis: v })}
                          className="text-center"
                        />
                      </td>
                      <td className="p-1.5 border-r border-slate-200">
                        <TableCellInput
                          fieldPath={`pgpEntries.${idx}.leAdd`}
                          value={entry.leAdd}
                          disabled={readOnly}
                          onChange={(v) => updatePgpEntry(idx, { leAdd: v })}
                          className="text-center"
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      {/* SECTION 3: RETINOSCOPY */}
      <FormSection
        title="Retinoscopy"
        subtitle="Optical cross meridians, retinoscopy method, and converted Sph / Cyl / Axis"
        action={
          <AddRowButton
            label="Add Block"
            onClick={addRetinoBlock}
            disabled={readOnly}
          />
        }
      >
        <div className="space-y-3">
          {formData.retinoscopyBlocks.map((block, idx) => (
            <div
              key={block.id || idx}
              className="rounded-lg border border-slate-300/80 bg-slate-50/50 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Retinoscopy #{idx + 1}
                </span>
                {idx > 0 && !readOnly && (
                  <RemoveRowButton onClick={() => removeRetinoBlock(idx)} />
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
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
                      className="rounded-lg border border-slate-200/90 bg-white p-3 space-y-2.5 shadow-2xs"
                    >
                      <EyeColumnHeader eye={code} />

                      <div className="flex flex-wrap items-center justify-center gap-4">
                        {/* Optical Cross */}
                        <div
                          className="relative w-[196px] h-[98px] shrink-0"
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
                              updateRetinoEye(idx, eye, {
                                vPower: e.target.value,
                              })
                            }
                            className="absolute top-[20px] left-1/2 -translate-x-[112%] w-[66px] h-6 rounded-md border border-slate-300/90 bg-white px-1 text-center text-[11px] text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 z-10 tabular-nums"
                          />
                          <input
                            type="text"
                            data-eva-field={`retinoscopyBlocks.${idx}.${eye}.hPower`}
                            value={val.hPower}
                            disabled={readOnly}
                            placeholder="Power"
                            aria-label="Horizontal meridian power"
                            onChange={(e) =>
                              updateRetinoEye(idx, eye, {
                                hPower: e.target.value,
                              })
                            }
                            className="absolute top-[58%] left-1/2 -translate-x-[112%] w-[66px] h-6 rounded-md border border-slate-300/90 bg-white px-1 text-center text-[11px] text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 z-10 tabular-nums"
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
                                updateRetinoEye(idx, eye, {
                                  vAxis: e.target.value,
                                })
                              }
                              className="w-[36px] h-5 rounded border border-slate-300/90 bg-white px-0.5 text-center text-[10.5px] text-slate-800 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 tabular-nums"
                            />
                            <span className="text-[11px] font-bold text-slate-600">
                              &deg;
                            </span>
                          </span>

                          <span className="absolute top-[52%] -right-2 -translate-y-1/2 inline-flex items-center gap-0.5 z-10">
                            <input
                              type="text"
                              data-eva-field={`retinoscopyBlocks.${idx}.${eye}.hAxis`}
                              value={val.hAxis}
                              disabled={readOnly}
                              placeholder="180"
                              aria-label="Horizontal axis degrees"
                              onChange={(e) =>
                                updateRetinoEye(idx, eye, {
                                  hAxis: e.target.value,
                                })
                              }
                              className="w-[36px] h-5 rounded border border-slate-300/90 bg-white px-0.5 text-center text-[10.5px] text-slate-800 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 tabular-nums"
                            />
                            <span className="text-[11px] font-bold text-slate-600">
                              &deg;
                            </span>
                          </span>
                        </div>

                        {/* Method */}
                        <div className="min-w-[130px]">
                          <FieldLabel>Method</FieldLabel>
                          <CompactSelect
                            fieldPath={`retinoscopyBlocks.${idx}.${eye}.method`}
                            value={val.method}
                            disabled={readOnly}
                            onChange={(v) =>
                              updateRetinoEye(idx, eye, { method: v })
                            }
                            options={RETINO_METHODS}
                          />
                        </div>
                      </div>

                      {/* Converted Sph / Cyl / Axis */}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <FieldLabel className="text-center">Sph</FieldLabel>
                          <CompactInput
                            fieldPath={`retinoscopyBlocks.${idx}.${eye}.sph`}
                            value={val.sph}
                            disabled={readOnly}
                            onChange={(v) =>
                              updateRetinoEye(idx, eye, { sph: v })
                            }
                            placeholder="+/-0.00"
                          />
                        </div>
                        <div>
                          <FieldLabel className="text-center">Cyl</FieldLabel>
                          <CompactInput
                            fieldPath={`retinoscopyBlocks.${idx}.${eye}.cyl`}
                            value={val.cyl}
                            disabled={readOnly}
                            onChange={(v) =>
                              updateRetinoEye(idx, eye, { cyl: v })
                            }
                            placeholder="-0.00"
                          />
                        </div>
                        <div>
                          <FieldLabel className="text-center">Axis</FieldLabel>
                          <CompactInput
                            fieldPath={`retinoscopyBlocks.${idx}.${eye}.axis`}
                            value={val.axis}
                            disabled={readOnly}
                            onChange={(v) =>
                              updateRetinoEye(idx, eye, { axis: v })
                            }
                            placeholder="0-180°"
                          />
                        </div>
                      </div>

                      <CompactInput
                        fieldPath={`retinoscopyBlocks.${idx}.${eye}.notes`}
                        value={val.notes}
                        disabled={readOnly}
                        placeholder="Retinoscopy notes..."
                        onChange={(v) =>
                          updateRetinoEye(idx, eye, { notes: v })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      {/* SECTION 4: FINAL SUBJECTIVE REFRACTION */}
      <FormSection
        title="Final Subjective Refraction"
        subtitle="Accepted subjective power, prism/base orientation, BCVA, and near addition"
      >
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
      </FormSection>

      {/* SECTION 5: GLASSES PRESCRIBED */}
      <FormSection
        title="Glasses Prescribed"
        subtitle="Final prescribed spectacle Rx and optional intermediate vision addition"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={readOnly}
              onClick={handleCopyFsrToGp}
              title="Copy from Final Subjective Refraction"
              aria-label="Copy from Final Subjective Refraction"
              className="h-7 text-[11px] gap-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer shadow-2xs"
            >
              <Copy className="h-3 w-3" />
              Copy FSR (R)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onChange({
                  ...formData,
                  intermediateVisionOpen: !formData.intermediateVisionOpen,
                })
              }
              className={cn(
                "h-7 text-[11px] font-semibold cursor-pointer shadow-2xs",
                formData.intermediateVisionOpen
                  ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100/70"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              )}
            >
              Intermediate Vision
            </Button>
          </div>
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

        {formData.intermediateVisionOpen && (
          <div className="rounded-lg border border-dashed border-blue-300 bg-blue-50/40 p-3 space-y-2">
            <div className="text-xs font-bold text-slate-800">
              Intermediate Vision Prescription / Notes (Optional)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
              <div className="lg:col-span-2">
                <FieldLabel>RE Add</FieldLabel>
                <CompactInput
                  fieldPath="ivReAdd"
                  value={formData.ivReAdd}
                  disabled={readOnly}
                  placeholder="e.g. +1.25"
                  onChange={(v) => onChange({ ...formData, ivReAdd: v })}
                />
              </div>
              <div className="lg:col-span-2">
                <FieldLabel>LE Add</FieldLabel>
                <CompactInput
                  fieldPath="ivLeAdd"
                  value={formData.ivLeAdd}
                  disabled={readOnly}
                  placeholder="e.g. +1.25"
                  onChange={(v) => onChange({ ...formData, ivLeAdd: v })}
                />
              </div>
              <div className="lg:col-span-2">
                <FieldLabel>Working Distance</FieldLabel>
                <CompactInput
                  fieldPath="ivWorkingDistanceCm"
                  value={formData.ivWorkingDistanceCm}
                  disabled={readOnly}
                  placeholder="60"
                  unit="cm"
                  onChange={(v) =>
                    onChange({ ...formData, ivWorkingDistanceCm: v })
                  }
                />
              </div>
              <div className="lg:col-span-6">
                <FieldLabel>Intermediate Notes</FieldLabel>
                <CompactInput
                  fieldPath="ivNotes"
                  value={formData.ivNotes}
                  disabled={readOnly}
                  placeholder="Intermediate vision remarks (e.g., computer use)"
                  onChange={(v) => onChange({ ...formData, ivNotes: v })}
                />
              </div>
            </div>
          </div>
        )}
      </FormSection>

      {/* SECTION 6: REMARKS (OPTICAL & DISPENSING SPECIFICATIONS) */}
      <FormSection
        title="Remarks & Optical Specifications"
        subtitle="Lens material, tint, coatings, frame selection, and dispensing instructions"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {formData.refractionDiagnosis && (
              <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                <Stethoscope className="h-3 w-3" />
                {formData.refractionDiagnosis}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDiagnosisOpen(true)}
              className="h-7 text-[11px] gap-1.5 border-blue-300 bg-white text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer shadow-2xs"
            >
              <Stethoscope className="h-3 w-3" />
              Refraction Diagnosis
            </Button>
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setResetConfirmOpen(true)}
                className="h-7 text-[11px] gap-1 border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80 font-semibold cursor-pointer shadow-2xs"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
          <div className="space-y-2">
            {[
              {
                label: "Lens Material",
                key: "lensMaterial",
                options: LENS_MATERIAL_OPTIONS,
              },
              {
                label: "Lens Type",
                key: "lensType",
                options: LENS_TYPE_OPTIONS,
              },
              {
                label: "Lens Tint",
                key: "lensTint",
                options: LENS_TINT_OPTIONS,
              },
              {
                label: "Lens Surface Coating",
                key: "lensSurfaceCoating",
                options: LENS_COATING_OPTIONS,
              },
            ].map((row) => (
              <div
                key={row.key}
                className="grid grid-cols-[132px_1fr] items-center gap-2"
              >
                <FieldLabel className="mb-0">{row.label}</FieldLabel>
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

          <div className="space-y-2">
            {[
              {
                label: "Mode of wear",
                key: "modeOfWear",
                options: MODE_OF_WEAR_OPTIONS,
              },
              {
                label: "Frame Material",
                key: "frameMaterial",
                options: FRAME_MATERIAL_OPTIONS,
              },
              {
                label: "Speciality Lens",
                key: "specialityLens",
                options: SPECIALITY_LENS_OPTIONS,
              },
              {
                label: "Special Instruction",
                key: "specialInstruction",
                options: SPECIAL_INSTRUCTION_OPTIONS,
              },
            ].map((row) => (
              <div
                key={row.key}
                className="grid grid-cols-[132px_1fr] items-center gap-2"
              >
                <FieldLabel className="mb-0">{row.label}</FieldLabel>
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

          <div className="md:col-span-2 lg:col-span-1 flex flex-col">
            <FieldLabel>Dispensing Remarks</FieldLabel>
            <CompactTextarea
              fieldPath="dispensingRemarks"
              value={formData.dispensingRemarks}
              disabled={readOnly}
              placeholder="Enter optical or dispensing remarks..."
              onChange={(v) =>
                onChange({ ...formData, dispensingRemarks: v })
              }
              rows={5}
              className="flex-1 min-h-[120px]"
            />
          </div>
        </div>
      </FormSection>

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
              Record Ishihara pseudoisochromatic plate reading scores for each
              eye.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>RE Plates Read</FieldLabel>
                <CompactInput
                  fieldPath="ishiharaRe"
                  value={formData.ishiharaRe}
                  disabled={readOnly}
                  placeholder="e.g. 21/21"
                  onChange={(v) => onChange({ ...formData, ishiharaRe: v })}
                />
              </div>
              <div>
                <FieldLabel>LE Plates Read</FieldLabel>
                <CompactInput
                  fieldPath="ishiharaLe"
                  value={formData.ishiharaLe}
                  disabled={readOnly}
                  placeholder="e.g. 21/21"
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

      {/* Refraction Diagnosis Modal */}
      <Dialog open={diagnosisOpen} onOpenChange={setDiagnosisOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Stethoscope className="h-4 w-4 text-blue-600" />
              Refraction Diagnosis
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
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
              <FieldLabel>Additional Diagnostic Notes</FieldLabel>
              <CompactTextarea
                fieldPath="refractionDiagnosisNotes"
                rows={3}
                value={formData.refractionDiagnosisNotes}
                disabled={readOnly}
                placeholder="Additional diagnostic notes..."
                onChange={(v) =>
                  onChange({ ...formData, refractionDiagnosisNotes: v })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              onClick={() => setDiagnosisOpen(false)}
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
            Are you sure you want to clear all entered values on this Refraction
            form?
          </p>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setResetConfirmOpen(false)}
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
              Reset Form
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
