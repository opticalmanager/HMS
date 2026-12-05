"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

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
        "rounded-xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden",
        className
      )}
    >
      <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-slate-900 tracking-tight">{title}</h3>
          {subtitle && (
            <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
          )}
        </div>
        {action}
      </div>
      <div className="p-3.5 sm:p-4 space-y-3">{children}</div>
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
        "block text-[11px] font-semibold text-slate-600 mb-1",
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
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  unit?: string;
  prefix?: string;
  disabled?: boolean;
  type?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative flex items-center", className)}>
      {prefix && (
        <span className="absolute left-2.5 text-[11px] font-semibold text-slate-400 pointer-events-none">
          {prefix}
        </span>
      )}
      <Input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={cn(
          "h-8 text-xs bg-white border-slate-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20",
          prefix && "pl-7",
          unit && "pr-10"
        )}
      />
      {unit && (
        <span className="absolute right-2.5 text-[10px] font-semibold text-slate-400 pointer-events-none">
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
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly string[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className={cn(
        "h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 disabled:bg-slate-50 disabled:text-slate-500",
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
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  rows?: number;
  className?: string;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      rows={rows}
      className={cn(
        "w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 disabled:bg-slate-50",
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
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly string[];
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex flex-wrap gap-1 rounded-lg bg-slate-100/90 p-0.5 border border-slate-200/70",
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
            onClick={() => onChange(active ? "" : opt)}
            className={cn(
              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer disabled:cursor-not-allowed",
              active
                ? "bg-white text-blue-700 shadow-2xs border border-blue-200/80 font-semibold"
                : "text-slate-600 hover:text-slate-900"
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
    <div className="flex items-center gap-2 pb-2 mb-2.5 border-b border-slate-200/80">
      <span
        className={cn(
          "px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase",
          eye === "OD"
            ? "bg-blue-50 text-blue-700 border border-blue-200"
            : "bg-indigo-50 text-indigo-700 border border-indigo-200"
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
      className="h-7 text-[11px] gap-1 border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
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
      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40"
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
