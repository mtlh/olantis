/**
 * Failures from Postgres/Neon, WorkOS and Yahoo carry internals — table and
 * constraint names, SQL fragments, sometimes bound values. Those messages are
 * useful in the server log and must never travel back to the browser: an
 * attacker who can trigger a 5xx can otherwise map the schema, and a leaked
 * query can expose another tenant's data. Every route reports a stable,
 * generic message and logs a bounded summary instead.
 */
const MAX_LOGGED_LENGTH = 400;

/** Log a bounded error summary for operators (never the raw object). */
export function logServerError(scope: string, error: unknown): void {
  const message = error instanceof Error ? error.message : "Unknown error";
  console.error(`[${scope}] ${message.slice(0, MAX_LOGGED_LENGTH)}`);
}

/**
 * Generic JSON failure response. The client sees `message` only; the cause goes
 * to the server log with the scope that identifies the failing read or write.
 */
export function serverError(
  scope: string,
  error: unknown,
  options: { message?: string; status?: number; extra?: Record<string, unknown> } = {},
): Response {
  logServerError(scope, error);
  return Response.json(
    { ...options.extra, error: options.message ?? "Request failed" },
    { status: options.status ?? 503 },
  );
}
