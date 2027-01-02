"use client";

import * as React from "react";
import { Building2, Video } from "lucide-react";
import { toast } from "sonner";
import {
  PLAN_DURATION_SUGGESTIONS,
  PLAN_FREQUENCY_SUGGESTIONS,
  PLAN_SUGGESTIONS,
  planSettingOf,
  type PlanSetting,
} from "@/lib/opd/therapy-plan";
import { testKey } from "@/lib/opd/test-orders";
import { cn } from "@/lib/utils";
import type { GeneralOpdData } from "@/lib/validations/opd-workup";
import { CompactInput, CompactTextarea, FieldLabel, RemoveRowButton } from "./ClinicalFormPrimitives";
import { PadCellInput } from "./PadCellInput";

type PlanItem = GeneralOpdData["planItems"][number];

const EMPTY_ROW: PlanItem = { name: "", setting: "", eye: "", frequency: "", duration: "", notes: "" };
const MIN_ROWS = 3;
const EYES = ["OU", "OD", "OS"];
/** The boxes of a row in the order in which Enter moves through them. */
const FIELDS = ["name", "eye", "frequency", "duration", "notes"] as const;
const COLUMNS =
  "md:grid-cols-[minmax(0,1.7fr)_5.5rem_3.25rem_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_1.75rem]";

const SETTING_TEXT: Record<PlanSetting, { label: string; hint: string }> = {
  clinic: {
    label: "At Clinic",
    hint: "Done at the clinic. Reception bills it and books a clinic station slot.",
  },
  tele: {
    label: "Tele",
    hint: "Booked as a teleconsultation. Reception bills it and books a tele slot.",
  },
};

interface PlanManagementSectionProps {
  data: GeneralOpdData;
  onChange: (next: GeneralOpdData) => void;
  readOnly?: boolean;
}

/** Therapies and home care, one in each row, with advice and the follow-up date. */
export function PlanManagementSection({ data, onChange, readOnly }: PlanManagementSectionProps) {
  const tableRef = React.useRef<HTMLDivElement>(null);
  const hintId = React.useId();

  // There is always an empty row to click on, so nobody has to add one first.
  const rows: PlanItem[] = [...(data.planItems ?? [])];
  if (!readOnly) {
    while (rows.length < MIN_ROWS || rows.at(-1)?.name?.trim()) rows.push({ ...EMPTY_ROW });
  }
  const named = rows.filter((row) => row.name?.trim());
  const clinicCount = named.filter((row) => planSettingOf(row) === "clinic").length;
  const teleCount = named.length - clinicCount;

  const updateRow = (idx: number, patch: Partial<PlanItem>) =>
    onChange({
      ...data,
      planItems: rows.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    });

  const focusField = (idx: number, field: (typeof FIELDS)[number]) =>
    tableRef.current
      ?.querySelector<HTMLInputElement>(`[data-plan-cell="${idx}-${field}"] input`)
      ?.focus();

  const isRepeated = (idx: number) => {
    const key = testKey(rows[idx]?.name ?? "");
    return Boolean(key) && rows.some((row, i) => i !== idx && testKey(row.name ?? "") === key);
  };

  const clearRepeated = (idx: number) => {
    if (readOnly || !isRepeated(idx)) return;
    toast.info(`${rows[idx].name.trim()} is already in the plan.`);
    updateRow(idx, { ...EMPTY_ROW });
  };

  const moveOn = (idx: number, field: (typeof FIELDS)[number]) => {
    if (field === "name" && isRepeated(idx)) return clearRepeated(idx);
    if (!rows[idx].name?.trim()) return;
    const next = FIELDS[FIELDS.indexOf(field) + 1];
    if (next) focusField(idx, next);
    else focusField(idx + 1, "name");
  };

  const cell = (
    idx: number,
    field: (typeof FIELDS)[number],
    options: {
      label: string;
      placeholder: string;
      suggestions?: readonly string[];
      columns?: 2 | 3;
      className?: string;
    }
  ) => {
    const row = rows[idx];
    const isLocked = field !== "name" && !row.name?.trim();
    return (
      <div
        data-plan-cell={`${idx}-${field}`}
        className={cn(
          "min-w-0 overflow-hidden rounded border bg-white transition-colors",
          field === "name" && row.name?.trim() ? "border-blue-300" : "border-slate-200",
          isLocked ? "hidden bg-slate-50 md:block" : !readOnly && "hover:border-blue-400",
          options.className
        )}
      >
        <PadCellInput
          ariaLabel={`${options.label}, row ${idx + 1}`}
          fieldPath={`planItems.${idx}.${field}`}
          value={row[field] ?? ""}
          disabled={readOnly || isLocked}
          suggestions={options.suggestions}
          pickerTitle={options.suggestions ? options.label : undefined}
          columns={options.columns ?? 2}
          placeholder={readOnly || isLocked ? "" : options.placeholder}
          onChange={(value) => updateRow(idx, { [field]: value })}
          onCommit={field === "name" ? () => clearRepeated(idx) : undefined}
          onEnter={() => moveOn(idx, field)}
          className={cn(
            "h-9 px-2 md:h-7",
            field === "name" && "font-semibold",
            !readOnly && options.suggestions && "cursor-pointer focus:cursor-text"
          )}
        />
      </div>
    );
  };

  return (
    <section className="space-y-1.5" aria-labelledby={`${hintId}-title`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3
            id={`${hintId}-title`}
            className="text-xs font-bold uppercase tracking-wide text-slate-800"
          >
            Plan &amp; Management:
          </h3>
          {clinicCount > 0 ? (
            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
              {clinicCount} in clinic
            </span>
          ) : null}
          {teleCount > 0 ? (
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
              {teleCount} tele
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-600">Follow-Up Date:</span>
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

      {rows.length > 0 ? (
        <div
          ref={tableRef}
          className="space-y-1.5 rounded-lg border border-slate-200/90 bg-slate-50/40 p-2"
        >
          <div
            aria-hidden
            className={cn(
              "hidden gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:grid",
              COLUMNS
            )}
          >
            <span>Therapy / care</span>
            <span>Where</span>
            <span>Eye</span>
            <span>How often</span>
            <span>Sessions / time</span>
            <span>Notes</span>
          </div>
          {rows.map((row, idx) => {
            const hasName = Boolean(row.name?.trim());
            const setting = planSettingOf(row);
            const other: PlanSetting = setting === "clinic" ? "tele" : "clinic";
            const SettingIcon = setting === "clinic" ? Building2 : Video;
            const taken = new Set(
              rows.filter((_, i) => i !== idx).map((item) => testKey(item.name ?? ""))
            );
            return (
              <div
                key={idx}
                className={cn(
                  "grid grid-cols-2 items-center gap-1.5",
                  COLUMNS,
                  hasName &&
                    "rounded-lg border border-slate-200 bg-white p-1.5 md:border-0 md:bg-transparent md:p-0"
                )}
              >
                {cell(idx, "name", {
                  label: "Therapy or care",
                  placeholder: "Click to choose or type",
                  suggestions: PLAN_SUGGESTIONS.map((item) => item.name).filter(
                    (name) => !taken.has(testKey(name))
                  ),
                  className: "col-span-2 md:col-span-1",
                })}
                {hasName ? (
                  <button
                    type="button"
                    disabled={readOnly}
                    data-eva-field={`planItems.${idx}.setting`}
                    title={SETTING_TEXT[setting].hint}
                    aria-label={`${row.name.trim()}: ${SETTING_TEXT[setting].hint} Change to ${SETTING_TEXT[other].label.toLowerCase()}.`}
                    onClick={() => updateRow(idx, { setting: other })}
                    className={cn(
                      "inline-flex h-9 items-center justify-center gap-1 rounded border text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 md:h-7",
                      setting === "clinic"
                        ? "border-violet-200 bg-violet-50 text-violet-800"
                        : "border-sky-200 bg-sky-50 text-sky-800",
                      readOnly ? "cursor-default" : "cursor-pointer hover:brightness-95"
                    )}
                  >
                    <SettingIcon className="h-3 w-3 shrink-0" />
                    {SETTING_TEXT[setting].label}
                  </button>
                ) : (
                  <div className="hidden h-7 rounded border border-slate-200 bg-slate-50 md:block" />
                )}
                {cell(idx, "eye", { label: "Eye", placeholder: "Eye", suggestions: EYES, columns: 3 })}
                {cell(idx, "frequency", {
                  label: "How often",
                  placeholder: "How often",
                  suggestions: PLAN_FREQUENCY_SUGGESTIONS[setting],
                })}
                {cell(idx, "duration", {
                  label: "Sessions",
                  placeholder: "Sessions",
                  suggestions: PLAN_DURATION_SUGGESTIONS[setting],
                })}
                {cell(idx, "notes", {
                  label: "Notes",
                  placeholder: "Notes",
                  className: hasName && !readOnly ? "" : "col-span-2 md:col-span-1",
                })}
                {hasName && !readOnly ? (
                  <div className="flex justify-end">
                    <RemoveRowButton
                      onClick={() =>
                        onChange({ ...data, planItems: rows.filter((_, i) => i !== idx) })
                      }
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {!readOnly ? (
        <p className="text-[11px] text-slate-500">
          When you save, the whole plan goes to the prescription and to reception for billing and
          booking — choose <span className="font-semibold text-violet-700">At Clinic</span> for
          in-clinic sessions or <span className="font-semibold text-sky-700">Tele</span> for
          teleconsultation.
        </p>
      ) : null}

      {!readOnly || data.advice?.trim() ? (
        <div>
          <FieldLabel className="mb-1 text-[11px] font-semibold text-slate-600">
            Other advice
          </FieldLabel>
          <CompactTextarea
            fieldPath="advice"
            value={data.advice ?? ""}
            onChange={(v) => onChange({ ...data, advice: v })}
            placeholder="Anything else the patient should do or avoid"
            disabled={readOnly}
            rows={2}
          />
        </div>
      ) : null}
    </section>
  );
}
