"use client";

import * as React from "react";
import Link from "next/link";
import {
  FileText,
  Pill,
  Receipt,
  Stethoscope,
  AlertTriangle,
  CheckCircle2,
  CalendarClock,
  Loader2,
  ExternalLink,
  Check,
  Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { formatCurrencyINR } from "@/utils/formatting";

export interface DictationSummaryData {
  transcript: string;
  clinicalSummary?: string | null;
  chiefComplaint: string | null;
  symptoms: string[];
  diagnosis: string | null;
  medicines: Array<{
    brandName?: string;
    genericName?: string | null;
    dosage?: string;
    frequency?: string;
    durationDays?: number;
    instructions?: string;
  }>;
  therapies: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
  billableItems: Array<{
    description: string;
    quantity?: number;
    amount?: number;
  }>;
  clinicalAdvice: string | null;
  followUpDays: number | null;
  followUpInstructions: string | null;
  missingInfoWarnings: string[];
  capturedAt: string;
}

interface DictationSummaryCardProps {
  summary: DictationSummaryData;
  saveToWorkup: boolean;
  onToggleSaveToWorkup: (checked: boolean) => void;
  savedWorkupId?: string | null;
  isSavingWorkup?: boolean;
  patientId?: string | null;
  patientName?: string | null;
  onSaveNow?: () => void;
}

export function DictationSummaryCard({
  summary,
  saveToWorkup,
  onToggleSaveToWorkup,
  savedWorkupId,
  isSavingWorkup = false,
  patientId,
  patientName,
  onSaveNow,
}: DictationSummaryCardProps) {
  const hasClinicalContent = Boolean(
    summary.chiefComplaint ||
      summary.symptoms.length > 0 ||
      summary.diagnosis ||
      summary.medicines.length > 0 ||
      summary.therapies.length > 0 ||
      summary.billableItems.length > 0 ||
      summary.clinicalAdvice ||
      summary.followUpDays ||
      summary.followUpInstructions
  );

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden text-xs transition-all duration-200">
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-6 w-6 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-2xs">
            <FileText className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-slate-900 truncate flex items-center gap-1.5">
              <span>Clinical Dictation Summary</span>
            </div>
            <div className="text-[10px] text-slate-500">
              {patientName ? `Patient: ${patientName}` : "Walk-in / Draft Encounter"} ·{" "}
              {new Date(summary.capturedAt).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-blue-50 text-[#2563EB] border border-blue-200/80 text-[10px] font-semibold shrink-0">
          <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" />
          Extracted
        </span>
      </div>

      {/* Structured Clinical Body */}
      <div className="p-3.5 space-y-2.5">
        {summary.clinicalSummary && (
          <div className="rounded-lg bg-blue-50/50 border border-blue-200/70 p-2.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB] flex items-center justify-between gap-2">
              <span>Formal Clinical Summary</span>
              <span className="text-[9px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 rounded-full normal-case tracking-normal">
                Patient-Shareable
              </span>
            </div>
            <p className="text-[11.5px] text-slate-800 leading-relaxed">
              {summary.clinicalSummary}
            </p>
          </div>
        )}

        {!hasClinicalContent && !summary.clinicalSummary && (
          <div className="text-slate-500 italic leading-relaxed">
            No structured clinical findings extracted yet.
          </div>
        )}

        {/* Chief Complaint & Symptoms */}
        {(summary.chiefComplaint || summary.symptoms.length > 0) && (
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Stethoscope className="h-3 w-3 text-blue-600" />
              Chief Complaint &amp; Symptoms
            </div>
            {summary.chiefComplaint && (
              <div className="font-semibold text-slate-900">{summary.chiefComplaint}</div>
            )}
            {summary.symptoms.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {summary.symptoms.map((sym, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center rounded-md bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                  >
                    {sym}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Provisional Diagnosis */}
        {summary.diagnosis && (
          <div className="rounded-lg bg-blue-50/60 border border-blue-200/80 px-2.5 py-2 flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                Provisional Diagnosis
              </div>
              <div className="font-bold text-slate-900 mt-0.5">{summary.diagnosis}</div>
            </div>
          </div>
        )}

        {/* Prescribed Medications */}
        {summary.medicines.length > 0 && (
          <div className="rounded-lg border border-slate-200/90 p-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Pill className="h-3 w-3 text-emerald-600" />
              Prescribed Medications ({summary.medicines.length})
            </div>
            <div className="divide-y divide-slate-100">
              {summary.medicines.map((m, idx) => (
                <div key={idx} className="py-1 first:pt-0 last:pb-0 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">
                      {idx + 1}. {m.brandName || m.genericName || "Medicine"}
                    </span>
                    {m.instructions && (
                      <span className="block text-[10px] text-slate-500">{m.instructions}</span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-600 shrink-0 text-right">
                    {[m.dosage, m.frequency, m.durationDays ? `${m.durationDays}d` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Therapies / Procedures */}
        {summary.therapies.length > 0 && (
          <div className="rounded-lg border border-slate-200/90 p-2.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Activity className="h-3 w-3 text-[#2563EB]" />
              Therapies &amp; Procedures ({summary.therapies.length})
            </div>
            <div className="space-y-1">
              {summary.therapies.map((t, idx) => (
                <div key={idx} className="text-[11px] text-slate-800">
                  <span className="font-semibold">{t.therapyName}</span>
                  {(t.frequency || t.duration) && (
                    <span className="text-slate-500">
                      {" "}
                      — {[t.frequency, t.duration].filter(Boolean).join(", ")}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Billable Items */}
        {summary.billableItems.length > 0 && (
          <div className="rounded-lg border border-slate-200/90 p-2.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Receipt className="h-3 w-3 text-blue-600" />
              Billable Services ({summary.billableItems.length})
            </div>
            <div className="space-y-0.5">
              {summary.billableItems.map((b, idx) => (
                <div key={idx} className="flex justify-between text-[11px] text-slate-700">
                  <span>
                    {b.description}
                    {b.quantity && b.quantity > 1 ? ` × ${b.quantity}` : ""}
                  </span>
                  {typeof b.amount === "number" && (
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrencyINR(b.amount)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Clinical Advice & Follow-up */}
        {(summary.clinicalAdvice || summary.followUpDays || summary.followUpInstructions) && (
          <div className="rounded-lg bg-emerald-50/50 border border-emerald-200/80 p-2.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
              <CalendarClock className="h-3 w-3" />
              Advice &amp; Follow-Up
            </div>
            {summary.clinicalAdvice && (
              <p className="text-[11px] text-slate-800">{summary.clinicalAdvice}</p>
            )}
            {(summary.followUpDays || summary.followUpInstructions) && (
              <p className="text-[11px] font-medium text-emerald-900">
                {summary.followUpDays ? `Follow-up in ${summary.followUpDays} day(s). ` : ""}
                {summary.followUpInstructions || ""}
              </p>
            )}
          </div>
        )}

        {/* Missing Info Warnings */}
        {summary.missingInfoWarnings.length > 0 && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" />
              Clinical Review Notes
            </div>
            <ul className="list-disc list-inside text-[11px] text-amber-900 space-y-0.5">
              {summary.missingInfoWarnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Collapsible Verbatim Transcript (Internal Doctor Audit Only) */}
        {summary.transcript && (
          <details className="group rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-1.5">
            <summary className="cursor-pointer text-[10px] font-semibold text-slate-500 hover:text-slate-800 select-none">
              Internal Doctor Dictation Transcript (Not Printed on Rx / Case Sheet)
            </summary>
            <p className="mt-1.5 pt-1.5 border-t border-slate-200/70 text-[11px] text-slate-600 italic leading-relaxed">
              &ldquo;{summary.transcript}&rdquo;
            </p>
          </details>
        )}
      </div>

      {/* Default-Checked Tick Mark & Workup Save Footer */}
      <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 space-y-2">
        <label className="flex items-start gap-2 cursor-pointer select-none">
          <button
            type="button"
            role="checkbox"
            aria-checked={saveToWorkup}
            onClick={() => onToggleSaveToWorkup(!saveToWorkup)}
            className={cn(
              "mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-all cursor-pointer",
              saveToWorkup
                ? "bg-blue-600 border-blue-600 text-white shadow-2xs"
                : "bg-white border-slate-300 text-transparent hover:border-blue-400"
            )}
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </button>
          <span className="text-[11px] font-semibold text-slate-800 leading-snug">
            Save this summary to patient&apos;s Medical Workup record
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
          {savedWorkupId ? (
            <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Saved to Medical Workup</span>
              {patientId && (
                <Link
                  href={`/patients/${patientId}`}
                  className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold"
                >
                  Open Record <ExternalLink className="h-3 w-3" />
                </Link>
              )}
            </div>
          ) : !saveToWorkup ? (
            <span className="text-[10px] text-slate-500">
              Summary will not be saved to Medical Workups.
            </span>
          ) : patientId ? (
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-[10px] text-slate-500">
                Auto-saves on Save Draft / Approve
              </span>
              {onSaveNow && (
                <Button
                  type="button"
                  variant="tonal"
                  size="xs"
                  disabled={isSavingWorkup}
                  onClick={onSaveNow}
                >
                  {isSavingWorkup && <Loader2 className="h-3 w-3 animate-spin" />}
                  Save Summary Now
                </Button>
              )}
            </div>
          ) : (
            <span className="text-[10px] text-slate-500">
              Will save to Medical Workup once patient details are saved.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
