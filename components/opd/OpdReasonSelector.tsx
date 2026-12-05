"use client";

import * as React from "react";
import {
  Eye,
  Glasses,
  Disc,
  CircleDot,
  Sparkles,
  Stethoscope,
  CheckCircle2,
} from "lucide-react";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";
import { cn } from "@/lib/utils";

const REASON_ICONS: Record<OpdWorkupReason, React.ComponentType<{ className?: string }>> = {
  ORTHOPTICS_BV: Eye,
  MYOPIA_CASE_SHEET: Glasses,
  RGP_LENS: Disc,
  SCLERAL_LENS: CircleDot,
  SOFT_CONTACT_LENS: Sparkles,
  GENERAL_OPD: Stethoscope,
};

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
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-2xs shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            OPD Cause / Workup Form
          </span>
          {appointmentTypeName && (
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              Booked: {appointmentTypeName}
            </span>
          )}
        </div>
        <span className="text-[11px] text-slate-500 hidden sm:inline">
          {OPD_WORKUP_META[selectedReason].description}
        </span>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
        {OPD_WORKUP_REASONS.map((reason) => {
          const meta = OPD_WORKUP_META[reason];
          const Icon = REASON_ICONS[reason];
          const isSelected = selectedReason === reason;
          const isSaved = savedReason === reason;

          return (
            <button
              key={reason}
              type="button"
              onClick={() => onSelectReason(reason)}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all border cursor-pointer shrink-0",
                isSelected
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "bg-slate-50/80 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className={cn("h-3.5 w-3.5", isSelected ? "text-white" : "text-slate-500")} />
              <span>{meta.shortLabel}</span>
              {isSaved && (
                <CheckCircle2
                  className={cn(
                    "h-3 w-3 shrink-0",
                    isSelected ? "text-emerald-200" : "text-emerald-600"
                  )}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
