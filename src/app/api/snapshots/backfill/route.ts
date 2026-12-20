import { getUserId } from "@/lib/auth";
import { backfillUserHistory } from "@/lib/backfill";
import { rateLimited } from "@/lib/rate-limit";
import { serverError } from "@/lib/api-error";
import { withTelemetryFlush } from "@/lib/telemetry-route";

export const maxDuration = 60;

/**
 * Rebuild portfolio history from holdings + transaction ledgers.
 *
 * Called by the client once when the chart starts later than the earliest
 * purchase date. Completed holdings are marked, so repeat calls are cheap
 * no-ops; failures are retried by the daily cron backstop.
 */
async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const limited = rateLimited(req, {
    scope: "snapshots:backfill",
    limit: 6,
    windowMs: 60_000,
    key: userId,
  });
  if (limited) return limited;

  let body: { limit?: unknown } = {};
  try {
    body = (await req.json()) as { limit?: unknown };
  } catch {
    // An empty body is the normal client call.
  }
  const requested = Number(body.limit);
  const limit = Number.isFinite(requested)
    ? Math.min(24, Math.max(1, Math.floor(requested)))
    : undefined;

  try {
    const summary = await backfillUserHistory(userId, { limit });
    return Response.json({ ok: true, ...summary }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("snapshots:backfill", error, {
      message: "History backfill failed",
      extra: { ok: false },
    });
  }
}

export const POST = withTelemetryFlush(POST_unwrapped);
