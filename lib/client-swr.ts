"use client";

interface SwrEntry<T> {
  data: T;
  timestamp: number;
}

const MEMORY_CACHE = new Map<string, SwrEntry<unknown>>();
const IN_FLIGHT = new Map<string, Promise<unknown>>();
const STORAGE_PREFIX = "hms_swr_v2:";
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes stale-while-revalidate window

function scopedKey(key: string): string {
  if (typeof window === "undefined") return key;
  try {
    const orgId = window.localStorage.getItem("hms_last_active_org_id") || "default";
    return `org:${orgId}:${key}`;
  } catch {
    return key;
  }
}

export function readSwrCache<T>(key: string, maxAgeMs = DEFAULT_MAX_AGE_MS): T | null {
  const fullKey = scopedKey(key);
  const now = Date.now();
  const mem = MEMORY_CACHE.get(fullKey) as SwrEntry<T> | undefined;
  if (mem && now - mem.timestamp <= maxAgeMs) {
    return mem.data;
  }

  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${fullKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SwrEntry<T>;
    if (!parsed || typeof parsed.timestamp !== "number" || now - parsed.timestamp > maxAgeMs) {
      window.sessionStorage.removeItem(`${STORAGE_PREFIX}${fullKey}`);
      return null;
    }
    MEMORY_CACHE.set(fullKey, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeSwrCache<T>(key: string, data: T): void {
  const fullKey = scopedKey(key);
  const entry: SwrEntry<T> = { data, timestamp: Date.now() };
  MEMORY_CACHE.set(fullKey, entry);

  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${fullKey}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function invalidateSwrCache(prefix?: string): void {
  if (!prefix) {
    MEMORY_CACHE.clear();
    if (typeof window !== "undefined") {
      try {
        for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
          const k = window.sessionStorage.key(i);
          if (k?.startsWith(STORAGE_PREFIX) || k?.startsWith("hms_swr_v1:")) {
            window.sessionStorage.removeItem(k);
          }
        }
      } catch {
        // Ignore
      }
    }
    return;
  }

  const scopedPrefix = scopedKey(prefix);
  for (const k of Array.from(MEMORY_CACHE.keys())) {
    if (k.startsWith(scopedPrefix) || k.startsWith(prefix)) {
      MEMORY_CACHE.delete(k);
    }
  }
  if (typeof window !== "undefined") {
    try {
      for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
        const k = window.sessionStorage.key(i);
        if (k?.startsWith(`${STORAGE_PREFIX}${scopedPrefix}`)) {
          window.sessionStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore
    }
  }
}

export async function fetchWithSwr<T>(
  key: string,
  fetcher: () => Promise<T | null>,
  options: { maxAgeMs?: number } = {}
): Promise<T | null> {
  const fullKey = scopedKey(key);
  const existing = IN_FLIGHT.get(fullKey) as Promise<T | null> | undefined;
  if (existing) {
    return existing;
  }

  const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const promise = fetcher()
    .then((fresh) => {
      if (fresh !== null && fresh !== undefined) {
        writeSwrCache(key, fresh);
      }
      return fresh;
    })
    .catch(() => readSwrCache<T>(key, maxAgeMs))
    .finally(() => {
      IN_FLIGHT.delete(fullKey);
    });

  IN_FLIGHT.set(fullKey, promise);
  return promise;
}
