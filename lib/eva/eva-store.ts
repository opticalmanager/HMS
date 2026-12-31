"use client";

import * as React from "react";
import type { EvaPageContext } from "@/modules/ai/copilot/tool-registry";
import { isSameEvaForm, type EvaFormRequest } from "@/lib/eva/form-request";
import type {
  EvaChatMessage,
  EvaFormRef,
  EvaFormSummary,
  EvaVisit,
  UnsavedBill,
} from "@/lib/validations/eva-conversation";
import type { EvaPendingClarification } from "@/modules/ai/copilot/voice-planner";

export type { EvaChatMessage, EvaFormRef, EvaPendingClarification, EvaVisit };

export type EvaAssistantMode = "closed" | "menu" | "dictate" | "chat";

export type EvaVoiceStatus =
  | "idle"
  | "listening"
  | "transcribing"
  | "executing"
  | "needs_input"
  | "done"
  | "error";

export type EvaChatActionCard = NonNullable<EvaChatMessage["actionCards"]>[number];

export type EvaConversationTab = "rx" | "bill" | null;

/** The open conversation. It is about one patient at most, and keeps what belongs to them. */
export interface EvaConversation {
  id: string;
  visit: EvaVisit | null;
  messages: EvaChatMessage[];
  /** The tab that is open next to the OPD forms on EVA's page. */
  tab: EvaConversationTab;
  /** What stands in the bill form of this visit and is not saved in a bill yet. */
  bill: UnsavedBill | null;
}

export interface EvaOpenForm {
  id: string;
  request: EvaFormRequest;
}

/** "Continue or start new?" stands for the open conversation. */
export interface EvaResume {
  /** Null while the state of its forms is looked up. */
  status: "open" | "finalized" | "chat" | null;
  openDrafts: number;
  forms: EvaFormSummary[];
}

export interface EvaStoreState {
  mode: EvaAssistantMode;
  conversation: EvaConversation;
  /** False until it is known which conversation this person goes on with. */
  isConversationReady: boolean;
  resume: EvaResume | null;
  isStreaming: boolean;
  voiceStatus: EvaVoiceStatus;
  pageContext: EvaPageContext;
  lastError: string | null;
  pendingClarification: EvaPendingClarification | null;
  /** Built-in forms that wait to be checked. The first one is on the screen. */
  forms: EvaOpenForm[];
}

export const newConversation = (over: Partial<EvaConversation> = {}): EvaConversation => ({
  id: crypto.randomUUID(),
  visit: null,
  messages: [],
  tab: null,
  bill: null,
  ...over,
});

/** Pop-up forms that were saved, also before the message about them was written. */
const savedForms = new Map<string, NonNullable<EvaFormRef["saved"]>>();

export const withSavedForms = (forms: EvaFormRef[]): EvaFormRef[] =>
  forms.map((form) => {
    const saved = savedForms.get(form.key);
    return saved ? { ...form, saved } : form;
  });

/** A message with its time. A pair made at once keeps its order. */
export function evaMessage(
  role: EvaChatMessage["role"],
  content: string,
  more: Partial<EvaChatMessage> = {}
): EvaChatMessage {
  const at = new Date(Date.now() + (role === "assistant" ? 1 : 0)).toISOString();
  const forms = more.forms ? withSavedForms(more.forms) : undefined;
  return { id: crypto.randomUUID(), at, role, content, ...more, ...(forms ? { forms } : {}) };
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
  conversation: { id: "", visit: null, messages: [], tab: null, bill: null },
  isConversationReady: false,
  resume: null,
  isStreaming: false,
  voiceStatus: "idle",
  pageContext: DEFAULT_PAGE_CONTEXT,
  lastError: null,
  pendingClarification: null,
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

/** For code that is not a component, such as the saving of conversations. */
export function subscribeToEva(listener: () => void) {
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
  setConversation(conversation: EvaConversation) {
    state = {
      ...state,
      conversation,
      isConversationReady: true,
      resume: null,
      pendingClarification: null,
      lastError: null,
    };
    emit();
  },
  setResume(resume: EvaResume | null) {
    if (state.resume === resume) return;
    state = { ...state, resume };
    emit();
  },
  /** Changes the open conversation. Nothing happens when `id` is no longer the open one. */
  updateConversation(id: string, change: Partial<Omit<EvaConversation, "id">>) {
    const now = state.conversation;
    const keys = Object.keys(change) as Array<keyof typeof change>;
    if (now.id !== id || keys.every((key) => Object.is(now[key], change[key]))) return;
    state = { ...state, conversation: { ...now, ...change } };
    emit();
  },
  setMessages(updater: React.SetStateAction<EvaChatMessage[]>) {
    const { id, messages } = state.conversation;
    evaStoreActions.updateConversation(id, {
      messages: typeof updater === "function" ? updater(messages) : updater,
    });
  },
  /** Marks a pop-up form in the conversation as saved by the person. */
  markFormSaved(key: string, saved: NonNullable<EvaFormRef["saved"]>) {
    savedForms.set(key, saved);
    evaStoreActions.setMessages((messages) =>
      messages.some((m) => m.forms?.some((form) => form.key === key))
        ? messages.map((m) =>
            m.forms?.some((form) => form.key === key)
              ? { ...m, forms: m.forms.map((f) => (f.key === key ? { ...f, saved } : f)) }
              : m
          )
        : messages
    );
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
    const { activePatientId } = state.pageContext;
    // A question about one patient must not be answered for the next one.
    const isOtherPatient =
      Boolean(nextContext.activePatientId) &&
      Boolean(activePatientId) &&
      nextContext.activePatientId !== activePatientId;
    state = {
      ...state,
      pageContext: nextContext,
      ...(isOtherPatient ? { pendingClarification: null } : {}),
    };
    emit();
  },
  /**
   * Returns false when this form is already open or waiting. The `id` names its card in the
   * conversation, so that the card knows when the form was saved.
   */
  openForm(request: EvaFormRequest, id: string = crypto.randomUUID()): boolean {
    if (state.forms.some((form) => isSameEvaForm(form.request, request))) return false;
    state = { ...state, forms: [...state.forms, { id, request }] };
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
};

export function useEvaOpenForm(): EvaOpenForm | null {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.forms[0] ?? NO_FORM,
    () => NO_FORM
  );
}

export function useEvaMode(): EvaAssistantMode {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.mode,
    () => INITIAL_STATE.mode
  );
}

export function useEvaMessages(): EvaChatMessage[] {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.conversation.messages,
    () => INITIAL_STATE.conversation.messages
  );
}

export function useEvaConversation(): EvaConversation {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.conversation,
    () => INITIAL_STATE.conversation
  );
}

/** The question that stands when the person comes back, or null. */
export function useEvaResume(): EvaResume | null {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.resume,
    () => null
  );
}

export function useEvaConversationReady(): boolean {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.isConversationReady,
    () => false
  );
}

export function useEvaStreaming(): boolean {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.isStreaming,
    () => INITIAL_STATE.isStreaming
  );
}

export function useEvaVoiceStatus(): EvaVoiceStatus {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.voiceStatus,
    () => INITIAL_STATE.voiceStatus
  );
}

export function useEvaPageContext(): EvaPageContext {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.pageContext,
    () => INITIAL_STATE.pageContext
  );
}

export function useEvaLastError(): string | null {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.lastError,
    () => INITIAL_STATE.lastError
  );
}

export function useEvaPendingClarification(): EvaPendingClarification | null {
  return React.useSyncExternalStore(
    subscribeToEva,
    () => state.pendingClarification,
    () => INITIAL_STATE.pendingClarification
  );
}

export function useEvaStoreActions() {
  return evaStoreActions;
}
