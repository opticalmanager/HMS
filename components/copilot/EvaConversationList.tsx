"use client";

import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  History,
  Loader2,
  MessageSquare,
  SquarePen,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { evaConversations } from "@/lib/eva/conversations";
import { useEvaConversation } from "@/lib/eva/eva-store";
import { conversationStatus } from "@/lib/eva/form-refs";
import type { EvaConversationSummary } from "@/lib/validations/eva-conversation";
import { cn } from "@/lib/utils";
import { EvaFormStateBadge, evaFormIcon } from "./EvaFormCard";

const TIME = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

const buttonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 cursor-pointer pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center";

const headerButtonClass =
  "inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 pointer-coarse:h-11";

const primaryButtonClass =
  "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 cursor-pointer disabled:cursor-default pointer-coarse:h-11 pointer-coarse:min-w-11";

/** Whether a conversation is finalized. Plain chat without forms has nothing to finalize. */
export function EvaConversationStatus({
  status,
  openDrafts,
}: {
  status: "open" | "finalized" | "chat";
  openDrafts: number;
}) {
  if (status === "chat") return null;
  const isOpen = status === "open";
  const Icon = isOpen ? CircleDashed : CircleCheck;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 text-[10.5px] font-semibold",
        isOpen
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-emerald-200 bg-emerald-50 text-emerald-700"
      )}
    >
      <Icon className="h-3 w-3" />
      {isOpen ? `Not finalized${openDrafts > 0 ? ` · ${openDrafts} left` : ""}` : "Finalized"}
    </span>
  );
}

const FILTERS = [
  { key: "all", label: "All" },
  { key: "open", label: "Not finalized" },
  { key: "finalized", label: "Finalized" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

const FORMS_SHOWN = 3;

interface EvaConversationButtonsProps {
  isListOpen: boolean;
  onListOpenChange: (open: boolean) => void;
  disabled?: boolean;
  onStartNew: () => void;
}

/** "New conversation" and the chat history, for the header of the chat card. */
export function EvaConversationButtons({
  isListOpen,
  onListOpenChange,
  disabled,
  onStartNew,
}: EvaConversationButtonsProps) {
  const { messages, visit } = useEvaConversation();
  return (
    <span className="flex shrink-0 items-center gap-1">
      {(messages.length > 0 || visit) && (
        <button
          type="button"
          onClick={() => {
            onListOpenChange(false);
            onStartNew();
          }}
          disabled={disabled}
          title="New conversation. This one stays in your chat history."
          className={headerButtonClass}
        >
          <SquarePen className="h-4 w-4" />
          New chat
        </button>
      )}
      <button
        type="button"
        onClick={() => onListOpenChange(!isListOpen)}
        disabled={disabled}
        aria-expanded={isListOpen}
        title="Chat history"
        className={cn(headerButtonClass, isListOpen && "bg-blue-50 text-blue-700")}
      >
        <History className="h-4 w-4" />
        History
      </button>
    </span>
  );
}

interface EvaChatHistoryMenuProps {
  disabled?: boolean;
  onStartNew: () => void;
  /** Stops what is still running in the open conversation. */
  onBeforeOpen: () => void;
  /** Leaves room for the patient's own buttons in the same header. */
  compact?: boolean;
}

/** The chat history in the top corner of EVA's page, as a dropdown. */
export function EvaChatHistoryMenu({
  disabled,
  onStartNew,
  onBeforeOpen,
  compact,
}: EvaChatHistoryMenuProps) {
  const [open, setOpen] = React.useState(false);
  const label = compact ? "max-xl:sr-only" : "max-sm:sr-only";
  const { messages, visit } = useEvaConversation();
  const isNew = messages.length === 0 && !visit;
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onStartNew}
        disabled={disabled || isNew}
        title={
          isNew
            ? "This is a new conversation"
            : "New conversation. This one stays in your chat history."
        }
        aria-label="New conversation"
        className={primaryButtonClass}
      >
        <SquarePen className="h-3.5 w-3.5" />
        <span className={compact ? "max-2xl:hidden" : "max-sm:hidden"}>New conversation</span>
        {compact && <span className="max-xl:hidden 2xl:hidden">New</span>}
      </button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            title="Chat history"
            className={cn(
              buttonClass,
              "border border-slate-300/90 bg-white hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700",
              open && "border-blue-300 bg-blue-50 text-blue-700"
            )}
          >
            <History className="h-3.5 w-3.5" />
            <span className={label}>Chat history</span>
            <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            data-eva-menu
            align="end"
            sideOffset={6}
            collisionPadding={8}
            aria-label="Chat history"
            className="z-50 flex max-h-[min(36rem,var(--radix-popover-content-available-height))] w-[min(25rem,calc(100vw-1rem))] flex-col overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-xl outline-none print:hidden"
          >
            <EvaConversationList
              onClose={() => setOpen(false)}
              onBeforeOpen={onBeforeOpen}
              onStartNew={onStartNew}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </span>
  );
}

interface EvaConversationListProps {
  /** After one was opened, or when the person goes back to the open one. */
  onClose: () => void;
  /** Stops what is still running in the open conversation. */
  onBeforeOpen?: () => void;
  onStartNew: () => void;
}

/** What Eva changed in one conversation: each form with what went in and where it stands now. */
function ConversationForms({ forms }: { forms: EvaConversationSummary["forms"] }) {
  const [showAll, setShowAll] = React.useState(false);
  if (forms.length === 0) return null;
  const hidden = forms.length - FORMS_SHOWN;
  return (
    <div className="border-t border-slate-100 px-2.5 py-1.5">
      <ul aria-label="Forms changed in this conversation" className="space-y-1">
        {(showAll ? forms : forms.slice(0, FORMS_SHOWN)).map((form) => {
          const Icon = evaFormIcon(form, form.popupForm);
          return (
            <li key={form.key} className="flex items-start gap-1.5 text-[11px] leading-snug">
              <Icon className="mt-px h-3.5 w-3.5 shrink-0 text-blue-600" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-slate-800">{form.label}</span>
                {form.filled && (
                  <span
                    className={cn(
                      "text-slate-500 [overflow-wrap:anywhere]",
                      showAll ? "block" : "line-clamp-1"
                    )}
                  >
                    {form.filled}
                  </span>
                )}
              </span>
              {form.state && <EvaFormStateBadge state={form.state} />}
            </li>
          );
        })}
      </ul>
      {(hidden > 0 || showAll || forms.some((form) => (form.filled?.length ?? 0) > 45)) && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          aria-expanded={showAll}
          className="mt-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer pointer-coarse:min-h-11"
        >
          {showAll ? "Show less" : hidden > 0 ? `Show all ${forms.length} changes` : "Show full details"}
        </button>
      )}
    </div>
  );
}

/** This person's own conversations, newest first. Opening one brings back its chat and forms. */
export function EvaConversationList({ onClose, onBeforeOpen, onStartNew }: EvaConversationListProps) {
  const { id: openId } = useEvaConversation();
  const [items, setItems] = React.useState<EvaConversationSummary[] | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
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

  const shown = items?.filter((item) => filter === "all" || conversationStatus(item) === filter);

  return (
    <section aria-label="Chat history" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold text-slate-900">Chat history</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer pointer-coarse:min-h-11"
        >
          Close
        </button>
      </div>
      <button
        type="button"
        onClick={() => {
          onClose();
          onStartNew();
        }}
        className={cn(primaryButtonClass, "w-full")}
      >
        <SquarePen className="h-3.5 w-3.5" />
        New conversation
      </button>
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
      {items && items.length > 0 && (
        <div role="group" aria-label="Show" className="flex gap-1">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cn(
                "h-7 rounded-full border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer pointer-coarse:h-11",
                filter === key
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {items && items.length > 0 && shown?.length === 0 && (
        <p className="py-4 text-xs text-slate-500">
          {filter === "open" ? "Every conversation is finalized." : "No conversation is finalized yet."}
        </p>
      )}
      {items?.length === 0 && (
        <p className="py-6 text-xs leading-relaxed text-slate-500">
          Your conversations with Eva are listed here, with their patient and forms.
        </p>
      )}
      <ul className="space-y-1.5">
        {shown?.map((item) => {
          const status = conversationStatus(item);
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
                      <EvaConversationStatus status={status} openDrafts={item.openDrafts} />
                    </span>
                  </span>
                  <span className="mt-1.5 flex shrink-0 items-center text-[11px] font-semibold text-blue-700">
                    {isOpen ? (
                      "Open now"
                    ) : (
                      <>
                        {status === "finalized" ? "View" : "Continue"}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </>
                    )}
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
              <ConversationForms forms={item.forms} />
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
