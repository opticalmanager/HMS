"use client";

import * as React from "react";
import { Plus, Minus, RotateCcw, Stethoscope, Eye } from "lucide-react";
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
  "Up and Out",
  "Up and In",
  "Down and Out",
  "Down and In",
  "Up",
  "Down",
  "Out",
  "In",
] as const;

const LENS_MATERIAL_OPTIONS = [
  "CR-39 (Plastic)",
  "Polycarbonate",
  "High Index 1.67",
  "Glass",
] as const;
const LENS_TYPE_OPTIONS = [
  "Single Vision",
  "Kryptok Bifocal",
  "D-Seg Bifocal",
  "Progressive",
] as const;
const LENS_TINT_OPTIONS = [
  "Clear",
  "Photochromic",
  "Grey Tint",
  "Brown Tint",
] as const;
const LENS_COATING_OPTIONS = [
  "ARC (Anti-Reflective)",
  "Hard Coat",
  "Blue Cut",
  "UV Protection",
] as const;
const MODE_OF_WEAR_OPTIONS = [
  "Constant",
  "Distance Only",
  "Near Only",
  "Occupational / Computer",
] as const;
const FRAME_MATERIAL_OPTIONS = [
  "Full Rim Shell / Acetate",
  "Metal",
  "Half Rim / Supra",
  "Rimless",
] as const;
const SPECIALITY_LENS_OPTIONS = [
  "None",
  "Prism Lens",
  "Aspheric",
  "Lenticular",
] as const;
const SPECIAL_INSTRUCTION_OPTIONS = [
  "Verify IPD",
  "Adaptation Counseling",
  "Follow-up in 1 Month",
] as const;
const DIAGNOSIS_OPTIONS = [
  "Emmetropia",
  "Simple Myopia",
  "Compound Myopic Astigmatism",
  "Hypermetropia",
  "Presbyopia",
] as const;

function EmrSection({
  title,
  leftExtras,
  rightExtras,
  children,
}: {
  title: string;
  leftExtras?: React.ReactNode;
  rightExtras?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-md border border-[#c5ced8] bg-white overflow-hidden shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-b from-[#5a7fa3] to-[#4e7396] px-2.5 py-1 text-white border-b border-[#3f6080] min-h-[28px]">
        <div className="flex items-center gap-2">
          <h3 className="text-[12.5px] font-bold tracking-wide">{title}</h3>
          {leftExtras}
        </div>
        {rightExtras ? (
          <div className="flex items-center gap-2">{rightExtras}</div>
        ) : null}
      </div>
      <div className="p-2.5">{children}</div>
    </section>
  );
}

const inputBase =
  "h-6 rounded-[3px] border border-[#9aa7b5] bg-white px-1.5 text-[11.5px] text-[#1f2933] focus:border-[#2b6cb0] focus:outline-none focus:ring-2 focus:ring-[#2b6cb0]/20 disabled:bg-slate-100 disabled:text-slate-500";

const selectBase =
  "h-6 rounded-[3px] border border-[#9aa7b5] bg-white px-1.5 text-[11.5px] text-[#1f2933] cursor-pointer focus:border-[#2b6cb0] focus:outline-none focus:ring-2 focus:ring-[#2b6cb0]/20 disabled:bg-slate-100 disabled:text-slate-500";

export function RefractionForm({ data, onChange, readOnly }: RefractionFormProps) {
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

  const renderVaEyeCard = (eyeKey: "vaRe" | "vaLe", eyeLabel: string) => {
    const eyeVal = formData[eyeKey];
    const chartSuffix = eyeKey === "vaRe" ? "chart in RE" : "chart in LE";
    return (
      <div className="rounded-[3px] border border-[#c5ced8] bg-[#fcfdfe] overflow-hidden">
        <div className="bg-[#e3ebf3] text-[#2c435b] font-bold text-center py-1 px-2 border-b border-[#c5ced8] text-xs">
          {eyeLabel}
        </div>
        <table className="w-full border-collapse text-[11.5px]">
          <tbody className="divide-y divide-[#e6ebf0]">
            <tr>
              <th className="w-28 text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Unaided
              </th>
              <td className="px-1.5 py-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#4a5568] font-medium">Distance</span>
                  <select
                    value={eyeVal.unaidedDist}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { unaidedDist: e.target.value })}
                    className={cn(selectBase, "min-w-[82px]")}
                  >
                    <option value="">-Select-</option>
                    {SNELLEN_FULL.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#4a5568] font-medium ml-1">Near</span>
                  <select
                    value={eyeVal.unaidedNear}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { unaidedNear: e.target.value })}
                    className={cn(selectBase, "min-w-[78px]")}
                  >
                    <option value="">-Select-</option>
                    {NEAR_OPTIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Aided (Glasses)
              </th>
              <td className="px-1.5 py-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#4a5568] font-medium">Distance</span>
                  <select
                    value={eyeVal.aidedGlassesDist}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { aidedGlassesDist: e.target.value })}
                    className={cn(selectBase, "min-w-[82px]")}
                  >
                    <option value="">-Select-</option>
                    {SNELLEN_FULL.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#4a5568] font-medium ml-1">Near</span>
                  <select
                    value={eyeVal.aidedGlassesNear}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { aidedGlassesNear: e.target.value })}
                    className={cn(selectBase, "min-w-[78px]")}
                  >
                    <option value="">-Select-</option>
                    {NEAR_OPTIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Aided (CL)
              </th>
              <td className="px-1.5 py-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#4a5568] font-medium">Distance</span>
                  <select
                    value={eyeVal.aidedClDist}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { aidedClDist: e.target.value })}
                    className={cn(selectBase, "min-w-[82px]")}
                  >
                    <option value="">-Select-</option>
                    {SNELLEN_FULL.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#4a5568] font-medium ml-1">Near</span>
                  <select
                    value={eyeVal.aidedClNear}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { aidedClNear: e.target.value })}
                    className={cn(selectBase, "min-w-[78px]")}
                  >
                    <option value="">-Select-</option>
                    {NEAR_OPTIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Pin Hole
              </th>
              <td className="px-1.5 py-1">
                <select
                  value={eyeVal.pinhole}
                  disabled={readOnly}
                  onChange={(e) => updateVaEye(eyeKey, { pinhole: e.target.value })}
                  className={cn(selectBase, "min-w-[82px]")}
                >
                  <option value="">-Select-</option>
                  {PIN_HOLE_OPTIONS.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Near Vision
              </th>
              <td className="px-1.5 py-1">
                <div className="flex flex-wrap items-center gap-1">
                  <select
                    value={eyeVal.nvVal}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { nvVal: e.target.value })}
                    aria-label={`${eyeLabel} Near Vision`}
                    className={cn(selectBase, "min-w-[78px]")}
                  >
                    <option value="">-Select-</option>
                    {NEAR_OPTIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#4a5568] font-medium">RS</span>
                  <select
                    value={eyeVal.nvRs}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { nvRs: e.target.value })}
                    aria-label={`${eyeLabel} RS`}
                    className={selectBase}
                  >
                    <option value="">-Select-</option>
                    {RS_OPTIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#4a5568] font-medium">at</span>
                  <input
                    type="text"
                    value={eyeVal.nvCms}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { nvCms: e.target.value })}
                    aria-label={`${eyeLabel} distance in cms`}
                    className={cn(inputBase, "w-11 text-center")}
                  />
                  <span className="text-[11px] text-[#4a5568] font-medium">cms with</span>
                  <select
                    value={eyeVal.nvChart}
                    disabled={readOnly}
                    onChange={(e) => updateVaEye(eyeKey, { nvChart: e.target.value })}
                    aria-label={`${eyeLabel} chart`}
                    className={selectBase}
                  >
                    <option value="">-Select-</option>
                    {CHART_OPTIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#4a5568]">{chartSuffix}</span>
                </div>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Color Vision
              </th>
              <td className="px-1.5 py-1">
                <select
                  value={eyeVal.colorVision}
                  disabled={readOnly}
                  onChange={(e) => updateVaEye(eyeKey, { colorVision: e.target.value })}
                  className={selectBase}
                >
                  <option value="">-Select-</option>
                  {COLOR_VISION_OPTIONS.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                TAC
              </th>
              <td className="px-1.5 py-1">
                <select
                  value={eyeVal.tac}
                  disabled={readOnly}
                  onChange={(e) => updateVaEye(eyeKey, { tac: e.target.value })}
                  className={selectBase}
                >
                  <option value="">-Select-</option>
                  {TAC_OPTIONS.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Stereopsis
              </th>
              <td className="px-1.5 py-1">
                <input
                  type="text"
                  value={eyeVal.stereopsis}
                  disabled={readOnly}
                  onChange={(e) => updateVaEye(eyeKey, { stereopsis: e.target.value })}
                  className={cn(inputBase, "w-full")}
                />
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Amsler Grid
              </th>
              <td className="px-1.5 py-1">
                <input
                  type="text"
                  value={eyeVal.amsler}
                  disabled={readOnly}
                  onChange={(e) => updateVaEye(eyeKey, { amsler: e.target.value })}
                  className={cn(inputBase, "w-full")}
                />
              </td>
            </tr>
            <tr>
              <th className="text-left font-semibold text-[#4a5568] px-2 py-1 bg-[#f4f6f9] border-r border-[#e6ebf0] whitespace-nowrap">
                Miscellaneous
              </th>
              <td className="px-1.5 py-1">
                <input
                  type="text"
                  value={eyeVal.misc}
                  disabled={readOnly}
                  onChange={(e) => updateVaEye(eyeKey, { misc: e.target.value })}
                  className={cn(inputBase, "w-full")}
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
    onUpdateEye: (eye: "re" | "le", patch: Partial<RefractionData["fsrRe"]>) => void
  ) => {
    const rows: Array<{ key: "re" | "le"; label: string; val: RefractionData["fsrRe"] }> = [
      { key: "re", label: "Right Eye", val: reVal },
      { key: "le", label: "Left Eye", val: leVal },
    ];
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-[11.5px] border border-[#c5ced8]">
          <thead>
            <tr className="bg-[#e3ebf3] text-[#2c435b] font-bold">
              <th className="border border-[#c5ced8] px-2 py-1 text-center w-24">Eye</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center">Sph</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center">Cyl</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center">Axis</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center">PRISM</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center min-w-[118px]">BASE</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center min-w-[86px]">BCVA</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center">Add for Near Vision</th>
              <th className="border border-[#c5ced8] px-2 py-1 text-center min-w-[140px]">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${prefix}-${r.key}`} className="bg-white">
                <td className="border border-[#c5ced8] px-2 py-1 font-bold text-[#2c435b] bg-[#f4f6f9] whitespace-nowrap">
                  {r.label}
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <input
                    type="text"
                    value={r.val.sph}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { sph: e.target.value })}
                    className={cn(inputBase, "w-full text-center")}
                  />
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <input
                    type="text"
                    value={r.val.cyl}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { cyl: e.target.value })}
                    className={cn(inputBase, "w-full text-center")}
                  />
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <input
                    type="text"
                    value={r.val.axis}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { axis: e.target.value })}
                    className={cn(inputBase, "w-full text-center")}
                  />
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <input
                    type="text"
                    value={r.val.prism}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { prism: e.target.value })}
                    className={cn(inputBase, "w-full text-center")}
                  />
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <select
                    value={r.val.base}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { base: e.target.value })}
                    className={cn(selectBase, "w-full")}
                  >
                    <option value="">-Orientation-</option>
                    {BASE_ORIENTATIONS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <select
                    value={r.val.bcva}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { bcva: e.target.value })}
                    className={cn(selectBase, "w-full")}
                  >
                    <option value="">-Select-</option>
                    {SNELLEN_BCVA.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={r.val.addVal}
                      disabled={readOnly}
                      aria-label={`${r.label} Add value`}
                      onChange={(e) => onUpdateEye(r.key, { addVal: e.target.value })}
                      className={cn(inputBase, "w-16 text-center")}
                    />
                    <select
                      value={r.val.addNv}
                      disabled={readOnly}
                      aria-label={`${r.label} Add near vision`}
                      onChange={(e) => onUpdateEye(r.key, { addNv: e.target.value })}
                      className={cn(selectBase, "min-w-[74px] flex-1")}
                    >
                      <option value="">-Select-</option>
                      {NEAR_OPTIONS.map((o) => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  </div>
                </td>
                <td className="border border-[#c5ced8] p-1">
                  <textarea
                    rows={1}
                    value={r.val.remarks}
                    disabled={readOnly}
                    onChange={(e) => onUpdateEye(r.key, { remarks: e.target.value })}
                    className={cn(inputBase, "w-full py-0.5 min-h-[24px] resize-y")}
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
      <EmrSection
        title="Visual Acuity"
        leftExtras={
          <select
            value={formData.vaUnit}
            disabled={readOnly}
            aria-label="Visual Acuity Unit"
            onChange={(e) =>
              onChange({
                ...formData,
                vaUnit: (e.target.value || "Meter") as RefractionData["vaUnit"],
              })
            }
            className="h-[21px] rounded-[3px] border border-[#36526d] bg-white px-1.5 text-[11px] font-medium text-[#1f2933] cursor-pointer"
          >
            <option value="Meter">Meter</option>
            <option value="Feet">Feet</option>
            <option value="LogMAR">LogMAR</option>
          </select>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {renderVaEyeCard("vaRe", "Right Eye")}
          {renderVaEyeCard("vaLe", "Left Eye")}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {formData.ishiharaRe || formData.ishiharaLe ? (
            <span className="text-[11px] font-medium text-[#2c435b] bg-[#e3ebf3] px-2 py-0.5 rounded border border-[#c5ced8]">
              Ishihara: RE {formData.ishiharaRe || "—"} / LE {formData.ishiharaLe || "—"}
            </span>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => setIshiharaOpen(true)}
            className="rounded-[3px] border border-[#aeb9c6] bg-[#f8fafc] px-2.5 py-1 text-[11px] font-medium text-[#1f2933] hover:bg-[#e6ecf2] cursor-pointer"
          >
            Ishihara Color Vision Test
          </button>
        </div>
      </EmrSection>

      {/* SECTION 2: PGP */}
      <EmrSection
        title="PGP"
        rightExtras={
          <>
            <span className="text-[11px] font-semibold">Distance</span>
            <select
              value={formData.pgpDistanceType}
              disabled={readOnly}
              aria-label="PGP Distance Type"
              onChange={(e) =>
                onChange({
                  ...formData,
                  pgpDistanceType: (e.target.value || "Distance") as RefractionData["pgpDistanceType"],
                })
              }
              className="h-[21px] rounded-[3px] border border-[#36526d] bg-white px-1.5 text-[11px] font-medium text-[#1f2933] cursor-pointer"
            >
              <option value="Distance">Distance</option>
              <option value="Near">Near</option>
              <option value="Bifocal">Bifocal</option>
              <option value="Progressive">Progressive</option>
            </select>
            <button
              type="button"
              disabled={readOnly}
              onClick={addPgpEntry}
              title="Add PGP Entry"
              aria-label="Add PGP Entry"
              className="h-[22px] w-[22px] rounded-full border border-white/40 bg-white/15 text-white flex items-center justify-center hover:bg-white/25 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {formData.pgpEntries.map((entry, idx) => (
            <div key={entry.id || idx} className="space-y-1">
              {idx > 0 ? (
                <div className="flex items-center justify-between bg-[#e3ebf3] px-2 py-0.5 rounded-[3px] border border-[#c5ced8]">
                  <span className="text-[11px] font-bold text-[#2c435b]">
                    PGP Entry #{idx + 1}
                  </span>
                  {!readOnly ? (
                    <button
                      type="button"
                      onClick={() => removePgpEntry(idx)}
                      title="Remove PGP Entry"
                      aria-label="Remove PGP Entry"
                      className="h-5 w-5 rounded-[3px] border border-[#feb2b2] bg-[#fff5f5] text-[#c53030] flex items-center justify-center hover:bg-[#fed7d7] cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-[11.5px] border border-[#c5ced8]">
                  <thead>
                    <tr className="bg-[#e3ebf3] text-[#2c435b] font-bold">
                      <th className="border border-[#c5ced8] px-2 py-1 text-center w-24">Eye</th>
                      <th className="border border-[#c5ced8] px-2 py-1 text-center">Sph</th>
                      <th className="border border-[#c5ced8] px-2 py-1 text-center">Cyl</th>
                      <th className="border border-[#c5ced8] px-2 py-1 text-center">Axis</th>
                      <th className="border border-[#c5ced8] px-2 py-1 text-center">Addition</th>
                      <th className="border border-[#c5ced8] px-2 py-1 text-center w-44">Type of Lens</th>
                      <th className="border border-[#c5ced8] px-2 py-1 text-center w-60">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-white">
                      <td className="border border-[#c5ced8] px-2 py-1 font-bold text-[#2c435b] bg-[#f4f6f9] whitespace-nowrap">
                        Right Eye
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.reSph}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { reSph: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.reCyl}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { reCyl: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.reAxis}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { reAxis: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.reAdd}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { reAdd: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td rowSpan={2} className="border border-[#c5ced8] p-1 align-middle">
                        <select
                          value={entry.lensType}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { lensType: e.target.value })}
                          className={cn(selectBase, "w-full")}
                        >
                          <option value="">-</option>
                          {PGP_LENS_TYPES.map((o) => (
                            <option key={o} value={o}>{o}</option>
                          ))}
                        </select>
                      </td>
                      <td rowSpan={2} className="border border-[#c5ced8] p-1 align-middle">
                        <textarea
                          rows={2}
                          value={entry.remarks}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { remarks: e.target.value })}
                          className={cn(inputBase, "w-full h-12 py-1 resize-y")}
                        />
                      </td>
                    </tr>
                    <tr className="bg-white">
                      <td className="border border-[#c5ced8] px-2 py-1 font-bold text-[#2c435b] bg-[#f4f6f9] whitespace-nowrap">
                        Left Eye
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.leSph}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { leSph: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.leCyl}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { leCyl: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.leAxis}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { leAxis: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                      <td className="border border-[#c5ced8] p-1">
                        <input
                          type="text"
                          value={entry.leAdd}
                          disabled={readOnly}
                          onChange={(e) => updatePgpEntry(idx, { leAdd: e.target.value })}
                          className={cn(inputBase, "w-full text-center")}
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </EmrSection>

      {/* SECTION 3: RETINOSCOPY */}
      <EmrSection
        title="Retinoscopy"
        rightExtras={
          <button
            type="button"
            disabled={readOnly}
            onClick={addRetinoBlock}
            title="Add Retinoscopy Block"
            aria-label="Add Retinoscopy Block"
            className="h-[22px] w-[22px] rounded-full border border-white/40 bg-white/15 text-white flex items-center justify-center hover:bg-white/25 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        }
      >
        <div className="space-y-3">
          {formData.retinoscopyBlocks.map((block, idx) => (
            <div
              key={block.id || idx}
              className="relative rounded-[3px] border border-[#c5ced8] bg-[#fafcfe] p-2.5"
            >
              {idx > 0 && !readOnly ? (
                <button
                  type="button"
                  onClick={() => removeRetinoBlock(idx)}
                  title="Remove Retinoscopy Block"
                  aria-label="Remove Retinoscopy Block"
                  className="absolute right-2 top-2 h-5 w-5 rounded-[3px] border border-[#feb2b2] bg-[#fff5f5] text-[#c53030] flex items-center justify-center hover:bg-[#fed7d7] cursor-pointer"
                >
                  <Minus className="h-3 w-3" />
                </button>
              ) : null}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(
                  [
                    { eye: "re", label: "Right Eye" },
                    { eye: "le", label: "Left Eye" },
                  ] as const
                ).map(({ eye, label }) => {
                  const val = block[eye];
                  return (
                    <div
                      key={eye}
                      className="rounded-[3px] border border-[#e6ebf0] bg-white p-2 space-y-2"
                    >
                      <div className="text-center font-bold text-xs text-[#2c435b] border-b border-[#e6ebf0] pb-1">
                        {label}
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-4">
                        {/* Optical Cross */}
                        <div
                          className="relative w-[196px] h-[98px] shrink-0"
                          aria-label={`${label} Optical Cross`}
                        >
                          {/* Vertical & Horizontal Meridian Lines */}
                          <span className="pointer-events-none absolute left-1/2 top-3 bottom-2 w-[2px] -translate-x-1/2 bg-[#2c435b]" />
                          <span className="pointer-events-none absolute top-[52%] left-2 right-3 h-[2px] -translate-y-1/2 bg-[#2c435b]" />

                          <input
                            type="text"
                            value={val.vPower}
                            disabled={readOnly}
                            placeholder="Power"
                            aria-label="Vertical meridian power"
                            onChange={(e) =>
                              updateRetinoEye(idx, eye, { vPower: e.target.value })
                            }
                            className={cn(
                              inputBase,
                              "absolute top-[22px] left-1/2 -translate-x-[112%] w-[66px] h-[22px] text-center text-[11px] z-10"
                            )}
                          />
                          <input
                            type="text"
                            value={val.hPower}
                            disabled={readOnly}
                            placeholder="Power"
                            aria-label="Horizontal meridian power"
                            onChange={(e) =>
                              updateRetinoEye(idx, eye, { hPower: e.target.value })
                            }
                            className={cn(
                              inputBase,
                              "absolute top-[58%] left-1/2 -translate-x-[112%] w-[66px] h-[22px] text-center text-[11px] z-10"
                            )}
                          />

                          <span className="absolute top-0 left-1/2 translate-x-2 inline-flex items-center gap-0.5 z-10">
                            <input
                              type="text"
                              value={val.vAxis}
                              disabled={readOnly}
                              placeholder="90"
                              aria-label="Vertical axis degrees"
                              onChange={(e) =>
                                updateRetinoEye(idx, eye, { vAxis: e.target.value })
                              }
                              className={cn(
                                inputBase,
                                "w-[34px] h-[20px] px-0.5 text-center text-[10.5px]"
                              )}
                            />
                            <span className="text-[11px] font-bold text-[#4a5568]">&deg;</span>
                          </span>

                          <span className="absolute top-[52%] -right-2 -translate-y-1/2 inline-flex items-center gap-0.5 z-10">
                            <input
                              type="text"
                              value={val.hAxis}
                              disabled={readOnly}
                              placeholder="180"
                              aria-label="Horizontal axis degrees"
                              onChange={(e) =>
                                updateRetinoEye(idx, eye, { hAxis: e.target.value })
                              }
                              className={cn(
                                inputBase,
                                "w-[34px] h-[20px] px-0.5 text-center text-[10.5px]"
                              )}
                            />
                            <span className="text-[11px] font-bold text-[#4a5568]">&deg;</span>
                          </span>
                        </div>

                        {/* Method */}
                        <div className="flex flex-col gap-0.5 min-w-[120px]">
                          <label className="text-[10.5px] font-semibold text-[#6c7a89]">
                            Method
                          </label>
                          <select
                            value={val.method}
                            disabled={readOnly}
                            onChange={(e) =>
                              updateRetinoEye(idx, eye, { method: e.target.value })
                            }
                            className={selectBase}
                          >
                            <option value="">-Select-</option>
                            {RETINO_METHODS.map((o) => (
                              <option key={o} value={o}>{o}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Converted Sph / Cyl / Axis */}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#4a5568] text-center mb-0.5">
                            Sph
                          </label>
                          <input
                            type="text"
                            value={val.sph}
                            disabled={readOnly}
                            onChange={(e) => updateRetinoEye(idx, eye, { sph: e.target.value })}
                            className={cn(inputBase, "w-full text-center")}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#4a5568] text-center mb-0.5">
                            Cyl
                          </label>
                          <input
                            type="text"
                            value={val.cyl}
                            disabled={readOnly}
                            onChange={(e) => updateRetinoEye(idx, eye, { cyl: e.target.value })}
                            className={cn(inputBase, "w-full text-center")}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#4a5568] text-center mb-0.5">
                            Axis
                          </label>
                          <input
                            type="text"
                            value={val.axis}
                            disabled={readOnly}
                            onChange={(e) => updateRetinoEye(idx, eye, { axis: e.target.value })}
                            className={cn(inputBase, "w-full text-center")}
                          />
                        </div>
                      </div>

                      <input
                        type="text"
                        value={val.notes}
                        disabled={readOnly}
                        placeholder="Notes"
                        onChange={(e) => updateRetinoEye(idx, eye, { notes: e.target.value })}
                        className={cn(inputBase, "w-full")}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </EmrSection>

      {/* SECTION 4: FINAL SUBJECTIVE REFRACTION */}
      <EmrSection title="Final Subjective Refraction">
        {renderRefractionMatrix("fsr", formData.fsrRe, formData.fsrLe, (eye, patch) => {
          const field = eye === "re" ? "fsrRe" : "fsrLe";
          onChange({ ...formData, [field]: { ...formData[field], ...patch } });
        })}
      </EmrSection>

      {/* SECTION 5: GLASSES PRESCRIBED */}
      <EmrSection
        title="Glasses Prescribed"
        leftExtras={
          <button
            type="button"
            disabled={readOnly}
            onClick={handleCopyFsrToGp}
            title="Copy from Final Subjective Refraction"
            aria-label="Copy from Final Subjective Refraction"
            className="h-5 w-5 rounded-[3px] border border-white/40 bg-white/15 text-[11px] font-bold text-white flex items-center justify-center hover:bg-white/25 disabled:opacity-40 cursor-pointer"
          >
            R
          </button>
        }
        rightExtras={
          <button
            type="button"
            onClick={() =>
              onChange({
                ...formData,
                intermediateVisionOpen: !formData.intermediateVisionOpen,
              })
            }
            className="rounded-[3px] border border-white/40 bg-white/15 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-white/25 cursor-pointer"
          >
            Intermediate Vision
          </button>
        }
      >
        {renderRefractionMatrix("gp", formData.gpRe, formData.gpLe, (eye, patch) => {
          const field = eye === "re" ? "gpRe" : "gpLe";
          onChange({ ...formData, [field]: { ...formData[field], ...patch } });
        })}

        {formData.intermediateVisionOpen ? (
          <div className="mt-2.5 rounded-[3px] border border-dashed border-[#6b8cae] bg-[#f0f5fa] p-2 space-y-1.5">
            <div className="text-[11.5px] font-bold text-[#2c435b]">
              Intermediate Vision Prescription / Notes (Optional)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[11px] font-medium text-[#4a5568]">RE Add:</label>
              <input
                type="text"
                value={formData.ivReAdd}
                disabled={readOnly}
                placeholder="e.g. +1.25"
                onChange={(e) => onChange({ ...formData, ivReAdd: e.target.value })}
                className={cn(inputBase, "w-20 text-center")}
              />
              <label className="text-[11px] font-medium text-[#4a5568]">LE Add:</label>
              <input
                type="text"
                value={formData.ivLeAdd}
                disabled={readOnly}
                placeholder="e.g. +1.25"
                onChange={(e) => onChange({ ...formData, ivLeAdd: e.target.value })}
                className={cn(inputBase, "w-20 text-center")}
              />
              <label className="text-[11px] font-medium text-[#4a5568]">
                Working Distance (cm):
              </label>
              <input
                type="text"
                value={formData.ivWorkingDistanceCm}
                disabled={readOnly}
                placeholder="60"
                onChange={(e) =>
                  onChange({ ...formData, ivWorkingDistanceCm: e.target.value })
                }
                className={cn(inputBase, "w-14 text-center")}
              />
              <input
                type="text"
                value={formData.ivNotes}
                disabled={readOnly}
                placeholder="Intermediate vision remarks (e.g., computer use)"
                onChange={(e) => onChange({ ...formData, ivNotes: e.target.value })}
                className={cn(inputBase, "flex-1 min-w-[180px]")}
              />
            </div>
          </div>
        ) : null}
      </EmrSection>

      {/* SECTION 6: REMARKS (OPTICAL & DISPENSING SPECIFICATIONS) */}
      <EmrSection title="Remarks">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
          <div className="space-y-1.5">
            {[
              { label: "Lens Material", key: "lensMaterial", options: LENS_MATERIAL_OPTIONS },
              { label: "Lens Type", key: "lensType", options: LENS_TYPE_OPTIONS },
              { label: "Lens Tint", key: "lensTint", options: LENS_TINT_OPTIONS },
              { label: "Lens Surface Coating", key: "lensSurfaceCoating", options: LENS_COATING_OPTIONS },
            ].map((row) => (
              <div key={row.key} className="grid grid-cols-[132px_1fr] items-center gap-2">
                <label className="text-[11.5px] font-semibold text-[#4a5568]">
                  {row.label}
                </label>
                <select
                  value={formData[row.key as keyof RefractionData] as string}
                  disabled={readOnly}
                  onChange={(e) =>
                    onChange({ ...formData, [row.key]: e.target.value })
                  }
                  className={cn(selectBase, "w-full")}
                >
                  <option value="">-Select-</option>
                  {row.options.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            {[
              { label: "Mode of wear", key: "modeOfWear", options: MODE_OF_WEAR_OPTIONS },
              { label: "Frame Material", key: "frameMaterial", options: FRAME_MATERIAL_OPTIONS },
              { label: "Speciality Lens", key: "specialityLens", options: SPECIALITY_LENS_OPTIONS },
              { label: "Special Instruction", key: "specialInstruction", options: SPECIAL_INSTRUCTION_OPTIONS },
            ].map((row) => (
              <div key={row.key} className="grid grid-cols-[132px_1fr] items-center gap-2">
                <label className="text-[11.5px] font-semibold text-[#4a5568]">
                  {row.label}
                </label>
                <select
                  value={formData[row.key as keyof RefractionData] as string}
                  disabled={readOnly}
                  onChange={(e) =>
                    onChange({ ...formData, [row.key]: e.target.value })
                  }
                  className={cn(selectBase, "w-full")}
                >
                  <option value="">-Select-</option>
                  {row.options.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="md:col-span-2 lg:col-span-1 flex flex-col gap-1">
            <label className="text-[11.5px] font-semibold text-[#4a5568]">Remarks</label>
            <textarea
              value={formData.dispensingRemarks}
              disabled={readOnly}
              placeholder="Enter optical or dispensing remarks..."
              onChange={(e) =>
                onChange({ ...formData, dispensingRemarks: e.target.value })
              }
              className={cn(inputBase, "w-full flex-1 min-h-[104px] py-1.5 resize-y")}
            />
          </div>
        </div>
      </EmrSection>

      {/* SECTION 7: FORM UTILITIES (Diagnosis & Reset) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#c5ced8] bg-[#f4f6f9] px-3 py-2">
        <div className="flex items-center gap-2 text-xs text-[#4a5568]">
          {formData.refractionDiagnosis ? (
            <span className="inline-flex items-center gap-1 rounded bg-white border border-[#c5ced8] px-2 py-0.5 font-semibold text-[#2c435b]">
              <Stethoscope className="h-3 w-3 text-[#2b6cb0]" />
              Diagnosis: {formData.refractionDiagnosis}
            </span>
          ) : (
            <span className="text-[11px] text-[#6c7a89]">
              Use Save / Finalize below to store this Refraction workup in the patient chart.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDiagnosisOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#aeb9c6] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#1f2933] hover:bg-[#e6ecf2] cursor-pointer"
          >
            <Stethoscope className="h-3.5 w-3.5 text-[#2b6cb0]" />
            Refraction Diagnosis
          </button>
          {!readOnly ? (
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#feb2b2] bg-[#fff5f5] px-2.5 py-1 text-[11.5px] font-medium text-[#c53030] hover:bg-[#fed7d7] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Values
            </button>
          ) : null}
        </div>
      </div>

      {/* Ishihara Color Vision Modal */}
      <Dialog open={ishiharaOpen} onOpenChange={setIshiharaOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-[#2c435b]">
              <Eye className="h-4 w-4 text-[#2b6cb0]" />
              Ishihara Color Vision Test
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <p className="text-slate-600">
              Record Ishihara pseudoisochromatic plate reading scores for each eye.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  RE Plates Read
                </label>
                <input
                  type="text"
                  value={formData.ishiharaRe}
                  disabled={readOnly}
                  placeholder="e.g. 21/21"
                  onChange={(e) => onChange({ ...formData, ishiharaRe: e.target.value })}
                  className={cn(inputBase, "w-full h-8")}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  LE Plates Read
                </label>
                <input
                  type="text"
                  value={formData.ishiharaLe}
                  disabled={readOnly}
                  placeholder="e.g. 21/21"
                  onChange={(e) => onChange({ ...formData, ishiharaLe: e.target.value })}
                  className={cn(inputBase, "w-full h-8")}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" size="sm" onClick={() => setIshiharaOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Refraction Diagnosis Modal */}
      <Dialog open={diagnosisOpen} onOpenChange={setDiagnosisOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-[#2c435b]">
              <Stethoscope className="h-4 w-4 text-[#2b6cb0]" />
              Refraction Diagnosis
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Provisional Refractive Diagnosis
              </label>
              <select
                value={formData.refractionDiagnosis}
                disabled={readOnly}
                onChange={(e) =>
                  onChange({ ...formData, refractionDiagnosis: e.target.value })
                }
                className={cn(selectBase, "w-full h-8")}
              >
                <option value="">-Select Diagnosis-</option>
                {DIAGNOSIS_OPTIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Additional Diagnostic Notes
              </label>
              <textarea
                rows={3}
                value={formData.refractionDiagnosisNotes}
                disabled={readOnly}
                placeholder="Additional diagnostic notes..."
                onChange={(e) =>
                  onChange({ ...formData, refractionDiagnosisNotes: e.target.value })
                }
                className={cn(inputBase, "w-full py-1.5 min-h-[72px] resize-y")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" size="sm" onClick={() => setDiagnosisOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Values Confirmation Modal */}
      <Dialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-[#2c435b]">
              Reset Refraction Form
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 py-2">
            Are you sure you want to clear all entered values on this Refraction form?
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setResetConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmReset}
              className="bg-[#c53030] hover:bg-red-700 text-white"
            >
              Reset Form
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
