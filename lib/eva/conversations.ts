"use client";

import {
  evaStoreActions,
  getEvaState,
  newConversation,
  subscribeToEva,
  type EvaConversation,
  type EvaVisit,
} from "@/lib/eva/eva-store";
import {
  MAX_CONVERSATION_MESSAGES,
  type EvaChatMessage,
  type EvaConversationSummary,
  type SaveEvaConversation,
  type StoredEvaConversation,
} from "@/lib/validations/eva-conversation";

const URL = "/api/crm/copilot/conversations";
/** Only the id, so that a refresh of this browser tab goes on with the same conversation. */
const TAB_KEY = "eva_conversation_id";
const SAVE_AFTER_MS = 1_200;
const RETRY_AFTER_MS = 20_000;
/** Browsers refuse larger requests from a page that is closing. */
const CLOSING_LIMIT = 60_000;
const KEPT_IN_MEMORY = 20;

/** Conversations of this browser tab. They bridge a lost connection until they are saved. */
const kept = new Map<string, EvaConversation>();
/** What the server has. An unchanged conversation is not sent again. */
const saved = new Map<string, EvaConversation>();
const sending = new Map<string, Promise<boolean>>();
/** Messages that went to another conversation, by the conversation that they left. */
const moved = new Map<string, string[]>();
let timer: ReturnType<typeof setTimeout> | null = null;
let started: Promise<void> | null = null;
let startedFor: string | null = null;
let isSwitchedOff = false;
/** Counted up when another conversation is chosen, so a late answer does not replace it. */
let turn = 0;

type Answer = { status: number; data: Record<string, unknown> } | null;

async function ask(url: string, init: RequestInit = {}): Promise<Answer> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data || typeof data !== "object") return null;
    if (data.code === "NOT_SET_UP") isSwitchedOff = true;
    return { status: res.status, data };
  } catch {
    return null;
  }
}

function fromServer(value: unknown): EvaConversation | null {
  if (!value) return null;
  const { id, visit, messages, tab, bill } = value as StoredEvaConversation;
  // A confirmation that was under way when the page closed can be pressed again.
  const settled = messages.map((m) =>
    m.actionCards?.some((card) => card.status === "confirming")
      ? {
          ...m,
          actionCards: m.actionCards.map((card) =>
            card.status === "confirming" ? { ...card, status: "pending" as const } : card
          ),
        }
      : m
  );
  return { id, visit, messages: settled, tab, bill };
}

const isEmpty = ({ messages, bill, visit }: EvaConversation) =>
  messages.length === 0 && !bill && !visit;

const isSameVisit = (a: EvaVisit, b: EvaVisit) =>
  a.patientId === b.patientId &&
  (a.appointmentId === b.appointmentId || !a.appointmentId || !b.appointmentId);

function keep(conversation: EvaConversation) {
  if (!conversation.id || isEmpty(conversation)) return;
  kept.delete(conversation.id);
  kept.set(conversation.id, conversation);
  for (const [id, old] of kept) {
    if (kept.size <= KEPT_IN_MEMORY) break;
    // What is not on the server yet is never dropped.
    if (saved.get(id) === old || isSwitchedOff) kept.delete(id);
  }
}

/** A very long answer is cut for storage, so that it never stops the rest from being saved. */
const withinLimits = (message: EvaChatMessage): EvaChatMessage => ({
  ...message,
  content: message.content.slice(0, 20_000),
  ...(message.appliedActions
    ? { appliedActions: message.appliedActions.slice(0, 60).map((label) => label.slice(0, 600)) }
    : {}),
});

/** Sends one conversation. Returns false when it has to be tried again. */
async function send(conversation: EvaConversation, closing = false): Promise<boolean> {
  const { id, visit, messages, tab, bill } = conversation;
  // One request at a time, so that an older version never arrives last.
  while (sending.has(id)) await sending.get(id);
  if (saved.get(id) === conversation || isSwitchedOff) return true;
  const content: SaveEvaConversation = {
    patientId: visit?.patientId ?? null,
    appointmentId: visit?.appointmentId ?? null,
    messages: messages.slice(-MAX_CONVERSATION_MESSAGES).map(withinLimits),
    tab,
    bill,
    moved: moved.get(id)?.slice(-100),
  };
  const body = JSON.stringify(content);
  const job = ask(`${URL}/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: closing && body.length < CLOSING_LIMIT,
  }).then((answer) => {
    if (!answer || (answer.status >= 500 && !isSwitchedOff)) return false;
    // A refusal would be the same next time, so it is not repeated until something changes.
    saved.set(id, conversation);
    return true;
  });
  sending.set(id, job);
  try {
    return await job;
  } finally {
    if (sending.get(id) === job) sending.delete(id);
  }
}

async function saveAll(closing = false) {
  if (timer) clearTimeout(timer);
  timer = null;
  const { conversation, isConversationReady } = getEvaState();
  if (isConversationReady) keep(conversation);
  const waiting = [...kept.values()].filter((c) => saved.get(c.id) !== c);
  const done = await Promise.all(waiting.map((c) => send(c, closing)));
  if (done.includes(false)) timer ??= setTimeout(() => void saveAll(), RETRY_AFTER_MS);
}

function show(conversation: EvaConversation) {
  try {
    window.sessionStorage.setItem(TAB_KEY, conversation.id);
  } catch {
    // Without it a refresh goes on with the newest conversation.
  }
  evaStoreActions.setConversation(conversation);
}

/**
 * The newest conversation about this visit. The copy of this tab comes first when it holds
 * something that the server does not have yet.
 */
async function findFor(visit: EvaVisit): Promise<EvaConversation | null> {
  const mine = [...kept.values()].reverse().find((c) => c.visit && isSameVisit(c.visit, visit));
  if (mine && (isSwitchedOff || saved.get(mine.id) !== mine)) return mine;
  const about: Record<string, string> = visit.appointmentId
    ? { appointmentId: visit.appointmentId }
    : { patientId: visit.patientId };
  const answer = await ask(`${URL}?${new URLSearchParams({ latest: "true", ...about })}`);
  if (!answer || answer.status !== 200) return mine ?? null;
  const found = fromServer(answer.data.conversation);
  if (found) saved.set(found.id, found);
  return found;
}

/** Messages that belong to the patient who is opened now, although they were written before. */
function takeAlong(from: EvaConversation) {
  const last = from.messages[from.messages.length - 1];
  const count = getEvaState().isStreaming || last?.asksPatient ? 2 : 0;
  return count ? from.messages.slice(-count) : [];
}

function forgetAll() {
  turn++;
  if (timer) clearTimeout(timer);
  timer = null;
  kept.clear();
  saved.clear();
  moved.clear();
  started = null;
  startedFor = null;
  isSwitchedOff = false;
  try {
    window.sessionStorage.removeItem(TAB_KEY);
  } catch {
    // Nothing was kept.
  }
  evaStoreActions.setConversation(newConversation());
}

export const evaConversations = {
  /**
   * Loads the conversation to go on with. `person` names who is signed in and to which clinic.
   * When that changed without signing out, nothing of the person before is shown or saved.
   */
  start(person?: string): Promise<void> {
    if (person && startedFor && person !== startedFor) forgetAll();
    if (person) startedFor = person;
    started ??= (async () => {
      const mine = ++turn;
      let id: string | null = null;
      try {
        id = window.sessionStorage.getItem(TAB_KEY);
      } catch {
        // Handled like a new browser tab.
      }
      let answer = await ask(id ? `${URL}/${id}` : `${URL}?latest=true`);
      if (id && answer?.status === 404) answer = await ask(`${URL}?latest=true`);
      if (mine !== turn) return;
      const found =
        answer?.status === 200 ? fromServer(answer.data.conversation) : null;
      if (found) saved.set(found.id, found);
      show(found ?? newConversation());
    })();
    return started;
  },

  /** Saves changes, also when the person leaves. Returns the function that stops it. */
  watch(): () => void {
    let last = getEvaState().conversation;
    const stop = subscribeToEva(() => {
      const { conversation, isConversationReady } = getEvaState();
      if (conversation === last) return;
      last = conversation;
      if (!isConversationReady || saved.get(conversation.id) === conversation) return;
      timer ??= setTimeout(() => void saveAll(), SAVE_AFTER_MS);
    });
    const leaving = () => {
      if (document.visibilityState === "hidden") void saveAll(true);
    };
    const online = () => void saveAll();
    document.addEventListener("visibilitychange", leaving);
    window.addEventListener("online", online);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", leaving);
      window.removeEventListener("online", online);
    };
  },

  /**
   * Makes sure that the open conversation is the one of this visit. An earlier conversation
   * about it is opened again. One conversation never holds two patients.
   */
  async openForVisit(visit: EvaVisit): Promise<void> {
    await evaConversations.start();
    const mine = ++turn;
    const now = getEvaState().conversation;
    if (now.visit && isSameVisit(now.visit, visit)) {
      const appointmentId = visit.appointmentId ?? now.visit.appointmentId;
      const patientName = visit.patientName || now.visit.patientName;
      if (appointmentId !== now.visit.appointmentId || patientName !== now.visit.patientName) {
        evaStoreActions.updateConversation(now.id, {
          visit: { ...now.visit, appointmentId, patientName },
        });
      }
      return;
    }
    void saveAll();
    const found = await findFor(visit);
    if (mine !== turn) return;

    const from = getEvaState().conversation;
    if (!found && !from.visit) {
      evaStoreActions.updateConversation(from.id, { visit });
      return;
    }
    const along = takeAlong(from);
    const left = { ...from, messages: from.messages.slice(0, from.messages.length - along.length) };
    if (along.length > 0) {
      moved.set(from.id, [...(moved.get(from.id) ?? []), ...along.map((m) => m.id)]);
    }
    if (!isEmpty(left)) keep(along.length > 0 ? left : from);
    else if (saved.has(from.id)) void evaConversations.remove(from.id);
    const next = found ?? newConversation();
    show({
      ...next,
      visit: { ...visit, appointmentId: visit.appointmentId ?? next.visit?.appointmentId ?? null },
      messages: [...next.messages, ...along],
    });
    void saveAll();
  },

  /** Opens an earlier conversation with its patient, chat and forms. */
  async open(id: string): Promise<string | null> {
    if (id === getEvaState().conversation.id) return null;
    const mine = ++turn;
    await saveAll();
    const local = kept.get(id);
    const answer =
      local && (isSwitchedOff || saved.get(id) !== local) ? null : await ask(`${URL}/${id}`);
    const found = answer?.status === 200 ? fromServer(answer.data.conversation) : null;
    if (mine !== turn) return null;
    if (found) saved.set(found.id, found);
    const next = found ?? (answer && answer.status < 500 ? null : local);
    if (!next) {
      return String(answer?.data.error || "The conversation could not be opened. Check the connection.");
    }
    show(next);
    return null;
  },

  /** A clean conversation. The one that was open stays in the list. */
  startNew(): void {
    turn++;
    keep(getEvaState().conversation);
    show(newConversation());
    void saveAll();
  },

  async list(): Promise<{ conversations: EvaConversationSummary[] } | { error: string }> {
    await saveAll();
    const answer = await ask(URL);
    return answer?.status === 200
      ? { conversations: answer.data.conversations as EvaConversationSummary[] }
      : {
          error: String(
            answer?.data.error || "Earlier conversations could not be loaded. Check the connection."
          ),
        };
  },

  /** Deletes only the conversation, never a form, prescription or bill. */
  async remove(id: string): Promise<boolean> {
    kept.delete(id);
    await sending.get(id);
    const answer = await ask(`${URL}/${id}`, { method: "DELETE" });
    if (answer?.status !== 200) return false;
    if (getEvaState().conversation.id === id) {
      turn++;
      show(newConversation());
    }
    return true;
  },

  /** Before signing out or changing the clinic: saves, then forgets everything in this tab. */
  async forget(): Promise<void> {
    await Promise.race([saveAll(), new Promise((resolve) => setTimeout(resolve, 3_000))]);
    forgetAll();
  },
};
