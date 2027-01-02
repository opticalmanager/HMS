import { Check, Minus } from "lucide-react";
import type { JourneyStep, StepState } from "@/lib/patients/visits";
import { cn } from "@/lib/utils";

const DOT: Record<StepState, string> = {
  done: "border-emerald-600 bg-emerald-600 text-white",
  current: "border-amber-500 bg-amber-50 text-amber-700",
  todo: "border-slate-300 bg-white text-slate-400",
  skipped: "border-slate-300 bg-slate-100 text-slate-500",
};
const STATE_TEXT: Record<StepState, string> = {
  done: "done",
  current: "needs attention",
  todo: "not started",
  skipped: "not needed",
};

/** Seen → Prescribed → Billed → Paid for one visit. */
export function VisitJourney({ steps }: { steps: JourneyStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ol className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:flex sm:gap-0">
      {steps.map((step, idx) => (
        <li key={step.id} className="flex min-w-0 items-start gap-2 sm:flex-1">
          <span
            aria-hidden
            className={cn(
              "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
              DOT[step.state]
            )}
          >
            {step.state === "done" && <Check className="h-3 w-3" strokeWidth={3} />}
            {step.state === "skipped" && <Minus className="h-3 w-3" strokeWidth={3} />}
            {step.state === "current" && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900">
              {step.label}
              <span className="sr-only"> ({STATE_TEXT[step.state]})</span>
            </p>
            <p className={cn("text-xs", step.state === "current" ? "font-medium text-amber-800" : "text-slate-500")}>
              {step.detail}
            </p>
          </div>
          {idx < steps.length - 1 && (
            <span aria-hidden className="mx-3 mt-2.5 hidden h-px min-w-4 flex-1 bg-slate-200 sm:block" />
          )}
        </li>
      ))}
    </ol>
  );
}
