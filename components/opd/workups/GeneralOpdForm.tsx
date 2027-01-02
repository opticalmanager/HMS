"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Plus, X, FileText, ArrowUpRight } from "lucide-react";
import {
  DEFAULT_GENERAL_INVESTIGATIONS,
  type GeneralOpdData,
} from "@/lib/validations/opd-workup";
import {
  FormSection,
  FieldLabel,
  CompactInput,
  CompactTextarea,
  RemoveRowButton,
} from "./ClinicalFormPrimitives";
import { cn } from "@/lib/utils";
import { useOpdFieldHighlight, useOpdHighlightPrefix } from "./OpdAiHighlightContext";
import {
  HISTORY_CHECKBOX_ITEMS,
  INVESTIGATION_SUGGESTIONS,
  NEAR_VA_OPTIONS,
} from "@/lib/opd/workup-options";

interface GeneralOpdFormProps {
  data: GeneralOpdData;
  onChange: (next: GeneralOpdData) => void;
  readOnly?: boolean;
  patientName?: string;
  patientAge?: string | number;
  patientGender?: string;
  patientPlace?: string;
  consultationDate?: string;
  onOpenElaboratedHistorySheet?: () => void;
}

const HISTORY_FIELDS = ["historyChecklist", "historyDetails", "customHistoryItems"];

const EXTRA_HISTORY_SUGGESTIONS = [
  "Allergy",
  "Asthma",
  "Glaucoma",
  "Cataract",
  "Cardiac",
  "Spectacles",
  "Contact Lens",
  "Family H/O",
] as const;

const DISTANCE_VA_CHIPS = [
  "6/6",
  "6/6p",
  "6/9",
  "6/9p",
  "6/12",
  "6/18",
  "6/24",
  "6/36",
  "6/60",
  "CF 3m",
  "CF 1m",
  "HM+",
  "PL+",
] as const;

const SPH_POWER_CHIPS = [
  "Plano",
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
  "-4.00",
  "+0.25",
  "+0.50",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+2.00",
  "+2.50",
] as const;

const CYL_POWER_CHIPS = [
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

const AXIS_CHIPS = [
  "180",
  "90",
  "10",
  "20",
  "30",
  "45",
  "60",
  "80",
  "100",
  "120",
  "135",
  "170",
] as const;

const ADD_POWER_CHIPS = [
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
  "+3.25",
  "+3.50",
] as const;

const EMPTY_UNAIDED: GeneralOpdData["unaided"] = {
  odDistance: "",
  odPh: "",
  odNear: "",
  osDistance: "",
  osPh: "",
  osNear: "",
};

const EMPTY_AIDED_PGP: GeneralOpdData["aidedPgp"] = {
  odSph: "",
  odCyl: "",
  odAxis: "",
  odVa: "",
  osSph: "",
  osCyl: "",
  osAxis: "",
  osVa: "",
  addPower: "",
  addVa: "",
  wfdt: "",
  coverTest: "",
  stereoacuity: "",
  pupillaryResponse: "",
};

const EMPTY_PRESCRIPTION: GeneralOpdData["prescription"] = {
  odSph: "",
  odCyl: "",
  odAxis: "",
  odBcva: "",
  osSph: "",
  osCyl: "",
  osAxis: "",
  osBcva: "",
  addPower: "",
  addBcva: "",
};

function PadCellInput({
  value,
  onChange,
  placeholder,
  disabled,
  suggestions,
  pickerTitle,
  columns = 4,
  fieldPath,
  className,
  onCommit,
  onEnter,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  suggestions?: readonly string[];
  pickerTitle?: string;
  columns?: 2 | 3 | 4;
  fieldPath?: string;
  className?: string;
  /** The person is done with this cell: they left it or pressed Enter. */
  onCommit?: () => void;
  /** Replaces what Enter does by default. */
  onEnter?: () => void;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [rect, setRect] = React.useState<{
    left: number;
    top: number;
    openUp: boolean;
  } | null>(null);

  const filteredSuggestions = React.useMemo(() => {
    if (!suggestions || suggestions.length === 0) return [];
    const q = value.trim().toLowerCase();
    if (!q) return [...suggestions];
    const matches = suggestions.filter((s) => s.toLowerCase().includes(q));
    return matches.length > 0 ? matches : [...suggestions];
  }, [suggestions, value]);

  const updatePos = React.useCallback(() => {
    const el = inputRef.current;
    if (!el || typeof window === "undefined") return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < 210 && r.top > 210;
    const popoverWidth = columns === 2 ? 250 : 232;
    const clampedLeft = Math.min(
      Math.max(8, r.left),
      Math.max(8, window.innerWidth - popoverWidth - 12)
    );
    setRect({
      left: clampedLeft,
      top: openUp ? r.top - 4 : r.bottom + 4,
      openUp,
    });
  }, [columns]);

  React.useEffect(() => {
    if (!open) return;
    const onMove = () => updatePos();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, updatePos]);

  const gridColsClass =
    columns === 2
      ? "grid-cols-2 w-[250px]"
      : columns === 3
        ? "grid-cols-3 w-[224px]"
        : "grid-cols-4 w-[240px]";

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        data-eva-field={fieldPath}
        data-eva-highlighted={isHighlighted ? "true" : undefined}
        value={value}
        onFocus={() => {
          if (disabled || !suggestions?.length) return;
          updatePos();
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 140);
          onCommit?.();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === "Tab") {
            setOpen(false);
          } else if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            e.stopPropagation();
            onEnter();
          }
        }}
        onChange={(e) => {
          clear();
          onChange(e.target.value);
          if (!disabled && suggestions?.length) {
            updatePos();
            setOpen(true);
          }
        }}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        className={cn(
          "h-8 w-full bg-transparent px-2 text-xs text-slate-900 caret-slate-900 placeholder:text-slate-400 focus:bg-blue-50/40 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500 disabled:cursor-not-allowed disabled:text-slate-500 tabular-nums",
          isHighlighted && "bg-indigo-50/60 ring-2 ring-inset ring-indigo-400/50",
          className
        )}
      />

      {typeof document !== "undefined" &&
        open &&
        rect &&
        filteredSuggestions.length > 0 &&
        createPortal(
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: rect.left,
              top: rect.openUp ? undefined : rect.top,
              bottom: rect.openUp ? window.innerHeight - rect.top : undefined,
              zIndex: 9999,
              pointerEvents: "auto",
            }}
            className="pointer-events-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
          >
            {pickerTitle ? (
              <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                <span>{pickerTitle}</span>
                {value.trim() ? (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      clear();
                      onChange("");
                    }}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer normal-case font-medium"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            ) : null}
            <div
              // Keeps the picker open while its scrollbar is used.
              onMouseDown={(e) => e.preventDefault()}
              className={cn("grid max-h-[180px] gap-1 overflow-y-auto", gridColsClass)}
            >
              {filteredSuggestions.map((opt) => {
                const isSelected = value.trim().toLowerCase() === opt.toLowerCase();
                return (
                  <button
                    key={opt}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      clear();
                      onChange(opt);
                      setOpen(false);
                    }}
                    className={cn(
                      "rounded-md border px-1.5 py-1 text-[11px] font-medium tabular-nums transition-colors cursor-pointer truncate",
                      isSelected
                        ? "border-blue-500 bg-blue-50 text-blue-700 font-bold"
                        : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700"
                    )}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export function GeneralOpdForm({
  data,
  onChange,
  readOnly,
  patientName,
  patientAge,
  patientGender,
  patientPlace,
  consultationDate,
  onOpenElaboratedHistorySheet,
}: GeneralOpdFormProps) {
  const historyChecklist = data.historyChecklist ?? [];
  const historyFilled = useOpdHighlightPrefix(HISTORY_FIELDS);
  const customHistoryItems = React.useMemo(
    () => data.customHistoryItems ?? [],
    [data.customHistoryItems]
  );
  const historyDetails = data.historyDetails ?? {};
  const unaided = data.unaided ?? EMPTY_UNAIDED;
  const aidedPgp = data.aidedPgp ?? EMPTY_AIDED_PGP;
  const prescription = data.prescription ?? EMPTY_PRESCRIPTION;
  // There is always an empty row to click on, so nobody has to add one first.
  const investigations = [...(data.investigations ?? [])];
  while (
    investigations.length < DEFAULT_GENERAL_INVESTIGATIONS.length ||
    (!readOnly && investigations.at(-1)?.name?.trim())
  ) {
    investigations.push({ checked: false, name: "" });
  }
  const orderedCount = investigations.filter((row) => row.checked && row.name?.trim()).length;
  const investigationsRef = React.useRef<HTMLDivElement>(null);

  // Stays open while someone is editing, also after they empty both boxes.
  const [keepFindings, setKeepFindings] = React.useState(false);
  const showFindings =
    keepFindings || Boolean(data.ocularExamination?.trim() || data.diagnosisSummary?.trim());

  const [newHistoryName, setNewHistoryName] = React.useState("");
  const [expandedDetailItem, setExpandedDetailItem] = React.useState<string | null>(null);
  const [detailDrafts, setDetailDrafts] = React.useState<Record<string, string>>({});

  const allHistoryItems = React.useMemo(() => {
    const merged: string[] = [...HISTORY_CHECKBOX_ITEMS];
    const seen = new Set(merged.map((x) => x.toLowerCase()));
    for (const custom of customHistoryItems) {
      const trimmed = custom.trim();
      if (trimmed && !seen.has(trimmed.toLowerCase())) {
        seen.add(trimmed.toLowerCase());
        merged.push(trimmed);
      }
    }
    return merged;
  }, [customHistoryItems]);

  const toggleHistoryItem = (item: string) => {
    if (readOnly) return;
    const exists = historyChecklist.includes(item);
    const nextChecklist = exists
      ? historyChecklist.filter((x) => x !== item)
      : [...historyChecklist, item];
    onChange({
      ...data,
      historyChecklist: nextChecklist,
    });
    if (!exists && item === "Surgery") {
      setExpandedDetailItem(item);
    } else if (exists && expandedDetailItem === item) {
      setExpandedDetailItem(null);
    }
  };

  const handleAddCustomHistoryItem = (rawName?: string) => {
    if (readOnly) return;
    const candidate = (rawName ?? newHistoryName).trim();
    if (!candidate) return;

    const existingMatch = allHistoryItems.find(
      (item) => item.toLowerCase() === candidate.toLowerCase()
    );
    const targetName = existingMatch ?? candidate;

    const nextCustom = existingMatch
      ? customHistoryItems
      : [...customHistoryItems, targetName];
    const nextChecklist = historyChecklist.includes(targetName)
      ? historyChecklist
      : [...historyChecklist, targetName];

    onChange({
      ...data,
      customHistoryItems: nextCustom,
      historyChecklist: nextChecklist,
    });
    setNewHistoryName("");
    setExpandedDetailItem(targetName);
  };

  const handleRemoveCustomHistoryItem = (item: string) => {
    if (readOnly) return;
    const nextDetails = { ...historyDetails };
    delete nextDetails[item];
    onChange({
      ...data,
      customHistoryItems: customHistoryItems.filter((x) => x !== item),
      historyChecklist: historyChecklist.filter((x) => x !== item),
      historyDetails: nextDetails,
    });
    if (expandedDetailItem === item) {
      setExpandedDetailItem(null);
    }
  };

  const handleAddHistorySubEntry = (item: string) => {
    if (readOnly) return;
    const draft = (detailDrafts[item] ?? "").trim();
    if (!draft) return;
    const currentList = historyDetails[item] ?? [];
    const nextChecklist = historyChecklist.includes(item)
      ? historyChecklist
      : [...historyChecklist, item];

    onChange({
      ...data,
      historyChecklist: nextChecklist,
      historyDetails: {
        ...historyDetails,
        [item]: [...currentList, draft],
      },
    });
    setDetailDrafts((prev) => ({ ...prev, [item]: "" }));
  };

  const handleRemoveHistorySubEntry = (item: string, entryIdx: number) => {
    if (readOnly) return;
    const currentList = historyDetails[item] ?? [];
    const nextList = currentList.filter((_, i) => i !== entryIdx);
    const nextDetails = { ...historyDetails };
    if (nextList.length > 0) {
      nextDetails[item] = nextList;
    } else {
      delete nextDetails[item];
    }
    onChange({
      ...data,
      historyDetails: nextDetails,
    });
  };

  const updateUnaided = (patch: Partial<GeneralOpdData["unaided"]>) => {
    onChange({
      ...data,
      unaided: { ...unaided, ...patch },
    });
  };

  const updateAidedPgp = (patch: Partial<GeneralOpdData["aidedPgp"]>) => {
    onChange({
      ...data,
      aidedPgp: { ...aidedPgp, ...patch },
    });
  };

  const updatePrescription = (patch: Partial<GeneralOpdData["prescription"]>) => {
    onChange({
      ...data,
      prescription: { ...prescription, ...patch },
    });
  };

  const updateInvestigationRow = (
    idx: number,
    patch: { checked?: boolean; name?: string }
  ) => {
    const next = investigations.map((row, i) =>
      i === idx ? { ...row, ...patch } : row
    );
    onChange({ ...data, investigations: next });
  };

  const focusInvestigation = (idx: number) =>
    investigationsRef.current
      ?.querySelectorAll<HTMLInputElement>('input[type="text"]')
      [idx]?.focus();

  const isRepeatedInvestigation = (idx: number) => {
    const key = investigations[idx]?.name?.trim().toLowerCase();
    return (
      Boolean(key) &&
      investigations.some((row, i) => i !== idx && row.name?.trim().toLowerCase() === key)
    );
  };

  const clearRepeatedInvestigation = (idx: number) => {
    if (readOnly || !isRepeatedInvestigation(idx)) return;
    toast.info(`${investigations[idx].name.trim()} is already in the list.`);
    updateInvestigationRow(idx, { checked: false, name: "" });
  };

  const removeInvestigationRow = (idx: number) => {
    if (readOnly) return;
    onChange({
      ...data,
      investigations: investigations.filter((_, i) => i !== idx),
    });
  };

  const isOthersChecked =
    historyChecklist.includes("Others") || Boolean(data.historyOthers?.trim());

  return (
    <div className="space-y-3">
      {/* Top Referral & Patient Strip (mirrors Ref by / Name / Place / Age / Gender / Date) */}
      <FormSection
        title="General OPD Sheet"
        subtitle="Referral details, clinical history, unaided/aided (PGP) vision, ocular screening, optical Rx & advice"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pb-1 border-b border-slate-200">
          <div className="lg:col-span-3">
            <FieldLabel>Ref by:</FieldLabel>
            <CompactInput
              fieldPath="referredBy"
              value={data.referredBy ?? ""}
              onChange={(v) => onChange({ ...data, referredBy: v })}
              placeholder="Referring doctor / source..."
              disabled={readOnly}
            />
          </div>
          <div className="lg:col-span-3">
            <FieldLabel>Name:</FieldLabel>
            <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 flex items-center text-xs font-semibold text-slate-800 truncate">
              {patientName || "—"}
            </div>
          </div>
          <div className="lg:col-span-2">
            <FieldLabel>Place:</FieldLabel>
            <CompactInput
              fieldPath="place"
              value={data.place ?? ""}
              onChange={(v) => onChange({ ...data, place: v })}
              placeholder={patientPlace || "City / Area"}
              disabled={readOnly}
            />
          </div>
          <div className="lg:col-span-1">
            <FieldLabel>Age:</FieldLabel>
            <div className="h-8 px-2 rounded-md border border-slate-200 bg-slate-50 flex items-center text-xs font-medium text-slate-700 tabular-nums">
              {patientAge !== undefined && patientAge !== "" ? `${patientAge}Y` : "—"}
            </div>
          </div>
          <div className="lg:col-span-1">
            <FieldLabel>Gender:</FieldLabel>
            <div className="h-8 px-2 rounded-md border border-slate-200 bg-slate-50 flex items-center text-xs font-medium text-slate-700 uppercase">
              {patientGender || "—"}
            </div>
          </div>
          <div className="lg:col-span-2">
            <FieldLabel>Date:</FieldLabel>
            <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 flex items-center text-xs font-medium text-slate-700 tabular-nums">
              {consultationDate || new Date().toISOString().slice(0, 10)}
            </div>
          </div>
        </div>

        {/* Main 2-Column Pad Body (4:8 split matching physical clinical sheet) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          {/* LEFT COLUMN (4 cols): C/O, H/O checklist, INVESTIGATIONS */}
          <div className="lg:col-span-4 space-y-4 lg:border-r lg:border-slate-200 lg:pr-4">
            {/* C/O: Chief Complaints */}
            <div>
              <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800">
                C/O:
              </FieldLabel>
              <CompactTextarea
                fieldPath="chiefComplaint"
                value={data.chiefComplaint ?? ""}
                onChange={(v) => onChange({ ...data, chiefComplaint: v })}
                placeholder="Chief complaints, onset, duration, laterality..."
                disabled={readOnly}
                rows={4}
              />
            </div>

            {/* H/O: Medical & Ocular History Checklist + Sub-entries + Add More */}
            <div>
              <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800">
                H/O:
              </FieldLabel>
              <div
                data-eva-field="historyChecklist"
                className={cn(
                  "rounded-lg border border-slate-200/90 bg-slate-50/50 p-2.5 space-y-1.5",
                  historyFilled && "ring-2 ring-indigo-400/40 border-indigo-400"
                )}
              >
                {allHistoryItems.map((item) => {
                  const checked = historyChecklist.includes(item);
                  const isCustom = !HISTORY_CHECKBOX_ITEMS.includes(
                    item as (typeof HISTORY_CHECKBOX_ITEMS)[number]
                  );
                  const subEntries = historyDetails[item] ?? [];
                  const showDetailBox =
                    checked &&
                    (expandedDetailItem === item ||
                      (item === "Surgery" && subEntries.length === 0));

                  return (
                    <div key={item} className="space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <label
                          className={cn(
                            "flex items-center gap-2 text-xs font-medium text-slate-700 select-none min-w-0",
                            !readOnly && "cursor-pointer hover:text-slate-950"
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={readOnly}
                            onChange={() => toggleHistoryItem(item)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                          />
                          <span
                            className={cn(
                              "truncate",
                              checked && "font-semibold text-slate-900"
                            )}
                          >
                            {item}
                          </span>
                          {subEntries.length > 0 ? (
                            <span className="rounded-full bg-blue-100 px-1.5 py-0 text-[10px] font-bold text-blue-700">
                              {subEntries.length}
                            </span>
                          ) : null}
                        </label>

                        <div className="flex items-center gap-1 shrink-0">
                          {checked && !readOnly ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDetailItem((prev) =>
                                  prev === item ? null : item
                                )
                              }
                              title={`Add details inside ${item}`}
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 bg-blue-50/90 border border-blue-200 hover:bg-blue-100 cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                              Add
                            </button>
                          ) : null}
                          {isCustom && !readOnly ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomHistoryItem(item)}
                              title={`Remove ${item}`}
                              className="rounded p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {subEntries.length > 0 ? (
                        <div className="ml-5 space-y-1">
                          {subEntries.map((entry, idx) => (
                            <div
                              key={`${item}-${idx}`}
                              className="flex items-center justify-between gap-1.5 rounded-md border border-blue-100 bg-white px-2 py-1 text-[11px] text-slate-700"
                            >
                              <span className="truncate">{entry}</span>
                              {!readOnly ? (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveHistorySubEntry(item, idx)}
                                  aria-label={`Remove ${entry}`}
                                  className="text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {showDetailBox && !readOnly ? (
                        <div className="ml-5 flex items-center gap-1">
                          <input
                            type="text"
                            value={detailDrafts[item] ?? ""}
                            onChange={(e) =>
                              setDetailDrafts((prev) => ({
                                ...prev,
                                [item]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddHistorySubEntry(item);
                              }
                            }}
                            placeholder={
                              item === "Surgery"
                                ? "e.g. RE Cataract (2022), LASIK..."
                                : `Add detail inside ${item}...`
                            }
                            className="h-7 flex-1 min-w-0 rounded border border-blue-200 bg-white px-2 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddHistorySubEntry(item)}
                            className="h-7 rounded bg-blue-600 px-2 text-[10px] font-semibold text-white hover:bg-blue-700 cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                <div className="pt-0.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <label
                      className={cn(
                        "flex items-center gap-2 text-xs font-medium text-slate-700 select-none",
                        !readOnly && "cursor-pointer hover:text-slate-950"
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={isOthersChecked}
                        disabled={readOnly}
                        onChange={() => toggleHistoryItem("Others")}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className={isOthersChecked ? "font-semibold text-slate-900" : ""}>
                        Others:
                      </span>
                    </label>
                    {isOthersChecked && !readOnly ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDetailItem((prev) =>
                            prev === "Others" ? null : "Others"
                          )
                        }
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 bg-blue-50/90 border border-blue-200 hover:bg-blue-100 cursor-pointer"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        Add
                      </button>
                    ) : null}
                  </div>
                  {isOthersChecked ? (
                    <div className="ml-5 space-y-1.5">
                      <CompactInput
                        fieldPath="historyOthers"
                        value={data.historyOthers ?? ""}
                        onChange={(v) => {
                          const nextList =
                            v.trim() && !historyChecklist.includes("Others")
                              ? [...historyChecklist, "Others"]
                              : historyChecklist;
                          onChange({
                            ...data,
                            historyChecklist: nextList,
                            historyOthers: v,
                          });
                        }}
                        placeholder="Specify other history..."
                        disabled={readOnly}
                      />
                      {(historyDetails.Others ?? []).map((entry, idx) => (
                        <div
                          key={`Others-${idx}`}
                          className="flex items-center justify-between gap-1.5 rounded-md border border-blue-100 bg-white px-2 py-1 text-[11px] text-slate-700"
                        >
                          <span className="truncate">{entry}</span>
                          {!readOnly ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveHistorySubEntry("Others", idx)}
                              className="text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          ) : null}
                        </div>
                      ))}
                      {expandedDetailItem === "Others" && !readOnly ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={detailDrafts.Others ?? ""}
                            onChange={(e) =>
                              setDetailDrafts((prev) => ({
                                ...prev,
                                Others: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddHistorySubEntry("Others");
                              }
                            }}
                            placeholder="Add another item under Others..."
                            className="h-7 flex-1 min-w-0 rounded border border-blue-200 bg-white px-2 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddHistorySubEntry("Others")}
                            className="h-7 rounded bg-blue-600 px-2 text-[10px] font-semibold text-white hover:bg-blue-700 cursor-pointer shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Add more custom H/O condition */}
                {!readOnly ? (
                  <div className="pt-2 mt-1 border-t border-slate-200/80 flex items-center gap-1.5">
                    <div className="flex-1 min-w-0 rounded border border-slate-200 bg-white overflow-hidden">
                      <PadCellInput
                        value={newHistoryName}
                        onChange={setNewHistoryName}
                        suggestions={EXTRA_HISTORY_SUGGESTIONS}
                        pickerTitle="Common H/O Conditions"
                        columns={2}
                        placeholder="+ Add more H/O condition..."
                        className="h-7 px-2 text-[11px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddCustomHistoryItem()}
                      disabled={!newHistoryName.trim()}
                      className="h-7 rounded border border-blue-300 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-45 cursor-pointer shrink-0"
                    >
                      + Add
                    </button>
                  </div>
                ) : null}

                {onOpenElaboratedHistorySheet ? (
                  <div className="pt-2 mt-1 border-t border-slate-200/80">
                    <button
                      type="button"
                      onClick={onOpenElaboratedHistorySheet}
                      className="w-full h-8 rounded-lg border border-blue-300 bg-blue-50/80 hover:bg-blue-100/80 text-blue-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span>Elaborated History Sheet</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            {/* INVESTIGATIONS: click a row to pick a test */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-0">
                  INVESTIGATIONS:
                </FieldLabel>
                {orderedCount > 0 ? (
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                    {orderedCount} ordered
                  </span>
                ) : null}
              </div>
              <div
                ref={investigationsRef}
                className="rounded-lg border border-slate-200/90 bg-slate-50/40 p-2 space-y-1.5"
              >
                {investigations.map((row, idx) => {
                  const hasName = Boolean(row.name?.trim());
                  const taken = investigations
                    .filter((_, i) => i !== idx)
                    .map((other) => other.name?.trim().toLowerCase());
                  return (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={Boolean(row.checked && hasName)}
                        disabled={readOnly}
                        aria-label={`Order investigation ${idx + 1}`}
                        onChange={(e) =>
                          hasName
                            ? updateInvestigationRow(idx, { checked: e.target.checked })
                            : focusInvestigation(idx)
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0 cursor-pointer"
                      />
                      <div
                        className={cn(
                          "flex-1 min-w-0 rounded border bg-white overflow-hidden transition-colors",
                          row.checked && hasName ? "border-blue-300" : "border-slate-200",
                          !readOnly && "hover:border-blue-400"
                        )}
                      >
                        <PadCellInput
                          fieldPath={`investigations.${idx}.name`}
                          value={row.name ?? ""}
                          disabled={readOnly}
                          suggestions={INVESTIGATION_SUGGESTIONS.filter(
                            (name) => !taken.includes(name.toLowerCase())
                          )}
                          pickerTitle="Quick Investigation"
                          columns={2}
                          placeholder={readOnly ? "" : "Click to choose or type a test"}
                          onChange={(val) =>
                            updateInvestigationRow(idx, {
                              name: val,
                              checked: Boolean(val.trim()),
                            })
                          }
                          onCommit={() => clearRepeatedInvestigation(idx)}
                          onEnter={() => {
                            // Leaving the row clears a repeated test, so stay there for another.
                            if (isRepeatedInvestigation(idx)) clearRepeatedInvestigation(idx);
                            else if (hasName) focusInvestigation(idx + 1);
                          }}
                          className={cn("h-7 px-2", !readOnly && "cursor-pointer focus:cursor-text")}
                        />
                      </div>
                      {hasName && !readOnly ? (
                        <RemoveRowButton onClick={() => removeInvestigationRow(idx)} />
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {!readOnly ? (
                <p className="mt-1 text-[11px] text-slate-500">
                  When you save, ticked tests go to the prescription and to reception.
                </p>
              ) : null}
            </div>
          </div>

          {/* RIGHT COLUMN (8 cols): UNAIDED, AIDED (PGP) + Screeners, PRESCRIPTION + REMARKS, ADVICE */}
          <div className="lg:col-span-8 space-y-4">
            {/* 1. UNAIDED (DISTANCE | PH | NEAR for OD / OS) */}
            <div>
              <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                UNAIDED
              </FieldLabel>
              <div className="overflow-hidden rounded-lg border border-slate-300 bg-white">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-100/90 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                      <th className="w-16 px-2.5 py-1.5 text-left border-r border-slate-200">
                        Eye
                      </th>
                      <th className="px-2.5 py-1.5 text-left border-r border-slate-200">
                        DISTANCE
                      </th>
                      <th className="px-2.5 py-1.5 text-left border-r border-slate-200">
                        PH
                      </th>
                      <th className="px-2.5 py-1.5 text-left">NEAR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="px-2.5 py-1 font-bold text-blue-700 bg-blue-50/40 border-r border-slate-200">
                        OD:
                      </td>
                      <td className="p-0 border-r border-slate-200">
                        <PadCellInput
                          fieldPath="unaided.odDistance"
                          value={unaided.odDistance}
                          onChange={(v) => updateUnaided({ odDistance: v })}
                          placeholder="e.g. 6/9"
                          suggestions={DISTANCE_VA_CHIPS}
                          pickerTitle="Distance VA (OD)"
                          columns={4}
                          disabled={readOnly}
                        />
                      </td>
                      <td className="p-0 border-r border-slate-200">
                        <PadCellInput
                          fieldPath="unaided.odPh"
                          value={unaided.odPh}
                          onChange={(v) => updateUnaided({ odPh: v })}
                          placeholder="e.g. 6/6"
                          suggestions={DISTANCE_VA_CHIPS}
                          pickerTitle="Pinhole VA (OD)"
                          columns={4}
                          disabled={readOnly}
                        />
                      </td>
                      <td className="p-0">
                        <PadCellInput
                          fieldPath="unaided.odNear"
                          value={unaided.odNear}
                          onChange={(v) => updateUnaided({ odNear: v })}
                          placeholder="e.g. N6"
                          suggestions={NEAR_VA_OPTIONS}
                          pickerTitle="Near VA (OD)"
                          columns={4}
                          disabled={readOnly}
                        />
                      </td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1 font-bold text-indigo-700 bg-indigo-50/40 border-r border-slate-200">
                        OS:
                      </td>
                      <td className="p-0 border-r border-slate-200">
                        <PadCellInput
                          fieldPath="unaided.osDistance"
                          value={unaided.osDistance}
                          onChange={(v) => updateUnaided({ osDistance: v })}
                          placeholder="e.g. 6/12"
                          suggestions={DISTANCE_VA_CHIPS}
                          pickerTitle="Distance VA (OS)"
                          columns={4}
                          disabled={readOnly}
                        />
                      </td>
                      <td className="p-0 border-r border-slate-200">
                        <PadCellInput
                          fieldPath="unaided.osPh"
                          value={unaided.osPh}
                          onChange={(v) => updateUnaided({ osPh: v })}
                          placeholder="e.g. 6/6p"
                          suggestions={DISTANCE_VA_CHIPS}
                          pickerTitle="Pinhole VA (OS)"
                          columns={4}
                          disabled={readOnly}
                        />
                      </td>
                      <td className="p-0">
                        <PadCellInput
                          fieldPath="unaided.osNear"
                          value={unaided.osNear}
                          onChange={(v) => updateUnaided({ osNear: v })}
                          placeholder="e.g. N6"
                          suggestions={NEAR_VA_OPTIONS}
                          pickerTitle="Near VA (OS)"
                          columns={4}
                          disabled={readOnly}
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. AIDED (PGP) + Side Screening Grid (exact matched height) */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
              <div className="xl:col-span-7">
                <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                  AIDED (PGP)
                </FieldLabel>
                <div className="overflow-hidden rounded-lg border border-slate-300 bg-white">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-300 bg-slate-100/90 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                        <th className="w-14 px-2 py-1.5 text-left border-r border-slate-200">
                          Eye
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-200">
                          SPH
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-200">
                          CYL
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-200">
                          AXIS
                        </th>
                        <th className="px-2 py-1.5 text-center bg-slate-200/70">
                          VA
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      <tr>
                        <td className="px-2 py-1 font-bold text-blue-700 bg-blue-50/40 border-r border-slate-200">
                          OD:
                        </td>
                        <td className="p-0 border-r border-slate-200">
                          <PadCellInput
                            fieldPath="aidedPgp.odSph"
                            value={aidedPgp.odSph}
                            onChange={(v) => updateAidedPgp({ odSph: v })}
                            placeholder="+/-0.00"
                            suggestions={SPH_POWER_CHIPS}
                            pickerTitle="PGP Sphere (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-200">
                          <PadCellInput
                            fieldPath="aidedPgp.odCyl"
                            value={aidedPgp.odCyl}
                            onChange={(v) => updateAidedPgp({ odCyl: v })}
                            placeholder="-0.00"
                            suggestions={CYL_POWER_CHIPS}
                            pickerTitle="PGP Cylinder (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-200">
                          <PadCellInput
                            fieldPath="aidedPgp.odAxis"
                            value={aidedPgp.odAxis}
                            onChange={(v) => updateAidedPgp({ odAxis: v })}
                            placeholder="0-180°"
                            suggestions={AXIS_CHIPS}
                            pickerTitle="Axis (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 bg-slate-100/80">
                          <PadCellInput
                            fieldPath="aidedPgp.odVa"
                            value={aidedPgp.odVa}
                            onChange={(v) => updateAidedPgp({ odVa: v })}
                            placeholder="6/6"
                            suggestions={DISTANCE_VA_CHIPS}
                            pickerTitle="Aided VA (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1 font-bold text-indigo-700 bg-indigo-50/40 border-r border-slate-200">
                          OS:
                        </td>
                        <td className="p-0 border-r border-slate-200">
                          <PadCellInput
                            fieldPath="aidedPgp.osSph"
                            value={aidedPgp.osSph}
                            onChange={(v) => updateAidedPgp({ osSph: v })}
                            placeholder="+/-0.00"
                            suggestions={SPH_POWER_CHIPS}
                            pickerTitle="PGP Sphere (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-200">
                          <PadCellInput
                            fieldPath="aidedPgp.osCyl"
                            value={aidedPgp.osCyl}
                            onChange={(v) => updateAidedPgp({ osCyl: v })}
                            placeholder="-0.00"
                            suggestions={CYL_POWER_CHIPS}
                            pickerTitle="PGP Cylinder (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-200">
                          <PadCellInput
                            fieldPath="aidedPgp.osAxis"
                            value={aidedPgp.osAxis}
                            onChange={(v) => updateAidedPgp({ osAxis: v })}
                            placeholder="0-180°"
                            suggestions={AXIS_CHIPS}
                            pickerTitle="Axis (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 bg-slate-100/80">
                          <PadCellInput
                            fieldPath="aidedPgp.osVa"
                            value={aidedPgp.osVa}
                            onChange={(v) => updateAidedPgp({ osVa: v })}
                            placeholder="6/6"
                            suggestions={DISTANCE_VA_CHIPS}
                            pickerTitle="Aided VA (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1 font-bold text-slate-700 bg-slate-100 border-r border-slate-200">
                          Add
                        </td>
                        <td colSpan={3} className="p-0 border-r border-slate-200 bg-slate-50/60">
                          <PadCellInput
                            fieldPath="aidedPgp.addPower"
                            value={aidedPgp.addPower}
                            onChange={(v) => updateAidedPgp({ addPower: v })}
                            placeholder="Near Add (e.g. +1.50)"
                            suggestions={ADD_POWER_CHIPS}
                            pickerTitle="PGP Near Add"
                            columns={4}
                            disabled={readOnly}
                            className="text-center"
                          />
                        </td>
                        <td className="p-0 bg-slate-100/80">
                          <PadCellInput
                            fieldPath="aidedPgp.addVa"
                            value={aidedPgp.addVa}
                            onChange={(v) => updateAidedPgp({ addVa: v })}
                            placeholder="N6"
                            suggestions={NEAR_VA_OPTIONS}
                            pickerTitle="Near VA"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="xl:col-span-5 flex flex-col">
                <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                  BINOCULAR &amp; PUPILLARY SCREEN
                </FieldLabel>
                <div className="flex-1 overflow-hidden rounded-lg border border-slate-300 bg-white">
                  <table className="w-full h-full border-collapse text-xs">
                    <tbody className="divide-y divide-slate-200">
                      <tr>
                        <td className="w-28 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-700 bg-slate-100/90 border-r border-slate-200 whitespace-nowrap">
                          WFDT:
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="aidedPgp.wfdt"
                            value={aidedPgp.wfdt}
                            onChange={(v) => updateAidedPgp({ wfdt: v })}
                            placeholder="4 lights / Fusion"
                            disabled={readOnly}
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="w-28 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-700 bg-slate-100/90 border-r border-slate-200 whitespace-nowrap">
                          COVER TEST:
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="aidedPgp.coverTest"
                            value={aidedPgp.coverTest}
                            onChange={(v) => updateAidedPgp({ coverTest: v })}
                            placeholder="Ortho / Phoria"
                            disabled={readOnly}
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="w-28 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-700 bg-slate-100/90 border-r border-slate-200 whitespace-nowrap">
                          STEREOACUITY:
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="aidedPgp.stereoacuity"
                            value={aidedPgp.stereoacuity}
                            onChange={(v) => updateAidedPgp({ stereoacuity: v })}
                            placeholder='e.g. 40" arc'
                            disabled={readOnly}
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="w-28 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-700 bg-slate-100/90 border-r border-slate-200 whitespace-nowrap">
                          PUPILLARY:
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="aidedPgp.pupillaryResponse"
                            value={aidedPgp.pupillaryResponse}
                            onChange={(v) => updateAidedPgp({ pupillaryResponse: v })}
                            placeholder="PERRLA / No RAPD"
                            disabled={readOnly}
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* 3. PRESCRIPTION Grid + REMARKS */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
              <div className="xl:col-span-8">
                <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                  PRESCRIPTION
                </FieldLabel>
                <div className="overflow-hidden rounded-lg border-2 border-slate-400 bg-white">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-400 bg-slate-100 text-[11px] font-bold text-slate-800">
                        <th className="w-14 px-2 py-1.5 text-center border-r border-slate-300">
                          Eye
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-300">
                          Sph
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-300">
                          Cyl
                        </th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-300">
                          Axis
                        </th>
                        <th className="px-2 py-1.5 text-center">BCVA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300">
                      <tr>
                        <td className="px-2 py-1.5 text-center font-bold text-blue-700 bg-blue-50/40 border-r border-slate-300">
                          OD
                        </td>
                        <td className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.odSph"
                            value={prescription.odSph}
                            onChange={(v) => updatePrescription({ odSph: v })}
                            placeholder="+/-0.00"
                            suggestions={SPH_POWER_CHIPS}
                            pickerTitle="Rx Sphere (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.odCyl"
                            value={prescription.odCyl}
                            onChange={(v) => updatePrescription({ odCyl: v })}
                            placeholder="-0.00"
                            suggestions={CYL_POWER_CHIPS}
                            pickerTitle="Rx Cylinder (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.odAxis"
                            value={prescription.odAxis}
                            onChange={(v) => updatePrescription({ odAxis: v })}
                            placeholder="0-180°"
                            suggestions={AXIS_CHIPS}
                            pickerTitle="Rx Axis (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="prescription.odBcva"
                            value={prescription.odBcva}
                            onChange={(v) => updatePrescription({ odBcva: v })}
                            placeholder="6/6"
                            suggestions={DISTANCE_VA_CHIPS}
                            pickerTitle="BCVA (OD)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1.5 text-center font-bold text-indigo-700 bg-indigo-50/40 border-r border-slate-300">
                          OS
                        </td>
                        <td className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.osSph"
                            value={prescription.osSph}
                            onChange={(v) => updatePrescription({ osSph: v })}
                            placeholder="+/-0.00"
                            suggestions={SPH_POWER_CHIPS}
                            pickerTitle="Rx Sphere (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.osCyl"
                            value={prescription.osCyl}
                            onChange={(v) => updatePrescription({ osCyl: v })}
                            placeholder="-0.00"
                            suggestions={CYL_POWER_CHIPS}
                            pickerTitle="Rx Cylinder (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.osAxis"
                            value={prescription.osAxis}
                            onChange={(v) => updatePrescription({ osAxis: v })}
                            placeholder="0-180°"
                            suggestions={AXIS_CHIPS}
                            pickerTitle="Rx Axis (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="prescription.osBcva"
                            value={prescription.osBcva}
                            onChange={(v) => updatePrescription({ osBcva: v })}
                            placeholder="6/6"
                            suggestions={DISTANCE_VA_CHIPS}
                            pickerTitle="BCVA (OS)"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1.5 text-center font-bold text-slate-800 bg-slate-50 border-r border-slate-300">
                          ADD
                        </td>
                        <td colSpan={3} className="p-0 border-r border-slate-300">
                          <PadCellInput
                            fieldPath="prescription.addPower"
                            value={prescription.addPower}
                            onChange={(v) => updatePrescription({ addPower: v })}
                            placeholder="Near Add (e.g. +1.50)"
                            suggestions={ADD_POWER_CHIPS}
                            pickerTitle="Rx Near Add"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                        <td className="p-0">
                          <PadCellInput
                            fieldPath="prescription.addBcva"
                            value={prescription.addBcva}
                            onChange={(v) => updatePrescription({ addBcva: v })}
                            placeholder="N6"
                            suggestions={NEAR_VA_OPTIONS}
                            pickerTitle="Near BCVA"
                            columns={4}
                            disabled={readOnly}
                            className="text-center font-semibold"
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="xl:col-span-4 flex flex-col">
                <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                  REMARKS:
                </FieldLabel>
                <CompactTextarea
                  fieldPath="remarks"
                  value={data.remarks ?? ""}
                  onChange={(v) => onChange({ ...data, remarks: v })}
                  placeholder="Lens design (Progressive / Bifocal / Anti-glare / Blue-cut), IPD, fitting notes..."
                  disabled={readOnly}
                  rows={5}
                  className="flex-1"
                />
              </div>
            </div>

            {/* Shown only when filled, by dictation or from another form: the printed pad has no
                box for them, but they are saved and printed with this sheet. */}
            {showFindings ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3" onFocus={() => setKeepFindings(true)}>
                <div>
                  <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                    OCULAR EXAMINATION:
                  </FieldLabel>
                  <CompactTextarea
                    fieldPath="ocularExamination"
                    value={data.ocularExamination ?? ""}
                    onChange={(v) => onChange({ ...data, ocularExamination: v })}
                    disabled={readOnly}
                    rows={2}
                  />
                </div>
                <div>
                  <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-1.5">
                    DIAGNOSIS:
                  </FieldLabel>
                  <CompactTextarea
                    fieldPath="diagnosisSummary"
                    value={data.diagnosisSummary ?? ""}
                    onChange={(v) => onChange({ ...data, diagnosisSummary: v })}
                    disabled={readOnly}
                    rows={2}
                  />
                </div>
              </div>
            ) : null}

            {/* 4. ADVICE: + Follow-up Date */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel className="text-xs font-bold uppercase tracking-wide text-slate-800 mb-0">
                  ADVICE:
                </FieldLabel>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Follow-Up Date:
                  </span>
                  <div className="w-36">
                    <CompactInput
                      fieldPath="followUpDate"
                      type="date"
                      value={data.followUpDate ?? ""}
                      onChange={(v) => onChange({ ...data, followUpDate: v })}
                      disabled={readOnly}
                    />
                  </div>
                </div>
              </div>
              <CompactTextarea
                fieldPath="advice"
                value={data.advice ?? ""}
                onChange={(v) => onChange({ ...data, advice: v })}
                placeholder="Clinical advice, eye drops/medication guidance, visual hygiene, follow-up plan..."
                disabled={readOnly}
                rows={3}
              />
            </div>
          </div>
        </div>
      </FormSection>
    </div>
  );
}
