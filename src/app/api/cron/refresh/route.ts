import { timingSafeEqual } from "node:crypto";
import { fetchQuotes, fetchSectors, lookupQuote } from "@/lib/yahoo";
import { getDb } from "@/lib/db";
import { holdings, snapshots, portfolioSnapshots, holdingSnapshots, portfolios } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { holdingValueGBP, holdingsValueGBP, isCashSymbol, quoteKey, todayISODate, withDefaultFxRates, DEFAULT_FX_RATES } from "@/lib/format";
import { getLatestFxRates, refreshFxRates } from "@/lib/fx";
import { pruneDemoSessions } from "@/lib/demo-cleanup";
import { backfillPending } from "@/lib/backfill";
import { withTelemetryFlush } from "@/lib/telemetry-route";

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

async function doRefresh(body: { symbols?: Array<{ symbol: string; exchange?: string }>; force?: boolean }) {
  const db = getDb();
  try { await refreshFxRates(); } catch { /* retain the most recent stored rates */ }
  let fxRates = DEFAULT_FX_RATES;
  try { fxRates = withDefaultFxRates((await getLatestFxRates()).rates); } catch {}

  let symbols = body.symbols ?? [];
  // Every tenant is refreshed, demo sessions included. Leaving demo prices
  // frozen made the sidebar's "Tickers updated …" label drift for a day or
  // more. Demo tenants share a small symbol set, which the dedupe below
  // collapses into a handful of Yahoo calls, so the extra work is negligible.
  const [targetHoldings, manualRows] = await db.batch([
    db.select().from(holdings),
    db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.type, "manual")),
  ]);
  const manualPortfolioIds = new Set(manualRows.map((p) => p.id));
  const refreshableHoldings = targetHoldings.filter((h) => !h.portfolioId || !manualPortfolioIds.has(h.portfolioId));

  if (!symbols.length) {
    const map = new Map<string, { symbol: string; exchange?: string }>();
    for (const h of refreshableHoldings) {
      if (isCashSymbol(h.symbol)) continue;
      map.set(quoteKey(h.symbol, h.exchange), { symbol: h.symbol, exchange: h.exchange ?? undefined });
    }
    symbols = [...map.values()];
  }

  if (symbols.length === 0) {
    let backfill: Awaited<ReturnType<typeof backfillPending>> | null = null;
    try {
      backfill = await backfillPending({ limit: 5 });
    } catch {
      /* keep the refresh success response */
    }
    return { success: true, symbolsUpdated: 0, skipped: 0, failed: [], updatedAt: new Date().toISOString(), message: "No holdings", backfill };
  }

  let quotes: Record<string, { price: number; currency: string } | undefined> = {};
  try {
    quotes = await fetchQuotes(symbols, { disambiguate: true });
  } catch {}

  const unixNow = Math.floor(Date.now() / 1000);
  const today = todayISODate();
  const applied = new Map<string, { price: number; currency: string }>();
  let updated = 0;
  let skipped = 0;
  const failed = symbols.filter((s) => !lookupQuote(quotes, s.symbol, s.exchange)).map((s) => s.symbol);

  const toUpdate: Array<{ id: string; price: number; currency: string; ts: number }> = [];
  for (const h of refreshableHoldings) {
    if (isCashSymbol(h.symbol)) { skipped++; continue; }
    const q = lookupQuote(quotes, h.symbol, h.exchange);
    if (!q) continue;
    if (!body.force && h.lastRefreshedAt && refreshedOnUTCDay(h.lastRefreshedAt, today)) { skipped++; continue; }
    toUpdate.push({ id: h.id, price: q.price, currency: q.currency, ts: unixNow });
    applied.set(h.id, { price: q.price, currency: q.currency });
    updated++;
  }
  if (toUpdate.length) {
    await db.execute(sql`UPDATE holdings SET current_price = v.price, currency = v.currency, last_refreshed_at = v.ts FROM (VALUES ${sql.join(toUpdate.map((u) => sql`(${u.id}::text, ${u.price}::numeric, ${u.currency}::text, ${u.ts}::integer)`), sql`, `)}) AS v(id, price, currency, ts) WHERE holdings.id = v.id`);
  }

  const refreshedHoldings = targetHoldings.map((h) => {
    const a = applied.get(h.id);
    return a ? { ...h, currentPrice: a.price, currency: a.currency, lastRefreshedAt: unixNow } : h;
  });
  await createSnapshots(refreshedHoldings, fxRates);

  // Positions still missing a sector get one here, so the allocation view can
  // group them without the user typing a value. Each lookup is a separate
  // (cached) Yahoo profile request, so cap the work per run — leftovers are
  // picked up by the next refresh. The WHERE clause only fills blanks, so the
  // sectors seeded for a demo tenant are never rewritten.
  let sectorsFilled = 0;
  const missingSector = new Map<string, { symbol: string; exchange?: string }>();
  for (const h of refreshableHoldings) {
    if (h.sector?.trim()) continue;
    if (isCashSymbol(h.symbol)) continue;
    const key = quoteKey(h.symbol, h.exchange);
    if (!missingSector.has(key) && missingSector.size >= 20) continue;
    missingSector.set(key, { symbol: h.symbol, exchange: h.exchange ?? undefined });
  }
  if (missingSector.size) {
    try {
      const sectors = await fetchSectors([...missingSector.values()]);
      const rows = Object.entries(sectors).filter(([, sector]) => Boolean(sector));
      if (rows.length) {
        await db.execute(sql`UPDATE holdings SET sector = v.sector FROM (VALUES ${sql.join(rows.map(([symbol, sector]) => sql`(${symbol}::text, ${sector}::text)`), sql`, `)}) AS v(symbol, sector) WHERE upper(holdings.symbol) = v.symbol AND (holdings.sector IS NULL OR btrim(holdings.sector) = '')`);
        sectorsFilled = rows.length;
      }
    } catch {
      /* sector enrichment must never fail the daily refresh */
    }
  }

  // Backstop for holdings the on-demand backfill never reached (imports made
  // while offline, interrupted runs). Deliberately small: the cron function has
  // a platform timeout and Yahoo calls are rate-limited.
  let backfill: Awaited<ReturnType<typeof backfillPending>> | null = null;
  try {
    backfill = await backfillPending({ limit: 5 });
  } catch {
    /* history backfill must never fail the daily refresh */
  }

  return { success: true, symbolsUpdated: updated, skipped, sectorsFilled, failed: [...new Set(failed)], updatedAt: new Date().toISOString(), backfill };
}

async function createSnapshots(allHoldings: HoldingRow[], fxRates: Record<string, number>) {
  const db = getDb();
  const today = todayISODate();
  const userHoldings = new Map<string, HoldingRow[]>();
  for (const h of allHoldings) {
    if (!h.userId) continue;
    const arr = userHoldings.get(h.userId) ?? [];
    arr.push(h);
    userHoldings.set(h.userId, arr);
  }

  const valGBP = (h: HoldingRow) => holdingValueGBP(h, fxRates);

  // Hoist a single portfolios query for all users instead of one per user.
  const allPortfolios = await db.select().from(portfolios);
  const portfoliosByUser = new Map<string, Array<typeof portfolios.$inferSelect>>();
  for (const p of allPortfolios) {
    const arr = portfoliosByUser.get(p.userId) ?? [];
    arr.push(p);
    portfoliosByUser.set(p.userId, arr);
  }

  const snapshotRows: Array<{ userId: string; date: string; value: number }> = [];
  const portfolioSnapshotRows: Array<{ userId: string; portfolioId: string; date: string; value: number }> = [];
  const holdingSnapshotRows: Array<{ userId: string; holdingId: string; date: string; value: number }> = [];

  for (const [userId, hs] of userHoldings) {
    const totalValue = holdingsValueGBP(hs, fxRates);
    snapshotRows.push({ userId, date: today, value: totalValue });

    const userPortfolios = portfoliosByUser.get(userId) ?? [];
    const pidToHoldings = new Map<string, HoldingRow[]>();
    for (const h of hs) {
      if (!h.portfolioId) continue;
      const arr = pidToHoldings.get(h.portfolioId) ?? [];
      arr.push(h);
      pidToHoldings.set(h.portfolioId, arr);
    }
    for (const p of userPortfolios) {
      const phs = pidToHoldings.get(p.id) ?? [];
      portfolioSnapshotRows.push({ userId, portfolioId: p.id, date: today, value: holdingsValueGBP(phs, fxRates) });
    }

    for (const h of hs) {
      holdingSnapshotRows.push({ userId, holdingId: h.id, date: today, value: valGBP(h) });
    }
  }

  // Independent tables: send the three upserts together instead of paying a
  // round trip for each empty/non-empty step in sequence.
  const writes: Array<Promise<unknown>> = [];
  if (snapshotRows.length) {
    writes.push(db.insert(snapshots).values(snapshotRows).onConflictDoUpdate({ target: [snapshots.userId, snapshots.date], set: { value: sql`excluded.value`, origin: "recorded" } }));
  }
  if (portfolioSnapshotRows.length) {
    writes.push(db.insert(portfolioSnapshots).values(portfolioSnapshotRows).onConflictDoUpdate({ target: [portfolioSnapshots.userId, portfolioSnapshots.portfolioId, portfolioSnapshots.date], set: { value: sql`excluded.value`, origin: "recorded" } }));
  }
  if (holdingSnapshotRows.length) {
    writes.push(db.insert(holdingSnapshots).values(holdingSnapshotRows).onConflictDoUpdate({ target: [holdingSnapshots.userId, holdingSnapshots.holdingId, holdingSnapshots.date], set: { value: sql`excluded.value`, origin: "recorded" } }));
  }
  if (writes.length) await Promise.all(writes);
}

async function POST_unwrapped(req: Request) {
  if (!isAuthed(req)) return Response.json({ success: false, error: "unauthorized" }, { status: 401 });
  let body: { symbols?: Array<{ symbol: string; exchange?: string }>; force?: boolean } = {};
  try { body = await req.json(); } catch {}
  return Response.json(await doRefresh(body));
}

async function GET_unwrapped(req: Request) {
  if (!isAuthed(req)) return Response.json({ success: false, error: "unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const s = searchParams.get("symbol");
  if (s) {
    const quotes = await fetchQuotes([{ symbol: s }], { disambiguate: true });
    return Response.json({ success: true, quotes });
  }
  const result = await doRefresh({});
  // Demo housekeeping rides along with the scheduled refresh instead of running
  // on every "Try demo" click.
  await pruneDemoSessions();
  return Response.json(result);
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
