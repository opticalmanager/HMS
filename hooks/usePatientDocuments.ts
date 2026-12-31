"use client";

import * as React from "react";
import type { PatientDocument, PatientDocumentCategory } from "@/lib/patient-documents";
import { shrinkImage } from "@/utils/shrink-image";

const URL = "/api/crm/opd/documents";

interface Answer {
  success?: boolean;
  error?: string;
  documents?: PatientDocument[];
  document?: PatientDocument;
  alreadySaved?: boolean;
}

export interface NewDocument {
  file: File;
  title: string;
  category: PatientDocumentCategory;
  notes: string;
  appointmentId: string | null;
}

async function request(url: string, init?: RequestInit): Promise<Answer & { ok: boolean }> {
  try {
    const res = await fetch(url, init);
    const data = (await res.json().catch(() => ({}))) as Answer;
    if (res.ok) return { ...data, ok: true };
    return {
      ok: false,
      error:
        data.error ||
        (res.status === 413
          ? "The server does not accept a file this large. Try a smaller one."
          : "That did not work. Please try again."),
    };
  } catch {
    return { ok: false, error: "No connection. Check the internet and try again." };
  }
}

export const documentUrl = (id: string) => `${URL}/${id}`;

/** The reports, scans and outside prescriptions on a patient's record. */
export function usePatientDocuments(patientId: string, enabled = true) {
  const [state, setState] = React.useState<{
    patientId: string;
    documents: PatientDocument[] | null;
    loadError: string | null;
  } | null>(null);

  const reload = React.useCallback(async () => {
    const res = await request(`${URL}?patientId=${encodeURIComponent(patientId)}`, {
      cache: "no-store",
    });
    return {
      patientId,
      documents: res.ok ? (res.documents ?? []) : null,
      loadError: res.ok ? null : (res.error ?? null),
    };
  }, [patientId]);

  React.useEffect(() => {
    if (!enabled || !patientId) return;
    let active = true;
    void reload().then((next) => active && setState(next));
    return () => {
      active = false;
    };
  }, [enabled, patientId, reload]);

  const refresh = React.useCallback(async () => {
    const next = await reload();
    // The patient on screen may have changed while this was loading.
    setState((prev) => (!prev || prev.patientId === next.patientId ? next : prev));
  }, [reload]);

  const add = React.useCallback(
    async ({ file, title, category, notes, appointmentId }: NewDocument) => {
      const form = new FormData();
      form.set("file", await shrinkImage(file));
      form.set("patientId", patientId);
      form.set("title", title.trim());
      form.set("category", category);
      if (notes.trim()) form.set("notes", notes.trim());
      if (appointmentId) form.set("appointmentId", appointmentId);
      const res = await request(URL, { method: "POST", body: form });
      if (res.ok) await refresh();
      return res;
    },
    [patientId, refresh]
  );

  const remove = React.useCallback(
    async (id: string) => {
      const res = await request(documentUrl(id), { method: "DELETE" });
      if (res.ok) await refresh();
      return res;
    },
    [refresh]
  );

  const current = state?.patientId === patientId ? state : null;
  return {
    documents: current?.documents ?? null,
    loadError: current?.loadError ?? null,
    add,
    remove,
  };
}
