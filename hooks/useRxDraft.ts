"use client";

import * as React from "react";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import type { SyncStatus } from "@/lib/drafts/draft-sync";
import { sameValue } from "@/lib/drafts/three-way-merge";
import { loadRxDraft, removeRxDraft, rxDraftSync } from "@/lib/drafts/opd-drafts";
import type { RxDraftContent } from "@/lib/validations/rx-draft";
import { clearCachedRxDraft, readRxDraft, writeRxDraft } from "@/utils/opd-workup-cache";

interface RxDraftOptions {
  /** Null while there is no appointment to keep the draft with. */
  scopeKey: string | null;
  active: boolean;
  content: RxDraftContent;
  /** What the form starts with when nothing was typed before. */
  start: RxDraftContent;
  /** Puts a draft on the screen. */
  apply: (content: RxDraftContent) => void;
  /** The draft was turned into a prescription on another computer. */
  onSavedElsewhere: () => void;
}

interface RxDraftState {
  /** The scope key whose draft is on the screen. */
  readyKey: string | null;
  status: SyncStatus;
  /** Call after the prescription itself was saved. `left` is what the form shows now. */
  finish: (left: RxDraftContent) => void;
}

/**
 * Keeps the prescription that is being written: in the browser with every change, on the server
 * after a short pause, and in step with other computers that have it open.
 */
export function useRxDraft(options: RxDraftOptions): RxDraftState {
  const { scopeKey, active, content } = options;
  const latest = React.useRef(options);
  React.useLayoutEffect(() => {
    latest.current = options;
  });

  const [readyKey, setReadyKey] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<SyncStatus>("idle");
  /**
   * The content that is already stored, so that showing a draft does not count as an edit. It is
   * compared by value, because the database returns the fields in another order.
   */
  const known = React.useRef<RxDraftContent | null>(null);

  const show = React.useCallback((next: RxDraftContent) => {
    known.current = next;
    latest.current.apply(next);
  }, []);

  /** Takes in the server's version. True when it was turned into a prescription meanwhile. */
  const refresh = React.useCallback(async (key: string): Promise<boolean> => {
    const copy = await loadRxDraft(key);
    if (latest.current.scopeKey !== key || copy === undefined) return false;
    if (copy) {
      rxDraftSync.receive(key, copy);
      return false;
    }
    const mine = readRxDraft(key);
    if (!mine?.base || mine.dirty) return false;
    clearCachedRxDraft(key);
    return true;
  }, []);

  React.useEffect(
    () =>
      rxDraftSync.subscribe((event) => {
        if (event.key !== scopeKey) return;
        setStatus(event.status);
        const draft = event.dataChanged ? readRxDraft(event.key) : null;
        if (draft) show(draft.data);
      }),
    [scopeKey, show]
  );

  React.useEffect(() => {
    if (!active || !scopeKey) return;
    let open = true;
    void (async () => {
      await Promise.resolve();
      if (!open) return;
      setStatus("idle");
      const { start } = latest.current;
      const kept = readRxDraft(scopeKey)?.data;
      show(
        kept
          ? {
              ...kept,
              chiefComplaint: kept.chiefComplaint || start.chiefComplaint,
              diagnosis: kept.diagnosis || start.diagnosis,
            }
          : start
      );
      const done = await refresh(scopeKey);
      if (!open) return;
      if (done) show(latest.current.start);
      const loaded = readRxDraft(scopeKey)?.data;
      // A draft that the OPD form started holds only its tests.
      if (loaded && !loaded.chiefComplaint && !loaded.diagnosis) {
        const { chiefComplaint, diagnosis } = latest.current.start;
        show({ ...loaded, chiefComplaint, diagnosis });
      }
      setReadyKey(scopeKey);
      if (readRxDraft(scopeKey)?.dirty) rxDraftSync.edited(scopeKey);
    })();
    return () => {
      open = false;
      known.current = null;
      setReadyKey(null);
    };
  }, [active, scopeKey, refresh, show]);

  const text = JSON.stringify(content);
  React.useEffect(() => {
    if (!active || !scopeKey || !known.current) return;
    const data = JSON.parse(text) as RxDraftContent;
    if (sameValue(data, known.current)) return;
    // Typed before the server answered: `receive` joins it with the server's version.
    known.current = data;
    writeRxDraft(scopeKey, {
      data,
      dirty: true,
      base: readRxDraft(scopeKey)?.base ?? null,
      editedAt: new Date().toISOString(),
    });
    if (readyKey === scopeKey) rxDraftSync.edited(scopeKey);
  }, [active, scopeKey, readyKey, text]);

  useKeepFresh(
    async () => {
      if (!active || !scopeKey || readyKey !== scopeKey) return;
      if (await refresh(scopeKey)) {
        show(latest.current.start);
        setStatus("idle");
        latest.current.onSavedElsewhere();
      }
    },
    { everyMs: 30_000 }
  );

  const finish = React.useCallback((left: RxDraftContent) => {
    const key = latest.current.scopeKey;
    known.current = left;
    if (!key) return;
    void removeRxDraft(key).then(() => clearCachedRxDraft(key));
    clearCachedRxDraft(key);
    setStatus("idle");
  }, []);

  return { readyKey, status, finish };
}
