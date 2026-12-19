import type { LogoSource } from "./brands.ts";

/**
 * Process-local cache for resolved logo marks.
 *
 * Successful marks stay cached for the lifetime of the instance (the key
 * carries the renderer version and the ordered source list, so a code/source
 * change naturally misses). Null results and failures are only remembered for
 * a short negative window: one transient upstream failure must not pin a
 * monogram for the rest of the instance's life.
 */
export interface IconCacheEntry<V> {
  promise: Promise<V | null>;
  touchedAt: number;
  expiresAt: number;
}

export function createIconCache<V>(options: { maxEntries: number; negativeTtlMs: number }) {
  const maxEntries = Math.max(1, options.maxEntries);
  const negativeTtlMs = Math.max(0, options.negativeTtlMs);
  const entries = new Map<string, IconCacheEntry<V>>();

  function evict(now: number): void {
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= now) entries.delete(key);
    }
    while (entries.size > maxEntries) {
      let oldestKey: string | null = null;
      let oldestTouched = Number.POSITIVE_INFINITY;
      for (const [key, entry] of entries) {
        if (entry.touchedAt < oldestTouched) {
          oldestTouched = entry.touchedAt;
          oldestKey = key;
        }
      }
      if (oldestKey === null) break;
      entries.delete(oldestKey);
    }
  }

  function get(key: string, load: () => Promise<V | null>): Promise<V | null> {
    const now = Date.now();
    const hit = entries.get(key);
    if (hit && hit.expiresAt > now) {
      hit.touchedAt = now;
      return hit.promise;
    }
    if (hit) entries.delete(key);

    const entry: IconCacheEntry<V> = {
      promise: Promise.resolve(null),
      touchedAt: now,
      expiresAt: Number.POSITIVE_INFINITY,
    };
    entry.promise = load()
      .catch(() => null)
      .then((value) => {
        if (value === null) entry.expiresAt = Date.now() + negativeTtlMs;
        return value;
      });
    entries.set(key, entry);
    evict(now);
    return entry.promise;
  }

  return { get };
}

/**
 * Stable key for a resolved mark: the rendered PNG depends on the ordered
 * source list, the tint and the renderer version — not on the request's raw
 * name/symbol/exchange spelling. Two holdings that produce the same sources
 * (e.g. the same ticker with a different display name) share one cached mark.
 */
export function iconSourceKey(
  sources: readonly LogoSource[],
  tint: string | undefined,
  version: string,
): string {
  const parts = sources.map((source) => `${source.src}|${source.allowWideMark ? "1" : "0"}`);
  return `${version}|${tint ?? ""}|${parts.join("\n")}`;
}
