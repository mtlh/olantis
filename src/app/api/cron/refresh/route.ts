import { timingSafeEqual } from "node:crypto";
import { fetchQuotes, fetchSectors, lookupQuote } from "@/lib/yahoo";
import { getDb } from "@/lib/db";
import { holdings, portfolios } from "@/lib/db/schema";
import { sql } from "drizzle-orm";
import {
  isCashSymbol,
  quoteKey,
  todayISODate,
  withDefaultFxRates,
  DEFAULT_FX_RATES,
} from "@/lib/format";
import { buildCronSnapshotRows, chunkCronSnapshotRows } from "@/lib/cron-snapshots";
import { getLatestFxRates, refreshFxRates } from "@/lib/fx";
import { pruneDemoSessions } from "@/lib/demo-cleanup";
import { backfillPending } from "@/lib/backfill";
import { withTelemetryFlush } from "@/lib/telemetry-route";
import { withSpan } from "@/lib/telemetry";
import { splitHoldingsForSectorLookup, UNCLASSIFIED_SECTOR } from "@/lib/sectors";

/** The daily refresh now also runs a bounded history-backfill sweep. */
export const maxDuration = 60;

// A daily 06:00 UTC run must pick up anything not yet refreshed that UTC day.
// An elapsed-seconds guard (23h, then 12h) skipped holdings seeded or edited
// late the previous day, leaving freshly refreshed prices frozen for almost
// two days. Same-day duplicate cron runs are still suppressed.
function refreshedOnUTCDay(ts: number, day: string): boolean {
  return new Date(ts * 1000).toISOString().slice(0, 10) === day;
}

type HoldingRow = typeof holdings.$inferSelect;

function isAuthed(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV === "development";
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function doRefresh(body: {
  symbols?: Array<{ symbol: string; exchange?: string }>;
  force?: boolean;
}) {
  const db = getDb();
  try {
    await withSpan(
      "cron.fx",
      { "olantis.provider": "frankfurter", "olantis.operation": "fx" },
      () => refreshFxRates(),
    );
  } catch {
    /* retain the most recent stored rates */
  }
  let fxRates = DEFAULT_FX_RATES;
  try {
    fxRates = withDefaultFxRates((await getLatestFxRates()).rates);
  } catch {}

  let symbols = body.symbols ?? [];
  // Every tenant is refreshed, demo sessions included. Leaving demo prices
  // frozen made the sidebar's "Tickers updated …" label drift for a day or
  // more. Demo tenants share a small symbol set, which the dedupe below
  // collapses into a handful of Yahoo calls, so the extra work is negligible.
  const [targetHoldings, allPortfolios] = await withSpan(
    "cron.load",
    { "olantis.operation": "load" },
    () => db.batch([db.select().from(holdings), db.select().from(portfolios)]),
  );
  const manualPortfolioIds = new Set(
    allPortfolios.filter((p) => p.type === "manual").map((p) => p.id),
  );
  const refreshableHoldings = targetHoldings.filter(
    (h) => !h.portfolioId || !manualPortfolioIds.has(h.portfolioId),
  );

  if (!symbols.length) {
    const map = new Map<string, { symbol: string; exchange?: string }>();
    for (const h of refreshableHoldings) {
      if (isCashSymbol(h.symbol)) continue;
      map.set(quoteKey(h.symbol, h.exchange), {
        symbol: h.symbol,
        exchange: h.exchange ?? undefined,
      });
    }
    symbols = [...map.values()];
  }

  if (symbols.length === 0) {
    let backfill: Awaited<ReturnType<typeof backfillPending>> | null = null;
    try {
      backfill = await withSpan("cron.backfill", { "olantis.operation": "backfill" }, () =>
        backfillPending({ limit: 5 }),
      );
    } catch {
      /* keep the refresh success response */
    }
    return {
      success: true,
      symbolsUpdated: 0,
      skipped: 0,
      failed: [],
      updatedAt: new Date().toISOString(),
      message: "No holdings",
      backfill,
    };
  }

  let quotes: Record<string, { price: number; currency: string } | undefined> = {};
  try {
    quotes = await withSpan(
      "cron.quotes",
      { "olantis.provider": "yahoo", "olantis.operation": "quotes" },
      () => fetchQuotes(symbols, { disambiguate: true }),
    );
  } catch {}

  const unixNow = Math.floor(Date.now() / 1000);
  const today = todayISODate();
  const applied = new Map<string, { price: number; currency: string }>();
  let updated = 0;
  let skipped = 0;
  const failed = symbols
    .filter((s) => !lookupQuote(quotes, s.symbol, s.exchange))
    .map((s) => s.symbol);

  const toUpdate: Array<{ id: string; price: number; currency: string; ts: number }> = [];
  for (const h of refreshableHoldings) {
    if (isCashSymbol(h.symbol)) {
      skipped++;
      continue;
    }
    const q = lookupQuote(quotes, h.symbol, h.exchange);
    if (!q) continue;
    if (!body.force && h.lastRefreshedAt && refreshedOnUTCDay(h.lastRefreshedAt, today)) {
      skipped++;
      continue;
    }
    toUpdate.push({ id: h.id, price: q.price, currency: q.currency, ts: unixNow });
    applied.set(h.id, { price: q.price, currency: q.currency });
    updated++;
  }

  const { staticUpdates, missing } = splitHoldingsForSectorLookup(refreshableHoldings);
  // Start the throttled Yahoo sector lookups before the price update and
  // snapshot write so their queue wait overlaps the big Neon upsert instead of
  // running after it. The sector DB write stays after the snapshot write so
  // the two UPDATE statements never contend on the same holdings rows.
  const sectorFetch: Promise<Record<string, string> | null> =
    missing.length > 0
      ? withSpan(
          "cron.sectors",
          { "olantis.provider": "yahoo", "olantis.operation": "sectors" },
          async () => {
            try {
              return await fetchSectors(missing);
            } catch {
              // A failed lookup must not be cached as "Unclassified".
              return null;
            }
          },
        )
      : Promise.resolve(null);

  if (toUpdate.length) {
    await db.execute(
      sql`UPDATE holdings SET current_price = v.price, currency = v.currency, last_refreshed_at = v.ts FROM (VALUES ${sql.join(
        toUpdate.map(
          (u) => sql`(${u.id}::text, ${u.price}::numeric, ${u.currency}::text, ${u.ts}::integer)`,
        ),
        sql`, `,
      )}) AS v(id, price, currency, ts) WHERE holdings.id = v.id`,
    );
  }

  const refreshedHoldings = targetHoldings.map((h) => {
    const a = applied.get(h.id);
    return a ? { ...h, currentPrice: a.price, currency: a.currency, lastRefreshedAt: unixNow } : h;
  });
  await withSpan("cron.snapshots", { "olantis.operation": "snapshots" }, () =>
    createSnapshots(refreshedHoldings, allPortfolios, fxRates),
  );

  // Positions still missing a sector get one here, so the allocation view can
  // group them without the user typing a value. Symbols with a static
  // classification are written straight away without a Yahoo call; the rest
  // are capped per run so a large tenant cannot fan out unbounded profile
  // requests. A successful lookup that returns no profile is stored as
  // "Unclassified" (a negative cache) so the same funds are not re-queried
  // every morning. The WHERE clause only fills blanks, so manual/demo sectors
  // are never rewritten.
  let sectorsFilled = 0;
  const sectorRows = new Map<string, string>();
  for (const update of staticUpdates) sectorRows.set(update.symbol.toUpperCase(), update.sector);
  if (missing.length) {
    const sectors = await sectorFetch;
    if (sectors) {
      for (const item of missing) {
        const symbol = item.symbol.toUpperCase();
        sectorRows.set(symbol, sectors[symbol] ?? UNCLASSIFIED_SECTOR);
      }
    }
  }
  if (sectorRows.size) {
    try {
      const rows = [...sectorRows.entries()];
      await db.execute(
        sql`UPDATE holdings SET sector = v.sector FROM (VALUES ${sql.join(
          rows.map(([symbol, sector]) => sql`(${symbol}::text, ${sector}::text)`),
          sql`, `,
        )}) AS v(symbol, sector) WHERE upper(holdings.symbol) = v.symbol AND (holdings.sector IS NULL OR btrim(holdings.sector) = '')`,
      );
      sectorsFilled = rows.length;
    } catch {
      /* sector enrichment must never fail the daily refresh */
    }
  }

  // Backstop for holdings the on-demand backfill never reached (imports made
  // while offline, interrupted runs). Deliberately small: the cron function has
  // a platform timeout and Yahoo calls are rate-limited.
  let backfill: Awaited<ReturnType<typeof backfillPending>> | null = null;
  try {
    backfill = await withSpan("cron.backfill", { "olantis.operation": "backfill" }, () =>
      backfillPending({ limit: 5 }),
    );
  } catch {
    /* history backfill must never fail the daily refresh */
  }

  return {
    success: true,
    symbolsUpdated: updated,
    skipped,
    sectorsFilled,
    failed: [...new Set(failed)],
    updatedAt: new Date().toISOString(),
    backfill,
  };
}

async function createSnapshots(
  allHoldings: HoldingRow[],
  allPortfolios: Array<typeof portfolios.$inferSelect>,
  fxRates: Record<string, number>,
) {
  const db = getDb();
  const today = todayISODate();
  const { snapshotRows, portfolioSnapshotRows, holdingSnapshotRows } = buildCronSnapshotRows(
    allHoldings,
    allPortfolios,
    fxRates,
    today,
  );
  if (!snapshotRows.length && !portfolioSnapshotRows.length && !holdingSnapshotRows.length) return;

  // Independent, idempotent upserts. Splitting the three tables and chunking
  // the large holding/portfolio payloads lets Neon run bounded statements over
  // parallel HTTP requests instead of one multi-second statement; the ON
  // CONFLICT WHERE guard skips rewriting same-day rows whose value and origin
  // are already correct. A failed chunk is healed by the next refresh's upsert.
  const writes: Array<Promise<unknown>> = [];
  for (const chunk of chunkCronSnapshotRows(snapshotRows)) {
    writes.push(
      db.execute(sql`
        INSERT INTO snapshots (user_id, date, value, origin)
        SELECT v."userId", v."date", v."value", 'recorded'
        FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS v("userId" text, "date" text, "value" numeric)
        ON CONFLICT (user_id, date) DO UPDATE SET value = EXCLUDED.value, origin = EXCLUDED.origin
        WHERE (snapshots.value, snapshots.origin) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.origin)
      `),
    );
  }
  for (const chunk of chunkCronSnapshotRows(portfolioSnapshotRows)) {
    writes.push(
      db.execute(sql`
        INSERT INTO portfolio_snapshots (user_id, portfolio_id, date, value, origin)
        SELECT v."userId", v."portfolioId", v."date", v."value", 'recorded'
        FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS v("userId" text, "portfolioId" text, "date" text, "value" numeric)
        ON CONFLICT (user_id, portfolio_id, date) DO UPDATE SET value = EXCLUDED.value, origin = EXCLUDED.origin
        WHERE (portfolio_snapshots.value, portfolio_snapshots.origin) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.origin)
      `),
    );
  }
  for (const chunk of chunkCronSnapshotRows(holdingSnapshotRows)) {
    writes.push(
      db.execute(sql`
        INSERT INTO holding_snapshots (user_id, holding_id, date, value, origin)
        SELECT v."userId", v."holdingId", v."date", v."value", 'recorded'
        FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS v("userId" text, "holdingId" text, "date" text, "value" numeric)
        ON CONFLICT (user_id, holding_id, date) DO UPDATE SET value = EXCLUDED.value, origin = EXCLUDED.origin
        WHERE (holding_snapshots.value, holding_snapshots.origin) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.origin)
      `),
    );
  }
  if (writes.length) await Promise.all(writes);
}

async function POST_unwrapped(req: Request) {
  if (!isAuthed(req))
    return Response.json({ success: false, error: "unauthorized" }, { status: 401 });
  let body: { symbols?: Array<{ symbol: string; exchange?: string }>; force?: boolean } = {};
  try {
    body = await req.json();
  } catch {}
  return Response.json(await doRefresh(body));
}

async function GET_unwrapped(req: Request) {
  if (!isAuthed(req))
    return Response.json({ success: false, error: "unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const s = searchParams.get("symbol");
  if (s) {
    const quotes = await fetchQuotes([{ symbol: s }], { disambiguate: true });
    return Response.json({ success: true, quotes });
  }
  // Reclaim expired demo tenants before the refresh reads holdings, so a
  // tenant about to be deleted is not quoted and snapshotted first.
  await withSpan("cron.prune", { "olantis.operation": "prune" }, () => pruneDemoSessions());
  const result = await doRefresh({});
  return Response.json(result);
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
