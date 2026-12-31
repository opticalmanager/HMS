"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Mic,
  Square,
  X,
  ArrowUp,
  SquarePen,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  Maximize2,
  RotateCcw,
} from "lucide-react";
import { EvaAvatar, type EvaAvatarState } from "./EvaAvatar";
import { EvaWaveform } from "./EvaWaveform";
import { useEvaCommand } from "./EvaCommandProvider";
import {
  evaStoreActions,
  withSavedForms,
  useEvaConversation,
  useEvaMode,
  useEvaOpenForm,
  useEvaPageContext,
  useEvaVoiceStatus,
  useEvaPendingClarification,
  useEvaResume,
} from "@/lib/eva/eva-store";
import { evaConversations } from "@/lib/eva/conversations";
import { isEvaPagePath } from "@/lib/eva/eva-page-path";
import { getEvaStarterPrompts } from "@/lib/eva/starter-prompts";
import {
  EvaPanelHeader,
  evaComposerClass,
  evaInputClass,
  evaPanelClass,
  evaSendButtonClass,
  evaSuggestionClass,
} from "./EvaFloatingChatCard";
import { EvaFormCards } from "./EvaFormCard";
import { EvaQuestionCard } from "./EvaQuestionCard";
import { EvaResumeQuestion } from "./EvaResumeQuestion";
import { useIsDialogOpen } from "./EvaLayer";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import { cn } from "@/lib/utils";

const mainButtonClass =
  "inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60";

/**
 * EvaVoiceDock
 * The Dictate pop-up: live waveform and words, one large button to speak or stop,
 * and a text box. It has the size, corner and header of the Chat pop-up.
 */
export function EvaVoiceDock({
  access,
}: {
  access?: EvaAccessSnapshot | null;
} = {}) {
  const mode = useEvaMode();
  const pageContext = useEvaPageContext();
  const { visit, messages } = useEvaConversation();
  /** The patient on the page, or else the one the conversation is about. */
  const patientName = pageContext.activePatientName || visit?.patientName;
  const phase = useEvaVoiceStatus();
  const pendingClarification = useEvaPendingClarification();
  const { setMode, setVoiceStatus: setPhase, setPendingClarification } =
    evaStoreActions;
  const command = useEvaCommand();
  const {
    transcript,
    statusText,
    setStatusText,
    appliedChips,
    appliedForms,
    isListening,
    isBusy,
    seconds,
    autoSendOnPause,
    toggleAutoSendOnPause,
    startListening,
    runText,
    stop: stopHardware,
  } = command;
  const onEvaPage = isEvaPagePath(usePathname());
  const router = useRouter();
  const transcriptRef = React.useRef<HTMLParagraphElement | null>(null);

  const [typedCmd, setTypedCmd] = React.useState("");
  /** "auto" makes room for a pop-up. Eva grows again when she needs an answer. */
  const [minimized, setMinimized] = React.useState<false | "auto" | "person">(false);
  const [popupKey, setPopupKey] = React.useState<string | null>(null);
  const [showFullTranscript, setShowFullTranscript] = React.useState(false);
  const [dragPos, setDragPos] = React.useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const isDialogOpen = useIsDialogOpen();
  const [isHiddenOnEvaPage, setIsHiddenOnEvaPage] = React.useState(false);
  // EVA's own page has its own box to speak in. A pop-up covers that box, so the dock takes over.
  const isOverEvaPage = onEvaPage && isDialogOpen;
  const isOpen = onEvaPage ? isOverEvaPage && !isHiddenOnEvaPage : mode === "dictate";
  if (isHiddenOnEvaPage && !isOverEvaPage) setIsHiddenOnEvaPage(false);
  const openForm = useEvaOpenForm();
  const nextPopupKey = openForm?.id ?? (isOverEvaPage ? "popup" : null);
  if (nextPopupKey !== popupKey) {
    setPopupKey(nextPopupKey);
    if (nextPopupKey) setMinimized((was) => was || "auto");
    else if (minimized === "auto") setMinimized(false);
  }
  const needsAnswer = Boolean(pendingClarification) || phase === "error";
  const isSmall = minimized === "person" || (minimized === "auto" && !needsAnswer);
  const dockRef = React.useRef<HTMLDivElement>(null);

  const dragStateRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const clampDockPos = React.useCallback((x: number, y: number) => {
    const rect = dockRef.current?.getBoundingClientRect();
    const w = rect?.width || 390;
    const h = rect?.height || 64;
    const pad = 12;
    return {
      x: Math.max(pad, Math.min(window.innerWidth - w - pad, x)),
      y: Math.max(pad, Math.min(window.innerHeight - h - pad, y)),
    };
  }, []);

  React.useEffect(() => {
    if (!dragPos) return;
    const onResize = () => setDragPos((p) => (p ? clampDockPos(p.x, p.y) : null));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [dragPos, clampDockPos]);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a")) return;
    const rect = dockRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    const next = clampDockPos(
      ds.origX + (e.clientX - ds.startX),
      ds.origY + (e.clientY - ds.startY)
    );
    setDragPos(next);
  };

  const handleDragPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
  };

  // The newest words stay in view while they arrive.
  React.useEffect(() => {
    const el = transcriptRef.current;
    if (el && phase === "listening") el.scrollTop = el.scrollHeight;
  }, [transcript, phase]);

  // Auto-start listening exactly once per dock open. Without the guard, a
  // too-short recording resets phase to "idle" and immediately re-opens the mic
  // in a loop, making it impossible to cancel a recording.
  const isAsking = useEvaResume() !== null;
  const autoStartedRef = React.useRef(false);
  // Closing or switching to the chat drops the recording, so nothing may still say "listening".
  React.useEffect(() => {
    if (!onEvaPage && mode !== "dictate" && phase === "listening") setPhase("idle");
  }, [onEvaPage, mode, phase, setPhase]);
  React.useEffect(() => {
    if (!isOpen) {
      autoStartedRef.current = false;
      return;
    }
    // The person first says whether the last conversation goes on.
    if (onEvaPage || isAsking) return;
    // The dock can open on a command that is still running, and must not listen over it.
    if (phase !== "idle") autoStartedRef.current = true;
    if (autoStartedRef.current) return;
    const t = window.setTimeout(() => {
      autoStartedRef.current = true;
      void startListening();
    }, 120);
    return () => window.clearTimeout(t);
  }, [isOpen, onEvaPage, isAsking, phase, startListening]);

  if (!isOpen) return null;

  const isActiveHalo = isListening || isBusy;

  const avatarState: EvaAvatarState = isListening
    ? "listening"
    : isBusy
    ? "thinking"
    : phase === "done"
    ? "success"
    : "idle";

  const handleClose = () => {
    command.reset();
    setMinimized(false);
    setDragPos(null);
    if (onEvaPage) setIsHiddenOnEvaPage(true);
    else setMode("closed");
  };

  const toggleMinimized = () => {
    setMinimized(isSmall ? false : "person");
    // Re-clamp on the next frame once the dock resizes between pill and expanded card
    window.requestAnimationFrame(() => {
      setDragPos((p) => (p ? clampDockPos(p.x, p.y) : null));
    });
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  const positionStyle: React.CSSProperties | undefined = dragPos
    ? { left: dragPos.x, top: dragPos.y, bottom: "auto", transform: "none" }
    : undefined;

  const isOpdPage = pageContext.pathname.startsWith("/opd");
  // Pop-ups keep their buttons at the bottom right, so Eva moves to the left corner.
  const dockPlaceClass = isDialogOpen
    ? "bottom-3 left-3"
    : `${isOpdPage ? "bottom-16" : "bottom-4"} right-3 sm:right-4`;

  const handleSwitch = (next: "dictate" | "chat") => {
    stopHardware();
    setMode(next);
  };

  const quickChips = getEvaStarterPrompts({
    pathname: pageContext.pathname,
    pageContext,
    access,
  });

  if (isSmall) {
    return (
      <div
        ref={dockRef}
        data-eva-voice-dock
        data-minimized="true"
        role="region"
        aria-label="EVA dictation, small"
        style={positionStyle}
        onPointerDown={handleDragPointerDown}
        onPointerMove={handleDragPointerMove}
        onPointerUp={handleDragPointerUp}
        onPointerCancel={handleDragPointerUp}
        className={cn(
          "fixed z-50 print:hidden touch-none select-none",
          !dragPos && dockPlaceClass,
          isDragging ? "cursor-grabbing scale-[1.03]" : "cursor-grab transition-shadow duration-200"
        )}
      >
        <div
          className={cn(
            "rounded-full p-[1.5px]",
            isActiveHalo
              ? "eva-aurora-border shadow-[0_14px_36px_-8px_rgba(37,99,235,0.45)]"
              : phase === "done"
              ? "bg-gradient-to-r from-emerald-300 via-sky-300 to-teal-300 shadow-[0_12px_28px_-8px_rgba(16,185,129,0.3)]"
              : phase === "error"
              ? "bg-gradient-to-r from-rose-300 via-amber-200 to-rose-300 shadow-[0_12px_28px_-8px_rgba(244,63,94,0.28)]"
              : "bg-gradient-to-r from-sky-200 via-indigo-200 to-violet-200 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.24)]"
          )}
        >
          <div className="flex items-center gap-2 rounded-full bg-white py-1.5 pl-2 pr-1.5 shadow-sm">
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
              {isListening && (
                <span
                  aria-hidden="true"
                  className="eva-ring-pulse absolute inset-0 rounded-full bg-sky-400/40"
                />
              )}
              <EvaAvatar size="sm" state={avatarState} interactive={false} />
            </div>

            <div className="flex items-center gap-1.5 pr-1 text-xs font-semibold text-slate-800 whitespace-nowrap">
              {isListening ? (
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-rose-600 tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                  {mm}:{ss}
                </span>
              ) : isBusy ? (
                <span className="inline-flex items-center gap-1 text-xs text-indigo-700">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Working...
                </span>
              ) : phase === "done" ? (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  Done
                </span>
              ) : phase === "error" ? (
                <span className="inline-flex items-center gap-1 text-xs text-rose-600">
                  <AlertCircle className="h-4 w-4" />
                  Not done
                </span>
              ) : (
                <span>EVA</span>
              )}
            </div>

            {isListening ? (
              <button
                type="button"
                onClick={() => void command.stopAndRun()}
                title="Stop & Run"
                aria-label="Stop & Run"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 pointer-coarse:h-11 pointer-coarse:w-11 bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  // The words are only shown while she is open.
                  if (minimized === "auto") setMinimized(false);
                  void startListening();
                }}
                disabled={isBusy}
                title="Listen again"
                aria-label="Listen again"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 pointer-coarse:h-11 pointer-coarse:w-11 bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Mic className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleMinimized}
              title="Expand EVA"
              aria-label="Expand EVA"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 pointer-coarse:h-11 pointer-coarse:w-11 bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <Maximize2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleClose}
              title="Close EVA"
              aria-label="Close EVA"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 pointer-coarse:h-11 pointer-coarse:w-11 bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isLocked = isOpdPage && pageContext.activeWorkupStatus === "FINALIZED";
  const subtitle = [
    patientName || pageContext.pageLabel || "Your clinic assistant",
    isOpdPage && pageContext.activeWorkupReason?.replace(/_/g, " "),
    isLocked && "Locked",
  ]
    .filter(Boolean)
    .join(" · ");
  const stopButton = (className?: string) => (
    <button
      type="button"
      onClick={() => void command.stopAndRun()}
      className={cn(mainButtonClass, "bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500", className)}
    >
      <Square className="h-3.5 w-3.5 fill-current" />
      Stop &amp; Run
    </button>
  );
  const hasResult = Boolean(transcript) || appliedChips.length > 0 || appliedForms.length > 0;

  return (
    <div
      ref={dockRef}
      data-eva-voice-dock
      role="region"
      aria-label="EVA dictation"
      style={positionStyle}
      className={cn(
        evaPanelClass,
        "max-h-[calc(100dvh-84px)]",
        !dragPos &&
          `${dockPlaceClass} animate-in fade-in slide-in-from-bottom-4 duration-250 motion-reduce:animate-none`,
        isDragging && "select-none"
      )}
    >
      <EvaPanelHeader
        active="dictate"
        subtitle={subtitle}
        avatarState={avatarState}
        onSwitch={onEvaPage ? undefined : handleSwitch}
        onOpenPage={
          onEvaPage || isDialogOpen
            ? undefined
            : () => {
                command.reset();
                setMode("closed");
                if (!isAsking) evaConversations.goOn();
                router.push("/dashboard/copilot");
              }
        }
        onMinimize={toggleMinimized}
        onClose={handleClose}
        isCompact={isDialogOpen}
        dragProps={{
          onPointerDown: handleDragPointerDown,
          onPointerMove: handleDragPointerMove,
          onPointerUp: handleDragPointerUp,
          onPointerCancel: handleDragPointerUp,
          title: "Hold and drag to move",
          className: cn("touch-none select-none", isDragging ? "cursor-grabbing" : "cursor-grab"),
        }}
      >
        {(messages.length > 0 || visit) && (
          <button
            type="button"
            onClick={() => {
              command.reset();
              evaConversations.startNew();
              setStatusText("New conversation. Tap Speak, or type below.");
            }}
            disabled={isBusy || isListening}
            title="New conversation. This one stays in your chat history."
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 pointer-coarse:h-11"
          >
            <SquarePen className="h-4 w-4" />
            New chat
          </button>
        )}
      </EvaPanelHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!isListening && !isBusy && <EvaResumeQuestion />}
        {isListening ? (
          <div className="flex items-center gap-3 rounded-2xl bg-blue-50 px-3 py-2">
            <EvaWaveform className="h-10 min-w-0 flex-1 overflow-hidden bg-transparent px-0 ring-0" />
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-bold tabular-nums text-rose-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-600" />
              {mm}:{ss}
            </span>
            {isDialogOpen && stopButton()}
          </div>
        ) : (
          (isBusy || (statusText && !isAsking)) && (
            <div
              role={phase === "error" ? "alert" : "status"}
              className={cn(
                "flex items-start gap-2 rounded-2xl px-3 py-2.5 text-[13px] font-medium leading-5",
                phase === "error"
                  ? "bg-rose-50 text-rose-800"
                  : phase === "done"
                  ? "bg-emerald-50 text-emerald-800"
                  : "bg-blue-50 text-blue-900"
              )}
            >
              {isBusy ? (
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
              ) : phase === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              ) : phase === "done" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : null}
              <span className="max-h-32 min-w-0 flex-1 overflow-y-auto whitespace-pre-line [overflow-wrap:anywhere]">
                {statusText}
              </span>
            </div>
          )
        )}

        {pendingClarification && !isListening && !isBusy && (
          <EvaQuestionCard
            clarification={pendingClarification}
            disabled={isBusy}
            onSubmitAnswer={(answer) => {
              runText(answer);
            }}
            onDismiss={() => {
              setPendingClarification(null);
              setPhase("idle");
              setStatusText("Tap Speak, or type below.");
            }}
          />
        )}

        {hasResult && (
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px]">
            {transcript && (
              <div className="space-y-0.5">
                <p
                  ref={transcriptRef}
                  aria-live={isListening ? "polite" : undefined}
                  className={cn(
                    "leading-5 text-slate-800",
                    isListening
                      ? "max-h-28 overflow-y-auto"
                      : showFullTranscript
                      ? "max-h-40 overflow-y-auto"
                      : "line-clamp-2"
                  )}
                >
                  <span className="mr-1 font-semibold text-slate-600">
                    {isListening ? "Hearing:" : "You said:"}
                  </span>
                  {transcript}
                </p>
                {!isListening && transcript.length > 90 && (
                  <button
                    type="button"
                    onClick={() => setShowFullTranscript((v) => !v)}
                    className="cursor-pointer text-xs font-semibold text-blue-700 hover:underline pointer-coarse:py-2.5"
                  >
                    {showFullTranscript ? "Show less" : "Show full"}
                  </button>
                )}
              </div>
            )}
            {appliedChips.length > 0 && (
              <ul className="space-y-1">
                {appliedChips.map((chip, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[13px] font-medium text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{chip}</span>
                  </li>
                ))}
              </ul>
            )}
            <EvaFormCards forms={withSavedForms(appliedForms)} className="max-h-44 overflow-y-auto" />
          </div>
        )}

        <div className={cn("flex gap-2", isDialogOpen && isListening && "hidden")}>
          {isListening ? (
            stopButton("flex-1")
          ) : (
            <button
              type="button"
              onClick={() => void startListening()}
              disabled={isBusy}
              className={cn(mainButtonClass, "flex-1 bg-blue-600 text-white hover:bg-blue-700")}
            >
              <Mic className="h-[18px] w-[18px]" />
              {hasResult ? "Speak again" : "Speak"}
            </button>
          )}
          {phase === "error" && transcript.trim() && (
            <button
              type="button"
              onClick={() => runText(transcript)}
              className={cn(mainButtonClass, "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100")}
            >
              <RotateCcw className="h-4 w-4" />
              Try again
            </button>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoSendOnPause}
          onClick={toggleAutoSendOnPause}
          className={cn(
            "flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-1 py-1 text-left text-[13px] font-medium text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 pointer-coarse:min-h-11",
            isDialogOpen && "hidden"
          )}
        >
          Send by itself when I pause
          <span
            aria-hidden="true"
            className={cn(
              "flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors",
              autoSendOnPause ? "bg-blue-600" : "bg-slate-400"
            )}
          >
            <span
              className={cn(
                "h-4 w-4 rounded-full bg-white transition-transform",
                autoSendOnPause && "translate-x-4"
              )}
            />
          </span>
        </button>

        {!isListening && !isBusy && !isDialogOpen && !hasResult && quickChips.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {quickChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  runText(chip.prompt);
                }}
                className={evaSuggestionClass}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!typedCmd.trim() || isBusy) return;
          const v = typedCmd.trim();
          setTypedCmd("");
          runText(v);
        }}
        className="shrink-0 border-t border-slate-200 bg-white p-3"
      >
        <div className={evaComposerClass}>
          <input
            type="text"
            value={typedCmd}
            onChange={(e) => setTypedCmd(e.target.value)}
            placeholder="Or type a command"
            aria-label="Command for EVA"
            className={evaInputClass}
          />
          <button
            type="submit"
            disabled={!typedCmd.trim() || isBusy}
            aria-label="Run command"
            className={evaSendButtonClass}
          >
            <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.5} />
          </button>
        </div>
      </form>
    </div>
  );
}
