"use client";

import * as React from "react";
import {
  Mic,
  Square,
  X,
  ArrowUp,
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
import { useEvaAssistant } from "./EvaAssistantProvider";
import { cn } from "@/lib/utils";

const BAR_COUNT = 24;

/**
 * EvaVoiceDock
 * Bottom-anchored brushed-glass voice dock with symmetrical live waveform,
 * aurora recording halo, smooth exponential falloff, and direct in-page control.
 */
export function EvaVoiceDock() {
  const { mode, setMode, pageContext, executePageAction, setMessages } = useEvaAssistant();
  const isOpen = mode === "dictate";

  const [phase, setPhase] = React.useState<
    "idle" | "listening" | "transcribing" | "executing" | "done" | "error"
  >("idle");
  const [seconds, setSeconds] = React.useState(0);
  const [levels, setLevels] = React.useState<number[]>(() => Array(BAR_COUNT).fill(0.14));
  const [transcript, setTranscript] = React.useState("");
  const [statusText, setStatusText] = React.useState("");
  const [appliedChips, setAppliedChips] = React.useState<string[]>([]);
  const [typedCmd, setTypedCmd] = React.useState("");
  const [minimized, setMinimized] = React.useState(false);
  const [dragPos, setDragPos] = React.useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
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

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const timerRef = React.useRef<number | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const smoothedRef = React.useRef<number[]>(Array(BAR_COUNT).fill(0.14));

  const stopHardware = React.useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  React.useEffect(() => {
    if (!isOpen) {
      stopHardware();
      return;
    }
    return () => stopHardware();
  }, [isOpen, stopHardware]);

  const runCommandText = React.useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) {
        setPhase("error");
        setStatusText("No speech detected. Try again or type a command.");
        return;
      }
      setTranscript(cleaned);
      setPhase("executing");
      setStatusText("Eva AI is running your command...");
      setAppliedChips([]);

      try {
        const res = await fetch("/api/crm/copilot/page-command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: cleaned,
            pageContext,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || "Could not run command");
        }

        const chips: string[] = [];
        const actionErrors: string[] = [];
        if (Array.isArray(data.pageActions)) {
          for (const action of data.pageActions) {
            const label = await executePageAction(action);
            if (label?.startsWith("LOCKED:")) {
              actionErrors.push(label.slice(7).trim());
            } else if (label) {
              chips.push(label);
            }
          }
        }

        // If any DB-saving confirmation cards were returned, open the chat card to show them
        if (Array.isArray(data.actionCards) && data.actionCards.length > 0) {
          setMessages((prev) => [
            ...prev,
            { id: `u-${Date.now()}`, role: "user", content: cleaned },
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              content: data.summary || "Please confirm this action:",
              actionCards: data.actionCards.map(
                (c: { cardType: string; payload: Record<string, unknown> }, i: number) => ({
                  id: `card-${Date.now()}-${i}`,
                  cardType: c.cardType,
                  payload: c.payload,
                  status: "pending" as const,
                })
              ),
            },
          ]);
          setMode("chat");
          return;
        }

        setAppliedChips(chips);
        if (data.errors?.length) {
          setStatusText(data.errors[0]);
          setPhase("error");
        } else if (actionErrors.length > 0 && chips.length === 0) {
          setStatusText(actionErrors[0]);
          setPhase("error");
        } else if (chips.length > 0) {
          setStatusText(data.summary || "Applied successfully.");
          setPhase("done");
        } else if (Array.isArray(data.pageActions) && data.pageActions.length > 0) {
          setStatusText(
            actionErrors[0] ||
              "Open a patient workup on OPD so Eva AI can apply those form updates."
          );
          setPhase("error");
        } else {
          setStatusText(
            data.summary || "No form changes were matched. Please try phrasing it clearly."
          );
          setPhase("error");
        }
      } catch (err) {
        setPhase("error");
        setStatusText(err instanceof Error ? err.message : "Command failed.");
      }
    },
    [executePageAction, pageContext, setMessages, setMode]
  );

  const transcribeAndRun = React.useCallback(
    async (blob: Blob) => {
      setPhase("transcribing");
      setStatusText("Transcribing your voice...");
      try {
        const fd = new FormData();
        fd.append("audio", blob, "eva-voice.webm");
        const res = await fetch("/api/crm/copilot/transcribe", {
          method: "POST",
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || "Voice transcription failed");
        }
        const spoken = String(data.transcript || "").trim();
        await runCommandText(spoken);
      } catch (err) {
        setPhase("error");
        setStatusText(err instanceof Error ? err.message : "Failed to transcribe audio.");
      }
    },
    [runCommandText]
  );

  const startListening = React.useCallback(async () => {
    setTranscript("");
    setAppliedChips([]);
    setSeconds(0);
    smoothedRef.current = Array(BAR_COUNT).fill(0.14);
    setLevels(Array(BAR_COUNT).fill(0.14));
    setPhase("listening");
    setStatusText("Listening... speak naturally (Hindi, English or shorthand)");
    chunksRef.current = [];

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setPhase("error");
      setStatusText("Microphone unavailable here. Type your command below.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
        stopHardware();
        if (blob.size > 400) {
          void transcribeAndRun(blob);
        } else {
          setPhase("idle");
          setStatusText("Tap mic to speak or type a command below.");
        }
      };

      recorder.start(250);

      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);

      // Symmetrical center-weighted brushed waveform visualizer
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        src.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        const half = BAR_COUNT / 2;

        const tick = (now: number) => {
          analyser.getByteFrequencyData(dataArr);
          const next = new Array<number>(BAR_COUNT);
          const idleRipple = Math.sin(now * 0.005) * 0.05;

          for (let i = 0; i < half; i++) {
            const freqIdx = Math.min(dataArr.length - 1, Math.floor((i / half) * 20) + 1);
            const raw = (dataArr[freqIdx] || 0) / 255;
            const envelope = 0.55 + 0.45 * Math.cos((i / half) * (Math.PI / 2));
            const target = Math.max(
              0.14,
              Math.min(1, raw * 1.45 * envelope + Math.abs(idleRipple))
            );
            const leftIdx = half - 1 - i;
            const rightIdx = half + i;

            const prevL = smoothedRef.current[leftIdx] ?? 0.14;
            const prevR = smoothedRef.current[rightIdx] ?? 0.14;
            // Fast attack, smooth brushed release
            const factorL = target > prevL ? 0.48 : 0.18;
            const factorR = target > prevR ? 0.48 : 0.18;
            next[leftIdx] = prevL + (target - prevL) * factorL;
            next[rightIdx] = prevR + (target - prevR) * factorR;
          }

          smoothedRef.current = next;
          setLevels(next);
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      }
    } catch {
      stopHardware();
      setPhase("error");
      setStatusText("Microphone permission denied. Type your command below.");
    }
  }, [stopHardware, transcribeAndRun]);

  // Auto-start listening when the dock opens
  React.useEffect(() => {
    if (isOpen && phase === "idle") {
      const t = window.setTimeout(() => {
        void startListening();
      }, 120);
      return () => window.clearTimeout(t);
    }
  }, [isOpen, phase, startListening]);

  if (!isOpen) return null;

  const isListening = phase === "listening";
  const isBusy = phase === "transcribing" || phase === "executing";
  const isActiveHalo = isListening || isBusy;

  const avatarState: EvaAvatarState = isListening
    ? "listening"
    : isBusy
    ? "thinking"
    : phase === "done"
    ? "success"
    : "idle";

  const handleStopAndRun = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  const handleClose = () => {
    stopHardware();
    setPhase("idle");
    setTranscript("");
    setAppliedChips([]);
    setMinimized(false);
    setDragPos(null);
    setMode("closed");
  };

  const toggleMinimized = () => {
    setMinimized((prev) => !prev);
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

  if (minimized) {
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
          !dragPos && "bottom-4 left-1/2 -translate-x-1/2",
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
          <div className="flex items-center gap-2 rounded-full bg-white/95 py-1.5 pl-2 pr-1.5 backdrop-blur-2xl">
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
                onClick={handleStopAndRun}
                title="Stop & Run"
                aria-label="Stop & Run"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startListening()}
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
        "fixed z-50 w-[min(650px,calc(100vw-24px))] print:hidden",
        !dragPos && "bottom-4 left-1/2 -translate-x-1/2 animate-in fade-in slide-in-from-bottom-5 duration-300",
        isDragging && "scale-[1.01] select-none"
      )}
    >
      {/* Animated Aurora Halo Wrapper */}
      <div
        className={cn(
          "rounded-[24px] p-[1.5px] transition-all duration-500",
          isActiveHalo
            ? "eva-aurora-border shadow-[0_20px_60px_-12px_rgba(37,99,235,0.42),0_0_28px_-6px_rgba(124,58,237,0.28)]"
            : phase === "done"
            ? "bg-gradient-to-r from-emerald-300 via-sky-300 to-teal-300 shadow-[0_16px_48px_-12px_rgba(16,185,129,0.28)]"
            : phase === "error"
            ? "bg-gradient-to-r from-rose-300 via-amber-200 to-rose-300 shadow-[0_16px_48px_-12px_rgba(244,63,94,0.25)]"
            : "bg-gradient-to-r from-sky-200/90 via-indigo-200/80 to-violet-200/90 shadow-[0_18px_50px_-12px_rgba(15,23,42,0.22)]"
        )}
      >
        <div className="relative overflow-hidden rounded-[22.5px] bg-white/95 p-3.5 backdrop-blur-2xl space-y-3">
          {/* Subtle ambient radial glow while recording/processing */}
          {isActiveHalo && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-12 left-1/2 h-28 w-[80%] -translate-x-1/2 rounded-full bg-gradient-to-r from-sky-400/20 via-blue-500/20 to-violet-500/20 blur-2xl"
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
                <span className="inline-flex items-center gap-1 text-[13px] font-bold tracking-tight text-slate-900">
                  <GripHorizontal className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                  Eva AI
                  <Sparkles className="h-3 w-3 text-[#2563EB]" />
                </span>
                {pageContext.pageLabel && (
                  <span className="inline-flex items-center rounded-full border border-sky-200/80 bg-sky-50/90 px-2 py-0.5 text-[10px] font-semibold text-sky-700 truncate max-w-[220px]">
                    {pageContext.pageLabel}
                    {pageContext.activePatientName ? ` · ${pageContext.activePatientName}` : ""}
                  </span>
                )}
                {isListening && (
                  <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-600 tabular-nums shadow-2xs">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                    {mm}:{ss}
                  </span>
                )}
              </div>

              {/* Brushed Symmetrical Live Waveform */}
              {isListening ? (
                <div className="relative mt-2 flex h-8 items-center justify-center gap-[3px] rounded-xl bg-gradient-to-r from-sky-50/60 via-blue-50/90 to-violet-50/60 px-3 ring-1 ring-inset ring-sky-200/50">
                  {levels.map((lv, i) => {
                    const heightPx = Math.max(4, Math.round(lv * 24));
                    return (
                      <span
                        key={i}
                        className="w-[3px] rounded-full bg-gradient-to-t from-[#2563EB] via-sky-400 to-violet-500 shadow-[0_0_8px_rgba(56,189,248,0.5)] transition-[height] duration-75 ease-out"
                        style={{ height: `${heightPx}px` }}
                      />
                    );
                  })}
                </div>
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
                <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600 truncate">
                  {phase === "done" && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  )}
                  {phase === "error" && (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                  )}
                  <span className="truncate">{statusText}</span>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isListening ? (
                <button
                  type="button"
                  onClick={handleStopAndRun}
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

              <button
                type="button"
                onClick={() => {
                  stopHardware();
                  setMode("chat");
                }}
                title="Switch to Eva AI Chat"
                aria-label="Switch to Eva AI Chat"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
              >
                <MessageSquare className="h-4 w-4" />
              </button>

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

          {/* Transcript & Applied Action Chips */}
          {(transcript || appliedChips.length > 0) && (
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/90 px-3 py-2 text-xs space-y-1.5 animate-in fade-in duration-200">
              {transcript && (
                <p className="text-slate-700 leading-snug font-medium">
                  &ldquo;{transcript}&rdquo;
                </p>
              )}
              {appliedChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {appliedChips.map((chip, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 shadow-2xs"
                    >
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      {chip}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Page-Aware Quick Command Chips */}
          {!isListening && !isBusy && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(pageContext.pathname.startsWith("/opd")
                ? [
                    { label: "Add Myopia Sheet", cmd: "Add Myopia Case Sheet" },
                    { label: "Add Orthoptics", cmd: "Add Orthoptics BV form" },
                    { label: "Open Rx", cmd: "Open Prescription modal" },
                    { label: "Open Bill", cmd: "Open Billing modal" },
                  ]
                : [
                    { label: "Open OPD", cmd: "Open OPD console" },
                    { label: "Open Appointments", cmd: "Open Appointments page" },
                    { label: "Open Billing", cmd: "Open Billing page" },
                  ]
              ).map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    stopHardware();
                    void runCommandText(chip.cmd);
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
              stopHardware();
              void runCommandText(v);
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
