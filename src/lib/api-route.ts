import { unstable_rethrow } from "next/navigation";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";
import { rateLimited } from "@/lib/rate-limit";
import { withTelemetryFlush } from "@/lib/telemetry-route";
import {
  badRequest,
  forbidden,
  jsonError,
  notFound,
  parseJsonBody,
  unauthorized,
  type JsonBodyResult,
} from "@/lib/api-response";

export {
  badRequest,
  forbidden,
  jsonError,
  notFound,
  parseJsonBody,
  unauthorized,
  type JsonBodyResult,
};

export type RateLimitConfig = {
  scope: string;
  limit: number;
  windowMs: number;
};

export type UserRouteErrorOptions = {
  scope: string;
  message?: string;
  status?: number;
};

export type UserRouteOptions = {
  /** Reply when there is no signed-in/demo tenant. Defaults to 401. */
  unauthorized?: () => Response;
  /** Burst limit keyed by the authenticated tenant id. */
  rateLimit?: RateLimitConfig;
  /** Generic serverError reply for unexpected thrown failures. */
  error?: UserRouteErrorOptions;
};

type UserHandler = (request: Request, userId: string) => Response | Promise<Response>;

/**
 * Authenticated API route wrapper:
 * - resolves the tenant via `getUserId()` once (demo cookie or WorkOS),
 * - answers 401 (or a route-supplied empty/default payload for reads),
 * - optionally applies the in-process burst limiter keyed by tenant,
 * - masks unexpected errors through `serverError` instead of leaking them,
 * - flushes buffered telemetry after the response, as every route used to.
 *
 * Route-specific status codes/messages stay in the handler where clients
 * depend on them; only uncaught failures use the generic `options.error` reply.
 */
export function withUser(
  handler: UserHandler,
  options: UserRouteOptions = {},
): (request: Request) => Promise<Response> {
  const errorOptions = options.error;
  return withTelemetryFlush(async (request: Request): Promise<Response> => {
    const userId = await getUserId();
    if (!userId) {
      return options.unauthorized ? options.unauthorized() : unauthorized();
    }
    if (options.rateLimit) {
      const limited = rateLimited(request, { ...options.rateLimit, key: userId });
      if (limited) return limited;
    }
    try {
      return await handler(request, userId);
    } catch (error) {
      unstable_rethrow(error);
      return serverError(errorOptions?.scope ?? "api:route", error, {
        message: errorOptions?.message,
        status: errorOptions?.status,
      });
    }
  });
}
