"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  X,
  ArrowUp,
  Mic,
  Square,
  Maximize2,
  Loader2,
  MessageSquareText,
  Minus,
  Sparkles,
} from "lucide-react";
import { EvaAvatar, type EvaAvatarState } from "./EvaAvatar";
import { EvaConversationButtons, EvaConversationList } from "./EvaConversationList";
import { EvaMessageList } from "./EvaMessageList";
import {
  useEvaBridgeActions,
  type EvaChatActionCard,
  type EvaActionResult,
  type EvaChatMessage,
} from "./EvaAssistantProvider";
import {
  evaStoreActions,
  useEvaMode,
  evaMessage,
  getEvaState,
  useEvaConversation,
  useEvaOpenForm,
  useEvaStreaming,
  useEvaPageContext,
  useEvaPendingClarification,
  useEvaResume,
} from "@/lib/eva/eva-store";
import { useEvaCommand } from "./EvaCommandProvider";
import { EvaResumeQuestion } from "./EvaResumeQuestion";
import { evaConversations } from "@/lib/eva/conversations";
import { addForm } from "@/lib/eva/form-refs";
import { recentTurns } from "@/lib/eva/recent-turns";
import { useEvaLiveSpeech } from "@/hooks/useEvaLiveSpeech";
import { useEvaAudioRecorder } from "@/hooks/useEvaAudioRecorder";
import { getEvaStarterPrompts } from "@/lib/eva/starter-prompts";
import { EvaQuestionCard } from "./EvaQuestionCard";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import type { VoiceCommandStreamEvent } from "@/modules/ai/copilot/voice-planner";
import type { CopilotStreamEvent } from "@/modules/ai/copilot/chat-orchestrator";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/** The look that the Dictate and the Chat pop-up share. */
export const evaPanelClass =
  "fixed z-50 flex w-[min(390px,calc(100vw-24px))] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_24px_60px_-12px_rgba(15,23,42,0.38)] print:hidden";
export const evaComposerClass =
  "flex items-center gap-1.5 rounded-2xl border border-slate-300 bg-white p-1.5 transition-shadow focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-500/15";
/** 16px on a phone, because iOS zooms the page into a field with smaller text. */
export const evaInputClass =
  "h-9 min-w-0 flex-1 bg-transparent px-2 text-base text-slate-900 placeholder:text-slate-500 focus:outline-none sm:text-[13px]";
export const evaSendButtonClass =
  "inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500 pointer-coarse:h-11 pointer-coarse:w-11";
export const evaSuggestionClass =
  "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 pointer-coarse:min-h-11";
const headerButtonClass =
  "inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white pointer-coarse:h-11 pointer-coarse:w-11";

const PANEL_TABS = [
  { mode: "dictate", label: "Dictate", icon: Mic, activeClass: "bg-blue-600 text-white shadow-sm" },
  { mode: "chat", label: "Chat", icon: MessageSquareText, activeClass: "bg-violet-600 text-white shadow-sm" },
] as const;

interface EvaPanelHeaderProps {
  active: "dictate" | "chat";
  subtitle: string;
  avatarState: EvaAvatarState;
  /** Without it there is only one pop-up to use here, so the switch is left out. */
  onSwitch?: (mode: "dictate" | "chat") => void;
  onOpenPage?: () => void;
  onMinimize?: () => void;
  onClose: () => void;
  /** Beside an open form there is little room, so the switch becomes one button in the bar. */
  isCompact?: boolean;
  /** Makes the coloured bar the handle to move the pop-up with. */
  dragProps?: React.HTMLAttributes<HTMLDivElement>;
  /** The conversation buttons, beside the switch. */
  children?: React.ReactNode;
}

/** The top of both pop-ups: who EVA is working for, and the switch between Dictate and Chat. */
export function EvaPanelHeader({
  active,
  subtitle,
  avatarState,
  onSwitch,
  onOpenPage,
  onMinimize,
  onClose,
  isCompact = false,
  dragProps,
  children,
}: EvaPanelHeaderProps) {
  const other = PANEL_TABS.find(({ mode }) => mode !== active);
  return (
    <div className="shrink-0">
      <div
        {...dragProps}
        className={cn(
          "flex items-center gap-2.5 bg-linear-to-r from-blue-600 to-violet-600 py-2 pl-3 pr-2 text-white",
          dragProps?.className
        )}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white">
          <EvaAvatar size="sm" state={avatarState} interactive={false} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-bold leading-5">EVA</div>
          <div className="truncate text-xs font-medium leading-4 text-white/90">{subtitle}</div>
        </div>
        <div className="flex shrink-0 items-center">
          {isCompact && onSwitch && other && (
            <button
              type="button"
              onClick={() => onSwitch(other.mode)}
              title={other.label}
              aria-label={other.label}
              className={headerButtonClass}
            >
              <other.icon className="h-4 w-4" />
            </button>
          )}
          {onOpenPage && (
            <button
              type="button"
              onClick={onOpenPage}
              title="Open EVA's full page"
              aria-label="Open EVA's full page"
              className={headerButtonClass}
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              title="Make EVA small"
              aria-label="Minimize EVA"
              className={headerButtonClass}
            >
              <Minus className="h-[18px] w-[18px]" />
            </button>
          )}
          <button type="button" onClick={onClose} title="Close EVA" aria-label="Close EVA" className={headerButtonClass}>
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
      {!isCompact && (onSwitch || children) && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
          {onSwitch && (
            <div role="group" aria-label="Use EVA by voice or text" className="flex rounded-xl bg-slate-100 p-1">
              {PANEL_TABS.map(({ mode, label, icon: Icon, activeClass }) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={mode === active}
                  onClick={() => mode !== active && onSwitch(mode)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 pointer-coarse:h-10",
                    mode === active ? activeClass : "text-slate-600 hover:bg-white hover:text-slate-900"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
          )}
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * EvaFloatingChatCard
 * Persistent right-side AI assistant card that stays alive
 * across CRM page navigation, supporting SSE streaming, reversible page actions,
 * and 1-click confirmation cards for DB-saving writes.
 */
function describeActionProblem(result: EvaActionResult): string {
  const names = result.choices?.map((c) => c.label).join("; ");
  return names
    ? `${result.error} ${names}. Send the request again with the MRD number.`
    : result.error || "";
}

export function EvaFloatingChatCard({
  access,
}: {
  access?: EvaAccessSnapshot | null;
} = {}) {
  const router = useRouter();
  const mode = useEvaMode();
  const openForm = useEvaOpenForm();
  const { id: conversationId, messages, visit } = useEvaConversation();
  const isStreaming = useEvaStreaming();
  const pageContext = useEvaPageContext();
  const pendingClarification = useEvaPendingClarification();
  const { setMode, setMessages, setIsStreaming, setPendingClarification } = evaStoreActions;
  const { createActionRun, prepareRequest } = useEvaBridgeActions();

  const [input, setInput] = React.useState("");
  const [statusLabel, setStatusLabel] = React.useState("");
  const [isTranscribingMic, setIsTranscribingMic] = React.useState(false);
  /** The conversation from which the earlier ones are looked at. */
  const [listOpenIn, setListOpenIn] = React.useState<string | null>(null);
  const isListOpen = listOpenIn === conversationId && mode === "chat";
  const resume = useEvaResume();
  const command = useEvaCommand();
  const startNew = () => {
    command.reset();
    evaConversations.startNew();
  };
  const preparingRef = React.useRef(false);
  const bottomRef = React.useRef<HTMLDivElement>(null);

  /** What was typed before the microphone was tapped. The spoken words go after it. */
  const typedRef = React.useRef("");
  const showSpoken = React.useCallback((text: string) => {
    setInput([typedRef.current, text].filter(Boolean).join(" "));
  }, []);
  const liveSpeech = useEvaLiveSpeech(showSpoken);

  const inlineRecorder = useEvaAudioRecorder({
    onSound: liveSpeech.onSound,
    onTooShort: liveSpeech.cancel,
    timesliceMs: 250,
    minBlobBytes: 400,
    onAudioCaptured: async (blob) => {
      setIsTranscribingMic(true);
      try {
        const spoken = await liveSpeech.finish();
        if (spoken) return showSpoken(spoken);
        const fd = new FormData();
        fd.append("audio", blob, "eva-chat-mic.webm");
        const res = await fetch("/api/crm/copilot/transcribe", {
          method: "POST",
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success && data.transcript) {
          showSpoken(String(data.transcript).trim());
        } else {
          toast.error(data?.error || "Could not transcribe audio.");
        }
      } catch {
        toast.error("Failed to transcribe voice note.");
      } finally {
        setIsTranscribingMic(false);
      }
    },
    onError: (msg) => {
      liveSpeech.cancel();
      toast.error(msg);
    },
  });

  // Leaving the chat turns its microphone off.
  const { discardRecording } = inlineRecorder;
  React.useEffect(() => {
    if (mode === "chat") return;
    discardRecording();
    liveSpeech.cancel();
  }, [mode, discardRecording, liveSpeech]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming, mode]);

  if (mode !== "chat") return null;

  const changeAnswer = (id: string, change: (message: EvaChatMessage) => EvaChatMessage) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? change(m) : m)));

  /** Notes a step that worked, as a card for a form and as a label for anything else. */
  const noteDone = (id: string, { ok, form, label }: EvaActionResult) => {
    if (!ok) return;
    if (form) changeAnswer(id, (m) => ({ ...m, forms: addForm(m.forms ?? [], form) }));
    else if (label) {
      changeAnswer(id, (m) => ({ ...m, appliedActions: [...(m.appliedActions ?? []), label] }));
    }
  };

  /** The conversation of the patient on the screen, with what was said before this message. */
  const prepare = async () => {
    if (preparingRef.current) return null;
    preparingRef.current = true;
    try {
      const requestContext = await prepareRequest();
      return { requestContext, turns: recentTurns(getEvaState().conversation.messages) };
    } finally {
      preparingRef.current = false;
    }
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || isStreaming || preparingRef.current || inlineRecorder.isRecording || isTranscribingMic) return;
    setInput("");
    setListOpenIn(null);
    evaConversations.beforeCommand();
    const prepared = await prepare();
    if (!prepared) return;
    const { requestContext, turns } = prepared;

    const answer = evaMessage("assistant", "");
    const assistantMsgId = answer.id;
    setMessages((prev) => [...prev, evaMessage("user", text), answer]);

    setIsStreaming(true);
    setStatusLabel("Eva AI is thinking...");
    const actionRun = createActionRun();
    const notes: string[] = [];

    try {
      const res = await fetch("/api/crm/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          patientId: requestContext.activePatientId ?? null,
          appointmentId: requestContext.activeAppointmentId ?? null,
          pageContext: requestContext,
          history: turns.map((turn) => ({ role: turn.role, content: turn.text })),
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || "Eva AI could not respond.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const processLine = async (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        const payloadStr = trimmed.startsWith("data:")
          ? trimmed.slice(5).trim()
          : trimmed;
        if (!payloadStr || payloadStr === "[DONE]") return;

        try {
          const event = JSON.parse(payloadStr) as CopilotStreamEvent;
          if (event.type === "status") {
            setStatusLabel(event.status);
          } else if (event.type === "token") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + event.text } : m
              )
            );
          } else if (event.type === "page_action") {
            const result = await actionRun.run(event.action);
            if (result.error) notes.push(describeActionProblem(result));
            noteDone(assistantMsgId, result);
          } else if (event.type === "action_card") {
            const newCard: EvaChatActionCard = {
              id: crypto.randomUUID(),
              cardType: event.cardType,
              payload: event.payload,
              status: "pending",
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, actionCards: [...(m.actionCards || []), newCard] }
                  : m
              )
            );
          } else if (event.type === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: event.message || "An error occurred." }
                  : m
              )
            );
          }
        } catch {
          // ignore malformed partial JSON chunks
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

      // Shown last, so it corrects a reply that claims a step worked when it did not.
      if (notes.length > 0) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: [m.content, `Please check: ${notes.join(" ")}`].filter(Boolean).join("\n\n") }
              : m
          )
        );
      }

      // Ensure empty assistant bubbles never sit silently on screen
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== assistantMsgId) return m;
          const hasAnyOutput =
            Boolean(m.content?.trim()) ||
            Boolean(m.appliedActions?.length) ||
            Boolean(m.forms?.length) ||
            Boolean(m.actionCards?.length);
          return hasAnyOutput
            ? m
            : { ...m, content: "Done — let me know if you need anything else." };
        })
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: err instanceof Error ? err.message : "Failed to reach Eva AI.",
              }
            : m
        )
      );
    } finally {
      setIsStreaming(false);
      setStatusLabel("");
    }
  };

  const runClarificationReply = async (replyText: string) => {
    const activeClarification = pendingClarification;
    setPendingClarification(null);
    if (!activeClarification?.pendingIntentTool) {
      await sendMessage(replyText);
      return;
    }

    const prepared = await prepare();
    if (!prepared) return;
    const { requestContext, turns } = prepared;
    const answer = evaMessage("assistant", "");
    const assistantMsgId = answer.id;
    setMessages((prev) => [...prev, evaMessage("user", replyText), answer]);
    setIsStreaming(true);
    setStatusLabel("Applying your reply...");
    const actionRun = createActionRun();
    const notes: string[] = [];

    try {
      const res = await fetch("/api/crm/copilot/voice-command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: replyText,
          pageContext: requestContext,
          recentTurns: turns,
          pendingIntent: {
            tool: activeClarification.pendingIntentTool,
            argsJson: activeClarification.pendingIntentArgsJson,
            question: activeClarification.question,
          },
        }),
      });
      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || "Could not apply reply.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const processLine = async (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        try {
          const ev = JSON.parse(trimmed) as VoiceCommandStreamEvent;
          if (ev.type === "status") {
            setStatusLabel(ev.label);
          } else if (ev.type === "page_action") {
            const result = await actionRun.run(ev.action);
            if (result.error) notes.push(describeActionProblem(result));
            noteDone(assistantMsgId, result);
          } else if (ev.type === "clarification") {
            setPendingClarification(ev.clarification);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: ev.clarification.question } : m
              )
            );
          } else if (ev.type === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content:
                        notes.length > 0
                          ? `Please check: ${notes.join(" ")}`
                          : m.content || ev.errors.join(" ") || ev.summary || "Done.",
                    }
                  : m
              )
            );
          }
        } catch {
          // ignore malformed partial line
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) await processLine(line);
      }
      if (buffer.trim()) await processLine(buffer);
    } catch (err) {
      const problem = err instanceof Error ? err.message : "Failed to apply reply.";
      changeAnswer(assistantMsgId, (m) => ({ ...m, content: problem }));
    } finally {
      setIsStreaming(false);
      setStatusLabel("");
    }
  };

  const quickPrompts = getEvaStarterPrompts({
    pathname: pageContext.pathname,
    pageContext,
    access,
  });

  const isOpdPage = pageContext.pathname.startsWith("/opd");
  const lastMsg = messages[messages.length - 1];
  const showTypingDots =
    isStreaming && lastMsg?.role === "assistant" && !lastMsg.content;

  return (
    <aside
      data-eva-chat-card
      aria-label="Eva AI Assistant Chat"
      className={cn(
        evaPanelClass,
        "right-3 h-[min(600px,calc(100dvh-84px))] animate-in fade-in slide-in-from-bottom-4 duration-250 sm:right-4 motion-reduce:animate-none",
        // On a phone the chat would cover the form that it just opened.
        openForm && "max-sm:hidden",
        isOpdPage ? "bottom-16" : "bottom-4"
      )}
    >
      <EvaPanelHeader
        active="chat"
        subtitle={[
          pageContext.pageLabel || "Your clinic assistant",
          pageContext.activePatientName || visit?.patientName,
        ]
          .filter(Boolean)
          .join(" · ")}
        avatarState={isStreaming ? "thinking" : "idle"}
        onSwitch={setMode}
        onOpenPage={() => {
          setMode("closed");
          if (!resume) evaConversations.goOn();
          router.push("/dashboard/copilot");
        }}
        onClose={() => setMode("closed")}
      >
        <EvaConversationButtons
          isListOpen={isListOpen}
          onListOpenChange={(open) => setListOpenIn(open ? conversationId : null)}
          disabled={isStreaming}
          onStartNew={startNew}
        />
      </EvaPanelHeader>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto space-y-3.5 bg-slate-50 px-3.5 py-3.5">
        {isListOpen ? (
          <EvaConversationList
            onClose={() => setListOpenIn(null)}
            onBeforeOpen={command.reset}
            onStartNew={startNew}
          />
        ) : resume ? (
          <EvaResumeQuestion />
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-9 text-center space-y-3.5">
            <EvaAvatar size="xl" state="idle" showAura />
            <div>
              <h3 className="text-base font-bold text-slate-900">How can EVA help?</h3>
              <p className="mt-1 max-w-[280px] text-[13px] leading-relaxed text-slate-600">
                Ask about a patient, fill a form, book a visit or open any page.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {quickPrompts.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => void sendMessage(p.prompt)}
                  className={evaSuggestionClass}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <EvaMessageList isBusy={isStreaming} />
        )}

        {showTypingDots && !isListOpen && (
          <div className="flex items-center gap-2 pl-7">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-200/80 bg-white px-3 py-1.5 shadow-2xs">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="eva-typing-dot h-1.5 w-1.5 rounded-full bg-[#2563EB]"
                  style={{ animationDelay: `${i * 0.16}s` }}
                />
              ))}
              {statusLabel && (
                <span className="ml-1 text-xs font-medium text-slate-600">
                  {statusLabel}
                </span>
              )}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Shared Multi-Turn Interactive Question / Clarification Card */}
      {pendingClarification && !isListOpen && (
        <div className="border-t border-slate-200/70 bg-white px-2.5 pt-2 shrink-0">
          <EvaQuestionCard
            clarification={pendingClarification}
            disabled={isStreaming}
            onSubmitAnswer={(answer) => void runClarificationReply(answer)}
            onDismiss={() => setPendingClarification(null)}
          />
        </div>
      )}

      {/* Modern Pill Composer with Inline Voice-to-Chat Mic */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="shrink-0 border-t border-slate-200 bg-white p-3"
      >
        <div className={evaComposerClass}>
          <button
            type="button"
            disabled={isTranscribingMic || isStreaming}
            onClick={() => {
              if (inlineRecorder.isRecording) {
                void liveSpeech.endSound().then(inlineRecorder.stopRecording);
              } else {
                typedRef.current = input.trim();
                liveSpeech.start(pageContext.activeBranchId ?? null);
                void inlineRecorder.startRecording();
              }
            }}
            title={inlineRecorder.isRecording ? "Stop & transcribe" : "Voice to text"}
            aria-label={inlineRecorder.isRecording ? "Stop & transcribe" : "Voice to text"}
            className={cn(
              "inline-flex h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:min-w-11",
              inlineRecorder.isRecording
                ? "bg-rose-600 text-white hover:bg-rose-700"
                : "bg-blue-50 text-blue-700 hover:bg-blue-100"
            )}
          >
            {isTranscribingMic ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : inlineRecorder.isRecording ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span className="text-xs font-bold tabular-nums">
                  {inlineRecorder.seconds}s
                </span>
              </>
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask EVA anything"
            aria-label="Message to EVA"
            className={evaInputClass}
          />
          <button
            type="submit"
            disabled={!input.trim() || isStreaming || inlineRecorder.isRecording || isTranscribingMic}
            aria-label="Send message"
            className={evaSendButtonClass}
          >
            <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.5} />
          </button>
        </div>
      </form>
    </aside>
  );
}
