import type { EvaVisit } from "@/lib/eva/eva-store";
import type { EvaFormRef, EvaFormStates } from "@/lib/validations/eva-conversation";

/** Shared by all cards on the screen, so that ten cards ask once. */
const cache = new Map<string, EvaFormStates>();
const running = new Map<string, Promise<EvaFormStates | null>>();

/** What to ask for these forms. Empty when no record has to be looked at. */
export function formStatesQuery(forms: EvaFormRef[], visit: EvaVisit | null): string {
  const appointmentId = visit?.appointmentId;
  const isAboutVisit = forms.some((form) => form.kind !== "popup");
  const made = [...new Set(forms.flatMap((form) => form.saved?.appointmentId ?? []))].slice(0, 50);
  return new URLSearchParams({
    ...(isAboutVisit && appointmentId ? { visit: appointmentId } : {}),
    ...(made.length > 0 ? { appointments: made.join(",") } : {}),
  }).toString();
}

export const lastFormStates = (query: string) => cache.get(query) ?? null;

export function readFormStates(query: string): Promise<EvaFormStates | null> {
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
