import { after } from "next/server";
import { flushTelemetry, isTelemetryActive } from "@/lib/telemetry";

/**
 * Route-handler wrapper that flushes buffered spans after the response.
 *
 * Vercel serverless functions can freeze as soon as the response is returned,
 * so a background BatchSpanProcessor timer is not enough. `after()` keeps the
 * function alive for the export without delaying the response. Outside a
 * Next.js request scope (tests, scripts) `after()` throws; falling back to a
 * best-effort flush keeps those callers working.
 */
export function withTelemetryFlush<A extends unknown[], R>(
  handler: (...args: A) => R | Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args: A): Promise<R> => {
    try {
      return await handler(...args);
    } finally {
      scheduleFlush();
    }
  };
}

function scheduleFlush(): void {
  if (!isTelemetryActive()) return;
  try {
    after(async () => {
      // Let the server's root span finish before exporting the complete trace.
      await new Promise((resolve) => setTimeout(resolve, 50));
      await flushTelemetry();
    });
  } catch {
    void flushTelemetry();
  }
}
