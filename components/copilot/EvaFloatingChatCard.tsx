"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  X,
  ArrowUp,
  Mic,
  Square,
  Maximize2,
  Trash2,
  CheckCircle2,
  Loader2,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { EvaAvatar } from "./EvaAvatar";
import {
  useEvaBridgeActions,
  type EvaChatActionCard,
  type EvaActionResult,
} from "./EvaAssistantProvider";
import {
  evaStoreActions,
  useEvaMode,
  useEvaMessages,
  useEvaStreaming,
  useEvaPageContext,
  useEvaPendingClarification,
} from "@/lib/eva/eva-store";
import { useEvaLiveSpeech } from "@/hooks/useEvaLiveSpeech";
import { useEvaAudioRecorder } from "@/hooks/useEvaAudioRecorder";
import { getEvaStarterPrompts } from "@/lib/eva/starter-prompts";
import { EvaQuestionCard } from "./EvaQuestionCard";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import type { VoiceCommandStreamEvent } from "@/modules/ai/copilot/voice-planner";
import { mapActionCardToConfirmPayload } from "@/modules/ai/copilot/confirm-contract";
import type { CopilotStreamEvent } from "@/modules/ai/copilot/chat-orchestrator";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/**
 * EvaFloatingChatCard
 * Modern brushed-glass persistent right-side AI assistant card that stays alive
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
  const messages = useEvaMessages();
  const isStreaming = useEvaStreaming();
  const pageContext = useEvaPageContext();
  const pendingClarification = useEvaPendingClarification();
  const { setMode, setMessages, setIsStreaming, clearChat, setPendingClarification } = evaStoreActions;
  const { createActionRun, captureRequestContext } = useEvaBridgeActions();

  const [input, setInput] = React.useState("");
  const [statusLabel, setStatusLabel] = React.useState("");
  const [isTranscribingMic, setIsTranscribingMic] = React.useState(false);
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

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming, mode]);

  if (mode !== "chat") return null;

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || isStreaming || inlineRecorder.isRecording || isTranscribingMic) return;
    setInput("");

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;

    const history = messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text },
      { id: assistantMsgId, role: "assistant", content: "", actionCards: [], appliedActions: [] },
    ]);

    setIsStreaming(true);
    setStatusLabel("Eva AI is thinking...");
    const requestContext = captureRequestContext();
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
          history,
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
            const appliedLabel = result.ok ? result.label : undefined;
            if (result.error) notes.push(describeActionProblem(result));
            if (appliedLabel) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, appliedActions: [...(m.appliedActions || []), appliedLabel] }
                    : m
                )
              );
            }
          } else if (event.type === "action_card") {
            const newCard: EvaChatActionCard = {
              id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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

  const handleConfirmCard = async (msgId: string, card: EvaChatActionCard) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              actionCards: m.actionCards?.map((c) =>
                c.id === card.id ? { ...c, status: "confirming" } : c
              ),
            }
          : m
      )
    );

    const body = mapActionCardToConfirmPayload(
      { cardType: card.cardType, payload: card.payload },
      { fallbackBranchId: pageContext.activeBranchId ?? null }
    );

    try {
      const res = await fetch("/api/crm/copilot/actions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Action failed");
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                actionCards: m.actionCards?.map((c) =>
                  c.id === card.id ? { ...c, status: "confirmed" } : c
                ),
              }
            : m
        )
      );
      toast.success("Action confirmed");
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                actionCards: m.actionCards?.map((c) =>
                  c.id === card.id ? { ...c, status: "pending" } : c
                ),
              }
            : m
        )
      );
      toast.error(err instanceof Error ? err.message : "Failed to confirm action");
    }
  };

  const handleDismissCard = (msgId: string, cardId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              actionCards: m.actionCards?.map((c) =>
                c.id === cardId ? { ...c, status: "cancelled" } : c
              ),
            }
          : m
      )
    );
  };

  const runClarificationReply = async (replyText: string) => {
    const activeClarification = pendingClarification;
    setPendingClarification(null);
    if (!activeClarification?.pendingIntentTool) {
      await sendMessage(replyText);
      return;
    }

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: replyText },
      { id: assistantMsgId, role: "assistant", content: "", actionCards: [], appliedActions: [] },
    ]);
    setIsStreaming(true);
    setStatusLabel("Applying your reply...");
    const requestContext = captureRequestContext();
    const actionRun = createActionRun();
    const notes: string[] = [];

    try {
      const res = await fetch("/api/crm/copilot/voice-command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: replyText,
          pageContext: requestContext,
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
            const label = result.ok ? result.label : undefined;
            if (result.error) notes.push(describeActionProblem(result));
            if (label) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, appliedActions: [...(m.appliedActions || []), label] }
                    : m
                )
              );
            }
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
                          : m.content || ev.errors[0] || ev.summary || "Done.",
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
      toast.error(err instanceof Error ? err.message : "Failed to apply reply.");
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
        "fixed right-4 z-50 flex h-[min(590px,calc(100vh-84px))] w-[min(390px,calc(100vw-24px))] flex-col overflow-hidden rounded-[22px] border border-slate-200/90 bg-white shadow-2xl print:hidden animate-in fade-in slide-in-from-bottom-4 duration-250",
        isOpdPage ? "bottom-16" : "bottom-4"
      )}
    >
      {/* Top Aurora Accent Strip */}
      <div
        aria-hidden="true"
        className={cn(
          "h-[3px] w-full shrink-0",
          isStreaming
            ? "eva-aurora-border"
            : "bg-gradient-to-r from-sky-400 via-[#2563EB] to-violet-500"
        )}
      />

      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200/70 bg-gradient-to-r from-sky-50/80 via-white to-violet-50/70 px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative">
            <EvaAvatar size="sm" state={isStreaming ? "thinking" : "idle"} showAura={isStreaming} />
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[13px] font-bold text-slate-900 leading-none">
              Eva AI
              <Sparkles className="h-3 w-3 text-[#2563EB]" />
            </div>
            <div className="mt-1 text-[10px] font-medium text-slate-500 truncate">
              {pageContext.pageLabel || "CRM Assistant"}
              {pageContext.activePatientName ? ` · ${pageContext.activePatientName}` : ""}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMode("dictate")}
            title="Switch to live voice dock"
            aria-label="Switch to live voice dock"
            className="inline-flex h-7 items-center gap-1 rounded-full border border-sky-200/90 bg-sky-50/80 px-2.5 text-[10px] font-semibold text-[#2563EB] transition-colors hover:bg-sky-100 cursor-pointer"
          >
            <Mic className="h-3 w-3" />
            Voice
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              title="Clear chat"
              aria-label="Clear chat"
              className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMode("closed");
              router.push("/dashboard/copilot");
            }}
            title="Open Full Eva AI Workspace"
            aria-label="Open Full Eva AI Workspace"
            className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#2563EB] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMode("closed")}
            title="Close Eva AI"
            aria-label="Close Eva AI"
            className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3.5 bg-gradient-to-b from-slate-50/50 via-white to-sky-50/30">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-9 text-center space-y-3.5">
            <div className="relative">
              <div
                aria-hidden="true"
                className="absolute inset-0 scale-125 rounded-full bg-gradient-to-tr from-sky-400/25 via-blue-500/20 to-violet-500/25 blur-xl"
              />
              <EvaAvatar size="xl" state="idle" showAura={true} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">How can Eva AI help?</h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500 max-w-[265px]">
                Ask about patients, fill OPD forms by voice or text, add workup tabs, or navigate your clinic workspace.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {quickPrompts.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => void sendMessage(p.prompt)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-200/90 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
                >
                  <Sparkles className="h-2.5 w-2.5 text-sky-500" />
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={cn(
                  "flex gap-2 animate-in fade-in slide-in-from-bottom-1 duration-200",
                  isUser ? "justify-end" : "justify-start"
                )}
              >
                {!isUser && (
                  <EvaAvatar
                    size="xs"
                    state={isStreaming && msg.id === lastMsg?.id ? "thinking" : "idle"}
                    interactive={false}
                    className="mt-1 shrink-0"
                  />
                )}
                <div className={cn("max-w-[84%] space-y-1.5", isUser && "items-end")}>
                  {msg.content && (
                    <div
                      className={cn(
                        "rounded-2xl px-3.5 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words",
                        isUser
                          ? "bg-gradient-to-br from-[#2563EB] to-indigo-600 text-white rounded-br-sm shadow-[0_6px_18px_-6px_rgba(37,99,235,0.5)]"
                          : "bg-white border border-slate-200/90 text-slate-800 rounded-bl-sm shadow-2xs"
                      )}
                    >
                      {msg.content}
                    </div>
                  )}

                  {msg.appliedActions && msg.appliedActions.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {msg.appliedActions.map((label, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700"
                        >
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          {label}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.actionCards?.map((card) => (
                    <div
                      key={card.id}
                      className={cn(
                        "rounded-2xl border p-3 text-[11.5px] space-y-2 shadow-2xs transition-colors",
                        card.status === "confirmed"
                          ? "border-emerald-200 bg-emerald-50/70"
                          : card.status === "cancelled"
                          ? "border-slate-200 bg-slate-50 opacity-65"
                          : "border-amber-200/90 bg-gradient-to-br from-amber-50/90 to-white"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 font-bold text-slate-900 text-[11px]">
                          <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                          {card.cardType.replace(/_/g, " ")}
                        </span>
                        <span className="rounded-full bg-white/90 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-500 ring-1 ring-slate-200/80">
                          {card.status === "confirmed"
                            ? "Done"
                            : card.status === "cancelled"
                            ? "Dismissed"
                            : "Review"}
                        </span>
                      </div>
                      <div className="text-slate-600 leading-snug line-clamp-3">
                        {String(
                          card.payload.summary ||
                            card.payload.message ||
                            card.payload.reason ||
                            card.payload.patientName ||
                            "Review and confirm this action."
                        )}
                      </div>
                      {card.status === "confirmed" ? (
                        <div className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed
                        </div>
                      ) : card.status === "cancelled" ? null : (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={card.status === "confirming"}
                            onClick={() => void handleConfirmCard(msg.id, card)}
                            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#2563EB] to-indigo-600 px-3 py-1 text-[11px] font-semibold text-white shadow-xs transition-transform hover:scale-[1.02] disabled:opacity-50 cursor-pointer"
                          >
                            {card.status === "confirming" && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={card.status === "confirming"}
                            onClick={() => handleDismissCard(msg.id, card.id)}
                            className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}

        {showTypingDots && (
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
                <span className="ml-1 text-[10px] font-medium text-slate-500">
                  {statusLabel}
                </span>
              )}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Shared Multi-Turn Interactive Question / Clarification Card */}
      {pendingClarification && (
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
        className="border-t border-slate-200/70 bg-white p-2.5 shrink-0"
      >
        <div className="flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/90 p-1 pl-1.5 transition-all focus-within:border-sky-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-sky-500/12">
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
              "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full px-2 shadow-2xs ring-1 transition-colors cursor-pointer disabled:opacity-50",
              inlineRecorder.isRecording
                ? "bg-rose-600 text-white ring-rose-500"
                : "bg-white text-slate-600 ring-slate-200/80 hover:bg-sky-50 hover:text-[#2563EB] hover:ring-sky-300"
            )}
          >
            {isTranscribingMic ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : inlineRecorder.isRecording ? (
              <>
                <Square className="h-2.5 w-2.5 fill-current" />
                <span className="font-mono text-[10px] font-bold tabular-nums">
                  {inlineRecorder.seconds}s
                </span>
              </>
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Eva AI or give a command..."
            className="h-8 flex-1 bg-transparent px-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isStreaming || inlineRecorder.isRecording || isTranscribingMic}
            aria-label="Send message"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-indigo-600 text-white shadow-xs transition-all hover:scale-105 disabled:opacity-35 disabled:hover:scale-100 cursor-pointer"
          >
            <ArrowUp className="h-3.5 w-3.5 stroke-[2.5]" />
          </button>
        </div>
      </form>
    </aside>
  );
}
