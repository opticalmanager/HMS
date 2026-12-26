"use client";

import * as React from "react";
import { Check, Send } from "lucide-react";
import type { EvaPendingClarification } from "@/modules/ai/copilot/voice-planner";
import { cn } from "@/lib/utils";

export interface EvaQuestionCardProps {
  clarification: EvaPendingClarification;
  disabled?: boolean;
  onSubmitAnswer: (combinedAnswer: string) => void;
  onDismiss: () => void;
}

/**
 * Shared interactive clarification palette used in both `EvaVoiceDock` and
 * `EvaFloatingChatCard`. Renders structured single-/multi-select tick-mark pills,
 * quick replies, and an optional custom answer box with "Confirm & Continue".
 */
export function EvaQuestionCard({
  clarification,
  disabled = false,
  onSubmitAnswer,
  onDismiss,
}: EvaQuestionCardProps) {
  const questions = clarification.questions ?? [];
  const [selections, setSelections] = React.useState<Record<string, string[]>>({});
  const [customText, setCustomText] = React.useState("");

  // Reset local selections whenever a brand-new clarification arrives
  React.useEffect(() => {
    setSelections({});
    setCustomText("");
  }, [clarification.question]);

  const toggleOption = (
    questionId: string,
    value: string,
    selectionType: "single" | "multiple"
  ) => {
    setSelections((prev) => {
      const current = prev[questionId] || [];
      if (selectionType === "single") {
        return { ...prev, [questionId]: current.includes(value) ? [] : [value] };
      }
      return {
        ...prev,
        [questionId]: current.includes(value)
          ? current.filter((v) => v !== value)
          : [...current, value],
      };
    });
  };

  const hasSelections = Object.values(selections).some((arr) => arr.length > 0);
  const canSubmit = !disabled && (hasSelections || customText.trim().length > 0);

  const handleConfirm = () => {
    const parts: string[] = [];
    for (const q of questions) {
      const picked = selections[q.id] || [];
      if (picked.length > 0) {
        parts.push(`${q.prompt} ${picked.join(", ")}`);
      }
    }
    if (customText.trim()) {
      parts.push(customText.trim());
    }
    if (parts.length === 0) return;
    onSubmitAnswer(parts.join("; "));
  };

  return (
    <div className="rounded-xl border border-indigo-200/90 bg-indigo-50/75 px-3 py-2.5 text-xs space-y-2 animate-in fade-in duration-200">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <span className="inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-indigo-700">
            Needs your input
          </span>
          <p className="text-indigo-950 font-medium leading-snug">
            {clarification.question}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-[10.5px] font-semibold text-indigo-600 hover:text-indigo-900 shrink-0 cursor-pointer"
        >
          Dismiss
        </button>
      </div>

      {/* Structured Tick-Mark Questions */}
      {questions.length > 0 ? (
        <div className="space-y-2">
          {questions.map((q) => {
            const picked = selections[q.id] || [];
            return (
              <div key={q.id} className="space-y-1">
                <div className="text-[10.5px] font-semibold text-slate-700">
                  {q.prompt}
                  {q.selectionType === "multiple" && (
                    <span className="ml-1 font-normal text-slate-500">(select all that apply)</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((opt) => {
                    const active = picked.includes(opt.value);
                    return (
                      <button
                        key={`${q.id}-${opt.value}`}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleOption(q.id, opt.value, q.selectionType)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50",
                          active
                            ? "border-[#2563EB] bg-[#2563EB] text-white shadow-2xs"
                            : "border-indigo-200 bg-white text-indigo-800 hover:border-indigo-400 hover:bg-indigo-100/70"
                        )}
                      >
                        <Check className={cn("h-2.5 w-2.5", active ? "opacity-100" : "opacity-30")} />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSubmit) {
                  e.preventDefault();
                  handleConfirm();
                }
              }}
              placeholder="Or type custom details..."
              className="h-7 flex-1 rounded-full border border-indigo-200 bg-white px-2.5 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleConfirm}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[#2563EB] px-3 text-[10.5px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="h-2.5 w-2.5" />
              Confirm &amp; Continue
            </button>
          </div>
        </div>
      ) : (
        /* Fallback Quick Replies */
        clarification.quickReplies.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {clarification.quickReplies.map((qr) => (
              <button
                key={`${qr.label}-${qr.value}`}
                type="button"
                disabled={disabled}
                onClick={() => onSubmitAnswer(qr.value)}
                className="inline-flex items-center rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-indigo-700 shadow-2xs transition-colors hover:border-indigo-400 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
              >
                {qr.label}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
