"use client";

import * as React from "react";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import { opdFormSync, rxDraftSync } from "@/lib/drafts/opd-drafts";
import { useEvaConversation } from "@/lib/eva/eva-store";
import { formStatesQuery, lastFormStates, readFormStates } from "@/lib/eva/form-states";
import { FORMS_CHANGED_EVENT } from "@/lib/eva/forms-changed";
import type { EvaFormRef, EvaFormStates } from "@/lib/validations/eva-conversation";

/** Where the forms of the open conversation stand now, read from the clinic's records. */
export function useEvaFormStates(forms: EvaFormRef[]): EvaFormStates | null {
  const { visit } = useEvaConversation();
  const query = formStatesQuery(forms, visit);

  const [found, setFound] = React.useState<{ query: string; states: EvaFormStates } | null>(null);
  const load = React.useCallback(async () => {
    if (!query) return;
    const states = await readFormStates(query);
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

  return found?.query === query ? found.states : lastFormStates(query);
}
