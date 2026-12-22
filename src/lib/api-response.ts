/**
 * Pure JSON response/body helpers shared by API routes.
 *
 * Kept free of `@/` and Next imports so Node's test runner can cover them
 * directly; `api-route.ts` re-exports them alongside `withUser`.
 */
export function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>,
): Response {
  return Response.json({ ...extra, error: message }, { status });
}

export function badRequest(message: string): Response {
  return jsonError(message, 400);
}

export function unauthorized(message = "unauthorized"): Response {
  return jsonError(message, 401);
}

export function forbidden(message = "forbidden"): Response {
  return jsonError(message, 403);
}

export function notFound(message = "not found"): Response {
  return jsonError(message, 404);
}

export type JsonBodyResult<T> = { ok: true; body: T } | { ok: false; response: Response };

/**
 * Parse a JSON object request body. Malformed JSON and non-object payloads
 * answer the same 400 `{ error: "invalid body" }` every route used to hand-roll.
 */
export async function parseJsonBody<T = Record<string, unknown>>(
  request: Request,
): Promise<JsonBodyResult<T>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, response: badRequest("invalid body") };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, response: badRequest("invalid body") };
  }
  return { ok: true, body: raw as T };
}
