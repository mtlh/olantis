import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * Demo sessions are unauthenticated by design, so the session id doubles as the
 * tenant id (`demo:<id>`). That makes the cookie a security boundary: without a
 * server-side signature anyone could choose a tenant id, replay one they saw, or
 * delete a tenant through `?clear=1`. Every demo cookie is therefore minted here
 * as `<id>.<hmac>` and only ids whose signature verifies are ever trusted.
 *
 * The signing key is derived from the WorkOS cookie password AuthKit already
 * requires, so there is no extra secret to provision. `DEMO_COOKIE_SECRET`
 * exists for rotations and for deployments that want the two separated.
 */
export const DEMO_SESSION_ID_PATTERN = /^s_[a-f0-9]{32}$/;

const DEV_SECRET = "olantis-demo-development-only";
const MIN_SECRET_LENGTH = 16;

export type DemoSecretEnv = {
  NODE_ENV?: string;
  DEMO_COOKIE_SECRET?: string;
  WORKOS_COOKIE_PASSWORD?: string;
};

/** Signing key for demo cookies, or null when production has none configured. */
export function demoCookieSecret(env: DemoSecretEnv = process.env): string | null {
  const configured = env.DEMO_COOKIE_SECRET ?? env.WORKOS_COOKIE_PASSWORD;
  if (configured && configured.length >= MIN_SECRET_LENGTH) return configured;
  // Production without a signing key fails closed: no unsigned demo cookie can
  // ever be minted or trusted. Local dev keeps working on a throwaway key.
  return env.NODE_ENV === "production" ? null : DEV_SECRET;
}

function sign(sessionId: string, secret: string): string {
  return createHmac("sha256", secret).update(`olantis-demo:${sessionId}`).digest("base64url");
}

/** Generate a fresh opaque demo session id. */
export function newDemoSessionId(): string {
  return `s_${randomUUID().replace(/-/g, "")}`;
}

/** Signed cookie value for a session id, or null when no signing key is set. */
export function signDemoSessionToken(
  sessionId: string,
  env: DemoSecretEnv = process.env,
): string | null {
  if (!DEMO_SESSION_ID_PATTERN.test(sessionId)) return null;
  const secret = demoCookieSecret(env);
  if (!secret) return null;
  return `${sessionId}.${sign(sessionId, secret)}`;
}

/**
 * Session id from a signed cookie value. Returns null for legacy unsigned
 * values, forged signatures, malformed ids and keys that fail to verify.
 */
export function verifyDemoSessionToken(
  token: string | null | undefined,
  env: DemoSecretEnv = process.env,
): string | null {
  if (typeof token !== "string") return null;
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return null;
  const sessionId = token.slice(0, separator);
  const received = token.slice(separator + 1);
  if (!DEMO_SESSION_ID_PATTERN.test(sessionId)) return null;
  const secret = demoCookieSecret(env);
  if (!secret) return null;
  const expected = sign(sessionId, secret);
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? sessionId : null;
}
