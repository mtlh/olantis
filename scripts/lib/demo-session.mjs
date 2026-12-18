import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DEMO_COOKIE = "olantis_demo";
export const DEMO_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Read one cookie value out of `Set-Cookie` header(s). Node's fetch exposes
 * repeated headers through `getSetCookie()`; older callers/tests may pass a
 * single string or array.
 */
export function parseSetCookie(headers, name = DEMO_COOKIE) {
  let cookies = [];
  if (typeof headers?.getSetCookie === "function") {
    cookies = headers.getSetCookie();
  } else if (Array.isArray(headers)) {
    cookies = headers;
  } else if (typeof headers?.get === "function") {
    const raw = headers.get("set-cookie");
    cookies = raw ? [raw] : [];
  } else if (typeof headers === "string") {
    cookies = [headers];
  }
  for (const header of cookies) {
    const pair = String(header).split(";", 1)[0];
    const separator = pair.indexOf("=");
    if (separator <= 0) continue;
    if (pair.slice(0, separator).trim() !== name) continue;
    const value = pair.slice(separator + 1).trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

export function readDemoCache(
  cacheFile,
  origin,
  { now = Date.now(), ttlMs = DEMO_CACHE_TTL_MS } = {},
) {
  if (!cacheFile) return null;
  try {
    const parsed = JSON.parse(readFileSync(cacheFile, "utf8"));
    if (typeof parsed?.cookie !== "string" || parsed.cookie.length === 0) return null;
    if (parsed.origin !== origin) return null;
    if (!Number.isFinite(parsed.savedAt) || now - parsed.savedAt > ttlMs) return null;
    return parsed.cookie;
  } catch {
    return null;
  }
}

export function writeDemoCache(cacheFile, { origin, cookie, now = Date.now() }) {
  if (!cacheFile || typeof cookie !== "string" || cookie.length === 0) return;
  mkdirSync(path.dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, `${JSON.stringify({ origin, cookie, savedAt: now }, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

/**
 * Return a signed `olantis_demo` cookie for local automation. Minting one
 * through `/api/demo?warm=1` also seeds the demo tenant, so the result is
 * cached under `.dev/` and reused across launches instead of creating a new
 * tenant (and hitting the endpoint's rate limit) on every run.
 */
export async function ensureDemoSession(
  baseUrl,
  {
    cacheFile = null,
    refresh = false,
    ttlMs = DEMO_CACHE_TTL_MS,
    fetchImpl = fetch,
    now = Date.now(),
  } = {},
) {
  const origin = new URL(baseUrl).origin;
  const cached = refresh ? null : readDemoCache(cacheFile, origin, { now, ttlMs });
  if (cached) return cached;

  // A refresh can still send the old tenant id so the server reuses it rather
  // than seeding a second demo workspace.
  const previous = readDemoCache(cacheFile, origin, {
    now: Number.MAX_SAFE_INTEGER,
    ttlMs: Number.MAX_SAFE_INTEGER,
  });
  const response = await fetchImpl(new URL("/api/demo?warm=1", baseUrl), {
    headers: {
      Accept: "application/json",
      ...(previous ? { Cookie: `${DEMO_COOKIE}=${previous}` } : {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok && previous) {
    // Rate limiting or a restarted server must not force a new tenant when we
    // already have a cookie that works.
    if (response.status === 429 || response.status >= 500) return previous;
  }
  if (!response.ok) {
    throw new Error(
      `Could not create a demo session (${response.status} from /api/demo?warm=1). Is the server reachable at ${origin}?`,
    );
  }
  const token = parseSetCookie(response.headers) ?? previous;
  if (!token) throw new Error("The server did not return an olantis_demo cookie.");
  writeDemoCache(cacheFile, { origin, cookie: token, now });
  return token;
}
