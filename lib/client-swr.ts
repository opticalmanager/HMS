"use client";

interface SwrEntry<T> {
  data: T;
  timestamp: number;
}

const MEMORY_CACHE = new Map<string, SwrEntry<unknown>>();
const IN_FLIGHT = new Map<string, Promise<unknown>>();
const STORAGE_PREFIX = "hms_swr_v1:";
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes stale-while-revalidate window

export function readSwrCache<T>(key: string, maxAgeMs = DEFAULT_MAX_AGE_MS): T | null {
  const now = Date.now();
  const mem = MEMORY_CACHE.get(key) as SwrEntry<T> | undefined;
  if (mem && now - mem.timestamp <= maxAgeMs) {
    return mem.data;
  }

  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SwrEntry<T>;
    if (!parsed || typeof parsed.timestamp !== "number" || now - parsed.timestamp > maxAgeMs) {
      window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
      return null;
    }
    MEMORY_CACHE.set(key, parsed);
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeSwrCache<T>(key: string, data: T): void {
  const entry: SwrEntry<T> = { data, timestamp: Date.now() };
  MEMORY_CACHE.set(key, entry);

  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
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
          if (k?.startsWith(STORAGE_PREFIX)) {
            window.sessionStorage.removeItem(k);
          }
        }
      } catch {
        // Ignore
      }
    }
    return;
  }

  for (const k of Array.from(MEMORY_CACHE.keys())) {
    if (k.startsWith(prefix)) {
      MEMORY_CACHE.delete(k);
    }
  }
  if (typeof window !== "undefined") {
    try {
      for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
        const k = window.sessionStorage.key(i);
        if (k?.startsWith(`${STORAGE_PREFIX}${prefix}`)) {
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
  const existing = IN_FLIGHT.get(key) as Promise<T | null> | undefined;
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
      IN_FLIGHT.delete(key);
    });

  IN_FLIGHT.set(key, promise);
  return promise;
}
