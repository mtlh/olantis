/**
 * Sector classification for the allocation chart.
 *
 * `holdings.sector` is authoritative when set (manual entry, CSV import or a
 * Yahoo lookup). A lot of positions never get an explicit value, though, so we
 * keep a small deterministic map for the symbols people actually hold. That
 * makes the Sectors tab useful immediately — including the demo tenant, whose
 * dataset is built without any upstream calls.
 *
 * Fund trackers have no single GICS sector; they are labelled by exposure
 * instead ("Global Equity", "US Equity"), which is what an allocation view
 * should show for a broad index fund.
 */

import { isCashSymbol } from "./format.ts";

export const UNCLASSIFIED_SECTOR = "Unclassified";

const SYMBOL_SECTORS: Record<string, string> = {
  // Technology
  AAPL: "Technology",
  ADBE: "Technology",
  AMD: "Technology",
  AVGO: "Technology",
  CRM: "Technology",
  INTC: "Technology",
  MSFT: "Technology",
  NVDA: "Technology",
  ORCL: "Technology",
  QCOM: "Technology",
  TSM: "Technology",
  // Communication services
  DIS: "Communication Services",
  GOOG: "Communication Services",
  GOOGL: "Communication Services",
  META: "Communication Services",
  NFLX: "Communication Services",
  T: "Communication Services",
  VZ: "Communication Services",
  // Consumer discretionary
  AMZN: "Consumer Discretionary",
  HD: "Consumer Discretionary",
  MCD: "Consumer Discretionary",
  NKE: "Consumer Discretionary",
  SBUX: "Consumer Discretionary",
  TSLA: "Consumer Discretionary",
  // Consumer staples
  COST: "Consumer Staples",
  KO: "Consumer Staples",
  PEP: "Consumer Staples",
  PG: "Consumer Staples",
  WMT: "Consumer Staples",
  // Financials
  BAC: "Financials",
  BRK: "Financials",
  JPM: "Financials",
  MA: "Financials",
  V: "Financials",
  // Health care
  JNJ: "Health Care",
  LLY: "Health Care",
  PFE: "Health Care",
  UNH: "Health Care",
  // Energy
  CVX: "Energy",
  XOM: "Energy",
  // Industrials
  BA: "Industrials",
  CAT: "Industrials",
  GE: "Industrials",
  // Utilities
  NEE: "Utilities",
  // Materials
  LIN: "Materials",
  // Real estate
  AMT: "Real Estate",
  PLD: "Real Estate",
  // Broad index funds
  EQQQ: "US Technology",
  QQQ: "US Technology",
  SPY: "US Equity",
  VOO: "US Equity",
  VTI: "US Equity",
  VUAG: "US Equity",
  VUSA: "US Equity",
  VWCE: "Global Equity",
  VWRA: "Global Equity",
  VWRL: "Global Equity",
  VWRP: "Global Equity",
  // Cash-like balances
  CASH: "Cash",
};

function symbolWithoutExchangeSuffix(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/\.(L|US|DE|PA|AS)$/i, "");
}

/** Static classification for a ticker, or `null` when we don't know it. */
export function sectorForSymbol(symbol: string): string | null {
  if (!symbol) return null;
  return SYMBOL_SECTORS[symbolWithoutExchangeSuffix(symbol)] ?? null;
}

export type SectorCandidateHolding = {
  symbol: string;
  exchange?: string | null;
  sector?: string | null;
};

/**
 * Split holdings that still need a sector into:
 *  - static classifications we can write immediately without an upstream call
 *  - at most `limit` remaining symbols to ask Yahoo about
 *
 * Cash and holdings already carrying a real sector are ignored. Deduplicating
 * by symbol keeps a large tenant from exceeding the per-run Yahoo cap with the
 * same ticker repeated across portfolios.
 */
export function splitHoldingsForSectorLookup(
  holdings: readonly SectorCandidateHolding[],
  limit = 20,
): {
  staticUpdates: Array<{ symbol: string; sector: string }>;
  missing: Array<{ symbol: string; exchange?: string }>;
} {
  const staticUpdates = new Map<string, string>();
  const missing = new Map<string, { symbol: string; exchange?: string }>();
  for (const holding of holdings) {
    const existing = holding.sector?.trim() ?? "";
    if (existing) continue;
    if (isCashSymbol(holding.symbol)) continue;
    const symbol = holding.symbol.trim();
    if (!symbol) continue;
    const key = symbol.toUpperCase();
    const known = sectorForSymbol(symbol);
    if (known) {
      if (!staticUpdates.has(key)) staticUpdates.set(key, known);
      continue;
    }
    if (!missing.has(key) && missing.size < limit) {
      missing.set(key, { symbol, exchange: holding.exchange ?? undefined });
    }
  }
  return {
    staticUpdates: [...staticUpdates.entries()].map(([symbol, sector]) => ({ symbol, sector })),
    missing: [...missing.values()],
  };
}

/**
 * The label a holding should appear under in the sector allocation: explicit
 * sector first (ignoring a stored "Unclassified" negative cache so a later
 * static-map addition still takes effect), then the static map, then
 * "Unclassified".
 */
export function holdingSector(holding: { symbol: string; sector?: string | null }): string {
  const sector = holding.sector?.trim() ?? "";
  if (sector && sector !== UNCLASSIFIED_SECTOR) return sector;
  return sectorForSymbol(holding.symbol) ?? UNCLASSIFIED_SECTOR;
}
