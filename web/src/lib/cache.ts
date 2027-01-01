'use client';

/**
 * Lightweight Stale-While-Revalidate (SWR) client cache for Pigeon Post.
 * - Memory Map for instant 0ms screen transitions.
 * - Optional sessionStorage persistence so hard refreshes paint immediately.
 * - In-flight request deduplication to avoid duplicate fetches from rapid taps or socket bursts.
 * - Cleared completely on logout so accounts never share cached views.
 */

interface CacheEntry<T> {
  data: T;
  ts: number;
}

const PREFIX = 'pp_cache_v1_';
const memoryCache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export function getCached<T>(key: string): T | null {
  const mem = memoryCache.get(key);
  if (mem) return mem.data as T;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<T>;
        if (parsed && 'data' in parsed) {
          memoryCache.set(key, parsed);
          return parsed.data;
        }
      }
    } catch {
      // ignore corrupted cache entries
    }
  }
  return null;
}

export function setCached<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { data, ts: Date.now() };
  memoryCache.set(key, entry);

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(PREFIX + key, JSON.stringify(entry));
    } catch {
      // ignore quota errors
    }
  }
}

export function invalidateCache(keyPrefix?: string): void {
  if (!keyPrefix) {
    memoryCache.clear();
    if (typeof window !== 'undefined') {
      try {
        Object.keys(window.sessionStorage)
          .filter((k) => k.startsWith(PREFIX))
          .forEach((k) => window.sessionStorage.removeItem(k));
      } catch {
        // ignore
      }
    }
    return;
  }

  for (const k of memoryCache.keys()) {
    if (k.startsWith(keyPrefix)) memoryCache.delete(k);
  }
  if (typeof window !== 'undefined') {
    try {
      Object.keys(window.sessionStorage)
        .filter((k) => k.startsWith(PREFIX + keyPrefix))
        .forEach((k) => window.sessionStorage.removeItem(k));
    } catch {
      // ignore
    }
  }
}

/**
 * Deduplicates concurrent fetches for the same cache key, updates the cache on success.
 */
export async function fetchAndCache<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;

  const promise = fetcher()
    .then((data) => {
      setCached(key, data);
      return data;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}
