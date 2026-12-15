import "server-only";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 2000;

declare global {
  // eslint-disable-next-line no-var
  var __hmsServerCache: Map<string, CacheEntry<unknown>> | undefined;
  // eslint-disable-next-line no-var
  var __hmsServerCacheInFlight: Map<string, Promise<unknown>> | undefined;
}

const cacheStore: Map<string, CacheEntry<unknown>> =
  globalThis.__hmsServerCache ?? new Map<string, CacheEntry<unknown>>();
const inFlightStore: Map<string, Promise<unknown>> =
  globalThis.__hmsServerCacheInFlight ?? new Map<string, Promise<unknown>>();

if (process.env.NODE_ENV !== "production") {
  globalThis.__hmsServerCache = cacheStore;
  globalThis.__hmsServerCacheInFlight = inFlightStore;
}

function enforceMaxSize() {
  if (cacheStore.size < MAX_CACHE_ENTRIES) return;
  const oldestKey = cacheStore.keys().next().value;
  if (oldestKey !== undefined) {
    cacheStore.delete(oldestKey);
  }
}

/**
 * Tenant-keyed in-memory TTL cache with in-flight request deduplication.
 * Safe for single-node Next.js standalone/dev servers; short TTLs keep data fresh.
 */
export async function getOrSetCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const cached = cacheStore.get(key) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const existingFlight = inFlightStore.get(key) as Promise<T> | undefined;
  if (existingFlight) {
    return existingFlight;
  }

  const promise = loader()
    .then((value) => {
      enforceMaxSize();
      cacheStore.set(key, {
        value,
        expiresAt: Date.now() + ttlMs,
      });
      return value;
    })
    .finally(() => {
      inFlightStore.delete(key);
    });

  inFlightStore.set(key, promise);
  return promise;
}

export function invalidateCacheKey(key: string): void {
  cacheStore.delete(key);
  inFlightStore.delete(key);
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of Array.from(cacheStore.keys())) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key);
    }
  }
  for (const key of Array.from(inFlightStore.keys())) {
    if (key.startsWith(prefix)) {
      inFlightStore.delete(key);
    }
  }
}
