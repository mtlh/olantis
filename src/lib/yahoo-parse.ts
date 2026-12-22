/**
 * Runtime parsers for Yahoo Finance responses. Shared by `yahoo.ts` and covered
 * directly by the Node test runner, so this module stays free of `@/` imports.
 */

export type YahooQuoteResult = {
  regularMarketPrice?: number | null;
  regularMarketPreviousClose?: number | null;
  regularMarketTime?: Date | number | string | null;
  currency?: string | null;
};

export type YahooChartQuote = {
  date: string | number | Date;
  close: number;
};

export type YahooSearchResultItem = {
  symbol: string;
  name: string;
  exchange: string;
  rawExchange: string;
  exchDisp: string;
  type: string;
  longname: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Accepts the array or object response shapes Yahoo's quote endpoint can return. */
export function parseYahooQuoteResults(value: unknown): Array<{
  symbol: string;
  quote: YahooQuoteResult;
}> {
  const entries: unknown[] = Array.isArray(value)
    ? value
    : isRecord(value)
      ? Object.values(value)
      : [];
  const out: Array<{ symbol: string; quote: YahooQuoteResult }> = [];
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    if (typeof entry.symbol !== "string" || !entry.symbol) continue;
    const quote: YahooQuoteResult = {};
    const price = entry.regularMarketPrice;
    if (typeof price === "number" || price === null) quote.regularMarketPrice = price;
    const previousClose = entry.regularMarketPreviousClose;
    if (typeof previousClose === "number" || previousClose === null) {
      quote.regularMarketPreviousClose = previousClose;
    }
    const marketTime = entry.regularMarketTime;
    if (
      marketTime === null ||
      marketTime instanceof Date ||
      typeof marketTime === "number" ||
      typeof marketTime === "string"
    ) {
      quote.regularMarketTime = marketTime;
    }
    const currency = entry.currency;
    if (typeof currency === "string" || currency === null) quote.currency = currency;
    out.push({ symbol: entry.symbol, quote });
  }
  return out;
}

/** Sector labels from the profile modules, preferring the asset sector. */
export function parseYahooSectorProfile(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const assetProfile = isRecord(value.assetProfile) ? value.assetProfile : null;
  const assetSector = typeof assetProfile?.sector === "string" ? assetProfile.sector.trim() : "";
  const fundProfile = isRecord(value.fundProfile) ? value.fundProfile : null;
  const fundCategory =
    typeof fundProfile?.categoryName === "string" ? fundProfile.categoryName.trim() : "";
  return assetSector || fundCategory || null;
}

/** Validated quote entries from a chart response (`return: "array"`). */
export function parseYahooChartQuotes(value: unknown): YahooChartQuote[] {
  if (!isRecord(value) || !Array.isArray(value.quotes)) return [];
  const out: YahooChartQuote[] = [];
  for (const entry of value.quotes) {
    if (!isRecord(entry)) continue;
    if (entry.close == null || entry.date == null || typeof entry.close !== "number") continue;
    if (
      typeof entry.date !== "string" &&
      typeof entry.date !== "number" &&
      !(entry.date instanceof Date)
    ) {
      continue;
    }
    out.push({ date: entry.date, close: entry.close });
  }
  return out;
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

/** Normalises Yahoo's search quotes and caps the list at eight entries. */
export function parseYahooSearchResults(value: unknown): YahooSearchResultItem[] {
  if (!isRecord(value) || !Array.isArray(value.quotes)) return [];
  const out: YahooSearchResultItem[] = [];
  for (const entry of value.quotes.slice(0, 8)) {
    if (!isRecord(entry)) continue;
    const symbol = readString(entry.symbol) ?? "";
    if (!symbol) continue;
    const longname = readString(entry.longname);
    const shortname = readString(entry.shortname);
    const longName = readString(entry.longName);
    const shortName = readString(entry.shortName);
    const name = longname ?? shortname ?? longName ?? shortName ?? symbol;
    const exchange = readString(entry.exchange);
    const exchDisp = readString(entry.exchDisp);
    const rawExchange = exchange ?? exchDisp ?? "";
    const dispExchange = exchDisp ?? exchange ?? "";
    const quoteType = readString(entry.quoteType);
    const quotedType = readString(entry.quotedType);
    const type = quoteType ?? quotedType ?? "";
    const normExchange = EXCHANGE_MAP[rawExchange.toUpperCase()] ?? rawExchange;
    out.push({
      symbol,
      name,
      exchange: normExchange,
      rawExchange,
      exchDisp: dispExchange,
      type,
      longname: name,
    });
  }
  return out;
}
