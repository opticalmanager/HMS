"use client";

import * as React from "react";
import { CheckCircle2, ClipboardList } from "lucide-react";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";

interface OpdReasonSelectorProps {
  selectedReason: OpdWorkupReason;
  onSelectReason: (reason: OpdWorkupReason) => void;
  savedReason?: OpdWorkupReason | null;
  appointmentTypeName?: string | null;
}

export function OpdReasonSelector({
  selectedReason,
  onSelectReason,
  savedReason,
  appointmentTypeName,
}: OpdReasonSelectorProps) {
  const meta = OPD_WORKUP_META[selectedReason];
  const isSaved = savedReason === selectedReason;

  return (
    <div className="bg-white border border-slate-300/85 rounded-xl px-3.5 py-2 shadow-xs ring-1 ring-slate-900/[0.03] flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <div className="h-6 w-6 rounded-md bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
          <ClipboardList className="h-3.5 w-3.5 text-blue-600" />
        </div>
        <span className="text-xs font-bold text-slate-900 tracking-tight truncate">
          {meta.label}
        </span>
        {appointmentTypeName && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/90 hidden sm:inline-flex shrink-0">
            Booked: {appointmentTypeName}
          </span>
        )}
        {isSaved && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/90 px-2 py-0.5 rounded-full shrink-0">
            <CheckCircle2 className="h-3 w-3" />
            Saved
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0 ml-auto">
        <label
          htmlFor="opd-workup-reason-select"
          className="text-[11px] font-semibold text-slate-500 hidden sm:inline"
        >
          OPD Cause:
        </label>
        <select
          id="opd-workup-reason-select"
          value={selectedReason}
          onChange={(e) => onSelectReason(e.target.value as OpdWorkupReason)}
          className="h-8 rounded-md border border-slate-300/90 bg-slate-50/80 hover:bg-white hover:border-slate-400 px-2.5 text-xs font-semibold text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-colors"
        >
          {OPD_WORKUP_REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {OPD_WORKUP_META[reason].label}
              {savedReason === reason ? " ✓" : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
