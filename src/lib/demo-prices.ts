import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { holdings } from "@/lib/db/schema";
import { getLatestFxRates } from "@/lib/fx";
import { lookupQuote, quoteKey, withDefaultFxRates, type QuoteMap } from "@/lib/format";
import { fetchQuotes } from "@/lib/yahoo";
import { replaceDemoHistory } from "@/lib/demo-history-store";
import { demoSeedPlaceholderFor } from "@/lib/demo-seed";

export type DemoPriceHolding = {
  id: string;
  symbol: string;
  shares: number;
  currentPrice: number;
  currency?: string | null;
  portfolioId?: string | null;
};

export type DemoPricePatch = {
  currentPrice: number;
  currency: string;
  exchange: string;
  lastRefreshedAt: number;
};

/** Bound how long a demo seed waits on Yahoo before falling back to seed values. */
const DEMO_QUOTE_TIMEOUT_MS = 3_500;

export async function fetchDemoQuotes(
  requests: ReadonlyArray<{ symbol: string; exchange?: string }>,
): Promise<QuoteMap> {
  if (!requests.length) return {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<QuoteMap>((resolve) => {
    timer = setTimeout(() => resolve({}), DEMO_QUOTE_TIMEOUT_MS);
  });
  try {
    const fetch = fetchQuotes([...requests], { disambiguate: true }).catch((): QuoteMap => ({}));
    return await Promise.race([fetch, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True when any row still carries a hardcoded seed price from an older build. */
export function hasDemoSeedPlaceholders(rows: ReadonlyArray<Pick<DemoPriceHolding, "symbol" | "currentPrice">>): boolean {
  return rows.some((row) => demoSeedPlaceholderFor(row) != null);
}

/**
 * Replace demo placeholder prices with live quotes and rebuild the synthetic
 * history around them. Returns the row patches to merge into the caller's
 * already-loaded rows (one-time repair for tenants seeded by older builds).
 */
export async function refreshDemoSeedPrices(
  userId: string,
  rows: readonly DemoPriceHolding[],
  rates?: Record<string, number>,
): Promise<{ patches: Map<string, DemoPricePatch>; historyReplaced: boolean }> {
  const candidates = rows.flatMap((row) => {
    const seed = demoSeedPlaceholderFor(row);
    return seed ? [{ row, seed }] : [];
  });
  if (!candidates.length) return { patches: new Map(), historyReplaced: false };

  const seen = new Set<string>();
  const requests: Array<{ symbol: string; exchange: string }> = [];
  for (const { seed } of candidates) {
    const key = quoteKey(seed.symbol, seed.exchange);
    if (seen.has(key)) continue;
    seen.add(key);
    requests.push({ symbol: seed.symbol, exchange: seed.exchange });
  }

  const quotes = await fetchDemoQuotes(requests);
  const now = Math.floor(Date.now() / 1000);
  const patches = new Map<string, DemoPricePatch>();
  for (const { row, seed } of candidates) {
    const quote = lookupQuote(quotes, seed.symbol, seed.exchange);
    if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) continue;
    const quoteCurrency = quote.currency.trim();
    const rowCurrency = (row.currency ?? "").trim();
    patches.set(row.id, {
      currentPrice: quote.price,
      currency: quoteCurrency.length > 0 ? quoteCurrency : rowCurrency.length > 0 ? rowCurrency : seed.currency,
      exchange: seed.exchange,
      lastRefreshedAt: now,
    });
  }
  if (!patches.size) return { patches, historyReplaced: false };

  const db = getDb();
  await Promise.all(
    [...patches.entries()].map(([id, patch]) =>
      db
        .update(holdings)
        .set({
          currentPrice: patch.currentPrice,
          currency: patch.currency,
          exchange: patch.exchange,
          lastRefreshedAt: patch.lastRefreshedAt,
        })
        .where(eq(holdings.id, id)),
    ),
  );

  const repairedRows = rows.map((row) => {
    const patch = patches.get(row.id);
    return patch ? { ...row, ...patch } : row;
  });
  const historyRows = repairedRows.map((row) => ({
    id: row.id,
    symbol: row.symbol,
    shares: row.shares,
    currentPrice: row.currentPrice,
    portfolioId: row.portfolioId ?? null,
    currency: row.currency,
  }));
  let fxRates = rates;
  if (!fxRates) {
    const fx = await getLatestFxRates().catch(() => ({ date: null, rates: {} }));
    fxRates = withDefaultFxRates(fx.rates);
  }
  const historyReplaced = await replaceDemoHistory(userId, historyRows, fxRates).catch(() => false);
  return { patches, historyReplaced };
}
