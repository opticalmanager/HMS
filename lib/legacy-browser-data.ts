"use client";

import type { PatientAllergy } from "@/types/hms";

/**
 * Earlier versions kept a copy of patients, bills and appointments in this browser. Nothing
 * reads it any more. Only allergies that were never saved to a patient's record are still
 * worth something, so they stay until the allergy pop-up has offered them for saving.
 */
const OLD_KEY = "apex_hms_clinical_state_v2";
const KEY = "hms_unsaved_allergies";

function read(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function isAllergy(value: unknown): value is PatientAllergy {
  const entry = value as Partial<PatientAllergy> | null;
  return Boolean(entry && entry.id && entry.patientId && entry.allergen);
}

function store(entries: PatientAllergy[]): void {
  try {
    if (entries.length > 0) window.localStorage.setItem(KEY, JSON.stringify(entries));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage is full or blocked
  }
}

/** Removes the old copy of clinic data from this browser. Runs once, when the app opens. */
export function clearOldClinicData(): void {
  const old = read(OLD_KEY) as { patientAllergies?: unknown } | null;
  if (old) {
    const entries = Array.isArray(old.patientAllergies) ? old.patientAllergies.filter(isAllergy) : [];
    // Sample entries of the old demo have ids such as "pat-1", which no real patient has.
    const real = entries.filter((entry) => /^[0-9a-f-]{36}$/i.test(entry.patientId));
    if (real.length > 0) store([...readUnsavedAllergies(), ...real]);
  }
  try {
    window.localStorage.removeItem(OLD_KEY);
  } catch {
    // Storage is blocked
  }
}

export function readUnsavedAllergies(patientId?: string): PatientAllergy[] {
  if (typeof window === "undefined") return [];
  const stored = read(KEY);
  const entries = Array.isArray(stored) ? stored.filter(isAllergy) : [];
  return patientId ? entries.filter((entry) => entry.patientId === patientId) : entries;
}

export function forgetUnsavedAllergy(id: string): void {
  store(readUnsavedAllergies().filter((entry) => entry.id !== id));
}
