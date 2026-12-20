/**
 * Flow-adjusted (time-weighted) return series.
 *
 * Value history alone treats a deposit, a new holding or a trade as growth:
 * a portfolio that adds a second position "gains" the size of that position.
 * This module chains per-share (price + FX) returns instead. Buying or selling
 * shares is a flow and contributes no return on the day it happens; only the
 * market movement of money that was already invested counts.
 *
 * Pure maths only (no database, no Next imports) so the node test runner can
 * load it directly and the browser can share the response types.
 */
import {
  buildSharesTimeline,
  isoDay,
  type DatedShares,
  type DatedValue,
  type LedgerEntry,
} from "./backfill-series.ts";
import { carryForward, chartDateLabel, rangeCutoff, seriesCursor } from "./format.ts";

/** A point on a growth index. `value` starts at RETURN_INDEX_BASE (100). */
export type ReturnPoint = { date: string; value: number };

export type ReturnSeriesMap = {
  total: ReturnPoint[];
  byPortfolio: Partial<Record<string, ReturnPoint[]>>;
  byAccount: Partial<Record<string, ReturnPoint[]>>;
  byProvider: Partial<Record<string, ReturnPoint[]>>;
  byHolding: Partial<Record<string, ReturnPoint[]>>;
};

export type ReturnHoldingInput = {
  id: string;
  portfolioId?: string | null;
  accountId?: string | null;
  providerId?: string | null;
  shares: number;
  purchaseDate?: string | null;
  transactions?: readonly LedgerEntry[];
  values: readonly DatedValue[];
};

/** Transaction columns the return ledger needs, decoupled from the DB row. */
export type ReturnTransaction = {
  holdingId?: string | null;
  portfolioId?: string | null;
  symbol: string;
  type: string;
  shares: number;
  date: string;
  createdAt?: number | null;
};

export const RETURN_INDEX_BASE = 100;

const EPS = 1e-6;

/**
 * Transactions belonging to one holding, matching the backfill ledger rule:
 * a row with `holdingId` wins; legacy rows without one match on symbol +
 * portfolio (or both null for a direct holding). Sorted oldest first.
 */
export function transactionsForHolding(
  holding: { id: string; symbol?: string | null; portfolioId?: string | null },
  transactions: readonly ReturnTransaction[],
): LedgerEntry[] {
  const symbol = holding.symbol ?? "";
  const portfolioId = holding.portfolioId ?? null;
  return transactions
    .filter(
      (transaction) =>
        transaction.holdingId === holding.id ||
        (transaction.holdingId == null &&
          transaction.symbol === symbol &&
          (transaction.portfolioId ?? null) === portfolioId),
    )
    .map((transaction) => ({
      type: transaction.type,
      shares: transaction.shares,
      date: transaction.date,
      createdAt: transaction.createdAt,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

type PreparedHolding = {
  id: string;
  portfolioId: string | null;
  accountId: string | null;
  providerId: string | null;
  timeline: DatedShares[];
  observations: Map<string, number>;
};

function prepareHolding(input: ReturnHoldingInput): PreparedHolding | null {
  if (!Number.isFinite(input.shares) || input.shares < -EPS) return null;
  const timeline = buildSharesTimeline({
    currentShares: input.shares,
    purchaseDate: input.purchaseDate,
    transactions: input.transactions ? [...input.transactions] : [],
  });
  if (!timeline?.length) return null;

  const observations = new Map<string, number>();
  for (const point of input.values) {
    const date = isoDay(point.date);
    if (!date || !Number.isFinite(point.value) || point.value <= 0) continue;
    observations.set(date, point.value);
  }
  if (!observations.size) return null;

  return {
    id: input.id,
    portfolioId: input.portfolioId ?? null,
    accountId: input.accountId ?? null,
    providerId: input.providerId ?? null,
    timeline,
    observations,
  };
}

/**
 * Chain a value-weighted daily return across a set of holdings.
 *
 * Each holding's unit value is `snapshot value / shares held on that date`;
 * its day-over-day unit change is the price + FX return. The weight is the
 * holding's prior observed value, so a new position contributes 0 on entry and
 * an additional buy does not earn that day's return on the new shares.
 */
function aggregateReturnSeries(holdings: readonly PreparedHolding[]): ReturnPoint[] {
  if (!holdings.length) return [];

  const dates = new Set<string>();
  for (const holding of holdings) {
    for (const point of holding.timeline) dates.add(point.date);
    for (const date of holding.observations.keys()) dates.add(date);
  }
  const orderedDates = [...dates].sort((a, b) => a.localeCompare(b));

  const states = holdings.map((holding) => ({
    holding,
    timelineIndex: -1,
    shares: 0,
    prevUnit: null as number | null,
    prevValue: 0,
    active: false,
  }));

  let index = RETURN_INDEX_BASE;
  const out: ReturnPoint[] = [];

  for (const date of orderedDates) {
    let weightedReturn = 0;
    let weightSum = 0;
    let anyActive = false;

    for (const state of states) {
      const { timeline } = state.holding;
      while (
        state.timelineIndex + 1 < timeline.length &&
        timeline[state.timelineIndex + 1].date <= date
      ) {
        state.timelineIndex += 1;
      }
      const timelinePoint = timeline.at(state.timelineIndex);
      const shares = timelinePoint?.shares ?? 0;

      if (shares <= EPS) {
        state.shares = 0;
        state.prevUnit = null;
        state.prevValue = 0;
        state.active = false;
        continue;
      }
      state.shares = shares;

      const observed = state.holding.observations.get(date);
      const unit = observed != null && observed > 0 ? observed / shares : state.prevUnit;
      if (unit == null || !(unit > 0)) continue;

      anyActive = true;
      if (state.prevUnit != null && state.prevUnit > 0 && state.prevValue > 0) {
        const dailyReturn = unit / state.prevUnit - 1;
        if (Number.isFinite(dailyReturn)) {
          weightedReturn += state.prevValue * dailyReturn;
          weightSum += state.prevValue;
        }
      }
      state.prevUnit = unit;
      state.prevValue = observed != null && observed > 0 ? observed : shares * unit;
      state.active = true;
    }

    if (!anyActive) continue;
    const dailyReturn = weightSum > 0 ? weightedReturn / weightSum : 0;
    index *= 1 + dailyReturn;
    if (!Number.isFinite(index) || !(index > 0)) index = RETURN_INDEX_BASE;
    out.push({ date, value: index });
  }

  return out;
}

/** Empty return payload for unauthorised or history-less responses. */
export function emptyReturnSeriesMap(): ReturnSeriesMap {
  return { total: [], byPortfolio: {}, byAccount: {}, byProvider: {}, byHolding: {} };
}

/**
 * Build the flow-adjusted growth-index series for every scope that has data:
 * the whole workspace, each portfolio, account, provider and optionally each
 * holding. Scopes with no history are omitted from their map.
 */
export function buildReturnSeries(
  holdings: readonly ReturnHoldingInput[],
  options?: {
    /** Limit per-holding output to these ids; omit or pass `null` for all. */
    holdingIds?: ReadonlySet<string> | null;
    /** Skip the per-holding map entirely (the full dashboard payload doesn't need it). */
    includeHoldingSeries?: boolean;
  },
): ReturnSeriesMap {
  const result = emptyReturnSeriesMap();
  const prepared = holdings.flatMap((holding) => {
    const ready = prepareHolding(holding);
    return ready ? [ready] : [];
  });
  if (!prepared.length) return result;

  result.total = aggregateReturnSeries(prepared);

  const portfolioGroups = new Map<string, PreparedHolding[]>();
  const accountGroups = new Map<string, PreparedHolding[]>();
  const providerGroups = new Map<string, PreparedHolding[]>();
  for (const holding of prepared) {
    if (holding.portfolioId) {
      const group = portfolioGroups.get(holding.portfolioId) ?? [];
      group.push(holding);
      portfolioGroups.set(holding.portfolioId, group);
    }
    if (holding.accountId) {
      const group = accountGroups.get(holding.accountId) ?? [];
      group.push(holding);
      accountGroups.set(holding.accountId, group);
    }
    if (holding.providerId) {
      const group = providerGroups.get(holding.providerId) ?? [];
      group.push(holding);
      providerGroups.set(holding.providerId, group);
    }
  }
  for (const [portfolioId, group] of portfolioGroups) {
    result.byPortfolio[portfolioId] = aggregateReturnSeries(group);
  }
  for (const [accountId, group] of accountGroups) {
    result.byAccount[accountId] = aggregateReturnSeries(group);
  }
  for (const [providerId, group] of providerGroups) {
    result.byProvider[providerId] = aggregateReturnSeries(group);
  }

  if (options?.includeHoldingSeries !== false) {
    const allowed = options?.holdingIds ?? null;
    for (const holding of prepared) {
      if (allowed && !allowed.has(holding.id)) continue;
      result.byHolding[holding.id] = aggregateReturnSeries([holding]);
    }
  }
  return result;
}

export type ReturnChartRow = {
  date: string;
  dateISO: string;
  [key: string]: string | number | null;
};

/**
 * Merge growth-index series onto one chart axis for the selected range.
 * Values are still indices; `ValueTimeChart` rebases them to 0% in return mode.
 */
export function buildReturnChartRows(
  series: ReadonlyArray<{ key: string; data: readonly ReturnPoint[] }>,
  range: string,
): ReturnChartRow[] {
  const cutoff = rangeCutoff(range);
  const populated = series.flatMap(({ key, data }) => {
    const points = cutoff ? data.filter((point) => point.date >= cutoff) : [...data];
    return points.length ? [{ key, points }] : [];
  });
  if (!populated.length) return [];

  const dates = new Set<string>();
  for (const { points } of populated) {
    for (const point of points) dates.add(point.date);
  }
  const orderedDates = [...dates].sort((a, b) => a.localeCompare(b));
  const cursors = populated.map(({ key, points }) => ({
    key,
    cursor: seriesCursor([...points].sort((a, b) => a.date.localeCompare(b.date))),
  }));

  return orderedDates.map((date) => {
    const row: ReturnChartRow = { date: chartDateLabel(date), dateISO: date };
    for (const item of cursors) {
      const value = carryForward(item.cursor, date);
      if (value != null && Number.isFinite(value)) row[item.key] = value;
    }
    return row;
  });
}

export type ReturnChange = {
  percent: number;
  fromDate: string;
  toDate: string;
};

/** Return between the first and last index observations inside `range`. */
export function returnChangeOverRange(
  series: readonly ReturnPoint[],
  range: string,
): ReturnChange | null {
  const cutoff = rangeCutoff(range);
  const inRange = cutoff == null ? series : series.filter((point) => point.date >= cutoff);
  const first = inRange.at(0);
  const last = inRange.at(-1);
  if (inRange.length < 2 || !first || !last || !(first.value > 0)) return null;
  return {
    percent: (last.value / first.value - 1) * 100,
    fromDate: first.date,
    toDate: last.date,
  };
}

export type ValueChangeDecomposition = {
  startValue: number;
  endValue: number;
  /** Market/FX gain on money already invested during the period. */
  growth: number;
  /** Net external flows implied by the value series and the return index. */
  netFlows: number;
  returnPct: number;
  fromDate: string;
  toDate: string;
};

/**
 * Split a period's value change into investment growth and net contributions.
 *
 * Uses the identity V_t = V_{t-1} × (1 + r_t) + F_t: the residual between the
 * value snapshot and the prior value grown at the time-weighted return is the
 * day's external flow. For a range with no flows this is simply the £ gain.
 */
export function decomposeValueChange(
  values: readonly DatedValue[],
  returns: readonly ReturnPoint[],
  range: string,
): ValueChangeDecomposition | null {
  const cutoff = rangeCutoff(range);
  const valueRows = [...values]
    .filter((point) => (!cutoff || point.date >= cutoff) && Number.isFinite(point.value))
    .sort((a, b) => a.date.localeCompare(b.date));
  const returnRows = [...returns]
    .filter((point) => (!cutoff || point.date >= cutoff) && Number.isFinite(point.value))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (valueRows.length < 2 || returnRows.length < 2) return null;

  const startValueRow = valueRows[0];
  const startReturnIndex = returnRows.findIndex((point) => point.date >= startValueRow.date);
  if (startReturnIndex < 0) return null;
  const startReturn = returnRows[startReturnIndex];
  if (!(startReturn.value > 0)) return null;

  let valueIndex = 0;
  let currentValue = valueRows[0].value;
  let prevValue = currentValue;
  let prevReturn = startReturn.value;
  let growth = 0;
  let netFlows = 0;
  let lastDate = startReturn.date;

  for (let i = startReturnIndex + 1; i < returnRows.length; i++) {
    const point = returnRows[i];
    const dailyReturn = point.value / prevReturn - 1;
    if (!Number.isFinite(dailyReturn)) continue;

    while (valueIndex + 1 < valueRows.length && valueRows[valueIndex + 1].date <= point.date) {
      valueIndex += 1;
    }
    const nextValue = valueRows[valueIndex].value;
    if (!Number.isFinite(nextValue)) continue;

    growth += prevValue * dailyReturn;
    netFlows += nextValue - prevValue * (1 + dailyReturn);
    prevValue = nextValue;
    prevReturn = point.value;
    currentValue = nextValue;
    lastDate = point.date;
  }

  if (prevReturn <= 0) return null;
  return {
    startValue: valueRows[0].value,
    endValue: currentValue,
    growth,
    netFlows,
    returnPct: (prevReturn / startReturn.value - 1) * 100,
    fromDate: valueRows[0].date,
    toDate: lastDate,
  };
}

export type CurrentDrawdown = {
  percent: number;
  peakDate: string;
  peakValue: number;
};

/** Drawdown from the highest index level in `range` to the latest point (≤ 0). */
export function currentDrawdownOverRange(
  series: readonly ReturnPoint[],
  range: string,
): CurrentDrawdown | null {
  const cutoff = rangeCutoff(range);
  const inRange = (cutoff ? series.filter((point) => point.date >= cutoff) : [...series]).filter(
    (point) => Number.isFinite(point.value) && point.value > 0,
  );
  if (!inRange.length) return null;
  let peak = inRange[0];
  for (const point of inRange) {
    if (point.value > peak.value) peak = point;
  }
  const last = inRange[inRange.length - 1];
  return {
    percent: (last.value / peak.value - 1) * 100,
    peakDate: peak.date,
    peakValue: peak.value,
  };
}

/** Annualised volatility (%) of the index's period-to-period returns inside `range`. */
export function annualizedVolatility(series: readonly ReturnPoint[], range: string): number | null {
  const cutoff = rangeCutoff(range);
  const inRange = (cutoff ? series.filter((point) => point.date >= cutoff) : [...series]).filter(
    (point) => Number.isFinite(point.value) && point.value > 0,
  );
  if (inRange.length < 3) return null;

  const returns: number[] = [];
  let totalDays = 0;
  for (let i = 1; i < inRange.length; i++) {
    const previous = inRange[i - 1];
    const current = inRange[i];
    const daily = current.value / previous.value - 1;
    if (Number.isFinite(daily)) returns.push(daily);
    const days = Math.max(
      1,
      Math.round(
        (Date.parse(`${current.date}T00:00:00Z`) - Date.parse(`${previous.date}T00:00:00Z`)) /
          86_400_000,
      ),
    );
    totalDays += days;
  }
  if (returns.length < 2) return null;

  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  const meanIntervalDays = Math.max(1, totalDays / returns.length);
  return Math.sqrt(variance) * Math.sqrt(252 / meanIntervalDays) * 100;
}
