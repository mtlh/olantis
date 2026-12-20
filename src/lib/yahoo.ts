import YahooFinance from "yahoo-finance2";
import { unstable_cache } from "next/cache";
import { after } from "next/server";
import { isoDateOf, lookupQuote, quoteKey, todayISODate, type QuoteMap } from "@/lib/format";
import { cached, withRetry, getCachedEntry, setCachedEntry, isFresh } from "@/lib/http-cache";
import { readQuoteDailyBatch, writeQuoteDailyBatch } from "@/lib/quote-cache";
import { DAILY_HISTORY_DAYS } from "@/lib/backfill-series";
import { windowSeries } from "@/lib/snapshot-window";
import { withSpan } from "@/lib/telemetry";
import { sectorForSymbol } from "@/lib/sectors";

// lookupQuote/QuoteMap live in the pure format module so client components can
// share them; re-exported here for the existing server-side importers.
export { lookupQuote, type QuoteMap };

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

interface YahooQuoteResult {
  regularMarketPrice?: number | null;
  regularMarketPreviousClose?: number | null;
  regularMarketTime?: Date | number | string | null;
  currency?: string | null;
}

interface YahooSearchQuote {
  symbol?: string;
  longname?: string;
  shortname?: string;
  longName?: string;
  shortName?: string;
  exchange?: string;
  exchDisp?: string;
  quoteType?: string;
  quotedType?: string;
}

function toYahooSymbol(symbol: string, exchange?: string) {
  if (symbol.includes(".")) {
    const p = symbol.split(".");
    if (p[p.length - 1].toUpperCase() === "LON") return `${p.slice(0, -1).join(".")}.L`;
    return symbol;
  }
  const ex = exchange?.toUpperCase();
  if (ex === "LSE" || ex === "LON") return `${symbol}.L`;
  if (ex === "XETRA" || ex === "GER") return `${symbol}.DE`;
  return symbol;
}

export async function fetchQuotes(
  symbols: Array<{ symbol: string; exchange?: string }>,
  opts?: { disambiguate?: boolean; requirePreviousClose?: boolean },
): Promise<QuoteMap> {
  const out: QuoteMap = {};
  const key = (symbol: string, exchange?: string) =>
    opts?.disambiguate ? quoteKey(symbol, exchange) : symbol.toUpperCase();

  const applyEntry = (symbol: string, exchange: string | undefined, entry: QuoteEntry) => {
    const up = symbol.toUpperCase();
    out[up] = entry;
    if (symbol !== up) out[symbol] = entry;
    out[key(symbol, exchange)] = entry;
    if (opts?.disambiguate) out[quoteKey(up, exchange)] = entry;
  };

  // Duplicate (symbol, exchange) pairs in one refresh would otherwise occupy
  // extra batch slots and repeat Yahoo work; the response keys already collapse
  // them, so resolve each pair once.
  const seen = new Set<string>();
  const uniqueSymbols = symbols.filter(({ symbol, exchange }) => {
    const id = `${symbol.toUpperCase()}|${exchange?.toUpperCase() ?? ""}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  // First pass: resolve symbols already covered by a fresh in-memory entry, so
  // they never trigger an upstream call. Symbols needing an L2 check are
  // collected and resolved with a SINGLE batched query below.
  const toFetch: Array<{ symbol: string; exchange?: string }> = [];
  const l2Candidates: Array<{ symbol: string; exchange?: string }> = [];
  for (const { symbol, exchange } of uniqueSymbols) {
    const ys = toYahooSymbol(symbol, exchange);
    if (isFresh("quote", ys)) {
      const mem = getCachedEntry<CachedQuote>("quote", ys);
      const entry = mem ? cacheQuote(mem.value) : null;
      if (entry && (!opts?.requirePreviousClose || entry.previousClose != null)) {
        applyEntry(symbol, exchange, entry);
        continue;
      }
    }
    l2Candidates.push({ symbol, exchange });
  }

  if (l2Candidates.length) {
    if (opts?.requirePreviousClose) {
      // The L2 cache stores only price/currency; skip its query and fetch
      // upstream so the caller gets the previous close and quote timestamp.
      toFetch.push(...l2Candidates);
    } else {
      const l2Map = await readQuoteDailyBatch(
        l2Candidates.map(({ symbol, exchange }) => toYahooSymbol(symbol, exchange)),
      );
      for (const { symbol, exchange } of l2Candidates) {
        const ys = toYahooSymbol(symbol, exchange);
        const l2 = l2Map.get(ys.toUpperCase());
        if (l2) {
          const entry: QuoteEntry = { price: l2.price, currency: l2.currency };
          setCachedEntry("quote", ys, entry);
          applyEntry(symbol, exchange, entry);
        } else {
          toFetch.push({ symbol, exchange });
        }
      }
    }
  }

  // Second pass: batch upstream calls, 40 symbols per request. The batches run
  // together so the shared limiter (MAX_CONCURRENT / MIN_GAP_MS) can overlap
  // them; awaiting each in sequence left the concurrency budget unused and
  // multiplied the latency of large quote refreshes by the batch count.
  const BATCH_SIZE = 40;
  const batches: Array<typeof toFetch> = [];
  for (let offset = 0; offset < toFetch.length; offset += BATCH_SIZE) {
    batches.push(toFetch.slice(offset, offset + BATCH_SIZE));
  }
  await Promise.all(
    batches.map(async (batch) => {
      const ysList = batch.map(({ symbol, exchange }) => toYahooSymbol(symbol, exchange));
      const writes: Array<{ symbol: string; price: number; currency: string }> = [];
      let rawBySymbol: Partial<Record<string, YahooQuoteResult>> = {};
      try {
        const res = await withRetry(() =>
          withSpan(
            "yahoo.quote",
            { "olantis.provider": "yahoo", "olantis.operation": "quote" },
            () => yf.quote(ysList),
          ),
        );
        const arr = Array.isArray(res) ? res : Object.values(res);
        for (const r of arr as unknown as YahooQuoteResult[]) {
          const s = (r as unknown as { symbol?: string }).symbol;
          if (s) rawBySymbol[String(s).toUpperCase()] = r;
        }
      } catch {
        rawBySymbol = {};
      }

      batch.forEach(({ symbol, exchange }) => {
        const ys = toYahooSymbol(symbol, exchange);
        const raw = rawBySymbol[ys.toUpperCase()];
        try {
          let entry: QuoteEntry | null = null;
          if (raw) {
            const price = raw.regularMarketPrice ?? null;
            if (price) {
              const currency = raw.currency?.trim() ? raw.currency : "USD";
              entry = { price, currency };
              const previousClose = raw.regularMarketPreviousClose;
              if (
                typeof previousClose === "number" &&
                Number.isFinite(previousClose) &&
                previousClose > 0
              ) {
                entry.previousClose = previousClose;
              }
              const marketTime = epochSeconds(raw.regularMarketTime);
              if (marketTime != null) entry.marketTime = marketTime;
            }
          } else {
            // Fallback: try a single cached/L2 value already present.
            const mem = getCachedEntry<CachedQuote>("quote", ys);
            entry = mem ? cacheQuote(mem.value) : null;
          }
          if (!entry) return;
          setCachedEntry("quote", ys, entry);
          applyEntry(symbol, exchange, entry);
          writes.push({ symbol: ys, price: entry.price, currency: entry.currency });
        } catch {
          /* symbol not found */
        }
      });
      if (writes.length) scheduleQuoteWrite(writes);
    }),
  );
  return out;
}

type QuoteEntry = { price: number; currency: string; previousClose?: number; marketTime?: number };
type CachedQuote = {
  price: number | null;
  currency: string;
  previousClose?: number;
  marketTime?: number;
};

function cacheQuote(value: CachedQuote): QuoteEntry | null {
  if (!value.price) return null;
  const entry: QuoteEntry = { price: value.price, currency: value.currency };
  if (
    typeof value.previousClose === "number" &&
    Number.isFinite(value.previousClose) &&
    value.previousClose > 0
  ) {
    entry.previousClose = value.previousClose;
  }
  if (
    typeof value.marketTime === "number" &&
    Number.isFinite(value.marketTime) &&
    value.marketTime > 0
  ) {
    entry.marketTime = value.marketTime;
  }
  return entry;
}

function epochSeconds(value: number | string | Date | null | undefined): number | undefined {
  if (value == null) return undefined;
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === "number"
        ? value > 1e12
          ? value
          : value * 1000
        : Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}

/**
 * Persist fetched quotes for the cross-instance L2 cache after the response has
 * gone out. The row is only a cache; losing a write on an evicted lambda costs
 * one upstream call later, while awaiting it put a Neon round trip on every
 * cold `/api/quote` and `/api/search` response.
 */
function scheduleQuoteWrite(entries: Array<{ symbol: string; price: number; currency: string }>) {
  const write = () => writeQuoteDailyBatch(entries).catch(() => {});
  try {
    after(write);
  } catch {
    // Outside a request context (scripts/tests): still write, just unawaited.
    void write();
  }
}

export type SectorMap = Record<string, string>;

interface YahooProfileResult {
  assetProfile?: { sector?: string | null } | null;
  fundProfile?: { categoryName?: string | null } | null;
}

/**
 * Sector/asset class for symbols, keyed by uppercase ticker. Uses Yahoo's
 * `quoteSummary` profile modules — one throttled, cached call per symbol. Funds
 * get their category name when Yahoo exposes one; broad trackers often return
 * none, which is where the static map in `lib/sectors.ts` picks up.
 */
export async function fetchSectors(
  symbols: Array<{ symbol: string; exchange?: string }>,
): Promise<SectorMap> {
  const out: SectorMap = {};
  const unique = new Map<string, { symbol: string; exchange?: string }>();
  for (const item of symbols) {
    if (!item.symbol.trim()) continue;
    const key = toYahooSymbol(item.symbol, item.exchange).toUpperCase();
    if (!unique.has(key)) unique.set(key, item);
  }

  await Promise.allSettled(
    [...unique.values()].map(async ({ symbol, exchange }) => {
      const staticSector = sectorForSymbol(symbol);
      if (staticSector) {
        out[symbol.toUpperCase()] = staticSector;
        return;
      }
      const ys = toYahooSymbol(symbol, exchange);
      const sector = await cached("sector", ys.toUpperCase(), async () => {
        return withSpan(
          "yahoo.quoteSummary",
          { "olantis.provider": "yahoo", "olantis.operation": "quoteSummary" },
          async () => {
            try {
              const res = (await yf.quoteSummary(ys, {
                modules: ["assetProfile", "fundProfile"],
              })) as unknown as YahooProfileResult;
              const assetSector = res.assetProfile?.sector?.trim() ?? "";
              const fundCategory = res.fundProfile?.categoryName?.trim() ?? "";
              return assetSector || fundCategory || null;
            } catch {
              // A missing profile is a normal miss for funds/indices; keep the
              // span OK so the daily sector-enrichment pass does not look failed.
              return null;
            }
          },
        );
      });
      if (!sector) return;
      out[symbol.toUpperCase()] = sector;
    }),
  );

  return out;
}

export type ChartPoint = { date: string; price: number };

/** Yahoo returns `Date` objects, epoch seconds or ISO strings depending on version. */
function chartPointDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : isoDateOf(value);
  }
  if (typeof value === "number") {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : isoDateOf(d);
  }
  if (typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : isoDateOf(d);
}

type ChartWindow = { days: number; interval: "1d" | "1wk" };

// Every range mirrors the portfolio charts: daily closes for the recent
// window, with history older than the ~3-year daily window thinned to weekly
// points so MAX stays one shared policy (see `windowSeries`).
const CHART_RANGES: Record<string, ChartWindow[]> = {
  "1M": [{ days: 31, interval: "1d" }],
  "3M": [{ days: 92, interval: "1d" }],
  "1Y": [{ days: 365, interval: "1d" }],
  MAX: [
    { days: DAILY_HISTORY_DAYS + 7, interval: "1d" },
    { days: 365 * 40, interval: "1wk" },
  ],
};

async function fetchChartWindow(
  ys: string,
  period2: string,
  window: ChartWindow,
): Promise<ChartPoint[]> {
  const period1 = isoDateOf(new Date(Date.now() - window.days * 86400000));
  try {
    const res = await withSpan(
      "yahoo.chart",
      { "olantis.provider": "yahoo", "olantis.operation": "chart" },
      () => yf.chart(ys, { period1, period2, interval: window.interval, return: "array" }),
    );
    type RawChart = { quotes?: Array<{ date?: string | number; close?: number | null }> };
    const quotes = (res as unknown as RawChart).quotes ?? [];
    const out: ChartPoint[] = [];
    for (const q of quotes) {
      if (q.close == null || q.date == null) continue;
      const d = typeof q.date === "number" ? new Date(q.date * 1000) : new Date(q.date);
      out.push({ date: isoDateOf(d), price: q.close });
    }
    return out;
  } catch {
    return [];
  }
}

const getCachedChart = unstable_cache(
  async (ys: string, range: string, period2: string): Promise<ChartPoint[]> => {
    const windows = CHART_RANGES[range] ?? CHART_RANGES["1Y"];
    const parts = await Promise.all(windows.map((window) => fetchChartWindow(ys, period2, window)));
    if (windows.length === 1) return parts[0] ?? [];
    // Daily windows lead so the date dedupe inside `windowSeries` prefers the
    // daily close over an overlapping weekly point.
    const merged = parts.flat().map((point) => ({ date: point.date, value: point.price }));
    return windowSeries(merged).map((point) => ({ date: point.date, price: point.value }));
  },
  ["yahoo-chart"],
  { revalidate: 10 * 60 },
);

export async function fetchChart(
  symbol: string,
  exchange?: string,
  range = "1Y",
): Promise<ChartPoint[]> {
  const ys = toYahooSymbol(symbol, exchange);
  const period2 = todayISODate();
  // Bucket the memory cache key by day so intraday refreshes within a day
  // share the result, while the Next data cache keeps symbols warm across
  // serverless instances/deployments too (cold lambdas were re-fetching the
  // same watched symbols on every navigation).
  const cacheKey = `${ys}|${range}|${period2}`;
  return cached("chart", cacheKey, () => getCachedChart(ys, range, period2));
}

/**
 * Arbitrary-window history, used by the demo seed and the history backfill.
 * Shares the same cache/limiter as the rest of the Yahoo access so a backfill
 * burst cannot starve real quote traffic or trip 429s.
 */
const getCachedHistory = unstable_cache(
  async (
    ys: string,
    period1: string,
    period2: string,
    interval: "1d" | "1wk" | "1mo",
  ): Promise<Array<{ date: string; close: number }>> => {
    try {
      const res = await withSpan(
        "yahoo.chart",
        { "olantis.provider": "yahoo", "olantis.operation": "chart" },
        () => yf.chart(ys, { period1, period2, interval, return: "array" }),
      );
      type RawChart = { quotes?: Array<{ date?: string | number | Date; close?: number | null }> };
      const quotes = (res as unknown as RawChart).quotes ?? [];
      const out: Array<{ date: string; close: number }> = [];
      for (const q of quotes) {
        if (q.close == null) continue;
        const date = chartPointDate(q.date);
        if (!date || !Number.isFinite(q.close) || q.close <= 0) continue;
        out.push({ date, close: q.close });
      }
      return out;
    } catch {
      return [];
    }
  },
  ["yahoo-history"],
  { revalidate: 10 * 60 },
);

export async function fetchHistory(
  symbol: string,
  period1: string,
  period2: string,
  interval: "1d" | "1wk" | "1mo" = "1wk",
  exchange?: string,
): Promise<Array<{ date: string; close: number }>> {
  const ys = toYahooSymbol(symbol, exchange);
  return cached("chart", `${ys}|${interval}|${period1}|${period2}`, () =>
    getCachedHistory(ys, period1, period2, interval),
  );
}

/**
 * Daily closes for a symbol over an explicit window, exchange-aware (`LSE`
 * resolves to `.L`). Used by the portfolio history backfill.
 */
export async function fetchDailyHistory(
  symbol: string,
  exchange: string | null | undefined,
  period1: string,
  period2: string,
): Promise<ChartPoint[]> {
  // Same fetch and cache key as fetchHistory; only the field name differs.
  const history = await fetchHistory(symbol, period1, period2, "1d", exchange ?? undefined);
  return history.map((p) => ({ date: p.date, price: p.close }));
}

const EXCHANGE_MAP: Record<string, string> = {
  NMS: "NASDAQ",
  NGM: "NASDAQ",
  NCM: "NASDAQ",
  NYQ: "NYSE",
  NYS: "NYSE",
  ASE: "AMEX",
  AMX: "AMEX",
  LSE: "LSE",
  LON: "LSE",
  PNK: "OTC",
  OTC: "OTC",
};

export async function searchSymbols(query: string) {
  const q = query.trim();
  if (!q) return [];
  return cached("search", q.toLowerCase(), async () => {
    try {
      const res = (await withSpan(
        "yahoo.search",
        { "olantis.provider": "yahoo", "olantis.operation": "search" },
        () => yf.search(q),
      )) as unknown as { quotes?: YahooSearchQuote[] };
      const quotes = res.quotes ?? [];
      const arr = Array.isArray(quotes) ? quotes : [];
      return arr
        .slice(0, 8)
        .map((item: YahooSearchQuote) => {
          const symbol = item.symbol ?? "";
          const name = item.longname ?? item.shortname ?? item.longName ?? item.shortName ?? symbol;
          const rawExchange = item.exchange ?? item.exchDisp ?? "";
          const exchDisp = item.exchDisp ?? item.exchange ?? "";
          const type = item.quoteType ?? item.quotedType ?? "";
          const normExchange = EXCHANGE_MAP[String(rawExchange).toUpperCase()] ?? rawExchange;
          return {
            symbol,
            name,
            exchange: normExchange,
            rawExchange,
            exchDisp,
            type,
            longname: name,
          };
        })
        .filter((r) => r.symbol);
    } catch {
      return [];
    }
  });
}
