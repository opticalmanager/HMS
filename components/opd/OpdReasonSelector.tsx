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
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 shadow-2xs flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <ClipboardList className="h-3.5 w-3.5 text-blue-600 shrink-0" />
        <span className="text-xs font-bold text-slate-900 truncate">
          {meta.label}
        </span>
        {appointmentTypeName && (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 hidden sm:inline-flex shrink-0">
            Booked: {appointmentTypeName}
          </span>
        )}
        {isSaved && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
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
          className="h-8 rounded-md border border-slate-200 bg-slate-50/70 hover:bg-white px-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 cursor-pointer"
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
