"use client";

import * as React from "react";
import type { AllergySeverity, AllergyType } from "@/types/hms";

const URL = "/api/crm/opd/allergies";

export interface NewAllergy {
  allergen: string;
  allergyType: AllergyType;
  severity: AllergySeverity;
  reaction?: string;
}

export interface PatientAllergies {
  /** Entries on the patient's record. Null until they have loaded. */
  allergies: string[] | null;
  /** Why the list could not be read. The screen must not then say "no allergies". */
  loadError: string | null;
  add: (entry: NewAllergy) => Promise<{ ok: boolean; alreadyListed?: boolean; error?: string }>;
  remove: (entry: string) => Promise<{ ok: boolean; error?: string }>;
}

async function send(method: "GET" | "POST" | "DELETE", patientId: string, body?: object) {
  const res = await fetch(
    method === "GET" ? `${URL}?patientId=${encodeURIComponent(patientId)}` : URL,
    method === "GET"
      ? { cache: "no-store" }
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId, ...body }),
        }
  );
  const data = (await res.json().catch(() => ({}))) as {
    allergies?: string[];
    error?: string;
    code?: string;
  };
  return { ok: res.ok, ...data };
}

/** The allergies on a patient's record, shared by the OPD pop-up, the badge and the Rx check. */
export function usePatientAllergies(patientId: string | null | undefined): PatientAllergies {
  const [state, setState] = React.useState<{
    patientId: string;
    allergies: string[] | null;
    loadError: string | null;
  } | null>(null);

  React.useEffect(() => {
    if (!patientId) return;
    let active = true;
    const failed = "The allergies could not be loaded. Check them before prescribing.";
    send("GET", patientId)
      .then((res) => {
        if (!active) return;
        setState({
          patientId,
          allergies: res.ok && res.allergies ? res.allergies : null,
          loadError: res.ok ? null : res.error || failed,
        });
      })
      .catch(() => active && setState({ patientId, allergies: null, loadError: failed }));
    return () => {
      active = false;
    };
  }, [patientId]);

  const change = React.useCallback(
    async (method: "POST" | "DELETE", body: object) => {
      if (!patientId) return { ok: false, error: "No patient is open." };
      try {
        const res = await send(method, patientId, body);
        const { allergies } = res;
        // The patient on screen may have changed while this was saving.
        if (allergies) {
          setState((prev) =>
            !prev || prev.patientId === patientId ? { patientId, allergies, loadError: null } : prev
          );
        }
        return {
          ok: res.ok,
          alreadyListed: res.code === "ALREADY_LISTED",
          ...(res.ok ? {} : { error: res.error || "It was not saved. Please try again." }),
        };
      } catch {
        return { ok: false, error: "It was not saved. Check the connection and try again." };
      }
    },
    [patientId]
  );

  const current = state && state.patientId === patientId ? state : null;
  return {
    allergies: current?.allergies ?? null,
    loadError: current?.loadError ?? null,
    add: (entry) => change("POST", entry),
    remove: (allergy) => change("DELETE", { allergy }),
  };
}
