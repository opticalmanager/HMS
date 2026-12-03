"use client";

import * as React from "react";
import { AlertOctagon } from "lucide-react";
import type { AllergyAlert } from "@/modules/ai/copilot/dictation-orchestrator";

interface ClinicalSafetyBannerProps {
  allergyAlerts?: AllergyAlert[];
}

export function ClinicalSafetyBanner({ allergyAlerts = [] }: ClinicalSafetyBannerProps) {
  if (allergyAlerts.length === 0) {
    return null;
  }

  return (
    <div className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-rose-950 text-xs shadow-2xs animate-in fade-in-50 duration-200">
      <div className="flex items-center gap-2 font-bold text-rose-800 uppercase tracking-wide mb-1">
        <AlertOctagon className="h-4 w-4 text-rose-600 shrink-0 animate-pulse" />
        <span>Critical Drug Allergy Conflict Detected ({allergyAlerts.length})</span>
      </div>
      <ul className="space-y-1 pl-6 list-disc text-rose-900 font-medium text-[11px]">
        {allergyAlerts.map((alert, idx) => (
          <li key={idx}>{alert.message}</li>
        ))}
      </ul>
    </div>
  );
}
