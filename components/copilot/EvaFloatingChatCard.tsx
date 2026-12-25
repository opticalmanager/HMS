"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Send,
  Mic,
  Maximize2,
  Trash2,
  CheckCircle2,
  Loader2,
  Sparkles,
} from "lucide-react";
import { EvaAvatar } from "./EvaAvatar";
import { useEvaAssistant, type EvaChatActionCard } from "./EvaAssistantProvider";
import type { CopilotStreamEvent } from "@/modules/ai/copilot/chat-orchestrator";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/**
 * EvaFloatingChatCard
 * Compact persistent right-side AI assistant card that stays alive across CRM page navigation.
 * Supports SSE streaming, direct reversible page actions, and 1-click confirmation cards for writes.
 */
export function EvaFloatingChatCard() {
  const router = useRouter();
  const {
    mode,
    setMode,
    messages,
    setMessages,
    isStreaming,
    setIsStreaming,
    pageContext,
    executePageAction,
    clearChat,
  } = useEvaAssistant();

  const [input, setInput] = React.useState("");
  const [statusLabel, setStatusLabel] = React.useState("");
  const bottomRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming, mode]);

  if (mode !== "chat") return null;

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || isStreaming) return;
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

    try {
      const res = await fetch("/api/crm/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          patientId: pageContext.activePatientId ?? null,
          appointmentId: pageContext.activeAppointmentId ?? null,
          pageContext,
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

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payloadStr = trimmed.slice(5).trim();
          if (!payloadStr || payloadStr === "[DONE]") continue;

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
              const appliedLabel = await executePageAction(event.action);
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
            // ignore partial SSE JSON
          }
        }
      }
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

    const actionName =
      card.cardType === "BLOCK_SLOT"
        ? "CONFIRM_BLOCK_SLOT"
        : card.cardType === "BOOK_FOLLOWUP"
        ? "CONFIRM_BOOK_FOLLOWUP"
        : card.cardType === "NOTIFY_STAFF"
        ? "CONFIRM_NOTIFY_STAFF"
        : card.cardType === "REGISTER_PATIENT"
        ? "CONFIRM_REGISTER_PATIENT"
        : card.cardType === "UPDATE_PATIENT"
        ? "CONFIRM_UPDATE_PATIENT"
        : card.cardType === "UPDATE_APPOINTMENT_STATUS"
        ? "CONFIRM_UPDATE_APPOINTMENT_STATUS"
        : "CONFIRM_CREATE_ENQUIRY";

    try {
      const res = await fetch("/api/crm/copilot/actions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionName, payload: card.payload }),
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

  const quickPrompts = pageContext.pathname.startsWith("/opd")
    ? [
        "Add a Myopia Case Sheet",
        "Open Prescription modal",
        "Who is next in queue?",
      ]
    : ["Who is next in today's queue?", "Open OPD console", "Check tomorrow's slots"];

  return (
    <aside
      data-eva-chat-card
      aria-label="Eva AI Assistant Chat"
      className="fixed bottom-4 right-4 z-50 flex h-[min(560px,calc(100vh-88px))] w-[min(370px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-sky-200/90 bg-white/98 shadow-[0_18px_55px_rgba(15,23,42,0.22)] backdrop-blur-xl print:hidden animate-in fade-in slide-in-from-right-4 duration-200"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200/80 bg-gradient-to-r from-sky-50/90 via-white to-violet-50/70 px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <EvaAvatar size="sm" state={isStreaming ? "thinking" : "idle"} showAura={isStreaming} />
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 leading-none">Eva AI</div>
            <div className="mt-0.5 text-[10px] font-medium text-slate-500 truncate">
              {pageContext.pageLabel || "CRM Assistant"}
              {pageContext.activePatientName ? ` · ${pageContext.activePatientName}` : ""}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              title="Clear chat"
              aria-label="Clear chat"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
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
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#2563EB] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMode("closed")}
            title="Close Eva AI"
            aria-label="Close Eva AI"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 bg-slate-50/40">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center space-y-3">
            <EvaAvatar size="xl" state="idle" showAura={true} />
            <div>
              <h3 className="text-xs font-bold text-slate-900">How can Eva AI help?</h3>
              <p className="mt-1 text-[11px] text-slate-500 max-w-[260px]">
                Ask about patients, fill OPD forms, add workup tabs, or navigate anywhere your role allows.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {quickPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void sendMessage(p)}
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-50 cursor-pointer"
                >
                  <Sparkles className="h-2.5 w-2.5 text-sky-500" />
                  {p}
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
                className={cn("flex gap-2", isUser ? "justify-end" : "justify-start")}
              >
                {!isUser && (
                  <EvaAvatar
                    size="xs"
                    state={isStreaming && msg.id === messages[messages.length - 1]?.id ? "thinking" : "idle"}
                    interactive={false}
                    className="mt-1"
                  />
                )}
                <div className={cn("max-w-[85%] space-y-1.5", isUser && "items-end")}>
                  {msg.content && (
                    <div
                      className={cn(
                        "rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words",
                        isUser
                          ? "bg-[#2563EB] text-white rounded-br-sm"
                          : "bg-white border border-slate-200 text-slate-800 rounded-bl-sm shadow-2xs"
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
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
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
                      className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] space-y-2"
                    >
                      <div className="font-bold text-slate-900">
                        {card.cardType.replace(/_/g, " ")}
                      </div>
                      <div className="text-slate-600 line-clamp-3">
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
                          <CheckCircle2 className="h-3 w-3" /> Confirmed
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={card.status === "confirming"}
                          onClick={() => void handleConfirmCard(msg.id, card)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                        >
                          {card.status === "confirming" && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          Confirm
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}

        {isStreaming && statusLabel && (
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-500 pl-7">
            <Loader2 className="h-3 w-3 animate-spin text-[#2563EB]" />
            <span>{statusLabel}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="flex items-center gap-1.5 border-t border-slate-200 bg-white p-2.5 shrink-0"
      >
        <button
          type="button"
          onClick={() => setMode("dictate")}
          title="Switch to voice dictation"
          aria-label="Switch to voice dictation"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-sky-50 hover:text-[#2563EB] cursor-pointer"
        >
          <Mic className="h-3.5 w-3.5" />
        </button>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Eva AI or give a command..."
          className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
        />
        <button
          type="submit"
          disabled={!input.trim() || isStreaming}
          aria-label="Send message"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </aside>
  );
}
