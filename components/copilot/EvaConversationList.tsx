"use client";

import * as React from "react";
import { History, Loader2, MessageSquare, SquarePen, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { evaConversations } from "@/lib/eva/conversations";
import { useEvaConversation } from "@/lib/eva/eva-store";
import type { EvaConversationSummary } from "@/lib/validations/eva-conversation";
import { cn } from "@/lib/utils";

const TIME = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

const buttonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 cursor-pointer pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center";

interface EvaConversationButtonsProps {
  isListOpen: boolean;
  onListOpenChange: (open: boolean) => void;
  /** While Eva works, her answer belongs to the conversation on the screen. */
  disabled?: boolean;
  onStartNew: () => void;
  /** Shows only the icons, for a narrow header. */
  iconsOnly?: boolean;
}

/** "New conversation" and the way to the earlier ones. */
export function EvaConversationButtons({
  isListOpen,
  onListOpenChange,
  disabled,
  onStartNew,
  iconsOnly,
}: EvaConversationButtonsProps) {
  const { messages, visit } = useEvaConversation();
  const isUsed = messages.length > 0 || visit !== null;
  const label = iconsOnly ? "sr-only" : "max-sm:sr-only";
  return (
    <span className="flex shrink-0 items-center">
      {isUsed && (
        <button
          type="button"
          onClick={() => {
            onListOpenChange(false);
            onStartNew();
          }}
          disabled={disabled}
          title="New conversation. This one stays in your list."
          className={buttonClass}
        >
          <SquarePen className="h-3.5 w-3.5" />
          <span className={label}>New conversation</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => onListOpenChange(!isListOpen)}
        disabled={disabled}
        aria-expanded={isListOpen}
        title="Earlier conversations"
        className={cn(buttonClass, isListOpen && "bg-blue-50 text-blue-700")}
      >
        <History className="h-3.5 w-3.5" />
        <span className={label}>Earlier conversations</span>
      </button>
    </span>
  );
}

interface EvaConversationListProps {
  /** After one was opened, or when the person goes back to the open one. */
  onClose: () => void;
  /** Stops what is still running in the open conversation. */
  onBeforeOpen?: () => void;
}

/** This person's own conversations, newest first. Opening one brings back its chat and forms. */
export function EvaConversationList({ onClose, onBeforeOpen }: EvaConversationListProps) {
  const { id: openId } = useEvaConversation();
  const [items, setItems] = React.useState<EvaConversationSummary[] | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    let isCurrent = true;
    void evaConversations.list().then((answer) => {
      if (!isCurrent) return;
      if ("error" in answer) setProblem(answer.error);
      else setItems(answer.conversations);
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  const open = async (id: string) => {
    setBusyId(id);
    onBeforeOpen?.();
    const error = await evaConversations.open(id);
    setBusyId(null);
    if (error) toast.error(error);
    else onClose();
  };

  const remove = async (id: string) => {
    setBusyId(id);
    const isGone = await evaConversations.remove(id);
    setBusyId(null);
    setDeletingId(null);
    if (isGone) setItems((all) => all?.filter((item) => item.id !== id) ?? null);
    else toast.error("The conversation could not be deleted. Please try again.");
  };

  return (
    <section aria-label="Earlier conversations" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold text-slate-900">Earlier conversations</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer pointer-coarse:min-h-11"
        >
          Back
        </button>
      </div>
      {problem && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
          {problem}
        </p>
      )}
      {!problem && !items && (
        <p className="flex items-center gap-2 py-6 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...
        </p>
      )}
      {items?.length === 0 && (
        <p className="py-6 text-xs leading-relaxed text-slate-500">
          Your conversations with Eva are listed here, with their patient and forms.
        </p>
      )}
      <ul className="space-y-1.5">
        {items?.map((item) => {
          const Icon = item.patientName ? UserRound : MessageSquare;
          const isOpen = item.id === openId;
          return (
            <li
              key={item.id}
              className={cn(
                "rounded-xl border bg-white transition-colors",
                isOpen ? "border-blue-300 bg-blue-50/50" : "border-slate-200 hover:border-blue-300"
              )}
            >
              <div className="flex items-start">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => (isOpen ? onClose() : void open(item.id))}
                  className="flex min-h-11 min-w-0 flex-1 items-start gap-2 p-2 text-left cursor-pointer disabled:cursor-wait"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    {busyId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Icon className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-semibold text-slate-900">
                      {item.patientName ?? "General"}
                      {item.patientUhid && (
                        <span className="font-normal text-slate-500"> · {item.patientUhid}</span>
                      )}
                    </span>
                    {item.title && (
                      <span className="block truncate text-[11px] text-slate-600">{item.title}</span>
                    )}
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500">
                      {TIME.format(new Date(item.updatedAt))}
                      {isOpen && <span className="font-semibold text-blue-700">Open now</span>}
                      {item.openDrafts > 0 && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 font-semibold text-amber-800">
                          {item.openDrafts} not finished
                        </span>
                      )}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingId(deletingId === item.id ? null : item.id)}
                  disabled={busyId !== null}
                  aria-label={`Delete the conversation about ${item.patientName ?? "general questions"}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer pointer-coarse:h-11 pointer-coarse:w-11"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {deletingId === item.id && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-2.5 py-2 text-[11px] text-slate-600">
                  <span className="min-w-0 flex-1 basis-40">
                    Delete this conversation? Saved forms, prescriptions and bills stay. A bill that
                    was not saved is lost.
                  </span>
                  <button
                    type="button"
                    onClick={() => void remove(item.id)}
                    className="h-8 rounded-lg bg-rose-600 px-2.5 font-semibold text-white hover:bg-rose-700 cursor-pointer pointer-coarse:h-11"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingId(null)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer pointer-coarse:h-11"
                  >
                    Keep
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
