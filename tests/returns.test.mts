import assert from "node:assert/strict";
import test from "node:test";
import {
  annualizedVolatility,
  buildReturnSeries,
  currentDrawdownOverRange,
  decomposeValueChange,
  returnChangeOverRange,
  transactionsForHolding,
  type ReturnHoldingInput,
} from "../src/lib/returns.ts";

function holding(overrides: Partial<ReturnHoldingInput> & { id: string }): ReturnHoldingInput {
  return {
    shares: 10,
    purchaseDate: "2026-01-01",
    transactions: [],
    values: [],
    ...overrides,
  };
}

test("a single holding's return series tracks price movement", () => {
  const result = buildReturnSeries([
    holding({
      id: "h1",
      portfolioId: "p1",
      values: [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 110 },
        { date: "2026-01-04", value: 121 },
      ],
    }),
  ]);
  assert.equal(result.total.length, 3);
  assert.ok(Math.abs((result.total[0]?.value ?? 0) - 100) < 1e-9);
  assert.ok(Math.abs((result.total[1]?.value ?? 0) - 110) < 1e-9);
  assert.ok(Math.abs((result.total[2]?.value ?? 0) - 121) < 1e-9);
  assert.equal(result.byPortfolio.p1?.length, 3);
  assert.equal(returnChangeOverRange(result.total, "MAX")?.percent.toFixed(2), "21.00");
});

test("adding a new holding mid-series is a flow, not a return jump", () => {
  const result = buildReturnSeries([
    holding({
      id: "a",
      portfolioId: "p1",
      values: [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 110 },
        { date: "2026-01-04", value: 121 },
      ],
    }),
    holding({
      id: "b",
      portfolioId: "p1",
      shares: 10,
      purchaseDate: "2026-01-03",
      values: [
        { date: "2026-01-03", value: 100 },
        { date: "2026-01-04", value: 110 },
      ],
    }),
  ]);

  const byDate = new Map(result.total.map((point) => [point.date, point.value]));
  // Day 2: only A's 10% move counts; B is a new 100 contribution with zero weight.
  assert.ok(Math.abs((byDate.get("2026-01-03") ?? 0) - 110) < 1e-9);
  // Day 3: both holdings gained 10%, so the blended return is still 10%.
  assert.ok(Math.abs((byDate.get("2026-01-04") ?? 0) - 121) < 1e-9);
  assert.ok((returnChangeOverRange(result.total, "MAX")?.percent ?? 0) < 25);
});

test("buying more shares does not count the purchase as return", () => {
  const transactions = transactionsForHolding({ id: "h1", symbol: "VWRP", portfolioId: "p1" }, [
    {
      holdingId: "h1",
      portfolioId: "p1",
      symbol: "VWRP",
      type: "buy",
      shares: 10,
      date: "2026-01-03",
    },
  ]);
  const result = buildReturnSeries([
    holding({
      id: "h1",
      portfolioId: "p1",
      shares: 20,
      purchaseDate: "2026-01-02",
      transactions,
      values: [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 200 },
        { date: "2026-01-04", value: 220 },
      ],
    }),
  ]);
  assert.equal(result.total.length, 3);
  assert.ok(Math.abs((result.total[0]?.value ?? 0) - 100) < 1e-9);
  assert.ok(Math.abs((result.total[1]?.value ?? 0) - 100) < 1e-9);
  assert.ok(Math.abs((result.total[2]?.value ?? 0) - 110) < 1e-9);
});

test("partial sale is a flow and leaves market return intact", () => {
  const transactions = transactionsForHolding({ id: "h1", symbol: "VWRP", portfolioId: "p1" }, [
    {
      holdingId: "h1",
      portfolioId: "p1",
      symbol: "VWRP",
      type: "buy",
      shares: 10,
      date: "2026-01-02",
    },
    {
      holdingId: "h1",
      portfolioId: "p1",
      symbol: "VWRP",
      type: "sell",
      shares: 5,
      date: "2026-01-03",
    },
  ]);
  const result = buildReturnSeries([
    holding({
      id: "h1",
      portfolioId: "p1",
      shares: 5,
      purchaseDate: "2026-01-02",
      transactions,
      values: [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 55 },
        { date: "2026-01-04", value: 60.5 },
      ],
    }),
  ]);
  assert.equal(result.total.length, 3);
  assert.ok(Math.abs((result.total[0]?.value ?? 0) - 100) < 1e-9);
  assert.ok(Math.abs((result.total[1]?.value ?? 0) - 110) < 1e-9);
  assert.ok(Math.abs((result.total[2]?.value ?? 0) - 121) < 1e-9);
});

test("scopes group returns by portfolio, account and provider", () => {
  const result = buildReturnSeries([
    holding({
      id: "a",
      portfolioId: "p1",
      accountId: "acc1",
      providerId: "prov1",
      values: [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 110 },
      ],
    }),
    holding({
      id: "b",
      portfolioId: "p2",
      accountId: "acc1",
      providerId: "prov2",
      values: [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 90 },
      ],
    }),
  ]);
  assert.ok(result.byPortfolio.p1 && result.byPortfolio.p2);
  assert.ok(result.byAccount.acc1);
  assert.ok(result.byProvider.prov1 && result.byProvider.prov2);
  // Equal weights: +10% and −10% blend to flat.
  const accountSeries = result.byAccount.acc1;
  assert.ok(accountSeries);
  assert.ok(Math.abs((accountSeries.at(-1)?.value ?? 0) - 100) < 1e-9);
});

test("decomposeValueChange splits growth from net contributions", () => {
  const valueRows = [
    { date: "2026-01-02", value: 100 },
    { date: "2026-01-03", value: 200 },
    { date: "2026-01-04", value: 220 },
  ];
  const returns = [
    { date: "2026-01-02", value: 100 },
    { date: "2026-01-03", value: 100 },
    { date: "2026-01-04", value: 110 },
  ];
  const split = decomposeValueChange(valueRows, returns, "MAX");
  assert.ok(split);
  assert.equal(split.startValue, 100);
  assert.equal(split.endValue, 220);
  assert.ok(Math.abs(split.growth - 20) < 1e-9);
  assert.ok(Math.abs(split.netFlows - 100) < 1e-9);
  assert.ok(Math.abs(split.returnPct - 10) < 1e-9);
  assert.ok(Math.abs(split.endValue - split.startValue - split.growth - split.netFlows) < 1e-9);
});

test("risk helpers measure drawdown and volatility from the index", () => {
  const series = [
    { date: "2026-01-02", value: 100 },
    { date: "2026-01-03", value: 120 },
    { date: "2026-01-04", value: 90 },
    { date: "2026-01-05", value: 96 },
  ];
  const drawdown = currentDrawdownOverRange(series, "MAX");
  assert.ok(drawdown);
  assert.ok(Math.abs(drawdown.percent - -20) < 1e-9);
  assert.equal(drawdown.peakDate, "2026-01-03");
  const vol = annualizedVolatility(series, "MAX");
  assert.ok(vol != null && vol > 0);
});

test("holdingId output can be limited without affecting totals", () => {
  const result = buildReturnSeries(
    [
      holding({
        id: "a",
        portfolioId: "p1",
        values: [
          { date: "2026-01-02", value: 100 },
          { date: "2026-01-03", value: 110 },
        ],
      }),
      holding({
        id: "b",
        portfolioId: "p1",
        values: [
          { date: "2026-01-02", value: 100 },
          { date: "2026-01-03", value: 100 },
        ],
      }),
    ],
    { holdingIds: new Set(["a"]) },
  );
  assert.ok(result.byHolding.a);
  assert.equal(result.byHolding.b, undefined);
  assert.ok(result.total.length > 0);
});
