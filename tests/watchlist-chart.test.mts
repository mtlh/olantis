import assert from "node:assert/strict";
import test from "node:test";
import { buildWatchlistChartModel, buildWatchlistStats } from "../src/lib/watchlist-chart.ts";
import {
  WATCHLIST_FALLBACK_COLOR,
  rankWatchlistRows,
  watchlistColor,
  watchlistItemsKey,
} from "../src/lib/watchlist-ui.ts";

const items = [{ id: "A" }, { id: "B" }];
const charts = {
  A: [
    { date: "2010-01-01", price: 100 },
    { date: "2012-01-01", price: 200 },
    { date: "2020-01-01", price: 300 },
  ],
  B: [
    { date: "2000-01-01", price: 50 },
    { date: "2010-01-01", price: 100 },
    { date: "2012-01-01", price: 150 },
    { date: "2020-01-01", price: 200 },
  ],
};

test("MAX starts at the earliest day every visible symbol has history", () => {
  const model = buildWatchlistChartModel(items, new Set(), charts, "MAX");
  assert.equal(model.startDate, "2010-01-01");
  assert.deepEqual(
    model.rows.map((row) => row.date),
    ["2010-01-01", "2012-01-01", "2020-01-01"],
  );
  assert.equal(model.rows[0]?.A, 0);
  assert.equal(model.rows[0]?.B, 0);
  assert.equal(model.rows[2]?.A, 200);
  assert.equal(model.rows[2]?.B, 100);
  assert.deepEqual(model.stats.A, { change: 200, lastPrice: 300 });
  assert.deepEqual(model.stats.B, { change: 100, lastPrice: 200 });
});

test("hiding the late starter on MAX extends back to the remaining symbols", () => {
  const model = buildWatchlistChartModel(items, new Set(["A"]), charts, "MAX");
  assert.equal(model.startDate, "2000-01-01");
  assert.deepEqual(
    model.rows.map((row) => row.date),
    ["2000-01-01", "2010-01-01", "2012-01-01", "2020-01-01"],
  );
  assert.equal(model.rows[0]?.B, 0);
  assert.equal(model.rows[3]?.B, 300);
  assert.ok(model.rows.every((row) => !("A" in row)));
  assert.deepEqual(model.stats.B, { change: 300, lastPrice: 200 });
  // Hidden symbols follow the same shared start, clamped to their first point.
  assert.deepEqual(model.stats.A, { change: 200, lastPrice: 300 });
});

test("hiding the early starter on MAX keeps the late starter's first day", () => {
  const model = buildWatchlistChartModel(items, new Set(["B"]), charts, "MAX");
  assert.equal(model.startDate, "2010-01-01");
  assert.deepEqual(
    model.rows.map((row) => row.date),
    ["2010-01-01", "2012-01-01", "2020-01-01"],
  );
  assert.equal(model.rows[2]?.A, 200);
  assert.ok(model.rows.every((row) => !("B" in row)));
  assert.deepEqual(model.stats.A, { change: 200, lastPrice: 300 });
  assert.deepEqual(model.stats.B, { change: 100, lastPrice: 200 });
});

test("hiding every symbol leaves no plot and keeps own-history stats", () => {
  const model = buildWatchlistChartModel(items, new Set(["A", "B"]), charts, "MAX");
  assert.equal(model.startDate, null);
  assert.deepEqual(model.rows, []);
  assert.deepEqual(model.stats.A, { change: 200, lastPrice: 300 });
  assert.deepEqual(model.stats.B, { change: 300, lastPrice: 200 });
});

test("short ranges keep each series' own first point", () => {
  const model = buildWatchlistChartModel(items, new Set(), charts, "1Y");
  assert.equal(model.startDate, null);
  assert.deepEqual(
    model.rows.map((row) => row.date),
    ["2000-01-01", "2010-01-01", "2012-01-01", "2020-01-01"],
  );
  assert.equal(model.rows[0]?.A, null);
  assert.equal(model.rows[0]?.B, 0);
  assert.equal(model.rows[1]?.A, 0);
  assert.equal(model.rows[1]?.B, 100);
  assert.deepEqual(model.stats.A, { change: 200, lastPrice: 300 });
  assert.deepEqual(model.stats.B, { change: 300, lastPrice: 200 });
});

test("invalid and missing series do not block the shared start", () => {
  const extraItems = [{ id: "A" }, { id: "B" }, { id: "bad" }, { id: "empty" }];
  const extraCharts = {
    ...charts,
    bad: [
      { date: "1990-01-01", price: 0 },
      { date: "1991-01-01", price: Number.NaN },
    ],
    empty: [],
  };
  const model = buildWatchlistChartModel(extraItems, new Set(), extraCharts, "MAX");
  assert.equal(model.startDate, "2010-01-01");
  assert.deepEqual(model.stats.bad, { change: null, lastPrice: null });
  assert.deepEqual(model.stats.empty, { change: null, lastPrice: null });
  assert.ok(model.rows.every((row) => !("bad" in row) && !("empty" in row)));

  const stats = buildWatchlistStats(extraItems, new Set(["A"]), extraCharts, "MAX");
  assert.equal(stats.B?.change, 300);
});

test("watchlist UI helpers share palette fallback and item keys", () => {
  assert.equal(watchlistItemsKey([{ id: "a" }, { id: "b" }]), "a|b");
  assert.equal(watchlistItemsKey([]), "");
  assert.equal(watchlistColor([{ value: "#111" }, { value: "#222" }], 3), "#222");
  assert.equal(watchlistColor([], 0), WATCHLIST_FALLBACK_COLOR);
});

test("watchlist rows rank by return and size bars against the largest move", () => {
  const ranked = rankWatchlistRows([
    { id: "A", change: -10 },
    { id: "B", change: null },
    { id: "C", change: 20 },
    { id: "D", change: null },
    { id: "E", change: 0 },
    { id: "F", change: 10 },
  ]);
  assert.deepEqual(
    ranked.map((row) => row.id),
    ["C", "F", "E", "A", "B", "D"],
  );
  assert.deepEqual(
    ranked.map((row) => row.barWidth),
    [50, 25, 0, 25, 0, 0],
  );
});

test("watchlist rows keep zero-only returns finite", () => {
  const ranked = rankWatchlistRows([
    { id: "A", change: 0 },
    { id: "B", change: 0 },
  ]);
  assert.deepEqual(
    ranked.map((row) => row.barWidth),
    [0, 0],
  );
});
