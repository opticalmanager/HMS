"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  useEvaBridgeActions,
  type EvaActionResult,
  type EvaActionRun,
  type EvaPatientChoice,
} from "./EvaAssistantProvider";
import type { EvaPageAction } from "@/modules/ai/copilot/tool-registry";
import type { VoiceCommandStreamEvent } from "@/modules/ai/copilot/voice-planner";
import {
  evaMessage,
  evaStoreActions,
  getEvaState,
  type EvaFormRef,
  useEvaMode,
  useEvaPageContext,
  useEvaPendingClarification,
  useEvaVoiceStatus,
  type EvaChatMessage,
  type EvaPendingClarification,
} from "@/lib/eva/eva-store";
import { evaConversations } from "@/lib/eva/conversations";
import { isEvaPagePath } from "@/lib/eva/eva-page-path";
import { addForm } from "@/lib/eva/form-refs";
import { recentTurns } from "@/lib/eva/recent-turns";
import { useEvaAudioRecorder } from "@/hooks/useEvaAudioRecorder";
import { useEvaLiveSpeech } from "@/hooks/useEvaLiveSpeech";

interface StepSoFar {
  run: EvaActionRun;
  chips: string[];
  forms: EvaFormRef[];
  /** Labels of steps that a form card shows already. */
  onCards: string[];
  step: number;
}

interface NextStep {
  body: string;
  transcript: string;
  soFar: StepSoFar;
}

const AUTO_SEND_STORAGE_KEY = "eva_voice_auto_send_v1";

export interface EvaCommand {
  /** What was heard or typed. While the person speaks it grows word by word. */
  transcript: string;
  statusText: string;
  setStatusText: (text: string) => void;
  /** What the running or last command has done so far. */
  appliedChips: string[];
  /** The built-in forms that it filled. */
  appliedForms: EvaFormRef[];
  isListening: boolean;
  isBusy: boolean;
  isRecording: boolean;
  seconds: number;
  analyserRef: React.RefObject<AnalyserNode | null>;
  isRecordingRef: React.RefObject<boolean>;
  autoSendOnPause: boolean;
  toggleAutoSendOnPause: () => void;
  startListening: () => Promise<void>;
  /** Ends the dictation and carries it out. */
  stopAndRun: () => Promise<void>;
  /** Carries out a typed command. A dictation that is still open is dropped. */
  runText: (text: string) => void;
  /** Drops the dictation or the running command. */
  stop: () => void;
  /** Forgets the last command, so the next one starts clean. */
  reset: () => void;
}

/** In the conversation the cards and labels say what was done, so the text does not repeat it. */
const withoutCards = (chips: string[], errors: string[], forms: EvaFormRef[]) =>
  [
    chips.length > 0
      ? forms.length > 0 && errors.length === 0
        ? "Done. Please check what I filled."
        : "Done."
      : "",
    errors.length > 0 ? `Please check: ${errors.join(" ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");

/** Adds what the person has to know, unless the text says it already. */
const withNotes = (text: string, notes: string[]) =>
  [text, ...notes.filter((note) => !text.includes(note))].join(" ");

const EvaCommandContext = React.createContext<EvaCommand | null>(null);

export function useEvaCommand(): EvaCommand {
  const ctx = React.useContext(EvaCommandContext);
  if (!ctx) throw new Error("useEvaCommand must be used within EvaCommandProvider");
  return ctx;
}

/**
 * Listens, sends commands and runs their steps. The sticky icon and EVA's own page share it,
 * so both can do the same, and a command goes on while its steps move between pages.
 */
export function EvaCommandProvider({ children }: { children: React.ReactNode }) {
  const mode = useEvaMode();
  const onEvaPage = isEvaPagePath(usePathname());
  const onEvaPageRef = React.useRef(onEvaPage);
  React.useEffect(() => {
    onEvaPageRef.current = onEvaPage;
    // EVA's page has its own microphone and conversation.
    if (onEvaPage) evaStoreActions.setMode("closed");
  }, [onEvaPage]);
  const isActive = mode === "dictate" || onEvaPage;

  const pageContext = useEvaPageContext();
  const phase = useEvaVoiceStatus();
  const pendingClarification = useEvaPendingClarification();
  const {
    setMode,
    setMessages,
    setVoiceStatus: setPhase,
    setLastError,
    setPendingClarification,
  } = evaStoreActions;
  const { createActionRun, captureRequestContext, prepareRequest, waitForScreen } = useEvaBridgeActions();
  /** Counted up when a dictation is dropped, so that its late text is ignored. */
  const dictationRef = React.useRef(0);
  // Set while the user is picking between patients who fit the spoken name.
  const patientChoiceRef = React.useRef<{
    options: EvaPatientChoice[];
    held: EvaPageAction[];
  } | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const [transcript, setTranscript] = React.useState("");
  const liveSpeech = useEvaLiveSpeech(setTranscript);
  const [statusText, setStatusText] = React.useState("");
  const [appliedChips, setAppliedChips] = React.useState<string[]>([]);
  const [appliedForms, setAppliedForms] = React.useState<EvaFormRef[]>([]);
  const [autoSendOnPause, setAutoSendOnPause] = React.useState(false);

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
      // A dictation that waits for its patient goes on when the answer opens one.
      const waiting =
        !previous && getEvaState().pendingClarification?.pendingIntentTool === "select_opd_patient"
          ? patientChoiceRef.current
          : null;
      patientChoiceRef.current = null;

      const chips: string[] = [...(previous?.chips ?? [])];
      const onCards: string[] = [...(previous?.onCards ?? [])];
      let forms: EvaFormRef[] = previous?.forms ?? [];
      /** Notes a step that worked, as a card for a form and as a line for anything else. */
      const noteDone = ({ label, form }: EvaActionResult) => {
        if (label) chips.push(label);
        if (form) {
          forms = addForm(forms, form);
          if (label) onCards.push(label);
        }
        setAppliedChips(chips.filter((chip) => !onCards.includes(chip)));
        setAppliedForms(forms);
      };
      setAppliedChips(chips.filter((chip) => !onCards.includes(chip)));
      setAppliedForms(forms);
      setPhase("transcribing");
      setStatusText(previous ? "Continuing here…" : "Understanding…");
      if (fallbackTranscript) {
        setTranscript(fallbackTranscript);
      }

      let continueWith = "";
      const actionErrors: string[] = [];
      const actionNotes: string[] = [];
      const cards: Array<{ cardType: string; payload: Record<string, unknown> }> = [];
      let latestTranscript = fallbackTranscript || "";
      let summaryText = "";
      let patientChoices: EvaPatientChoice[] | null = null;
      const clarificationRef: { current: EvaPendingClarification | null } = { current: null };
      /** The conversation that the last step belongs to. */
      let conversationId = getEvaState().conversation.id;

      /** Adds this command and its outcome to the conversation. */
      const showInConversation = (reply: string, more: Partial<EvaChatMessage> = {}) => {
        const { conversation } = getEvaState();
        // The person went to another conversation in the meantime.
        if (conversation.id !== conversationId) return;
        evaStoreActions.updateConversation(conversationId, {
          messages: [
            ...conversation.messages,
            evaMessage("user", latestTranscript || "Voice command"),
            evaMessage("assistant", reply, {
              appliedActions: chips.filter((chip) => !onCards.includes(chip)),
              forms,
              ...more,
            }),
          ],
        });
      };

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
            if (controller.signal.aborted) return;
            conversationId = getEvaState().conversation.id;
            if (result.choices) {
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
            if (result.ok) noteDone(result);
            if (result.note) actionNotes.push(result.note);
            if (result.ok && ev.action.type === "OPD_SELECT_PATIENT" && waiting) {
              for (const held of waiting.held.splice(0)) {
                const heldResult = await actionRun.run(held);
                if (heldResult.ok) noteDone(heldResult);
                if (heldResult.note) actionNotes.push(heldResult.note);
                if (heldResult.error) actionErrors.push(heldResult.error);
              }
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
              soFar: { run: actionRun, chips, forms, onCards, step },
            };
          }
        }

        if (cards.length > 0) {
          setPendingClarification(null);
          setStatusText(summaryText || "Please confirm this action:");
          // Must settle the phase before handing off to chat — otherwise the dock
          // reopens stuck in "transcribing" and the auto-start mic never fires again.
          setPhase("done");
          showInConversation(
            [
              summaryText || "Please confirm this action:",
              actionErrors.length > 0 ? `Please check: ${actionErrors.join(" ")}` : "",
            ]
              .filter(Boolean)
              .join(" "),
            {
              actionCards: cards.map(({ cardType, payload }) => ({
                id: crypto.randomUUID(),
                cardType,
                payload,
                status: "pending" as const,
              })),
            }
          );
          if (!onEvaPageRef.current) setMode("chat");
          return;
        }

        if (clarificationRef.current) {
          if (patientChoices) {
            patientChoiceRef.current = {
              options: patientChoices,
              held: [...(waiting?.held ?? []), ...actionRun.heldActions()],
            };
          }
          // Set after the actions, because opening a patient clears earlier questions.
          setPendingClarification(clarificationRef.current);
          const question = [
            clarificationRef.current.question,
            ...(patientChoices ? [] : actionErrors),
          ].join(" ");
          setStatusText(question);
          setPhase("needs_input");
          showInConversation(question, {
            asksPatient: clarificationRef.current.pendingIntentTool === "select_opd_patient",
          });
          return;
        }

        setPendingClarification(null);
        const [outcome, reply]: ["done" | "error", string] =
          actionErrors.length > 0 && chips.length === 0
            ? // A failure of the whole command arrives twice, as an event and in the outcome.
              ["error", Array.from(new Set(actionErrors)).join(" ")]
            : chips.length > 0
              ? // The model wrote its summary before the actions ran, so it is only shown when
                // every action worked.
                [
                  "done",
                  actionErrors.length > 0
                    ? `${chips.join(" · ")}. Please check: ${actionErrors.join(" ")}`
                    : summaryText && summaryText !== "Done."
                      ? summaryText
                      : chips.join(" · "),
                ]
              : !latestTranscript
                ? ["error", "No speech detected. Try again or type a command."]
                : summaryText && summaryText !== "Done."
                  ? ["done", summaryText]
                  : ["error", "No form changes were matched. Please try phrasing it clearly."];
        setStatusText(withNotes(reply, actionNotes));
        setPhase(outcome);
        if (latestTranscript) {
          showInConversation(
            withNotes(
              outcome === "done" && reply.startsWith(chips.join(" · "))
                ? withoutCards(chips, actionErrors, forms)
                : reply,
              actionNotes
            )
          );
        }
      } catch (err) {
        if (controller.signal.aborted) {
          // What was done before the person stopped it still stands in the forms.
          if (chips.length > 0) showInConversation("Stopped before everything was done.");
          return;
        }
        const msg = err instanceof Error ? err.message : "Command failed.";
        if (latestTranscript) showInConversation(msg);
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
      captureRequestContext,
      createActionRun,
      waitForScreen,
      setLastError,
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
        const lines: string[] = [];
        let forms: EvaFormRef[] = [];
        setAppliedChips([]);
        setAppliedForms([]);
        const errors: string[] = [];
        const notes: string[] = [];
        const actions: EvaPageAction[] = [
          {
            type: "OPD_SELECT_PATIENT",
            appointmentId: picked.appointmentId,
            patientId: picked.patientId,
            patientName: picked.name ?? picked.label,
            newVisit: picked.newVisit,
          },
          ...pendingChoice.held,
        ];
        for (const [index, action] of actions.entries()) {
          const result = await actionRun.run(action);
          // Without the patient the rest is not done, so nothing else is reported.
          if (index === 0 && !result.ok) {
            errors.push(result.error || "The patient was not opened, so nothing was filled.");
            break;
          }
          if (result.ok && result.label) {
            done.push(result.label);
            if (!result.form) lines.push(result.label);
          }
          if (result.form) forms = addForm(forms, result.form);
          if (result.error) errors.push(result.error);
          if (result.note) notes.push(result.note);
          setAppliedChips([...lines]);
          setAppliedForms(forms);
        }
        const reply = [
          done.join(" · "),
          errors.length > 0 ? `${done.length > 0 ? "Please check: " : ""}${errors.join(" ")}` : "",
        ]
          .filter(Boolean)
          .join(". ");
        setStatusText(withNotes(reply, notes));
        setPhase(done.length > 0 ? "done" : "error");
        setMessages((prev) => [
          ...prev,
          evaMessage("user", cleaned),
          evaMessage("assistant", withNotes(done.length > 0 ? withoutCards(done, errors, forms) : reply, notes), {
            appliedActions: lines,
            forms,
          }),
        ]);
        return;
      }
      const pendingIntent = pendingClarification
        ? {
            tool: pendingClarification.pendingIntentTool,
            argsJson: pendingClarification.pendingIntentArgsJson,
            question: pendingClarification.question,
          }
        : undefined;
      setPhase("transcribing");
      setStatusText("Understanding…");
      const dictation = dictationRef.current;
      const pageContext = await prepareRequest();
      if (dictation !== dictationRef.current) return;
      await consumeVoiceCommandStream(
        JSON.stringify({
          text: cleaned,
          pageContext,
          recentTurns: recentTurns(getEvaState().conversation.messages),
          ...(pendingIntent ? { pendingIntent } : {}),
        }),
        { "Content-Type": "application/json" },
        cleaned
      );
    },
    [
      consumeVoiceCommandStream,
      createActionRun,
      prepareRequest,
      pendingClarification,
      setMessages,
      setPendingClarification,
      setPhase,
    ]
  );

  const sendAudioSinglePass = React.useCallback(
    async (blob: Blob) => {
      const dictation = dictationRef.current;
      const pageContext = await prepareRequest();
      if (dictation !== dictationRef.current) return;
      const fd = new FormData();
      fd.append("audio", blob, "eva-voice.webm");
      fd.append("pageContext", JSON.stringify(pageContext));
      const turns = recentTurns(getEvaState().conversation.messages);
      if (turns.length > 0) fd.append("recentTurns", JSON.stringify(turns));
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
    [consumeVoiceCommandStream, prepareRequest, pendingClarification]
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
      const dictation = dictationRef.current;
      setPhase("transcribing");
      setStatusText("Understanding…");
      const text = await liveSpeech.finish();
      if (dictation !== dictationRef.current) return;
      // Without a complete live text the recording is sent, so no words are lost.
      await (text ? runCommandText(text) : sendAudioSinglePass(blob));
    },
    onTooShort: () => {
      liveSpeech.cancel();
      setPhase("idle");
      setStatusText("Tap mic to speak or type a command below.");
    },
    onError: (msg) => {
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
    dictationRef.current++;
    liveSpeech.cancel();
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    // Closing the dock drops the recording. Only "Stop & Run" sends it.
    discardRecording();
  }, [discardRecording, liveSpeech]);

  React.useEffect(() => {
    if (!isActive) {
      stopHardware();
      return;
    }
    return () => stopHardware();
  }, [isActive, stopHardware]);

  const branchId = pageContext.activeBranchId ?? null;
  const startListening = React.useCallback(async () => {
    if (evaConversations.beforeCommand()) patientChoiceRef.current = null;
    setTranscript("");
    setAppliedChips([]);
    setAppliedForms([]);
    setLastError(null);
    setStatusText("Opening microphone...");
    liveSpeech.start(branchId);
    const ok = await startRecorder();
    if (ok) {
      setPhase("listening");
      setStatusText("Listening... speak naturally (Hindi, English or shorthand)");
    }
  }, [startRecorder, setLastError, setPhase, branchId, liveSpeech]);

  const { stopRecording } = recorder;
  const stopAndRun = React.useCallback(async () => {
    await liveSpeech.endSound();
    stopRecording();
  }, [liveSpeech, stopRecording]);

  const runText = React.useCallback(
    (text: string) => {
      stopHardware();
      if (evaConversations.beforeCommand()) patientChoiceRef.current = null;
      void runCommandText(text);
    },
    [stopHardware, runCommandText]
  );

  const reset = React.useCallback(() => {
    stopHardware();
    patientChoiceRef.current = null;
    setPhase("idle");
    setTranscript("");
    setAppliedChips([]);
    setAppliedForms([]);
  }, [stopHardware, setPhase]);

  const command = React.useMemo<EvaCommand>(
    () => ({
      transcript,
      statusText,
      setStatusText,
      appliedChips,
      appliedForms,
      isListening: phase === "listening",
      isBusy: phase === "transcribing" || phase === "executing",
      isRecording,
      seconds,
      analyserRef,
      isRecordingRef,
      autoSendOnPause,
      toggleAutoSendOnPause,
      startListening,
      stopAndRun,
      runText,
      stop: stopHardware,
      reset,
    }),
    [
      transcript,
      statusText,
      appliedChips,
      appliedForms,
      phase,
      isRecording,
      seconds,
      analyserRef,
      isRecordingRef,
      autoSendOnPause,
      toggleAutoSendOnPause,
      startListening,
      stopAndRun,
      runText,
      stopHardware,
      reset,
    ]
  );

  return <EvaCommandContext.Provider value={command}>{children}</EvaCommandContext.Provider>;
}
