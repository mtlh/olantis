import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildDemoHistory,
  buildDemoHistoryFromSeries,
  dailyDates,
  demoBootstrapRepairMode,
  demoEntryPrice,
  demoHistoryIncomplete,
  demoHistoryNeedsDailyRebuild,
  demoHistoryNeedsRebuild,
  partitionDemoHistorySeries,
  marketFactor,
  marketPathFactor,
  predefinedSeries,
  DEMO_HISTORY_MIN_DAILY_POINTS,
  DEMO_HISTORY_MIN_POINTS,
  DEMO_HISTORY_YEARS,
} from "../src/lib/demo-history.ts";

const NOW = new Date("2026-11-04T12:00:00Z");

const HOLDINGS = [
  { id: "h1", symbol: "VWRP", shares: 120, currentPrice: 106.4, portfolioId: "p1" },
  { id: "h2", symbol: "AAPL", shares: 15, currentPrice: 178, portfolioId: "p1" },
  { id: "h3", symbol: "VUAG", shares: 200, currentPrice: 74.2, portfolioId: "p2" },
];

test("dailyDates spans the full demo window on weekdays and ascends", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  assert.ok(dates.length >= 770, `expected ~780 daily weekdays, got ${dates.length}`);
  assert.equal(new Set(dates).size, dates.length);
  for (const date of dates) {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (date !== dates.at(-1)) assert.ok(day !== 0 && day !== 6, `${date} should be a weekday`);
  }
  for (let i = 1; i < dates.length; i++) assert.ok(dates[i] > dates[i - 1]);
  // The synthetic curve ends today, so the last row must be the latest day.
  assert.equal(dates.at(-1), NOW.toISOString().slice(0, 10));
});

test("predefinedSeries is deterministic and lands exactly on today's price", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  const a = predefinedSeries(HOLDINGS[0], dates);
  const b = predefinedSeries(HOLDINGS[0], dates);
  assert.deepEqual(a, b);
  assert.equal(a.at(-1), 106.4);
  assert.ok(a[0] < 106.4);
});

test("marketFactor returns to 1 outside the two drawdowns", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  assert.equal(marketFactor(0, dates.length), 1);
  assert.equal(marketFactor(dates.length - 1, dates.length), 1);
  assert.ok(marketFactor(Math.floor(dates.length * 0.32), dates.length) < 0.9);
});

test("buildDemoHistory emits a series per holding and consistent aggregates", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  const rows = buildDemoHistory("demo:s_test", HOLDINGS, dates);

  assert.equal(rows.holdingRows.length, dates.length * HOLDINGS.length);
  assert.equal(rows.snapshotRows.length, dates.length);
  assert.equal(rows.portfolioRows.length, dates.length * 2);

  const holdingByDate = new Map<string, number>();
  for (const row of rows.holdingRows) {
    holdingByDate.set(row.date, (holdingByDate.get(row.date) ?? 0) + row.value);
  }
  const portfolioByDate = new Map<string, number>();
  for (const row of rows.portfolioRows) {
    portfolioByDate.set(row.date, (portfolioByDate.get(row.date) ?? 0) + row.value);
  }

  for (const row of rows.snapshotRows) {
    // Totals are the sum of their parts on every single day, so the portfolio
    // and holding charts can never disagree.
    const holdingValue = holdingByDate.get(row.date);
    const portfolioValue = portfolioByDate.get(row.date);
    assert.ok(holdingValue != null);
    assert.ok(portfolioValue != null);
    assert.ok(Math.abs(holdingValue - row.value) < 1e-6);
    assert.ok(Math.abs(portfolioValue - row.value) < 1e-6);
  }

  // The final point matches today's seeded values exactly.
  const last = rows.snapshotRows.at(-1);
  assert.ok(last);
  const expected = HOLDINGS.reduce((sum, h) => sum + h.shares * h.currentPrice, 0);
  assert.ok(Math.abs(last.value - expected) < 1e-6);
  assert.ok(rows.holdingRows.every((row) => row.userId === "demo:s_test"));
});

test("buildDemoHistory converts quoted currencies at the supplied rates", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  const rows = buildDemoHistory(
    "demo:s_fx",
    [
      {
        id: "h1",
        symbol: "AAPL",
        shares: 2,
        currentPrice: 100,
        portfolioId: "p1",
        currency: "USD",
      },
    ],
    dates,
    { USD: 0.5 },
  );
  // 2 shares × $100 × 0.5 = £100, for the holding and its aggregate.
  assert.equal(rows.holdingRows.at(-1)?.value, 100);
  assert.equal(rows.snapshotRows.at(-1)?.value, 100);
});

test("demoHistoryIncomplete flags tenants seeded before per-holding history", () => {
  const complete = new Map(HOLDINGS.map((h) => [h.id, DEMO_HISTORY_MIN_POINTS]));
  assert.equal(demoHistoryIncomplete(HOLDINGS, complete), false);

  // A tenant from before the fix has one or two rows for the latest day.
  const legacy = new Map(HOLDINGS.map((h) => [h.id, 2]));
  assert.equal(demoHistoryIncomplete(HOLDINGS, legacy), true);

  // One partial holding is enough to trigger a top-up.
  const partial = new Map(complete);
  partial.set("h2", 1);
  assert.equal(demoHistoryIncomplete(HOLDINGS, partial), true);

  const empty = new Map<string, number>();
  assert.equal(demoHistoryIncomplete(HOLDINGS, empty), true);
  assert.equal(demoHistoryIncomplete([], empty), false);
});

test("demoHistoryNeedsDailyRebuild flags weekly-seeded tenants only", () => {
  const weekly = dailyDates(DEMO_HISTORY_YEARS, NOW).filter((_, i) => i % 5 === 0);
  assert.ok(weekly.length < DEMO_HISTORY_MIN_DAILY_POINTS);
  assert.equal(demoHistoryNeedsDailyRebuild(weekly.length), true);
  assert.equal(demoHistoryNeedsDailyRebuild(0), true);
  assert.equal(demoHistoryNeedsDailyRebuild(dailyDates(DEMO_HISTORY_YEARS, NOW).length), false);
});

test("demoBootstrapRepairMode only blocks sparse or incomplete histories", () => {
  const holdings = [
    { id: "h1", historyBackfilledAt: 100 },
    { id: "h2", historyBackfilledAt: 100 },
  ];
  const complete = new Map([
    ["h1", DEMO_HISTORY_MIN_POINTS],
    ["h2", DEMO_HISTORY_MIN_POINTS],
  ]);
  const dailyPoints = DEMO_HISTORY_MIN_DAILY_POINTS;

  assert.equal(
    demoBootstrapRepairMode({
      totalPoints: dailyPoints,
      holdings,
      holdingPoints: complete,
      hasPlaceholders: false,
    }),
    "none",
  );

  // A seed whose live quote timed out still has the complete daily series but
  // a null completion marker / fallback prices: refresh it after the response.
  assert.equal(
    demoBootstrapRepairMode({
      totalPoints: dailyPoints,
      holdings: [
        { id: "h1", historyBackfilledAt: 100 },
        { id: "h2", historyBackfilledAt: null },
      ],
      holdingPoints: complete,
      hasPlaceholders: true,
    }),
    "background",
  );
  assert.equal(
    demoBootstrapRepairMode({
      totalPoints: dailyPoints,
      holdings,
      holdingPoints: complete,
      hasPlaceholders: true,
    }),
    "background",
  );

  assert.equal(
    demoBootstrapRepairMode({
      totalPoints: dailyPoints - 1,
      holdings,
      holdingPoints: complete,
      hasPlaceholders: false,
    }),
    "blocking",
  );
  const partial = new Map(complete);
  partial.set("h2", DEMO_HISTORY_MIN_POINTS - 1);
  assert.equal(
    demoBootstrapRepairMode({
      totalPoints: dailyPoints,
      holdings,
      holdingPoints: partial,
      hasPlaceholders: false,
    }),
    "blocking",
  );
});

test("demo bootstrap repair keeps complete repairs off the render path", () => {
  const source = readFileSync(new URL("../src/lib/demo-bootstrap.ts", import.meta.url), "utf8");
  assert.match(source, /demoBootstrapRepairMode\(\{/);
  assert.match(source, /if \(repairMode === "blocking"\)/);
  assert.match(source, /after\(run\)/);
  const bootstrap = readFileSync(new URL("../src/lib/bootstrap.ts", import.meta.url), "utf8");
  assert.doesNotMatch(
    bootstrap,
    /isDemoUserId|demoHistoryNeedsDailyRebuild|demoBootstrapRepairMode|refreshDemoSeedPrices|ensureDemoMarketHistory/,
    "generic bootstrap delegates demo repair to demo-bootstrap",
  );
});

/** Daily closes over the demo window, shaped like the stored benchmark series. */
function marketPath(
  dates: readonly string[],
  growth: number,
): Array<{ date: string; value: number }> {
  const start = Date.parse(`${dates[0]}T00:00:00Z`);
  return dates
    .map((date, i) => ({
      date,
      value: 100 * (1 + (growth - 1) * (i / (dates.length - 1))),
    }))
    .concat([{ date: new Date(start - 86400000).toISOString().slice(0, 10), value: 100 }]);
}

test("marketPathFactor normalises the series to end at 1 and carries weekends forward", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  const path = marketPath(dates, 1.53);
  const factor = marketPathFactor(path, dates);
  assert.ok(factor);
  assert.equal(factor.length, dates.length);
  assert.ok(Math.abs(factor[factor.length - 1] - 1) < 1e-12);
  // Every point resamples the latest close on or before it.
  assert.ok(factor[0] < 0.7);

  // A date before the series starts cannot be anchored.
  assert.equal(marketPathFactor(path, ["2000-01-03", "2000-01-10"]), null);
  assert.equal(marketPathFactor([], dates), null);
});

test("buildDemoHistory follows the market path so the benchmark comparison holds", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  const path = marketPath(dates, 1.53);
  const rows = buildDemoHistory("demo:s_market", HOLDINGS, dates, {}, path);

  const first = rows.snapshotRows[0];
  const last = rows.snapshotRows.at(-1);
  assert.ok(last);

  // The seeded value still lands exactly on today's prices.
  const expected = HOLDINGS.reduce((sum, h) => sum + h.shares * h.currentPrice, 0);
  assert.ok(Math.abs(last.value - expected) < 1e-6);

  // Three-year growth tracks the market (+53%) instead of a fabricated ~14%.
  const growth = last.value / first.value;
  assert.ok(growth > 1.45 && growth < 1.62, `expected ~1.53x, got ${growth.toFixed(3)}`);

  // Every holding follows the same market shape, so the portfolio cannot
  // contradict the benchmark series it is charted against.
  const byHolding = new Map<string, Map<string, number>>();
  for (const row of rows.holdingRows) {
    if (!byHolding.has(row.holdingId)) byHolding.set(row.holdingId, new Map());
    byHolding.get(row.holdingId)?.set(row.date, row.value);
  }
  for (const [, series] of byHolding) {
    const values = dates.map((date) => series.get(date) ?? 0);
    const finalMarket = path[dates.length - 1].value;
    for (let i = 0; i < values.length; i++) {
      assert.ok(values[i] > 0, "demo values must stay positive");
      // Same market trend within the deterministic per-holding edge.
      const ratio = values[i] / values[values.length - 1];
      const marketRatio = path[i].value / finalMarket;
      assert.ok(
        Math.abs(ratio / marketRatio - 1) < 0.15,
        `holding drifted ${(ratio / marketRatio - 1).toFixed(3)} from the market`,
      );
    }
  }
});

test("demoEntryPrice takes the first close on or after the purchase date", () => {
  const prices = [
    { date: "2024-03-08", price: 170.73 },
    { date: "2024-03-11", price: 172.75 },
    { date: "2024-03-12", price: 173.23 },
  ];
  assert.equal(demoEntryPrice(prices, "2024-03-10"), 172.75);
  assert.equal(demoEntryPrice(prices, "2024-03-08"), 170.73);
  assert.equal(demoEntryPrice([], "2024-03-10"), null);
});

test("buildDemoHistoryFromSeries derives totals from per-holding series", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const seriesByHolding = new Map([
    [
      "h1",
      [
        { date: "2026-12-15", value: 100 },
        { date: "2026-12-16", value: 120 },
        { date: "2026-12-17", value: 130 },
      ],
    ],
    [
      "h2",
      [
        { date: "2026-12-16", value: 50 },
        { date: "2026-12-17", value: 55 },
      ],
    ],
  ]);
  const rows = buildDemoHistoryFromSeries(
    "demo:s_test",
    [
      { id: "h1", portfolioId: "p1" },
      { id: "h2", portfolioId: "p1" },
    ],
    seriesByHolding,
    now,
  );
  assert.equal(rows.holdingRows.length, 5);
  assert.deepEqual(rows.snapshotRows, [
    { userId: "demo:s_test", date: "2026-12-15", value: 100 },
    { userId: "demo:s_test", date: "2026-12-16", value: 170 },
    { userId: "demo:s_test", date: "2026-12-17", value: 185 },
  ]);
  assert.deepEqual(
    rows.portfolioRows,
    rows.snapshotRows.map((row) => ({ ...row, portfolioId: "p1" })),
  );
});

test("buildDemoHistoryFromSeries keeps the purchase-date point on older series", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const rows = buildDemoHistoryFromSeries(
    "demo:s_test",
    [{ id: "h1", portfolioId: "p1" }],
    new Map([
      [
        "h1",
        [
          { date: "2024-05-20", value: 597 },
          { date: "2024-05-24", value: 667 },
          { date: "2026-12-17", value: 854 },
        ],
      ],
    ]),
    now,
  );
  assert.equal(rows.holdingRows[0]?.date, "2024-05-20");
  assert.equal(rows.holdingRows[0]?.value, 597);
});

test("buildDemoHistoryFromSeries keeps daily points across the older chart window", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  // 2024-05-20 and 2024-05-21 share an ISO week; both are inside the ~3-year
  // daily window, so the demo must keep both rather than collapsing to weekly.
  const rows = buildDemoHistoryFromSeries(
    "demo:s_test",
    [{ id: "h1", portfolioId: "p1" }],
    new Map([
      [
        "h1",
        [
          { date: "2024-05-20", value: 597 },
          { date: "2024-05-21", value: 605 },
          { date: "2024-05-22", value: 612 },
        ],
      ],
    ]),
    now,
  );
  assert.deepEqual(
    rows.holdingRows.map((row) => row.date),
    ["2024-05-20", "2024-05-21", "2024-05-22"],
  );
  assert.deepEqual(
    rows.snapshotRows.map((row) => row.date),
    ["2024-05-20", "2024-05-21", "2024-05-22"],
  );
});

test("partitionDemoHistorySeries reuses complete holdings and fetches only missing ones", () => {
  const rows = [
    { id: "h1", historyBackfilledAt: 100 },
    { id: "h2", historyBackfilledAt: 100 },
    { id: "h3", historyBackfilledAt: null },
    { id: "h4", historyBackfilledAt: 100 },
  ];
  const previous = new Map([
    [
      "h1",
      [
        { date: "2026-12-16", value: 100 },
        { date: "2026-12-17", value: 110 },
      ],
    ],
    ["h2", []],
    ["h3", [{ date: "2026-12-17", value: 50 }]],
  ]);
  const partial = partitionDemoHistorySeries(rows, previous, false);
  assert.deepEqual([...partial.reusable.keys()], ["h1"]);
  assert.deepEqual(
    partial.toFetch.map((row) => row.id),
    ["h2", "h3", "h4"],
  );
  assert.deepEqual(partial.reusable.get("h1"), previous.get("h1"));
  assert.notEqual(partial.reusable.get("h1"), previous.get("h1"));

  const forced = partitionDemoHistorySeries(rows, previous, true);
  assert.equal(forced.reusable.size, 0);
  assert.deepEqual(
    forced.toFetch.map((row) => row.id),
    ["h1", "h2", "h3", "h4"],
  );

  const none = partitionDemoHistorySeries(rows, undefined, false);
  assert.equal(none.reusable.size, 0);
  assert.equal(none.toFetch.length, rows.length);
});

test("demoHistoryNeedsRebuild rebuilds fabricated and rebase-gapped series", () => {
  const dates = dailyDates(DEMO_HISTORY_YEARS, NOW);
  const path = marketPath(dates, 1.53);
  const shaped = buildDemoHistory("demo:s_shaped", HOLDINGS, dates, {}, path).snapshotRows;
  assert.equal(demoHistoryNeedsRebuild(shaped, path), false);

  // A series built by the old fabricated seed gains ~14% while the market gains 53%.
  const fabricated = shaped.map((row, i) => ({
    date: row.date,
    value: 30000 * (1 + 0.14 * (i / (shaped.length - 1))),
  }));
  assert.equal(demoHistoryNeedsRebuild(fabricated, path), true);

  // Without a market path only the rebase step is checked.
  assert.equal(demoHistoryNeedsRebuild(fabricated), false);
  const stepped = shaped.slice(-3).map((row) => ({ ...row }));
  const inflated = stepped[stepped.length - 1];
  inflated.value *= 1.23;
  assert.equal(demoHistoryNeedsRebuild(stepped, path), true);
});
