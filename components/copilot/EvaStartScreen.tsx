"use client";

import * as React from "react";
import { Calendar, Clock, Trash2, UserCheck, Users } from "lucide-react";
import { EvaAvatar } from "./EvaAvatar";
import { useEvaCommand } from "./EvaCommandProvider";
import { EvaComposer } from "./EvaComposer";
import { EvaMessageList } from "./EvaMessageList";
import type { StaffAccessSnapshot } from "@/hooks/useStaffAccess";
import { evaStoreActions, useEvaMessages } from "@/lib/eva/eva-store";
import { cn } from "@/lib/utils";

const PLACEHOLDER =
  "Dictate a visit, or ask about the queue, open slots or a patient's history...";

const STARTERS = [
  {
    icon: UserCheck,
    title: "Next patient",
    query: "Open the next patient in today's OPD queue",
    accent: "text-indigo-600 bg-indigo-50 group-hover:bg-indigo-600 group-hover:text-white",
    page: "opd",
  },
  {
    icon: Users,
    title: "Today's queue",
    query: "Who is waiting in today's OPD queue?",
    accent: "text-[#2563EB] bg-blue-50 group-hover:bg-[#2563EB] group-hover:text-white",
    page: "appointments",
  },
  {
    icon: Calendar,
    title: "Open slots",
    query: "Check open appointment slots for tomorrow",
    accent: "text-emerald-600 bg-emerald-50 group-hover:bg-emerald-600 group-hover:text-white",
    page: "appointments",
  },
  {
    icon: Clock,
    title: "Block time",
    query: "Block my schedule from 2 to 4 PM today",
    accent: "text-rose-600 bg-rose-50 group-hover:bg-rose-600 group-hover:text-white",
    page: "appointments",
    control: "canManageAppointments",
  },
] as const;

interface EvaStartScreenProps {
  doctorName?: string | null;
  access: StaffAccessSnapshot | null;
}

/** What EVA's page shows until a patient is opened: EVA in the middle, ready to listen. */
export function EvaStartScreen({ doctorName, access }: EvaStartScreenProps) {
  const messages = useEvaMessages();
  const command = useEvaCommand();
  const { isListening, isBusy } = command;
  const endRef = React.useRef<HTMLDivElement>(null);
  const hasConversation = messages.length > 0;

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  const starters = STARTERS.filter(
    (starter) =>
      access &&
      (access.role === "owner" ||
        (access.allowedPages.includes(starter.page) &&
          (!("control" in starter) || access.controls[starter.control] === true)))
  );
  const avatarState = isListening ? "listening" : isBusy ? "thinking" : "idle";
  const firstName = doctorName?.replace(/^(Dr\.?\s*)+/i, "").split(" ")[0];

  if (hasConversation) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-white">
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto w-full max-w-3xl space-y-3.5">
            <EvaMessageList isBusy={isBusy} />
            <div ref={endRef} />
          </div>
        </div>
        <div className="shrink-0 border-t border-slate-200 p-3 sm:px-4">
          <div className="mx-auto w-full max-w-3xl">
            <EvaComposer placeholder={PLACEHOLDER} outcome="errors" />
            <button
              type="button"
              onClick={() => {
                evaStoreActions.clearChat();
                command.reset();
              }}
              className="mx-auto mt-2 flex h-7 items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Clear conversation
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto bg-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-2/3 bg-[radial-gradient(60%_70%_at_50%_30%,rgba(56,189,248,0.16),rgba(99,102,241,0.08)_45%,transparent_75%)]"
      />
      <div className="relative m-auto w-full max-w-2xl space-y-5 px-4 py-6 sm:px-6">
        <div className="space-y-2.5 text-center">
          <div className="flex justify-center pb-1">
            <EvaAvatar size="hero" state={avatarState} showAura />
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-[11px] font-medium text-sky-800">
            <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
            Eva AI · Hindi, English &amp; medical shorthand
          </span>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {firstName
              ? `Ready for your next consult, Dr. ${firstName}`
              : "Ready for your next consultation"}
          </h1>
          <p className="mx-auto max-w-lg text-[13px] leading-relaxed text-slate-500">
            Pick a patient from the queue, or say the name and dictate the visit. Eva opens the
            right forms and fills them for you to check.
          </p>
        </div>

        <EvaComposer placeholder={PLACEHOLDER} roomy />

        {starters.length > 0 && (
          <div className={cn("grid grid-cols-1 gap-2", starters.length > 1 && "sm:grid-cols-2")}>
            {starters.map(({ icon: Icon, title, query, accent }) => (
              <button
                key={title}
                type="button"
                disabled={isListening || isBusy}
                onClick={() => command.runText(query)}
                className="group flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white/90 p-3 text-left transition-all duration-150 hover:border-[#2563EB]/40 hover:shadow-sm active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-150",
                    accent
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-800">{title}</span>
                  <span className="block truncate text-[11px] text-slate-500">{query}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
