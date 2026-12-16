"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { ShieldCheck, Save, Printer, ArrowRight, Loader2, Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface StickyActionBarProps {
  onSaveDraft: () => Promise<void>;
  onApprove: () => Promise<void>;
  onOpenPrint: () => void;
  isSaving: boolean;
  isApproving: boolean;
  isApproved: boolean;
  canApprove: boolean;
  isDoctorUser: boolean;
  hasDrafts: boolean;
  needsPatientDetails?: boolean;
  missingPatientFieldCount?: number;
}

export function StickyActionBar({
  onSaveDraft,
  onApprove,
  onOpenPrint,
  isSaving,
  isApproving,
  isApproved,
  canApprove,
  isDoctorUser,
  hasDrafts,
  needsPatientDetails = false,
  missingPatientFieldCount = 0,
}: StickyActionBarProps) {
  return (
    <div className="shrink-0 bg-white/95 backdrop-blur-xs border-t border-slate-200/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 text-xs min-w-0">
        <span
          className={cn(
            "inline-block h-2 w-2 rounded-full shrink-0",
            isApproved
              ? "bg-emerald-500"
              : needsPatientDetails && missingPatientFieldCount > 0
              ? "bg-amber-500"
              : hasDrafts
              ? "bg-[#2563EB]"
              : "bg-slate-300"
          )}
        />
        <span
          className={cn(
            "font-medium truncate text-[11px]",
            isApproved
              ? "text-emerald-700 font-semibold"
              : needsPatientDetails && missingPatientFieldCount > 0
              ? "text-amber-800 font-semibold"
              : "text-slate-600"
          )}
        >
          {isApproved
            ? "Approved & Locked"
            : hasDrafts && needsPatientDetails && missingPatientFieldCount > 0
            ? `${missingPatientFieldCount} required patient field${missingPatientFieldCount > 1 ? "s" : ""} (*) missing`
            : hasDrafts
            ? "Draft ready for review"
            : "Awaiting dictation"}
        </span>
      </div>

      <div className="flex items-center gap-2 ml-auto shrink-0">
        {hasDrafts && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenPrint}
            disabled={isSaving || isApproving}
            className="h-8 px-3 rounded-xl text-xs gap-1.5 border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-slate-500" />
            <span>Print</span>
          </Button>
        )}

        {hasDrafts && !isApproved && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSaveDraft}
            disabled={isSaving || isApproving}
            className="h-8 px-3 rounded-xl text-xs gap-1.5 border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>Save Draft</span>
          </Button>
        )}

        {isApproved ? (
          <Button
            type="button"
            disabled
            className="h-8 px-3.5 rounded-xl text-xs gap-1.5 bg-emerald-600 text-white font-semibold cursor-default"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Approved</span>
          </Button>
        ) : (
          canApprove && (
            <Button
              type="button"
              onClick={onApprove}
              disabled={isSaving || isApproving || !hasDrafts}
              className="h-8 px-4 rounded-xl text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-semibold shadow-xs transition-all duration-150 cursor-pointer"
            >
              {isApproving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Approving...</span>
                </>
              ) : isDoctorUser ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Approve &amp; Send to Desk</span>
                  <ArrowRight className="h-3 w-3" />
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Approve &amp; Finalize</span>
                  <ArrowRight className="h-3 w-3" />
                </>
              )}
            </Button>
          )
        )}
      </div>
    </div>
  );
}
