/**
 * Small in-process burst limiter for the public and upstream-backed routes.
 *
 * This is deliberately not a hard quota: Vercel runs many instances and each
 * one has its own map, so a distributed attacker can still exceed the limit in
 * aggregate. What it does stop is the realistic abuse shape — one client firing
 * thousands of requests at a route that seeds a demo tenant, walks four remote
 * logo hosts, or fans out to Yahoo. That turns an unbounded cost/DoS lever into
 * a cheap rejection.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;

export type RateLimitDecision = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export type RateLimitOptions = {
  scope: string;
  limit: number;
  windowMs: number;
  /** Identity to charge; defaults to the caller's network address. */
  key?: string;
};

/** Fixed-window counter. Exported for tests and for routes that need a custom reply. */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitDecision {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_TRACKED_KEYS) prune(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
  }
  if (bucket.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true, remaining: Math.max(0, limit - bucket.count), retryAfterSeconds: 0 };
}

function prune(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  // A burst of unique keys can fill the map faster than it expires; drop the
  // oldest insertions so memory stays bounded.
  while (buckets.size >= MAX_TRACKED_KEYS) {
    const oldest = buckets.keys().next();
    if (oldest.done) break;
    buckets.delete(oldest.value);
  }
}

/** Test helper — the limiter is process-wide state. */
export function resetRateLimits() {
  buckets.clear();
}

/** Test helper — number of live buckets, to assert the memory bound. */
export function rateLimitBucketCount() {
  return buckets.size;
}

/**
 * Network identity of the caller. Vercel sets `x-real-ip`; the last
 * `x-forwarded-for` entry is the hop that reached the edge (taking the first
 * would let a client prepend a forged address).
 */
export function clientAddress(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  const hops =
    forwarded
      ?.split(",")
      .map((hop) => hop.trim())
      .filter(Boolean) ?? [];
  return hops.at(-1) ?? "unknown";
}

/**
 * Returns a 429 response when the caller is over budget, otherwise null so the
 * route can continue. Keyed by user id where the route is authenticated, and by
 * network address only for genuinely public routes.
 */
export function rateLimited(request: Request, options: RateLimitOptions): Response | null {
  const identity = options.key ?? clientAddress(request);
  const decision = rateLimit(`${options.scope}:${identity}`, options.limit, options.windowMs);
  if (decision.allowed) return null;
  return Response.json(
    { error: "Too many requests", retryAfterSeconds: decision.retryAfterSeconds },
    {
      status: 429,
      headers: {
        "Retry-After": String(decision.retryAfterSeconds),
        "Cache-Control": "no-store",
      },
    },
  );
}
