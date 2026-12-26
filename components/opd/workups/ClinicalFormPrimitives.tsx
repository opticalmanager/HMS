"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";

export function FormSection({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-slate-300/85 bg-white shadow-xs ring-1 ring-slate-900/[0.03] overflow-hidden transition-shadow hover:shadow-sm",
        className
      )}
    >
      <div className="px-3 py-2 bg-slate-50/95 border-b border-slate-200/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-4 w-1 rounded-full bg-blue-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-slate-900 tracking-tight truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {action}
      </div>
      <div className="p-3 space-y-3">{children}</div>
    </section>
  );
}

export function FieldLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "block text-[11px] font-semibold text-slate-700 mb-1 tracking-tight",
        className
      )}
    >
      {children}
    </label>
  );
}

export function CompactInput({
  value,
  onChange,
  placeholder,
  unit,
  prefix,
  disabled,
  type = "text",
  fieldPath,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  unit?: string;
  prefix?: string;
  disabled?: boolean;
  type?: string;
  fieldPath?: string;
  className?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <div
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "relative flex items-center rounded-md border border-slate-300/90 bg-white shadow-2xs transition-colors hover:border-slate-400 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-500/15 overflow-hidden",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        disabled && "bg-slate-50 border-slate-200 opacity-85",
        className
      )}
    >
      {prefix && (
        <span className="px-2 h-8 flex items-center bg-slate-100/90 border-r border-slate-200 text-[11px] font-semibold text-slate-600 shrink-0 select-none">
          {prefix}
        </span>
      )}
      <Input
        type={type}
        value={value}
        onChange={(e) => {
          clear();
          onChange(e.target.value);
        }}
        placeholder={placeholder}
        disabled={disabled}
        className="h-8 text-xs border-0 shadow-none rounded-none bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 px-2.5 tabular-nums flex-1 min-w-0"
      />
      {unit && (
        <span className="px-2 h-8 flex items-center bg-slate-100/90 border-l border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0 select-none">
          {unit}
        </span>
      )}
    </div>
  );
}

export function CompactSelect({
  value,
  onChange,
  options,
  placeholder = "- Select -",
  disabled,
  fieldPath,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly string[];
  placeholder?: string;
  disabled?: boolean;
  fieldPath?: string;
  className?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <select
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      value={value}
      onChange={(e) => {
        clear();
        onChange(e.target.value);
      }}
      disabled={disabled}
      className={cn(
        "h-8 w-full rounded-md border border-slate-300/90 bg-white px-2.5 text-xs text-slate-800 shadow-2xs transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-500",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    >
      <option value="">{placeholder}</option>
      {options.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
    </select>
  );
}

export function CompactTextarea({
  value,
  onChange,
  placeholder,
  disabled,
  rows = 2,
  fieldPath,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  rows?: number;
  fieldPath?: string;
  className?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <textarea
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      value={value}
      onChange={(e) => {
        clear();
        onChange(e.target.value);
      }}
      placeholder={placeholder}
      disabled={disabled}
      rows={rows}
      className={cn(
        "w-full rounded-md border border-slate-300/90 bg-white px-2.5 py-1.5 text-xs text-slate-800 shadow-2xs placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    />
  );
}

export function SegmentedChoice({
  value,
  onChange,
  options,
  disabled,
  fieldPath,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly string[];
  disabled?: boolean;
  fieldPath?: string;
  className?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <div
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-0.5 border border-slate-300/80 transition-colors",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    >
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            disabled={disabled}
            onClick={() => {
              clear();
              onChange(active ? "" : opt);
            }}
            className={cn(
              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer disabled:cursor-not-allowed",
              active
                ? "bg-white text-blue-700 shadow-xs border border-blue-300 font-semibold"
                : "text-slate-600 hover:text-slate-900 border border-transparent"
            )}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

export function EyeColumnHeader({ eye }: { eye: "OD" | "OS" }) {
  return (
    <div className="flex items-center gap-2 pb-2 mb-2.5 border-b border-slate-200">
      <span
        className={cn(
          "px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase",
          eye === "OD"
            ? "bg-blue-50 text-blue-700 border border-blue-300/80"
            : "bg-indigo-50 text-indigo-700 border border-indigo-300/80"
        )}
      >
        {eye}
      </span>
      <span className="text-xs font-bold text-slate-800">
        {eye === "OD" ? "Right Eye (OD)" : "Left Eye (OS)"}
      </span>
    </div>
  );
}

export function AddRowButton({
  label = "Add Row",
  onClick,
  disabled,
}: {
  label?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={disabled}
      className="h-7 text-[11px] gap-1 border-blue-300 bg-white text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer shadow-2xs"
    >
      <Plus className="h-3 w-3" />
      {label}
    </Button>
  );
}

export function RemoveRowButton({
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
      title="Remove entry"
      className="p-1.5 rounded-md border border-transparent text-slate-400 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer disabled:opacity-40"
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
}

export const VA_OPTIONS = [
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
  "N6",
  "N8",
  "N10",
  "N12",
  "N18",
  "N24",
  "N36",
] as const;

export const NEAR_VA_OPTIONS = ["N5", "N6", "N8", "N10", "N12", "N18", "N24", "N36"] as const;
