/**
 * Resolve the ticker a user typed in the portfolio wizard against the symbol
 * search results. The wizard only asks for a symbol (no exchange field), so a
 * UK-listed fund like VWRP has to be matched to its search result (VWRP.L,
 * LSE) before the quote, name and logo lookups can work.
 */

export type SymbolSearchResult = {
  symbol: string;
  name: string;
  exchange: string | null;
  price: number | null;
  currency: string | null;
};

export type ResolvedNewHolding = {
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string | null;
  price: number | null;
};

export function parseSymbolSearchResults(value: unknown): SymbolSearchResult[] {
  if (!Array.isArray(value)) return [];
  const results: SymbolSearchResult[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const symbol = typeof record.symbol === "string" ? record.symbol.trim().toUpperCase() : "";
    if (!symbol) continue;
    const name =
      typeof record.name === "string" && record.name.trim() ? record.name.trim() : symbol;
    const exchange =
      typeof record.exchange === "string" && record.exchange.trim() ? record.exchange.trim() : null;
    const price =
      typeof record.price === "number" && Number.isFinite(record.price) && record.price > 0
        ? record.price
        : null;
    const currency =
      typeof record.currency === "string" && record.currency.trim() ? record.currency.trim() : null;
    results.push({ symbol, name, exchange, price, currency });
  }
  return results;
}

function baseSymbol(symbol: string): string {
  const dot = symbol.indexOf(".");
  return dot > 0 ? symbol.slice(0, dot) : symbol;
}

/**
 * Pick the best search hit for the wizard's symbol. Exact matches win; a plain
 * ticker like VWRP also matches the suffixed listing (VWRP.L) returned by
 * Yahoo search. The plain input is kept as the stored symbol so it matches the
 * seeded/demo convention, while the exchange field carries the listing suffix.
 */
export function resolveNewHoldingSymbol(
  query: string,
  results: readonly SymbolSearchResult[],
): ResolvedNewHolding | null {
  const input = query.trim().toUpperCase();
  if (!input) return null;

  let match = results.find((result) => result.symbol === input);
  if (!match && !input.includes(".")) {
    const baseMatches = results.filter((result) => baseSymbol(result.symbol) === input);
    match = baseMatches.find((result) => result.price != null) ?? baseMatches.at(0);
  }
  if (!match) return null;

  const symbol = input.includes(".") ? match.symbol : input;
  return {
    symbol,
    name: match.name,
    exchange: match.exchange,
    currency: match.currency,
    price: match.price,
  };
}
