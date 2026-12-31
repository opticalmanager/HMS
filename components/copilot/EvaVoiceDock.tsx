"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  Mic,
  Square,
  X,
  ArrowUp,
  SquarePen,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MessageSquare,
  Sparkles,
  Minus,
  Maximize2,
  GripHorizontal,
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
} from "@/lib/eva/eva-store";
import { evaConversations } from "@/lib/eva/conversations";
import { isEvaPagePath } from "@/lib/eva/eva-page-path";
import { getEvaStarterPrompts } from "@/lib/eva/starter-prompts";
import { EvaFormCards } from "./EvaFormCard";
import { EvaQuestionCard } from "./EvaQuestionCard";
import { useIsDialogOpen } from "./EvaLayer";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import { cn } from "@/lib/utils";

/**
 * EvaVoiceDock
 * Bottom-anchored brushed-glass voice dock with symmetrical live waveform,
 * aurora recording halo, smooth exponential falloff, and direct in-page control.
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
    const w = rect?.width || 300;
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
  const autoStartedRef = React.useRef(false);
  React.useEffect(() => {
    if (!isOpen) {
      autoStartedRef.current = false;
      return;
    }
    if (onEvaPage) return;
    // The dock can open on a command that is still running, and must not listen over it.
    if (phase !== "idle") autoStartedRef.current = true;
    if (autoStartedRef.current) return;
    const t = window.setTimeout(() => {
      autoStartedRef.current = true;
      void startListening();
    }, 120);
    return () => window.clearTimeout(t);
  }, [isOpen, onEvaPage, phase, startListening]);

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
    : `${isOpdPage ? "bottom-16" : "bottom-4"} left-1/2 -translate-x-1/2`;

  const handleContinueInChat = () => {
    stopHardware();
    setMode("chat");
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
        aria-label="Eva AI Voice Assistant (Minimized)"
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
              <EvaAvatar size="xs" state={avatarState} interactive={false} />
            </div>

            <div className="flex items-center gap-1.5 pr-1 text-xs font-semibold text-slate-800 whitespace-nowrap">
              {isListening ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-rose-600 tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                  {mm}:{ss}
                </span>
              ) : isBusy ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-indigo-700">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Working...
                </span>
              ) : phase === "done" ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Done
                </span>
              ) : phase === "error" ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-rose-600">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Notice
                </span>
              ) : (
                <span>Eva Voice</span>
              )}
            </div>

            {isListening ? (
              <button
                type="button"
                onClick={() => void command.stopAndRun()}
                title="Stop & Run"
                aria-label="Stop & Run"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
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
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Mic className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleMinimized}
              title="Expand Eva Voice"
              aria-label="Expand Eva Voice"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleClose}
              title="Close voice dock"
              aria-label="Close voice dock"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={dockRef}
      data-eva-voice-dock
      role="region"
      aria-label="Eva AI Voice Assistant"
      style={positionStyle}
      className={cn(
        "fixed z-50 print:hidden",
        isDialogOpen ? "w-[min(360px,calc(100vw-24px))]" : "w-[min(650px,calc(100vw-24px))]",
        !dragPos && `${dockPlaceClass} animate-in fade-in slide-in-from-bottom-5 duration-300`,
        isDragging && "scale-[1.01] select-none"
      )}
    >
      {/* Animated Aurora Halo Wrapper */}
      <div
        className={cn(
          "rounded-[24px] p-[1.5px] transition-all duration-500",
          isActiveHalo
            ? "eva-aurora-border shadow-[0_20px_60px_-12px_rgba(37,99,235,0.42),0_0_28px_-6px_rgba(124,58,237,0.28)]"
            : phase === "needs_input" || pendingClarification
            ? "bg-gradient-to-r from-indigo-300 via-sky-300 to-indigo-300 shadow-[0_16px_48px_-12px_rgba(79,70,229,0.22)]"
            : phase === "done"
            ? "bg-gradient-to-r from-emerald-300 via-sky-300 to-teal-300 shadow-[0_16px_48px_-12px_rgba(16,185,129,0.28)]"
            : phase === "error"
            ? "bg-gradient-to-r from-rose-300 via-amber-200 to-rose-300 shadow-[0_16px_48px_-12px_rgba(244,63,94,0.25)]"
            : "bg-gradient-to-r from-sky-200/90 via-indigo-200/80 to-violet-200/90 shadow-[0_18px_50px_-12px_rgba(15,23,42,0.22)]"
        )}
      >
        <div className="relative overflow-hidden rounded-[22.5px] bg-white p-3.5 shadow-lg space-y-3">
          {/* Subtle top accent bar while recording/processing */}
          {isActiveHalo && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-sky-400 via-[#2563EB] to-indigo-500"
            />
          )}

          {/* Top Row: Drag Handle + Avatar Orb + Waveform/Status + Tactile Controls */}
          <div
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={handleDragPointerUp}
            onPointerCancel={handleDragPointerUp}
            title="Hold and drag to move Eva Voice Dock"
            className={cn(
              "relative flex items-center gap-3.5 touch-none select-none",
              isDragging ? "cursor-grabbing" : "cursor-grab"
            )}
          >
            {/* Avatar Orb with concentric pulse rings */}
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
              {isListening && (
                <>
                  <span
                    aria-hidden="true"
                    className="eva-ring-pulse absolute inset-0 rounded-full bg-gradient-to-tr from-sky-400/45 to-violet-400/35"
                  />
                  <span
                    aria-hidden="true"
                    className="eva-ring-pulse-delayed absolute inset-0 rounded-full bg-gradient-to-tr from-blue-500/35 to-fuchsia-400/25"
                  />
                </>
              )}
              <EvaAvatar size="md" state={avatarState} showAura={isActiveHalo} />
            </div>

            <div className="flex-1 min-w-0">
              {/* Meta Header */}
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[13px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
                  <GripHorizontal className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                  Eva AI
                  <Sparkles className="h-3 w-3 text-[#2563EB]" />
                </span>
                {!isDialogOpen && (pageContext.pageLabel || patientName) && (
                  <span className="inline-flex items-center rounded-full border border-sky-200/80 bg-sky-50/90 px-2 py-0.5 text-[10px] font-semibold text-sky-700 truncate max-w-[230px]">
                    {patientName
                      ? `${patientName}${
                          isOpdPage && pageContext.activeWorkupReason
                            ? ` · ${pageContext.activeWorkupReason.replace(/_/g, " ")}`
                            : ""
                        }`
                      : pageContext.pageLabel}
                  </span>
                )}
                {isOpdPage && pageContext.activeWorkupStatus === "FINALIZED" && (
                  <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-amber-800 shrink-0">
                    Locked
                  </span>
                )}
                {isListening && (
                  <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-600 tabular-nums shadow-2xs">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                    {mm}:{ss}
                  </span>
                )}
                <button
                  type="button"
                  onClick={toggleAutoSendOnPause}
                  aria-pressed={autoSendOnPause}
                  title="Automatically stop and send after a pause in speech"
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-semibold transition-colors cursor-pointer shrink-0",
                    !isListening && "ml-auto",
                    autoSendOnPause
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100"
                  )}
                >
                  Auto-send
                </button>
              </div>

              {/* GPU-accelerated Symmetrical Live Waveform (0 React re-renders/frame) */}
              {isListening ? (
                <EvaWaveform className="mt-2" />
              ) : isBusy ? (
                <div className="mt-2 flex h-8 items-center gap-2.5 rounded-xl bg-gradient-to-r from-sky-50/70 via-indigo-50/70 to-violet-50/70 px-3 ring-1 ring-inset ring-indigo-200/50">
                  <div className="flex items-center gap-[3px]">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <span
                        key={idx}
                        className="eva-wave-processing h-4 w-[3px] rounded-full bg-gradient-to-t from-[#2563EB] to-violet-500"
                        style={{ animationDelay: `${idx * 0.14}s` }}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-semibold text-indigo-700 truncate">
                    {statusText}
                  </span>
                </div>
              ) : (
                <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
                  {phase === "done" && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  )}
                  {phase === "error" && (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                  )}
                  <span className="min-w-0 max-h-32 overflow-y-auto whitespace-pre-line [overflow-wrap:anywhere]">
                    {statusText}
                  </span>
                  {phase === "error" && transcript.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        runText(transcript);
                      }}
                      className="ml-1 shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isListening ? (
                <button
                  type="button"
                  onClick={() => void command.stopAndRun()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-600 to-rose-500 px-3.5 text-xs font-semibold text-white shadow-[0_6px_20px_-4px_rgba(225,29,72,0.55)] transition-all hover:scale-[1.02] hover:from-rose-700 hover:to-rose-600 active:scale-[0.98] cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop &amp; Run
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startListening()}
                  disabled={isBusy}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-indigo-600 text-white shadow-[0_6px_18px_-4px_rgba(37,99,235,0.55)] transition-all hover:scale-105 hover:brightness-110 active:scale-95 disabled:opacity-50 cursor-pointer"
                  title="Listen again"
                  aria-label="Listen again"
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
              )}

              {!onEvaPage && (
                <button
                  type="button"
                  onClick={handleContinueInChat}
                  title="Continue in Eva AI Chat"
                  aria-label="Continue in Eva AI Chat"
                  className="inline-flex h-9 items-center gap-1 rounded-full border border-slate-200/90 bg-white px-2.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span className={isDialogOpen ? "sr-only" : "hidden sm:inline"}>Chat</span>
                </button>
              )}

              {(messages.length > 0 || visit) && !isDialogOpen && (
                <button
                  type="button"
                  onClick={() => {
                    command.reset();
                    evaConversations.startNew();
                    setStatusText("New conversation. Tap mic to speak or type a command below.");
                  }}
                  disabled={isBusy || isListening}
                  title="New conversation. This one stays in your list."
                  aria-label="New conversation"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-[#2563EB] disabled:opacity-50 cursor-pointer"
                >
                  <SquarePen className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleMinimized}
                title="Minimize voice dock"
                aria-label="Minimize voice dock"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
              >
                <Minus className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleClose}
                aria-label="Close voice dock"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Multi-Turn Interactive Question / Clarification Card */}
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
                setStatusText("Tap mic to speak or type a command below.");
              }}
            />
          )}

          {/* Compact User Transcript Strip + Completed Checklist */}
          {(transcript || appliedChips.length > 0 || appliedForms.length > 0) && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-xs space-y-1.5 animate-in fade-in duration-200">
              {transcript && (
                <div className="space-y-0.5">
                  <p
                    ref={transcriptRef}
                    aria-live={isListening ? "polite" : undefined}
                    className={cn(
                      "text-slate-700 leading-snug",
                      isListening
                        ? "max-h-24 overflow-y-auto"
                        : showFullTranscript
                        ? "max-h-40 overflow-y-auto"
                        : "line-clamp-2"
                    )}
                  >
                    <span className="font-semibold text-slate-500 mr-1">
                      {isListening ? "Hearing:" : "You said:"}
                    </span>
                    {transcript}
                  </p>
                  {!isListening && transcript.length > 120 && (
                    <button
                      type="button"
                      onClick={() => setShowFullTranscript((v) => !v)}
                      className="text-[10px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      {showFullTranscript ? "Show less" : "Show full"}
                    </button>
                  )}
                </div>
              )}
              {appliedChips.length > 0 && (
                <ul className="space-y-1 pt-0.5">
                  {appliedChips.map((chip, i) => (
                    <li
                      key={i}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{chip}</span>
                    </li>
                  ))}
                </ul>
              )}
              <EvaFormCards forms={withSavedForms(appliedForms)} className="max-h-44 overflow-y-auto" />
            </div>
          )}

          {/* Role- & Page-Aware Quick Command Chips */}
          {!isListening && !isBusy && !isDialogOpen && quickChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {quickChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    runText(chip.prompt);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200/80 bg-sky-50/70 px-2.5 py-0.5 text-[10.5px] font-medium text-sky-800 transition-colors hover:border-sky-300 hover:bg-sky-100 cursor-pointer"
                >
                  <Sparkles className="h-2.5 w-2.5 text-[#2563EB]" />
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {/* Modern Pill Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!typedCmd.trim() || isBusy) return;
              const v = typedCmd.trim();
              setTypedCmd("");
              runText(v);
            }}
            className="relative flex items-center gap-2 rounded-full border border-slate-200/90 bg-slate-50/80 pl-3.5 pr-1.5 py-1 transition-all focus-within:border-sky-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-sky-500/12"
          >
            <input
              type="text"
              value={typedCmd}
              onChange={(e) => setTypedCmd(e.target.value)}
              placeholder="Or type a command (e.g. 'Add Myopia Case Sheet', 'Select Aarav')..."
              className="h-7 flex-1 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!typedCmd.trim() || isBusy}
              aria-label="Run command"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-indigo-600 text-white shadow-xs transition-all hover:scale-105 disabled:opacity-35 disabled:hover:scale-100 cursor-pointer"
            >
              <ArrowUp className="h-3.5 w-3.5 stroke-[2.5]" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
