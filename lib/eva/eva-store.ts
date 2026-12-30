"use client";

import * as React from "react";
import type { EvaPageContext } from "@/modules/ai/copilot/tool-registry";
import { isSameEvaForm, type EvaFormRequest } from "@/lib/eva/form-request";
import type { EvaPendingClarification } from "@/modules/ai/copilot/voice-planner";

export type { EvaPendingClarification };

export type EvaAssistantMode = "closed" | "menu" | "dictate" | "chat";

export type EvaVoiceStatus =
  | "idle"
  | "listening"
  | "transcribing"
  | "executing"
  | "needs_input"
  | "done"
  | "error";

export interface EvaVoiceTurn {
  role: "user" | "assistant";
  text: string;
}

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

export interface EvaOpenForm {
  id: string;
  request: EvaFormRequest;
}

export interface EvaStoreState {
  mode: EvaAssistantMode;
  messages: EvaChatMessage[];
  isStreaming: boolean;
  voiceStatus: EvaVoiceStatus;
  pageContext: EvaPageContext;
  lastError: string | null;
  pendingClarification: EvaPendingClarification | null;
  recentVoiceTurns: EvaVoiceTurn[];
  voiceScopeKey: string;
  /** Built-in forms that wait to be checked. The first one is on the screen. */
  forms: EvaOpenForm[];
}

const MAX_RECENT_VOICE_TURNS = 4;

function computeVoiceScopeKey(ctx: EvaPageContext): string {
  return `${ctx.pathname}::${ctx.activePatientId ?? ""}`;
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
  pendingClarification: null,
  recentVoiceTurns: [],
  voiceScopeKey: computeVoiceScopeKey(DEFAULT_PAGE_CONTEXT),
  forms: [],
};

const NO_FORM: EvaOpenForm | null = null;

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

function shallowModuleStateEqual(
  a?: Record<string, string | number | boolean | null>,
  b?: Record<string, string | number | boolean | null>
): boolean {
  if (a === b) return true;
  if (!a || !b) return (!a || Object.keys(a).length === 0) && (!b || Object.keys(b).length === 0);
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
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
    shallowStringArrayEqual(a.filledFieldKeys, b.filledFieldKeys) &&
    shallowModuleStateEqual(a.moduleState, b.moduleState)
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
    const nextScopeKey = computeVoiceScopeKey(nextContext);
    const scopeChanged = nextScopeKey !== state.voiceScopeKey;
    state = {
      ...state,
      pageContext: nextContext,
      voiceScopeKey: nextScopeKey,
      ...(scopeChanged
        ? {
            pendingClarification: null,
            recentVoiceTurns: [],
          }
        : {}),
    };
    emit();
  },
  /** Returns false when this form is already open or waiting. */
  openForm(request: EvaFormRequest): boolean {
    if (state.forms.some((form) => isSameEvaForm(form.request, request))) return false;
    state = { ...state, forms: [...state.forms, { id: crypto.randomUUID(), request }] };
    emit();
    return true;
  },
  closeForm(id: string) {
    if (!state.forms.some((form) => form.id === id)) return;
    state = { ...state, forms: state.forms.filter((form) => form.id !== id) };
    emit();
  },
  setLastError(lastError: string | null) {
    if (state.lastError === lastError) return;
    state = { ...state, lastError };
    emit();
  },
  setPendingClarification(pendingClarification: EvaPendingClarification | null) {
    if (state.pendingClarification === pendingClarification) return;
    state = { ...state, pendingClarification };
    emit();
  },
  appendVoiceTurn(turn: EvaVoiceTurn) {
    const trimmed = turn.text.trim();
    if (!trimmed) return;
    const next = [
      ...state.recentVoiceTurns,
      { role: turn.role, text: trimmed.slice(0, 600) },
    ].slice(-MAX_RECENT_VOICE_TURNS);
    state = { ...state, recentVoiceTurns: next };
    emit();
  },
  clearVoiceSession() {
    if (
      state.pendingClarification === null &&
      state.recentVoiceTurns.length === 0
    ) {
      return;
    }
    state = {
      ...state,
      pendingClarification: null,
      recentVoiceTurns: [],
    };
    emit();
  },
  clearChat() {
    if (state.messages.length === 0 && state.lastError === null) return;
    state = { ...state, messages: [], lastError: null };
    emit();
  },
};

export function useEvaOpenForm(): EvaOpenForm | null {
  return React.useSyncExternalStore(
    subscribe,
    () => state.forms[0] ?? NO_FORM,
    () => NO_FORM
  );
}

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

export function useEvaPendingClarification(): EvaPendingClarification | null {
  return React.useSyncExternalStore(
    subscribe,
    () => state.pendingClarification,
    () => INITIAL_STATE.pendingClarification
  );
}

export function useEvaRecentVoiceTurns(): EvaVoiceTurn[] {
  return React.useSyncExternalStore(
    subscribe,
    () => state.recentVoiceTurns,
    () => INITIAL_STATE.recentVoiceTurns
  );
}

export function useEvaStoreActions() {
  return evaStoreActions;
}
