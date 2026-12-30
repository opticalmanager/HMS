"use client";

import * as React from "react";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import { opdFormSync, rxDraftSync } from "@/lib/drafts/opd-drafts";
import { useEvaConversation } from "@/lib/eva/eva-store";
import { FORMS_CHANGED_EVENT } from "@/lib/eva/forms-changed";
import type { EvaFormRef, EvaFormStates } from "@/lib/validations/eva-conversation";

/** Shared by all cards on the screen, so that ten cards ask once. */
const cache = new Map<string, EvaFormStates>();
const running = new Map<string, Promise<EvaFormStates | null>>();

function read(query: string): Promise<EvaFormStates | null> {
  let job = running.get(query);
  if (!job) {
    job = fetch(`/api/crm/copilot/conversations/form-states?${query}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) return null;
        const states: EvaFormStates = { visit: data.visit, appointments: data.appointments };
        cache.set(query, states);
        return states;
      })
      .catch(() => null)
      .finally(() => running.delete(query));
    running.set(query, job);
  }
  return job;
}

/** Where the forms of the open conversation stand now, read from the clinic's records. */
export function useEvaFormStates(forms: EvaFormRef[]): EvaFormStates | null {
  const { visit } = useEvaConversation();
  const appointmentId = visit?.appointmentId;
  const isAboutVisit = forms.some((form) => form.kind !== "popup");
  const made = [...new Set(forms.flatMap((form) => form.saved?.appointmentId ?? []))].slice(0, 50);
  const query = new URLSearchParams({
    ...(isAboutVisit && appointmentId ? { visit: appointmentId } : {}),
    ...(made.length > 0 ? { appointments: made.join(",") } : {}),
  }).toString();

  const [found, setFound] = React.useState<{ query: string; states: EvaFormStates } | null>(null);
  const load = React.useCallback(async () => {
    if (!query) return;
    const states = await read(query);
    if (states) setFound({ query, states });
  }, [query]);

  React.useEffect(() => {
    void Promise.resolve().then(load);
    if (!query) return;
    const onSync = (event: { status: string }) => {
      if (event.status === "saved") void load();
    };
    const stops = [opdFormSync.subscribe(onSync), rxDraftSync.subscribe(onSync)];
    return () => stops.forEach((stop) => stop());
  }, [load, query]);
  useKeepFresh(load, {
    everyMs: 60_000,
    events: [FORMS_CHANGED_EVENT, "hms-appointments-updated"],
  });

  return found?.query === query ? found.states : (cache.get(query) ?? null);
}
