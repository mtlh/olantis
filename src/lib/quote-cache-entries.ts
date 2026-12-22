export interface QuoteDaily {
  price: number;
  currency: string;
}

export interface QuoteDailyRow {
  symbol: string;
  price: number | string;
  currency: string | null;
}

export interface QuoteWriteEntry {
  symbol: string;
  price: number;
  currency: string;
}

/** Upper-cased, de-duplicated symbols in their original order. */
export function uniqueQuoteSymbols(symbols: readonly string[]): string[] {
  return [...new Set(symbols.map((symbol) => symbol.toUpperCase()))];
}

/**
 * Convert a stored daily quote row into the in-memory shape, dropping rows
 * whose price is not finite and defaulting a blank currency to USD.
 */
export function quoteFromDailyRow(
  row: QuoteDailyRow,
): { symbol: string; quote: QuoteDaily } | null {
  const price = typeof row.price === "string" ? Number(row.price) : row.price;
  if (!Number.isFinite(price)) return null;
  const currency = row.currency?.trim() ?? "";
  return {
    symbol: row.symbol.toUpperCase(),
    quote: { price, currency: currency || "USD" },
  };
}

/**
 * Collapse duplicate symbols before an upsert so Postgres never sees the same
 * (symbol, date) row twice in one command. The last entry for a symbol wins and
 * keeps the symbol's first-seen position.
 */
export function normalizeQuoteWriteEntries(entries: readonly QuoteWriteEntry[]): QuoteWriteEntry[] {
  const unique = new Map<string, QuoteWriteEntry>();
  for (const entry of entries) {
    const symbol = entry.symbol.toUpperCase();
    unique.set(symbol, { symbol, price: entry.price, currency: entry.currency });
  }
  return [...unique.values()];
}
