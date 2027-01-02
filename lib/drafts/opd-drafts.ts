"use client";

import { DraftSync, type SendResult, type ServerCopy } from "@/lib/drafts/draft-sync";
import { announceTestOrders } from "@/lib/opd/test-order-notice";
import type { AnyOpdWorkupData } from "@/lib/validations/opd-workup";
import type { RxDraftContent } from "@/lib/validations/rx-draft";
import {
  listUnsentForms,
  readCachedWorkupSession,
  readFormDraft,
  readRxDraft,
  splitFormKey,
  writeFormDraft,
  writeRxDraft,
  type ServerOpdConsultationRecord,
} from "@/utils/opd-workup-cache";

/** Browsers refuse larger requests from a page that is closing. */
const CLOSING_LIMIT = 60_000;

/** Null when there was no usable answer, so that the save is tried again. */
async function ask(
  url: string,
  init: RequestInit & { body?: string },
  closing = false
): Promise<{ status: number; data: Record<string, unknown> } | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json" },
      keepalive: closing && (init.body?.length ?? 0) < CLOSING_LIMIT,
    });
    const data = await res.json().catch(() => null);
    return data && typeof data === "object" ? { status: res.status, data } : null;
  } catch {
    return null;
  }
}

const refusal = (status: number, data: Record<string, unknown>): SendResult<never> =>
  status >= 500 && data.code !== "NOT_SET_UP"
    ? { kind: "offline" }
    : { kind: "refused", message: String(data.error || "It could not be saved.") };

export function toFormCopy(
  row: ServerOpdConsultationRecord
): ServerCopy<AnyOpdWorkupData> {
  return {
    id: row.id,
    data: (row.workupDataJson ?? {}) as AnyOpdWorkupData,
    updatedAt: String(row.updatedAt ?? ""),
    locked: false,
  };
}

/** The OPD forms. A key names one form of one appointment, see `formKey`. */
export const opdFormSync = new DraftSync<AnyOpdWorkupData>({
  pauseMs: 800,
  longestMs: 4_000,
  read: readFormDraft,
  write: writeFormDraft,
  async send(key, draft, { autosave, closing }) {
    const { scopeKey, appointmentId, reason } = splitFormKey(key);
    const session = readCachedWorkupSession(scopeKey);
    if (!session?.patientId) return { kind: "refused", message: "Open the patient again to save." };
    const answer = await ask(
      "/api/crm/opd/consultations",
      {
        method: "POST",
        body: JSON.stringify({
          appointmentId,
          patientId: session.patientId,
          doctorId: session.doctorId ?? null,
          workupReason: reason,
          workupData: draft.data,
          expectedUpdatedAt: draft.base?.updatedAt ?? null,
          autosave,
        }),
      },
      closing
    );
    if (!answer) return { kind: "offline" };
    const { status, data } = answer;
    const row = data.consultation as ServerOpdConsultationRecord | undefined;
    if (status === 409 && row) return { kind: "conflict", copy: toFormCopy(row) };
    if (status >= 400 || !row) return refusal(status, data);
    announceTestOrders(data);
    return { kind: "saved", copy: toFormCopy(row) };
  },
});

const rxCopy = (data: Record<string, unknown>): ServerCopy<RxDraftContent> => ({
  data: data.draft as RxDraftContent,
  updatedAt: String(data.updatedAt),
});

const rxAppointment = (scopeKey: string) => scopeKey.slice(scopeKey.indexOf(":") + 1);

/** The prescription that is being written. The key is the scope key of the appointment. */
export const rxDraftSync = new DraftSync<RxDraftContent>({
  pauseMs: 800,
  longestMs: 4_000,
  read: readRxDraft,
  write: writeRxDraft,
  async send(scopeKey, draft, { closing }) {
    const answer = await ask(
      "/api/crm/opd/rx-drafts",
      {
        method: "PUT",
        body: JSON.stringify({
          appointmentId: rxAppointment(scopeKey),
          draft: draft.data,
          expectedUpdatedAt: draft.base?.updatedAt ?? null,
        }),
      },
      closing
    );
    if (!answer) return { kind: "offline" };
    const { status, data } = answer;
    if (status === 409 && data.draft) return { kind: "conflict", copy: rxCopy(data) };
    if (status >= 400) return refusal(status, data);
    return { kind: "saved", copy: rxCopy(data) };
  },
});

/** The draft on the server, null when there is none, or undefined when nobody could tell. */
export async function loadRxDraft(
  scopeKey: string
): Promise<ServerCopy<RxDraftContent> | null | undefined> {
  const answer = await ask(`/api/crm/opd/rx-drafts?appointmentId=${rxAppointment(scopeKey)}`, {});
  if (!answer || answer.status !== 200) return undefined;
  return answer.data.draft ? rxCopy(answer.data) : null;
}

export async function removeRxDraft(scopeKey: string): Promise<void> {
  await rxDraftSync.forget(scopeKey);
  await ask(`/api/crm/opd/rx-drafts?appointmentId=${rxAppointment(scopeKey)}`, { method: "DELETE" });
}

/** Sends the edits that an earlier visit could not send, one after the other. */
export async function sendUnsentForms(organizationId: string): Promise<void> {
  for (const key of listUnsentForms(organizationId)) await opdFormSync.saveNow(key, { auto: true });
}

/** Before signing out, because nothing can be saved after it. A slow connection does not hold it up. */
export async function sendBeforeSignOut(): Promise<void> {
  await Promise.race([
    Promise.all([opdFormSync.flush(), rxDraftSync.flush()]),
    new Promise((resolve) => setTimeout(resolve, 3_000)),
  ]);
}

/**
 * Sends what is waiting when the person leaves the page or the connection returns. Returns the
 * function that stops it.
 */
export function watchPage(): () => void {
  const leaving = () => {
    if (document.visibilityState !== "hidden") return;
    void opdFormSync.flush(true);
    void rxDraftSync.flush(true);
  };
  const online = () => {
    void opdFormSync.flush();
    void rxDraftSync.flush();
  };
  document.addEventListener("visibilitychange", leaving);
  window.addEventListener("online", online);
  return () => {
    document.removeEventListener("visibilitychange", leaving);
    window.removeEventListener("online", online);
    void opdFormSync.flush(true);
    void rxDraftSync.flush(true);
  };
}
