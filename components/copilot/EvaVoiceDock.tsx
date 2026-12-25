"use client";

import * as React from "react";
import { Mic, Square, X, Send, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { EvaAvatar, type EvaAvatarState } from "./EvaAvatar";
import { useEvaAssistant } from "./EvaAssistantProvider";
import { cn } from "@/lib/utils";

/**
 * EvaVoiceDock
 * Bottom-anchored interactive voice animation dock rendered on the SAME page.
 * Captures audio -> /api/crm/copilot/dictate -> /api/crm/copilot/page-command
 * -> executes reversible UI actions directly via EvaAssistantProvider.
 */
export function EvaVoiceDock() {
  const { mode, setMode, pageContext, executePageAction, setMessages } = useEvaAssistant();
  const isOpen = mode === "dictate";

  const [phase, setPhase] = React.useState<
    "idle" | "listening" | "transcribing" | "executing" | "done" | "error"
  >("idle");
  const [seconds, setSeconds] = React.useState(0);
  const [levels, setLevels] = React.useState<number[]>(() => Array(16).fill(0.18));
  const [transcript, setTranscript] = React.useState("");
  const [statusText, setStatusText] = React.useState("");
  const [appliedChips, setAppliedChips] = React.useState<string[]>([]);
  const [typedCmd, setTypedCmd] = React.useState("");

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const timerRef = React.useRef<number | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);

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
        if (Array.isArray(data.pageActions)) {
          for (const action of data.pageActions) {
            const label = await executePageAction(action);
            if (label) chips.push(label);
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
              actionCards: data.actionCards.map((c: { cardType: string; payload: Record<string, unknown> }, i: number) => ({
                id: `card-${Date.now()}-${i}`,
                cardType: c.cardType,
                payload: c.payload,
                status: "pending" as const,
              })),
            },
          ]);
          setMode("chat");
          return;
        }

        setAppliedChips(chips);
        setStatusText(
          data.errors?.length
            ? data.errors[0]
            : data.summary || (chips.length ? "Applied successfully." : "Done.")
        );
        setPhase(data.errors?.length ? "error" : "done");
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
        const res = await fetch("/api/crm/copilot/dictate", {
          method: "POST",
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || "Voice transcription failed");
        }
        const spoken = String(
          data.rawTranscript || data.transcript || data.extraction?.chiefComplaint || ""
        ).trim();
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

      // Live waveform visualizer
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(dataArr);
          const bars: number[] = [];
          for (let i = 0; i < 16; i++) {
            const v = (dataArr[i] || 0) / 255;
            bars.push(Math.max(0.16, Math.min(1, v * 1.25)));
          }
          setLevels(bars);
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

  const avatarState: EvaAvatarState =
    phase === "listening"
      ? "listening"
      : phase === "transcribing" || phase === "executing"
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
    setMode("closed");
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <div
      data-eva-voice-dock
      role="region"
      aria-label="Eva AI Voice Assistant"
      className="fixed bottom-4 left-1/2 z-50 w-[min(640px,calc(100vw-24px))] -translate-x-1/2 print:hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
    >
      <div className="rounded-2xl border border-sky-200/90 bg-white/95 p-3 shadow-[0_16px_50px_rgba(37,99,235,0.22)] backdrop-blur-xl space-y-2.5">
        {/* Top Row: Avatar + Live Waveform + Controls */}
        <div className="flex items-center gap-3">
          <EvaAvatar size="md" state={avatarState} showAura={true} />

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900">Eva AI Voice</span>
              {pageContext.pageLabel && (
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 truncate">
                  {pageContext.pageLabel}
                  {pageContext.activePatientName ? ` · ${pageContext.activePatientName}` : ""}
                </span>
              )}
              {phase === "listening" && (
                <span className="ml-auto font-mono text-[11px] font-semibold text-rose-600 tabular-nums">
                  ● {mm}:{ss}
                </span>
              )}
            </div>

            {phase === "listening" ? (
              <div className="mt-1.5 flex h-6 items-center gap-1">
                {levels.map((lv, i) => (
                  <span
                    key={i}
                    className="w-1 rounded-full bg-gradient-to-t from-[#2563EB] via-sky-400 to-violet-400 transition-all duration-75"
                    style={{ height: `${Math.round(lv * 22)}px` }}
                  />
                ))}
              </div>
            ) : (
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600 truncate">
                {(phase === "transcribing" || phase === "executing") && (
                  <Loader2 className="h-3 w-3 animate-spin text-[#2563EB] shrink-0" />
                )}
                {phase === "done" && (
                  <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                )}
                {phase === "error" && (
                  <AlertCircle className="h-3 w-3 text-rose-500 shrink-0" />
                )}
                <span className="truncate">{statusText}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {phase === "listening" ? (
              <button
                type="button"
                onClick={handleStopAndRun}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-rose-700 cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop &amp; Run
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startListening()}
                disabled={phase === "transcribing" || phase === "executing"}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#2563EB] text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                title="Listen again"
                aria-label="Listen again"
              >
                <Mic className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close voice dock"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Transcript & Applied Action Chips */}
        {(transcript || appliedChips.length > 0) && (
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs space-y-1.5">
            {transcript && (
              <p className="text-slate-700 italic leading-snug">&ldquo;{transcript}&rdquo;</p>
            )}
            {appliedChips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {appliedChips.map((chip, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
                  >
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Quick Type Fallback Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typedCmd.trim() || phase === "executing" || phase === "transcribing") return;
            const v = typedCmd.trim();
            setTypedCmd("");
            stopHardware();
            void runCommandText(v);
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={typedCmd}
            onChange={(e) => setTypedCmd(e.target.value)}
            placeholder="Or type a command (e.g. 'Add Myopia Case Sheet', 'Select Aarav')..."
            className={cn(
              "h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            )}
          />
          <button
            type="submit"
            disabled={!typedCmd.trim() || phase === "executing" || phase === "transcribing"}
            aria-label="Run command"
            className="inline-flex h-8 items-center justify-center rounded-lg bg-[#2563EB] px-2.5 text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
