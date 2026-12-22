/**
 * Shared browser fetch helpers for the `/api/*` routes.
 *
 * Every route answers JSON (`{ error }` on failure), so callers should not
 * repeat Content-Type headers or error-body parsing. `apiFetch` is the raw
 * response (for fire-and-forget or status-tolerant reads), while `apiJson`
 * parses the body and throws an Error carrying the route's message on `!ok`.
 */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export type ApiJsonInit = RequestInit & {
  /** Message used when the error body has no JSON `{ error }` string. */
  fallbackErrorMessage?: string;
};

/** Extract `{ error }` from a route error body, falling back to the raw text. */
export function apiErrorMessage(payload: string, fallback?: string): string {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (parsed && typeof parsed === "object" && "error" in parsed) {
      const error = (parsed as { error?: unknown }).error;
      if (typeof error === "string" && error) return error;
    }
  } catch {
    // Not JSON: fall through to the raw body/fallback message.
  }
  return fallback ?? payload;
}

/** Fetch with the JSON Content-Type header applied unless the caller set one. */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(input, { ...init, headers });
}

/** Fetch JSON and throw the route's `{ error }` message on a non-2xx response. */
export async function apiJson<T = unknown>(
  input: RequestInfo | URL,
  init: ApiJsonInit = {},
): Promise<T> {
  const { fallbackErrorMessage, ...requestInit } = init;
  const response = await apiFetch(input, requestInit);
  if (!response.ok) {
    const payload = await response.text();
    throw new ApiError(apiErrorMessage(payload, fallbackErrorMessage), response.status);
  }
  return (await response.json()) as T;
}
