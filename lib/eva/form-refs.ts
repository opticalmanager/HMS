import type { EvaPageAction } from "@/modules/ai/copilot/tool-registry";
import { EVA_FORM_LABELS, type EvaFormRequest } from "@/lib/eva/form-request";
import type {
  EvaConversationSummary,
  EvaFormRef,
  EvaFormState,
  EvaFormStates,
  EvaFormSummary,
} from "@/lib/validations/eva-conversation";
import { OPD_WORKUP_META, type OpdWorkupReason } from "@/lib/validations/opd-workup";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const workupRef = (workupReason: OpdWorkupReason, filled: string): EvaFormRef => ({
  key: `workup:${workupReason}`,
  kind: "workup",
  label: OPD_WORKUP_META[workupReason].label,
  workupReason,
  filled: filled.slice(0, 600),
});

export const rxRef = (action: Extract<EvaPageAction, { type: "OPD_PREFILL_RX" }>): EvaFormRef => {
  const medicines = (action.medicines ?? []).map((m) => m.brandName).filter(Boolean);
  return {
    key: "rx",
    kind: "rx",
    label: "Prescription",
    filled: (medicines.join(", ") || action.summary).slice(0, 600),
  };
};

export const billRef = (items: Array<{ description: string }>): EvaFormRef => ({
  key: "bill",
  kind: "bill",
  label: "Bill",
  filled: items
    .map((item) => item.description)
    .join(", ")
    .slice(0, 600),
});

/** Only the fields that a person reads. Ids say nothing to them. */
function describeRequest(request: EvaFormRequest): string {
  return Object.entries(request)
    .filter(([key, value]) => key !== "form" && !key.endsWith("Id") && value && value !== true)
    .map(([, value]) => (Array.isArray(value) ? value.join(", ") : String(value)))
    .filter(Boolean)
    .join(" · ")
    .slice(0, 600);
}

export const popupRef = (id: string, request: EvaFormRequest, label: string): EvaFormRef => ({
  key: `popup:${id}`,
  kind: "popup",
  label: capital(label || EVA_FORM_LABELS[request.form]).slice(0, 120),
  filled: describeRequest(request),
  request,
});

/** One card for each form, with the newest words about it and everything that was filled. */
export function addForm(forms: EvaFormRef[], next: EvaFormRef): EvaFormRef[] {
  const before = forms.find((form) => form.key === next.key);
  if (!before) return [...forms, next];
  const [old = "", added = ""] = [before.filled, next.filled];
  const filled = old.includes(added)
    ? old
    : added.includes(old)
      ? added
      : `${old}. ${added}`.slice(0, 600);
  return forms.map((form) => (form === before ? { ...before, ...next, filled } : form));
}

export const FORM_STATE_LABELS: Record<EvaFormState, string> = {
  not_saved: "Not saved",
  draft: "Draft",
  saved: "Saved",
  finalized: "Finalized",
  approved: "Approved",
  issued: "Issued",
  cancelled: "Cancelled",
};

/** One line for a list: what went into a form and where it stands now. */
export const summarizeForm = (
  form: EvaFormRef,
  states: EvaFormStates | null,
  hasUnsavedBill: boolean
): EvaFormSummary => ({
  key: form.key,
  kind: form.kind,
  label: form.label,
  filled: form.filled,
  popupForm: form.request?.form,
  state: formState(form, states, hasUnsavedBill),
});

export const isFormOpen = (state: EvaFormState | null) => state === "draft" || state === "not_saved";

/** Finalized means that Eva filled forms and none of them is waiting for a person. */
export const conversationStatus = ({
  forms,
  openDrafts,
}: Pick<EvaConversationSummary, "forms" | "openDrafts">): "finalized" | "open" | "chat" =>
  openDrafts > 0 ? "open" : forms.some((form) => form.state !== null) ? "finalized" : "chat";

/** Where a form stands now, or null while that is not known or may not be shown. */
export function formState(
  form: EvaFormRef,
  states: EvaFormStates | null,
  hasUnsavedBill: boolean
): EvaFormState | null {
  switch (form.kind) {
    case "popup": {
      if (!form.saved) return "not_saved";
      const { appointmentId } = form.saved;
      return (appointmentId && states?.appointments[appointmentId]) || "saved";
    }
    case "workup": {
      const workups = states?.visit?.workups;
      return workups ? ((form.workupReason && workups[form.workupReason]) ?? "not_saved") : null;
    }
    case "rx":
      return states?.visit?.rx ?? null;
    case "bill":
      return hasUnsavedBill ? "not_saved" : (states?.visit?.bill ?? null);
  }
}
