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
import type { EvaPageAction } from "@/modules/ai/copilot/tool-registry";
import {
  useEvaBridgeActions,
  type EvaActionRun,
  type EvaPatientChoice,
} from "./EvaAssistantProvider";
import {
  evaStoreActions,
  useEvaMode,
  useEvaPageContext,
  useEvaVoiceStatus,
  useEvaPendingClarification,
  useEvaRecentVoiceTurns,
  type EvaPendingClarification,
} from "@/lib/eva/eva-store";
import { useEvaLiveSpeech } from "@/hooks/useEvaLiveSpeech";
import { useEvaAudioRecorder } from "@/hooks/useEvaAudioRecorder";
import { getEvaStarterPrompts } from "@/lib/eva/starter-prompts";
import { EvaQuestionCard } from "./EvaQuestionCard";
import { useIsDialogOpen } from "./EvaLayer";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import type { VoiceCommandStreamEvent } from "@/modules/ai/copilot/voice-planner";
import { cn } from "@/lib/utils";

const BAR_COUNT = 24;
interface StepSoFar {
  run: EvaActionRun;
  chips: string[];
  step: number;
}

interface NextStep {
  body: string;
  transcript: string;
  soFar: StepSoFar;
}

const AUTO_SEND_STORAGE_KEY = "eva_voice_auto_send_v1";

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
  const phase = useEvaVoiceStatus();
  const pendingClarification = useEvaPendingClarification();
  const recentVoiceTurns = useEvaRecentVoiceTurns();
  const {
    setMode,
    setMessages,
    setVoiceStatus,
    setLastError,
    setPendingClarification,
    appendVoiceTurn,
  } = evaStoreActions;
  const { createActionRun, captureRequestContext, waitForScreen } = useEvaBridgeActions();
  /** Counted up when a dictation is dropped, so that its late text is ignored. */
  const dictationRef = React.useRef(0);
  const transcriptRef = React.useRef<HTMLParagraphElement | null>(null);
  // Set while the user is picking between patients who fit the spoken name.
  const patientChoiceRef = React.useRef<{
    options: EvaPatientChoice[];
    held: EvaPageAction[];
  } | null>(null);
  const isOpen = mode === "dictate";

  const setPhase = setVoiceStatus;
  const [transcript, setTranscript] = React.useState("");
  const liveSpeech = useEvaLiveSpeech(setTranscript);
  const [statusText, setStatusText] = React.useState("");
  const [appliedChips, setAppliedChips] = React.useState<string[]>([]);
  const [typedCmd, setTypedCmd] = React.useState("");
  const [minimized, setMinimized] = React.useState(false);
  const [autoSendOnPause, setAutoSendOnPause] = React.useState(false);
  const [showFullTranscript, setShowFullTranscript] = React.useState(false);
  const [dragPos, setDragPos] = React.useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const isDialogOpen = useIsDialogOpen();
  const abortRef = React.useRef<AbortController | null>(null);
  const dockRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(AUTO_SEND_STORAGE_KEY);
      if (saved === "1") {
        queueMicrotask(() => setAutoSendOnPause(true));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleAutoSendOnPause = React.useCallback(() => {
    setAutoSendOnPause((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_SEND_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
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

  const barRefs = React.useRef<(HTMLSpanElement | null)[]>([]);
  const rafRef = React.useRef<number | null>(null);
  const smoothedRef = React.useRef<number[]>(Array(BAR_COUNT).fill(0.14));

  const stopWaveformLoop = React.useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  /** Runs one request. Returns the rest when it goes on in a screen that was just opened. */
  const runStep = React.useCallback(
    async (
      body: FormData | string,
      headers: Record<string, string>,
      fallbackTranscript?: string,
      previous?: StepSoFar
    ): Promise<NextStep | void> => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const actionRun = createActionRun(previous?.run);
      patientChoiceRef.current = null;

      setAppliedChips(previous?.chips ?? []);
      setPhase("transcribing");
      setStatusText(previous ? "Continuing here…" : "Understanding…");
      if (fallbackTranscript) {
        setTranscript(fallbackTranscript);
      }

      const chips: string[] = [...(previous?.chips ?? [])];
      let continueWith = "";
      const actionErrors: string[] = [];
      const cards: Array<{ cardType: string; payload: Record<string, unknown> }> = [];
      let latestTranscript = fallbackTranscript || "";
      let summaryText = "";
      let patientChoices: EvaPatientChoice[] | null = null;
      const clarificationRef: { current: EvaPendingClarification | null } = { current: null };

      try {
        const res = await fetch("/api/crm/copilot/voice-command", {
          method: "POST",
          headers,
          body,
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.error || "Could not run voice command");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const handleEvent = async (ev: VoiceCommandStreamEvent) => {
          if (ev.type === "status") {
            setStatusText(ev.label);
            if (ev.stage === "executing" || ev.stage === "upgrading_context") {
              setPhase("executing");
            }
          } else if (ev.type === "transcript") {
            latestTranscript = ev.transcript;
            setTranscript(ev.transcript);
          } else if (ev.type === "page_action") {
            const result = await actionRun.run(ev.action);
            if (result.choices?.length) {
              patientChoices = result.choices;
              clarificationRef.current = {
                question: result.error || "Which patient should I open?",
                missingFields: ["patient"],
                quickReplies: result.choices.map((c) => ({ label: c.label, value: c.label })),
                pendingIntentTool: "select_opd_patient",
                pendingIntentArgsJson: "{}",
              };
            } else if (result.error) {
              actionErrors.push(result.error);
            }
            if (result.ok && result.label) {
              chips.push(result.label);
              setAppliedChips([...chips]);
            }
          } else if (ev.type === "action_card") {
            cards.push(ev.card);
          } else if (ev.type === "clarification") {
            // Choosing the patient comes before any other question.
            if (!patientChoices) clarificationRef.current = ev.clarification;
          } else if (ev.type === "error") {
            actionErrors.push(ev.message);
          } else if (ev.type === "done") {
            summaryText = ev.summary || "";
            continueWith = ev.continueWith || "";
            if (Array.isArray(ev.errors) && ev.errors.length > 0) {
              actionErrors.push(...ev.errors);
            }
          }
        };

        const processLine = async (rawLine: string) => {
          const trimmed = rawLine.trim();
          if (!trimmed) return;
          let ev: VoiceCommandStreamEvent;
          try {
            ev = JSON.parse(trimmed) as VoiceCommandStreamEvent;
          } catch {
            return; // ignore a malformed line
          }
          try {
            await handleEvent(ev);
          } catch {
            actionErrors.push("One step failed on this page. Please check the form.");
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            await processLine(line);
          }
        }
        if (buffer.trim()) {
          await processLine(buffer);
        }

        if (continueWith) {
          if (cards.length > 0 || clarificationRef.current || actionErrors.length > 0) {
            actionErrors.push(`Not done yet: ${continueWith}`);
          } else {
            setStatusText("Continuing on the next screen…");
            await waitForScreen();
            if (controller.signal.aborted) return;
            const step = (previous?.step ?? 0) + 1;
            return {
              body: JSON.stringify({
                text: continueWith,
                pageContext: captureRequestContext(),
                recentTurns: [
                  { role: "user", text: latestTranscript.slice(0, 600) || "Voice command" },
                  { role: "assistant", text: `Already done: ${chips.join(", ")}`.slice(0, 600) },
                ],
                step,
              }),
              transcript: latestTranscript,
              soFar: { run: actionRun, chips, step },
            };
          }
        }

        if (latestTranscript) {
          appendVoiceTurn({ role: "user", text: latestTranscript });
        }
        const assistantNote =
          clarificationRef.current?.question || summaryText || "";
        if (assistantNote) {
          appendVoiceTurn({ role: "assistant", text: assistantNote });
        }

        if (cards.length > 0) {
          setPendingClarification(null);
          setAppliedChips(chips);
          setStatusText(summaryText || "Please confirm this action:");
          // Must settle the phase before handing off to chat — otherwise the dock
          // reopens stuck in "transcribing" and the auto-start mic never fires again.
          setPhase("done");
          setMessages((prev) => [
            ...prev,
            { id: `u-${Date.now()}`, role: "user", content: latestTranscript || "Voice command" },
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              content: [
                summaryText || "Please confirm this action:",
                actionErrors.length > 0 ? `Please check: ${actionErrors.join(" ")}` : "",
              ]
                .filter(Boolean)
                .join(" "),
              actionCards: cards.map((c, i) => ({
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

        if (clarificationRef.current) {
          if (patientChoices) {
            patientChoiceRef.current = { options: patientChoices, held: actionRun.heldActions() };
          }
          // Set after the actions, because opening a patient clears earlier questions.
          setPendingClarification(clarificationRef.current);
          setAppliedChips(chips);
          setStatusText(
            [clarificationRef.current.question, ...(patientChoices ? [] : actionErrors)].join(" ")
          );
          setPhase("needs_input");
          return;
        }

        setPendingClarification(null);
        setAppliedChips(chips);
        if (actionErrors.length > 0 && chips.length === 0) {
          setStatusText(actionErrors[0]);
          setPhase("error");
        } else if (chips.length > 0) {
          // The model wrote its summary before the actions ran, so it is only shown when
          // every action worked.
          setStatusText(
            actionErrors.length > 0
              ? `${chips.join(" · ")}. Please check: ${actionErrors.join(" ")}`
              : summaryText && summaryText !== "Done."
              ? summaryText
              : chips.join(" · ")
          );
          setPhase("done");
        } else if (!latestTranscript) {
          setStatusText("No speech detected. Try again or type a command.");
          setPhase("error");
        } else if (summaryText && summaryText !== "Done.") {
          setStatusText(summaryText);
          setPhase("done");
        } else {
          setStatusText(
            "No form changes were matched. Please try phrasing it clearly."
          );
          setPhase("error");
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        const msg = err instanceof Error ? err.message : "Command failed.";
        setLastError(msg);
        setPhase("error");
        setStatusText(msg);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [
      appendVoiceTurn,
      captureRequestContext,
      createActionRun,
      waitForScreen,
      setLastError,
      setMessages,
      setMode,
      setPendingClarification,
      setPhase,
    ]
  );

  const consumeVoiceCommandStream = React.useCallback(
    async (body: string | FormData, headers: Record<string, string>, fallbackTranscript?: string) => {
      let next = await runStep(body, headers, fallbackTranscript);
      while (next) {
        next = await runStep(
          next.body,
          { "Content-Type": "application/json" },
          next.transcript,
          next.soFar
        );
      }
    },
    [runStep]
  );

  const runCommandText = React.useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) {
        setPhase("error");
        setStatusText("No speech detected. Try again or type a command.");
        return;
      }
      const pendingChoice = patientChoiceRef.current;
      const picked = pendingChoice?.options.find((o) => o.label === cleaned);
      if (pendingChoice && picked) {
        // The rest of the command is already known, so finish it without asking the AI again.
        patientChoiceRef.current = null;
        setPendingClarification(null);
        setPhase("executing");
        setStatusText(`Opening ${picked.label}…`);
        const actionRun = createActionRun();
        const done: string[] = [];
        const errors: string[] = [];
        const actions: EvaPageAction[] = [
          {
            type: "OPD_SELECT_PATIENT",
            appointmentId: picked.appointmentId,
            patientId: picked.patientId,
            patientName: picked.label,
          },
          ...pendingChoice.held,
        ];
        for (const action of actions) {
          const result = await actionRun.run(action);
          if (result.ok && result.label) done.push(result.label);
          if (result.error) errors.push(result.error);
          setAppliedChips([...done]);
        }
        setStatusText(
          [done.join(" · "), errors.length > 0 ? `Please check: ${errors.join(" ")}` : ""]
            .filter(Boolean)
            .join(". ")
        );
        setPhase(done.length > 0 ? "done" : "error");
        return;
      }
      const pendingIntent = pendingClarification
        ? {
            tool: pendingClarification.pendingIntentTool,
            argsJson: pendingClarification.pendingIntentArgsJson,
            question: pendingClarification.question,
          }
        : undefined;
      await consumeVoiceCommandStream(
        JSON.stringify({
          text: cleaned,
          pageContext: captureRequestContext(),
          recentTurns: recentVoiceTurns,
          ...(pendingIntent ? { pendingIntent } : {}),
        }),
        { "Content-Type": "application/json" },
        cleaned
      );
    },
    [
      consumeVoiceCommandStream,
      createActionRun,
      captureRequestContext,
      pendingClarification,
      recentVoiceTurns,
      setPendingClarification,
      setPhase,
    ]
  );

  const sendAudioSinglePass = React.useCallback(
    async (blob: Blob) => {
      const fd = new FormData();
      fd.append("audio", blob, "eva-voice.webm");
      fd.append("pageContext", JSON.stringify(captureRequestContext()));
      if (recentVoiceTurns.length > 0) {
        fd.append("recentTurns", JSON.stringify(recentVoiceTurns));
      }
      if (pendingClarification) {
        fd.append(
          "pendingIntent",
          JSON.stringify({
            tool: pendingClarification.pendingIntentTool,
            argsJson: pendingClarification.pendingIntentArgsJson,
            question: pendingClarification.question,
          })
        );
      }
      await consumeVoiceCommandStream(fd, {});
    },
    [consumeVoiceCommandStream, captureRequestContext, pendingClarification, recentVoiceTurns]
  );

  const recorder = useEvaAudioRecorder({
    timesliceMs: 250,
    minBlobBytes: 400,
    fftSize: 128,
    smoothingTimeConstant: 0.78,
    autoStopOnSilence: autoSendOnPause,
    silenceMs: 2500,
    minSpeechMs: 600,
    onSound: liveSpeech.onSound,
    onAudioCaptured: async (blob) => {
      stopWaveformLoop();
      const dictation = dictationRef.current;
      setPhase("transcribing");
      setStatusText("Understanding…");
      const text = await liveSpeech.finish();
      if (dictation !== dictationRef.current) return;
      // Without a complete live text the recording is sent, so no words are lost.
      await (text ? runCommandText(text) : sendAudioSinglePass(blob));
    },
    onTooShort: () => {
      stopWaveformLoop();
      liveSpeech.cancel();
      setPhase("idle");
      setStatusText("Tap mic to speak or type a command below.");
    },
    onError: (msg) => {
      stopWaveformLoop();
      liveSpeech.cancel();
      setLastError(msg);
      setPhase("error");
      setStatusText(
        msg.toLowerCase().includes("denied")
          ? "Microphone permission denied. Type your command below."
          : msg
      );
    },
  });

  const {
    isRecording,
    seconds,
    analyserRef,
    isRecordingRef,
    discardRecording,
    startRecording: startRecorder,
  } = recorder;

  const stopHardware = React.useCallback(() => {
    stopWaveformLoop();
    dictationRef.current++;
    liveSpeech.cancel();
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    // Closing the dock drops the recording. Only "Stop & Run" sends it.
    discardRecording();
  }, [stopWaveformLoop, discardRecording, liveSpeech]);

  React.useEffect(() => {
    if (!isOpen) {
      stopHardware();
      return;
    }
    return () => stopHardware();
  }, [isOpen, stopHardware]);

  // Zero-rerender 24-bar symmetrical waveform driven directly via DOM scaleY transforms
  React.useEffect(() => {
    if (!isRecording || !isOpen) {
      stopWaveformLoop();
      return;
    }

    const half = BAR_COUNT / 2;
    let dataArr: Uint8Array<ArrayBuffer> | null = null;
    let timeArr: Uint8Array<ArrayBuffer> | null = null;

    const tick = (now: number) => {
      if (!isRecordingRef.current) return;
      const analyser = analyserRef.current;
      let rmsBoost = 0;
      if (analyser) {
        if (!dataArr || dataArr.length !== analyser.frequencyBinCount) {
          dataArr = new Uint8Array(analyser.frequencyBinCount);
        }
        if (!timeArr || timeArr.length !== analyser.fftSize) {
          timeArr = new Uint8Array(analyser.fftSize);
        }
        analyser.getByteFrequencyData(dataArr);
        analyser.getByteTimeDomainData(timeArr);
        let sumSq = 0;
        for (let j = 0; j < timeArr.length; j++) {
          const n = (timeArr[j] - 128) / 128;
          sumSq += n * n;
        }
        rmsBoost = Math.min(1, Math.sqrt(sumSq / timeArr.length) * 3.8);
      }

      const idleRipple = 0.06 + Math.sin(now * 0.006) * 0.05;
      for (let i = 0; i < half; i++) {
        const freqIdx = dataArr
          ? Math.min(dataArr.length - 1, Math.floor((i / half) * 18) + 1)
          : 0;
        const freqVal = dataArr ? (dataArr[freqIdx] || 0) / 255 : 0;
        const raw = Math.max(freqVal, rmsBoost * 0.9);
        const envelope = 0.5 + 0.5 * Math.cos((i / half) * (Math.PI / 2));
        const target = Math.max(
          0.16,
          Math.min(1, raw * 1.65 * envelope + Math.abs(idleRipple))
        );
        const leftIdx = half - 1 - i;
        const rightIdx = half + i;

        const prevL = smoothedRef.current[leftIdx] ?? 0.16;
        const prevR = smoothedRef.current[rightIdx] ?? 0.16;
        const nextL = prevL + (target - prevL) * (target > prevL ? 0.52 : 0.2);
        const nextR = prevR + (target - prevR) * (target > prevR ? 0.52 : 0.2);
        smoothedRef.current[leftIdx] = nextL;
        smoothedRef.current[rightIdx] = nextR;

        const leftEl = barRefs.current[leftIdx];
        const rightEl = barRefs.current[rightIdx];
        if (leftEl) leftEl.style.transform = `scaleY(${nextL.toFixed(3)})`;
        if (rightEl) rightEl.style.transform = `scaleY(${nextR.toFixed(3)})`;
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => stopWaveformLoop();
  }, [isRecording, isOpen, analyserRef, isRecordingRef, stopWaveformLoop]);

  const branchId = pageContext.activeBranchId ?? null;
  const startListening = React.useCallback(async () => {
    setTranscript("");
    setAppliedChips([]);
    setLastError(null);
    smoothedRef.current = Array(BAR_COUNT).fill(0.16);
    for (let i = 0; i < BAR_COUNT; i++) {
      const el = barRefs.current[i];
      if (el) el.style.transform = "scaleY(0.16)";
    }
    setStatusText("Opening microphone...");
    liveSpeech.start(branchId);
    const ok = await startRecorder();
    if (ok) {
      setPhase("listening");
      setStatusText("Listening... speak naturally (Hindi, English or shorthand)");
    }
  }, [startRecorder, setLastError, setPhase, branchId, liveSpeech]);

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
    if (autoStartedRef.current || phase !== "idle") return;
    autoStartedRef.current = true;
    const t = window.setTimeout(() => {
      void startListening();
    }, 120);
    return () => window.clearTimeout(t);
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

  const handleStopAndRun = async () => {
    stopWaveformLoop();
    await liveSpeech.endSound();
    recorder.stopRecording();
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

  const isOpdPage = pageContext.pathname.startsWith("/opd");
  // Pop-ups keep their buttons at the bottom right, so Eva moves to the left corner.
  const dockPlaceClass = isDialogOpen
    ? "bottom-3 left-3"
    : `${isOpdPage ? "bottom-16" : "bottom-4"} left-1/2 -translate-x-1/2`;

  const handleContinueInChat = () => {
    stopHardware();
    const summaryLine = pendingClarification?.question || statusText || "";
    const trimmedTranscript = transcript.trim();
    if (trimmedTranscript || summaryLine) {
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const next = [...prev];
        if (trimmedTranscript && last?.content !== trimmedTranscript) {
          next.push({ id: `u-vo-${Date.now()}`, role: "user", content: trimmedTranscript });
        }
        if (summaryLine && (next[next.length - 1]?.role !== "assistant" || next[next.length - 1]?.content !== summaryLine)) {
          next.push({ id: `a-vo-${Date.now() + 1}`, role: "assistant", content: summaryLine });
        }
        return next;
      });
    }
    setMode("chat");
  };

  const quickChips = getEvaStarterPrompts({
    pathname: pageContext.pathname,
    pageContext,
    access,
  });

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
                onClick={() => void handleStopAndRun()}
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
                {!isDialogOpen && (pageContext.pageLabel || pageContext.activePatientName) && (
                  <span className="inline-flex items-center rounded-full border border-sky-200/80 bg-sky-50/90 px-2 py-0.5 text-[10px] font-semibold text-sky-700 truncate max-w-[230px]">
                    {isOpdPage && pageContext.activePatientName
                      ? `${pageContext.activePatientName}${
                          pageContext.activeWorkupReason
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
                <div className="relative mt-2 flex h-8 items-center justify-center gap-[3px] rounded-xl bg-slate-50 px-3 ring-1 ring-inset ring-sky-200/70">
                  {Array.from({ length: BAR_COUNT }).map((_, i) => (
                    <span
                      key={i}
                      ref={(el) => {
                        barRefs.current[i] = el;
                      }}
                      className="h-6 w-[3px] origin-center rounded-full bg-gradient-to-t from-[#2563EB] via-sky-400 to-indigo-500 will-change-transform"
                      style={{ transform: "scaleY(0.14)" }}
                    />
                  ))}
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
                        stopHardware();
                        void runCommandText(transcript);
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
                  onClick={() => void handleStopAndRun()}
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
                onClick={handleContinueInChat}
                title="Continue in Eva AI Chat"
                aria-label="Continue in Eva AI Chat"
                className="inline-flex h-9 items-center gap-1 rounded-full border border-slate-200/90 bg-white px-2.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span className={isDialogOpen ? "sr-only" : "hidden sm:inline"}>Chat</span>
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

          {/* Multi-Turn Interactive Question / Clarification Card */}
          {pendingClarification && !isListening && !isBusy && (
            <EvaQuestionCard
              clarification={pendingClarification}
              disabled={isBusy}
              onSubmitAnswer={(answer) => {
                stopHardware();
                void runCommandText(answer);
              }}
              onDismiss={() => {
                setPendingClarification(null);
                setPhase("idle");
                setStatusText("Tap mic to speak or type a command below.");
              }}
            />
          )}

          {/* Compact User Transcript Strip + Completed Checklist */}
          {(transcript || appliedChips.length > 0) && (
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
                    stopHardware();
                    void runCommandText(chip.prompt);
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
