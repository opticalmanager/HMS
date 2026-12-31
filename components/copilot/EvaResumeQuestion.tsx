"use client";

import * as React from "react";
import { ArrowRight, Loader2, MessageSquare, SquarePen, UserRound } from "lucide-react";
import { evaConversations } from "@/lib/eva/conversations";
import { useEvaConversation, useEvaResume } from "@/lib/eva/eva-store";
import { cn } from "@/lib/utils";
import { useEvaCommand } from "./EvaCommandProvider";
import { EvaConversationStatus } from "./EvaConversationList";
import { EvaFormStateBadge, evaFormIcon } from "./EvaFormCard";

const FORMS_SHOWN = 3;

/**
 * "Continue or start new?", for a person who comes back to Eva. It stands until one of the
 * two is chosen. Speaking or typing without an answer starts a new conversation.
 */
export function EvaResumeQuestion({ className }: { className?: string }) {
  const resume = useEvaResume();
  const { visit, messages } = useEvaConversation();
  const { reset } = useEvaCommand();
  const isAsking = resume !== null;
  // The last command is over, so its words and results do not stand next to the question.
  React.useEffect(() => {
    if (isAsking) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the question appears
  }, [isAsking]);
  if (!resume) return null;

  const { status, forms } = resume;
  const isFinalized = status === "finalized";
  const topic = messages.find((m) => m.role === "user" && m.content.trim())?.content.trim();
  const about = visit?.patientName || "your last conversation";
  const Icon = visit ? UserRound : MessageSquare;
  const primary =
    "border-blue-600 bg-blue-600 text-white hover:border-blue-700 hover:bg-blue-700";
  const secondary =
    "border-slate-300 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700";
  const button =
    "inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 cursor-pointer pointer-coarse:h-11";

  return (
    <section
      aria-label="Continue or start a new conversation"
      className={cn(
        "rounded-xl border border-blue-200 bg-white p-3 text-left shadow-sm",
        className
      )}
    >
      <h2 className="text-[13px] font-semibold text-slate-900 [overflow-wrap:anywhere]">
        {isFinalized
          ? `Your last conversation${visit ? ` about ${about}` : ""} is finalized.`
          : `Continue with ${about}, or start new?`}
      </h2>
      <div className="mt-2 flex items-start gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          {topic && <p className="line-clamp-2 text-xs leading-snug text-slate-600">{topic}</p>}
          {status === null ? (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <Loader2 className="h-3 w-3 animate-spin" /> Checking its forms...
            </p>
          ) : (
            <EvaConversationStatus status={status} openDrafts={resume.openDrafts} />
          )}
          {forms.length > 0 && (
            <ul aria-label="Forms in this conversation" className="space-y-1 pt-0.5">
              {forms.slice(0, FORMS_SHOWN).map((form) => {
                const FormIcon = evaFormIcon(form, form.popupForm);
                return (
                  <li key={form.key} className="flex items-center gap-1.5 text-[11px]">
                    <FormIcon className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
                      {form.label}
                    </span>
                    {form.state && <EvaFormStateBadge state={form.state} />}
                  </li>
                );
              })}
              {forms.length > FORMS_SHOWN && (
                <li className="text-[11px] text-slate-500">and {forms.length - FORMS_SHOWN} more</li>
              )}
            </ul>
          )}
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => evaConversations.goOn()}
          className={cn(button, isFinalized ? secondary : primary)}
        >
          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          {isFinalized ? "Open it again" : "Continue"}
        </button>
        <button
          type="button"
          onClick={() => evaConversations.startNew()}
          className={cn(button, isFinalized ? primary : secondary)}
        >
          <SquarePen className="h-3.5 w-3.5 shrink-0" />
          New conversation
        </button>
      </div>
    </section>
  );
}
