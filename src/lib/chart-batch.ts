import { isListedSymbol } from "./format.ts";

export const CHART_RANGE_VALUES = ["1M", "3M", "1Y", "MAX"] as const;
export type ChartRangeValue = (typeof CHART_RANGE_VALUES)[number];
export const MAX_BATCH_CHARTS = 50;
const EXCHANGE = /^[A-Z0-9 .-]{0,16}$/i;

export type ChartBatchItem = {
  id: string;
  symbol: string;
  exchange?: string;
};

export type ChartBatchRequest = {
  items: ChartBatchItem[];
  range: ChartRangeValue;
};

export function normalizeChartRange(value: unknown): ChartRangeValue {
  return typeof value === "string" && (CHART_RANGE_VALUES as readonly string[]).includes(value)
    ? (value as ChartRangeValue)
    : "1Y";
}

/**
 * Validate and normalise a batch chart request. Unknown/malformed items are
 * dropped rather than failing the whole watchlist; the route rejects when no
 * valid item remains. Symbols go through the same `isListedSymbol` allowlist
 * as `/api/chart` so this cannot become an arbitrary Yahoo proxy.
 */
export function parseChartBatchRequest(body: unknown): ChartBatchRequest {
  const raw =
    body && typeof body === "object" && "items" in body
      ? (body as { items?: unknown; range?: unknown })
      : null;
  const items: ChartBatchItem[] = [];
  const seen = new Set<string>();
  if (raw && Array.isArray(raw.items)) {
    for (const entry of raw.items) {
      if (items.length >= MAX_BATCH_CHARTS) break;
      if (!entry || typeof entry !== "object") continue;
      const row = entry as { id?: unknown; symbol?: unknown; exchange?: unknown };
      if (typeof row.id !== "string" || !row.id || row.id.length > 128) continue;
      if (seen.has(row.id)) continue;
      if (typeof row.symbol !== "string" || !isListedSymbol(row.symbol)) continue;
      const exchange =
        typeof row.exchange === "string" &&
        row.exchange.trim().length > 0 &&
        EXCHANGE.test(row.exchange.trim())
          ? row.exchange.trim()
          : undefined;
      seen.add(row.id);
      items.push({ id: row.id, symbol: row.symbol.trim(), exchange });
    }
  }
  return {
    items,
    range: normalizeChartRange(raw && "range" in raw ? raw.range : "1Y"),
  };
}
