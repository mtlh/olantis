import { lookupQuote, quoteKey, type QuoteMap } from "./format.ts";

export type DemoSeedHolding = {
  symbol: string;
  name: string;
  shares: number;
  avgPrice: number;
  currentPrice: number;
  currency: string;
  sector: string;
  purchaseDate: string;
  exchange: string;
};

/**
 * Predefined demo dataset.
 *
 * `currentPrice` is only the offline fallback (used when a live quote cannot
 * be fetched); new tenants and legacy placeholder rows are filled from live
 * quotes so the demo never presents an old hardcoded price as current.
 */
export const DEMO_SEED_HOLDINGS: Record<string, readonly DemoSeedHolding[]> = {
  p1: [
    {
      symbol: "VWRP",
      name: "Vanguard FTSE All-World",
      shares: 120,
      avgPrice: 98,
      currentPrice: 106.4,
      currency: "GBP",
      sector: "Global Equity",
      purchaseDate: "2024-01-15",
      exchange: "LSE",
    },
    {
      symbol: "AAPL",
      name: "Apple Inc",
      shares: 15,
      avgPrice: 145,
      currentPrice: 178,
      currency: "USD",
      sector: "Technology",
      purchaseDate: "2024-03-10",
      exchange: "NASDAQ",
    },
    {
      symbol: "NVDA",
      name: "NVIDIA",
      shares: 8,
      avgPrice: 420,
      currentPrice: 485,
      currency: "USD",
      sector: "Technology",
      purchaseDate: "2024-05-20",
      exchange: "NASDAQ",
    },
  ],
  p2: [
    {
      symbol: "VUAG",
      name: "Vanguard S&P 500",
      shares: 200,
      avgPrice: 68,
      currentPrice: 74.2,
      currency: "GBP",
      sector: "US Equity",
      purchaseDate: "2023-11-01",
      exchange: "LSE",
    },
  ],
  p3: [
    // VWCE trades on XETRA (the old LSE listing never produced a quote).
    {
      symbol: "VWCE",
      name: "Vanguard FTSE All-World Acc",
      shares: 85,
      avgPrice: 95,
      currentPrice: 102.3,
      currency: "EUR",
      sector: "Global Equity",
      purchaseDate: "2024-02-10",
      exchange: "XETRA",
    },
  ],
};

const ALL_SEED_HOLDINGS: readonly DemoSeedHolding[] = Object.values(DEMO_SEED_HOLDINGS).flat();

export type QuotedDemoSeedHolding = DemoSeedHolding & { liveQuote: boolean };

/** Every (symbol, exchange) the demo needs a quote for, de-duplicated. */
export function demoSeedQuoteRequests(): Array<{ symbol: string; exchange: string }> {
  const seen = new Set<string>();
  const requests: Array<{ symbol: string; exchange: string }> = [];
  for (const holding of ALL_SEED_HOLDINGS) {
    const key = quoteKey(holding.symbol, holding.exchange);
    if (seen.has(key)) continue;
    seen.add(key);
    requests.push({ symbol: holding.symbol, exchange: holding.exchange });
  }
  return requests;
}

/** Overlay live quotes on the seed rows; missing/invalid quotes keep the fallback. */
export function applyDemoSeedQuotes(quotes: QuoteMap): Record<string, QuotedDemoSeedHolding[]> {
  const out: Record<string, QuotedDemoSeedHolding[]> = {};
  for (const [slot, holdings] of Object.entries(DEMO_SEED_HOLDINGS)) {
    out[slot] = holdings.map((holding) => {
      const quote = lookupQuote(quotes, holding.symbol, holding.exchange);
      if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) {
        return { ...holding, liveQuote: false };
      }
      const quoteCurrency = quote.currency.trim();
      const currency = quoteCurrency.length > 0 ? quoteCurrency : holding.currency;
      return {
        ...holding,
        currentPrice: quote.price,
        currency,
        liveQuote: true,
      };
    });
  }
  return out;
}

/**
 * Match a holding still carrying the old hardcoded seed price. The exchange is
 * compared separately: older tenants stored VWCE as LSE, while its real quote
 * is the XETRA listing.
 */
export function demoSeedPlaceholderFor(holding: {
  symbol: string;
  currentPrice: number;
}): DemoSeedHolding | null {
  const symbol = holding.symbol.toUpperCase();
  for (const seed of ALL_SEED_HOLDINGS) {
    if (seed.symbol.toUpperCase() !== symbol) continue;
    if (Math.abs(seed.currentPrice - holding.currentPrice) < 0.005) return seed;
  }
  return null;
}

/** Match an old seeded cost basis that still has the hardcoded avgPrice. */
export function demoSeedLegacyCostFor(holding: {
  symbol: string;
  avgPrice: number;
  purchaseDate?: string | null;
}): DemoSeedHolding | null {
  const symbol = holding.symbol.toUpperCase();
  const purchase = holding.purchaseDate?.slice(0, 10);
  for (const seed of ALL_SEED_HOLDINGS) {
    if (seed.symbol.toUpperCase() !== symbol) continue;
    if (Math.abs(seed.avgPrice - holding.avgPrice) >= 0.01) continue;
    if (purchase && seed.purchaseDate !== purchase) continue;
    return seed;
  }
  return null;
}
