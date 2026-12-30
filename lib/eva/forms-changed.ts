/** Tells Eva's form cards that a form, prescription or bill was saved, so they look again. */
export const FORMS_CHANGED_EVENT = "hms-visit-forms-changed";

export function announceFormsChanged(): void {
  window.dispatchEvent(new Event(FORMS_CHANGED_EVENT));
}
