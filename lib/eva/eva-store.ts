"use client";

import * as React from "react";
import type { EvaPageContext } from "@/modules/ai/copilot/tool-registry";

export type EvaAssistantMode = "closed" | "menu" | "dictate" | "chat";

export type EvaVoiceStatus =
  | "idle"
  | "listening"
  | "transcribing"
  | "executing"
  | "done"
  | "error";

export interface EvaChatActionCard {
  id: string;
  cardType: string;
  payload: Record<string, unknown>;
  status: "pending" | "confirming" | "confirmed" | "cancelled";
}

export interface EvaChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actionCards?: EvaChatActionCard[];
  appliedActions?: string[];
}

export interface EvaStoreState {
  mode: EvaAssistantMode;
  messages: EvaChatMessage[];
  isStreaming: boolean;
  voiceStatus: EvaVoiceStatus;
  pageContext: EvaPageContext;
  lastError: string | null;
}

const DEFAULT_PAGE_CONTEXT: EvaPageContext = {
  pathname: "/dashboard",
  activeAppointmentId: null,
  activePatientId: null,
  activePatientName: null,
  activeWorkupReason: null,
  activeBranchId: null,
  activeWorkupStatus: null,
  dirtyWorkups: [],
  openModal: null,
  filledFieldKeys: [],
};

const INITIAL_STATE: EvaStoreState = {
  mode: "closed",
  messages: [],
  isStreaming: false,
  voiceStatus: "idle",
  pageContext: DEFAULT_PAGE_CONTEXT,
  lastError: null,
};

let state: EvaStoreState = INITIAL_STATE;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function shallowStringArrayEqual(a?: readonly string[], b?: readonly string[]): boolean {
  if (a === b) return true;
  if (!a || !b) return (!a || a.length === 0) && (!b || b.length === 0);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function isEvaPageContextEqual(a: EvaPageContext, b: EvaPageContext): boolean {
  return (
    a.pathname === b.pathname &&
    a.pageLabel === b.pageLabel &&
    (a.activeAppointmentId ?? null) === (b.activeAppointmentId ?? null) &&
    (a.activePatientId ?? null) === (b.activePatientId ?? null) &&
    (a.activePatientName ?? null) === (b.activePatientName ?? null) &&
    (a.activeWorkupReason ?? null) === (b.activeWorkupReason ?? null) &&
    (a.activeBranchId ?? null) === (b.activeBranchId ?? null) &&
    (a.activeWorkupStatus ?? null) === (b.activeWorkupStatus ?? null) &&
    (a.openModal ?? null) === (b.openModal ?? null) &&
    shallowStringArrayEqual(a.availableWorkupReasons, b.availableWorkupReasons) &&
    shallowStringArrayEqual(a.dirtyWorkups, b.dirtyWorkups) &&
    shallowStringArrayEqual(a.filledFieldKeys, b.filledFieldKeys)
  );
}

export function getEvaState(): EvaStoreState {
  return state;
}

export const evaStoreActions = {
  setMode(mode: EvaAssistantMode) {
    if (state.mode === mode) return;
    state = { ...state, mode };
    emit();
  },
  setMessages(updater: React.SetStateAction<EvaChatMessage[]>) {
    const nextMessages =
      typeof updater === "function" ? updater(state.messages) : updater;
    if (Object.is(nextMessages, state.messages)) return;
    state = { ...state, messages: nextMessages };
    emit();
  },
  setIsStreaming(updater: React.SetStateAction<boolean>) {
    const nextStreaming =
      typeof updater === "function" ? updater(state.isStreaming) : updater;
    if (state.isStreaming === nextStreaming) return;
    state = { ...state, isStreaming: nextStreaming };
    emit();
  },
  setVoiceStatus(voiceStatus: EvaVoiceStatus) {
    if (state.voiceStatus === voiceStatus) return;
    state = { ...state, voiceStatus };
    emit();
  },
  setPageContext(nextContext: EvaPageContext) {
    if (isEvaPageContextEqual(state.pageContext, nextContext)) return;
    state = { ...state, pageContext: nextContext };
    emit();
  },
  setLastError(lastError: string | null) {
    if (state.lastError === lastError) return;
    state = { ...state, lastError };
    emit();
  },
  clearChat() {
    if (state.messages.length === 0 && state.lastError === null) return;
    state = { ...state, messages: [], lastError: null };
    emit();
  },
};

export function useEvaMode(): EvaAssistantMode {
  return React.useSyncExternalStore(
    subscribe,
    () => state.mode,
    () => INITIAL_STATE.mode
  );
}

export function useEvaMessages(): EvaChatMessage[] {
  return React.useSyncExternalStore(
    subscribe,
    () => state.messages,
    () => INITIAL_STATE.messages
  );
}

export function useEvaStreaming(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => state.isStreaming,
    () => INITIAL_STATE.isStreaming
  );
}

export function useEvaVoiceStatus(): EvaVoiceStatus {
  return React.useSyncExternalStore(
    subscribe,
    () => state.voiceStatus,
    () => INITIAL_STATE.voiceStatus
  );
}

export function useEvaPageContext(): EvaPageContext {
  return React.useSyncExternalStore(
    subscribe,
    () => state.pageContext,
    () => INITIAL_STATE.pageContext
  );
}

export function useEvaLastError(): string | null {
  return React.useSyncExternalStore(
    subscribe,
    () => state.lastError,
    () => INITIAL_STATE.lastError
  );
}

export function useEvaStoreActions() {
  return evaStoreActions;
}
