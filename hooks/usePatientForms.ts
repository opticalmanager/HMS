"use client";

import * as React from "react";

export interface PatientFormSubmission {
  id: string;
  templateId: string;
  templateTitle: string;
  templateShortTitle: string;
  templateCategory: "CONSENT" | "FOLLOW_UP";
  status: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
  templateVersion: string;
  signerName: string | null;
  signerRelation: "SELF" | "PARENT" | "GUARDIAN" | null;
  signedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

/** A link past its last day cannot be signed, also before the server has marked it. */
export const formState = (form: PatientFormSubmission): "WAITING" | "SIGNED" | "CLOSED" =>
  form.status === "SUBMITTED"
    ? "SIGNED"
    : form.status === "PENDING" && new Date(form.expiresAt).getTime() > Date.now()
      ? "WAITING"
      : "CLOSED";

/** The consent forms and surveys that were sent to a patient. */
export function usePatientForms(patientId: string) {
  const [state, setState] = React.useState<{
    patientId: string;
    forms: PatientFormSubmission[] | null;
    error: string | null;
  } | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(
        `/api/crm/forms/submissions?patientId=${encodeURIComponent(patientId)}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The forms could not be loaded.");
      return { patientId, forms: (data.submissions ?? []) as PatientFormSubmission[], error: null };
    } catch (err) {
      return {
        patientId,
        forms: null,
        error: err instanceof Error ? err.message : "The forms could not be loaded.",
      };
    }
  }, [patientId]);

  const reload = React.useCallback(async () => setState(await load()), [load]);

  React.useEffect(() => {
    let active = true;
    void load().then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [load]);

  const current = state?.patientId === patientId ? state : null;
  return { forms: current?.forms ?? null, error: current?.error ?? null, reload };
}
