"use client";

import * as React from "react";
import {
  AlertCircle,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Mic,
  Square,
  X,
} from "lucide-react";
import { useEvaCommand } from "./EvaCommandProvider";
import { EvaQuestionCard } from "./EvaQuestionCard";
import { EvaWaveform } from "./EvaWaveform";
import {
  evaStoreActions,
  useEvaPendingClarification,
  useEvaVoiceStatus,
} from "@/lib/eva/eva-store";
import { cn } from "@/lib/utils";

interface EvaComposerProps {
  placeholder: string;
  /** The start screen gives it more room. */
  roomy?: boolean;
  /**
   * How the last command ended is shown here, unless a conversation next to it says so.
   * "narrow" is for a conversation that is only there on wide screens. Errors always show.
   */
  outcome?: "always" | "narrow" | "errors";
}

/** The microphone and text box of EVA's page, with the words shown while they are spoken. */
export function EvaComposer({ placeholder, roomy = false, outcome = "always" }: EvaComposerProps) {
  const command = useEvaCommand();
  const phase = useEvaVoiceStatus();
  const question = useEvaPendingClarification();
  const [text, setText] = React.useState("");
  const heardRef = React.useRef<HTMLParagraphElement>(null);
  const { transcript, statusText, appliedChips, isListening, isBusy, seconds } = command;

  // The newest words stay in view while they arrive.
  React.useEffect(() => {
    const el = heardRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [transcript, isListening]);

  const send = () => {
    const typed = text.trim();
    if (!typed || isBusy) return;
    setText("");
    command.runText(typed);
  };

  const time = [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  // Next to a patient's forms it is one row, so the forms keep their space.
  const isCompact = !roomy && !isListening && !isBusy;
  const isFinished = phase === "done" || phase === "error";

  return (
    <div className="space-y-2 print:hidden">
      {question && !isListening && !isBusy && (
        <EvaQuestionCard
          clarification={question}
          onSubmitAnswer={command.runText}
          onDismiss={() => {
            evaStoreActions.setPendingClarification(null);
            command.reset();
          }}
        />
      )}

      {isFinished && statusText && (outcome !== "errors" || phase === "error") && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
            outcome === "narrow" && phase === "done" && "xl:hidden",
            phase === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          {phase === "error" ? (
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />
          )}
          <span className="max-h-24 min-w-0 flex-1 overflow-y-auto whitespace-pre-line [overflow-wrap:anywhere]">
            {statusText}
          </span>
          {phase === "error" && transcript.trim() && (
            <button
              type="button"
              onClick={() => command.runText(transcript)}
              className="shrink-0 font-semibold underline cursor-pointer"
            >
              Try again
            </button>
          )}
          <button
            type="button"
            onClick={command.reset}
            aria-label="Hide this message"
            className="shrink-0 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div
        className={cn(
          "rounded-2xl border bg-white transition-all duration-200",
          isCompact && "flex items-center",
          isListening
            ? "border-rose-300 ring-4 ring-rose-500/10"
            : isBusy
              ? "border-indigo-300 ring-4 ring-indigo-500/10"
              : "border-slate-200 shadow-sm hover:border-slate-300 focus-within:border-[#2563EB] focus-within:ring-4 focus-within:ring-[#2563EB]/10"
        )}
      >
        {isListening || isBusy ? (
          <div className="space-y-2 px-3.5 pt-3">
            <p
              ref={heardRef}
              aria-live="polite"
              className={cn(
                "max-h-28 overflow-y-auto text-[13px] leading-5",
                transcript ? "text-slate-900" : "text-slate-400",
                roomy && "min-h-10"
              )}
            >
              {transcript || (isListening ? "Listening... speak in Hindi, English or shorthand" : statusText)}
            </p>
            {isListening && <EvaWaveform />}
            {appliedChips.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {appliedChips.map((chip, idx) => (
                  <li
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    {chip}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className={isCompact ? "min-w-0 flex-1 pl-3.5" : "px-3.5 pt-3"}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                send();
              }}
              rows={roomy ? 2 : 1}
              aria-label="Type a command or question for Eva"
              placeholder={placeholder}
              className={cn(
                "block max-h-36 w-full resize-none border-0 bg-transparent text-[13px] leading-5 text-slate-900 placeholder:text-slate-400 focus:outline-none",
                // An empty single row does not grow for a long placeholder on a phone.
                isCompact && !text ? "h-5 overflow-hidden" : "field-sizing-content"
              )}
            />
          </div>
        )}

        <div
          className={cn(
            "flex items-center gap-2",
            isCompact ? "shrink-0 p-1.5" : "flex-wrap justify-between px-2.5 pb-2.5 pt-1.5"
          )}
        >
          <div className="flex min-w-0 items-center gap-2 text-[11px] font-medium">
            {isListening ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono font-bold text-rose-600 tabular-nums">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />
                {time}
              </span>
            ) : isBusy ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-indigo-700">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span className="truncate">{statusText}</span>
              </span>
            ) : null}
            {!isBusy && (
              <button
                type="button"
                onClick={command.toggleAutoSendOnPause}
                aria-pressed={command.autoSendOnPause}
                title="Stop and send by itself after a pause in speech"
                className={cn(
                  "h-7 rounded-full border px-2.5 font-semibold transition-colors cursor-pointer pointer-coarse:h-11",
                  isCompact && "max-sm:hidden",
                  command.autoSendOnPause
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100"
                )}
              >
                Auto-send {command.autoSendOnPause ? "on" : "off"}
              </button>
            )}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {isListening || isBusy ? (
              <>
                <button
                  type="button"
                  onClick={command.reset}
                  className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer pointer-coarse:h-11"
                >
                  Cancel
                </button>
                {isListening && (
                  <button
                    type="button"
                    onClick={() => void command.stopAndRun()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-rose-700 cursor-pointer pointer-coarse:h-11"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    Stop &amp; Run
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void command.startListening()}
                  title="Dictate (Alt+E)"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 text-xs font-semibold text-white shadow-xs transition-all hover:bg-blue-700 active:scale-[0.98] cursor-pointer pointer-coarse:h-11"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Dictate
                </button>
                <button
                  type="button"
                  onClick={send}
                  disabled={!text.trim()}
                  aria-label="Send to Eva"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer pointer-coarse:h-11 pointer-coarse:w-11"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.25]" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
