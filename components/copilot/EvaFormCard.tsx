"use client";

import * as React from "react";
import {
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Loader2,
  MessageSquarePlus,
  Pill,
  Receipt,
  UserPen,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useEvaFormStates } from "@/hooks/useEvaFormStates";
import { useEvaConversation, type EvaFormRef } from "@/lib/eva/eva-store";
import { FORM_STATE_LABELS, formState } from "@/lib/eva/form-refs";
import type { EvaFormRequest } from "@/lib/eva/form-request";
import type { EvaFormState } from "@/lib/validations/eva-conversation";
import { cn } from "@/lib/utils";
import { useEvaBridgeActions } from "./EvaAssistantProvider";

const POPUP_ICONS: Record<EvaFormRequest["form"], LucideIcon> = {
  register_patient: UserPlus,
  edit_patient: UserPen,
  book_appointment: CalendarPlus,
  edit_appointment: CalendarClock,
  block_time: Clock,
  new_enquiry: MessageSquarePlus,
};

export const evaFormIcon = (
  form: Pick<EvaFormRef, "kind">,
  popupForm?: EvaFormRequest["form"]
): LucideIcon =>
  form.kind === "rx"
    ? Pill
    : form.kind === "bill"
      ? Receipt
      : form.kind === "workup"
        ? ClipboardList
        : popupForm
          ? POPUP_ICONS[popupForm]
          : FileText;

const STATE_STYLES: Record<EvaFormState, string> = {
  not_saved: "border-rose-200 bg-rose-50 text-rose-700",
  draft: "border-amber-200 bg-amber-50 text-amber-800",
  saved: "border-emerald-200 bg-emerald-50 text-emerald-700",
  finalized: "border-emerald-200 bg-emerald-50 text-emerald-700",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-700",
  issued: "border-emerald-200 bg-emerald-50 text-emerald-700",
  cancelled: "border-slate-200 bg-slate-100 text-slate-600",
};

export function EvaFormStateBadge({ state }: { state: EvaFormState }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold",
        STATE_STYLES[state]
      )}
    >
      {FORM_STATE_LABELS[state]}
    </span>
  );
}

/** The forms that Eva filled, each with its patient and where it stands now. */
export function EvaFormCards({
  forms,
  className,
  onShown,
}: {
  forms: EvaFormRef[];
  className?: string;
  /** After a card brought its form on the screen. */
  onShown?: () => void;
}) {
  const { visit, bill } = useEvaConversation();
  const states = useEvaFormStates(forms);
  const { showForm } = useEvaBridgeActions();
  const [openingKey, setOpeningKey] = React.useState<string | null>(null);
  if (forms.length === 0) return null;

  const open = async (form: EvaFormRef) => {
    setOpeningKey(form.key);
    const result = await showForm(form);
    setOpeningKey(null);
    if (result.error) toast.error(result.error);
    if (result.ok) onShown?.();
  };

  return (
    <ul aria-label="Forms that Eva filled" className={cn("space-y-1.5", className)}>
      {forms.map((form) => {
        const Icon = evaFormIcon(form, form.request?.form);
        const state = formState(form, states, bill !== null);
        const patientName = form.kind === "popup" ? form.patientName : visit?.patientName;
        return (
          <li key={form.key}>
            <button
              type="button"
              onClick={() => void open(form)}
              disabled={openingKey !== null}
              className="group flex min-h-11 w-full items-start gap-2 rounded-xl border border-slate-200 bg-white p-2 text-left shadow-2xs transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 cursor-pointer disabled:cursor-wait"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                {openingKey === form.key ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Icon className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-1.5">
                  <span className="min-w-0 text-[12px] font-semibold leading-snug text-slate-900 [overflow-wrap:anywhere]">
                    {form.label}
                  </span>
                  {state && <EvaFormStateBadge state={state} />}
                </span>
                {patientName && (
                  <span className="block truncate text-[11px] text-slate-500">{patientName}</span>
                )}
                {form.filled && (
                  <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-600 [overflow-wrap:anywhere]">
                    {form.filled}
                  </span>
                )}
              </span>
              <ChevronRight className="mt-1.5 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
