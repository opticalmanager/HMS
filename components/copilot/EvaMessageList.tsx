"use client";

import * as React from "react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { EvaAvatar } from "./EvaAvatar";
import { EvaFormCards } from "./EvaFormCard";
import {
  evaStoreActions,
  useEvaMessages,
  useEvaPageContext,
  type EvaChatActionCard,
} from "@/lib/eva/eva-store";
import { cn } from "@/lib/utils";
import { mapActionCardToConfirmPayload } from "@/modules/ai/copilot/confirm-contract";

/** The conversation with EVA, with the actions that wait for the person's confirmation. */
export function EvaMessageList({
  isBusy,
  onFormShown,
}: {
  isBusy: boolean;
  onFormShown?: () => void;
}) {
  const messages = useEvaMessages();
  const pageContext = useEvaPageContext();
  const { setMessages } = evaStoreActions;
  const lastMsg = messages[messages.length - 1];

  const handleConfirmCard = async (msgId: string, card: EvaChatActionCard) => {
    const body = mapActionCardToConfirmPayload(
      { cardType: card.cardType, payload: card.payload },
      { fallbackBranchId: pageContext.activeBranchId ?? null }
    );
    if (!body) {
      toast.error("This card is out of date. Please ask Eva again.");
      return;
    }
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

  return (
    <>
      {messages.map((msg) => {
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
                  state={isBusy && msg.id === lastMsg?.id ? "thinking" : "idle"}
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

                {msg.forms && <EvaFormCards forms={msg.forms} onShown={onFormShown} />}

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
        })}
    </>
  );
}
