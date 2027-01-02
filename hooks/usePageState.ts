"use client";

import * as React from "react";
import { getLocalDateStr } from "@/utils/appointment-time";

/**
 * Remembers what a page was showing (open record, date, tab, filters) so it is still there after
 * going to another page and back. Kept for this browser tab only, separately for each user,
 * clinic and branch. Store record IDs and view settings here, never patient details: anything
 * personal, such as search text, must use `memoryOnly`.
 */
export interface PageStateOptions {
  /** Forget the value on the next calendar day (dates and the patient being seen). */
  daily?: boolean;
  /** Keep in memory only. It survives page changes but not a reload. */
  memoryOnly?: boolean;
}

interface Entry {
  value: unknown;
  day: string;
}

const PREFIX = "hms_page_state:";
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();

function scopedKey(name: string): string {
  if (typeof window === "undefined") return name;
  const store = window.localStorage;
  const user = store.getItem("hms_last_active_user_id") || "anon";
  const org = store.getItem("hms_last_active_org_id") || "default";
  const branch = store.getItem(`hms_active_branch_id_${org}`) || "all";
  return `${PREFIX}${user}:${org}:${branch}:${name}`;
}

function readEntry(key: string): Entry | undefined {
  const cached = cache.get(key);
  if (cached || typeof window === "undefined") return cached;
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(key) || "null") as Entry | null;
    if (stored) cache.set(key, stored);
    return stored ?? undefined;
  } catch {
    return undefined;
  }
}

function current<T>(key: string, fallback: T, daily?: boolean): T {
  const entry = readEntry(key);
  if (!entry || (daily && entry.day !== getLocalDateStr())) return fallback;
  return entry.value as T;
}

export function readPageState<T>(name: string, fallback: T, options: PageStateOptions = {}): T {
  return current(scopedKey(name), fallback, options.daily);
}

export function writePageState<T>(name: string, value: T, options: PageStateOptions = {}): void {
  if (typeof window === "undefined") return;
  const key = scopedKey(name);
  const entry: Entry = { value, day: getLocalDateStr() };
  cache.set(key, entry);
  if (!options.memoryOnly) {
    try {
      window.sessionStorage.setItem(key, JSON.stringify(entry));
    } catch {
      // Storage is full or blocked: the value still lasts until a reload
    }
  }
  listeners.forEach((listener) => listener());
}

/** Forgets every page. Called on sign-out and when switching clinic. */
export function clearPageState(): void {
  cache.clear();
  if (typeof window === "undefined") return;
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(PREFIX)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("hms-branch-changed", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hms-branch-changed", listener);
  };
}

/** Like `useState`, but the value is still there when the page is opened again. */
export function usePageState<T>(
  name: string,
  initial: T | (() => T),
  options: PageStateOptions = {}
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const { daily, memoryOnly } = options;
  const [fallback] = React.useState<T>(initial);

  // The server renders the fallback, so the first browser render matches it
  const value = React.useSyncExternalStore(
    subscribe,
    () => current(scopedKey(name), fallback, daily),
    () => fallback
  );

  const setValue = React.useCallback(
    (action: React.SetStateAction<T>) => {
      const previous = current(scopedKey(name), fallback, daily);
      const next =
        typeof action === "function" ? (action as (before: T) => T)(previous) : action;
      if (!Object.is(next, previous)) writePageState(name, next, { memoryOnly });
    },
    [name, fallback, daily, memoryOnly]
  );

  return [value, setValue];
}
