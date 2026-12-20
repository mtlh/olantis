import assert from "node:assert/strict";
import test from "node:test";
import { MAX_BATCH_CHARTS, parseChartBatchRequest } from "../src/lib/chart-batch.ts";

test("parseChartBatchRequest normalises valid items and falls back range", () => {
  const parsed = parseChartBatchRequest({
    range: "MAX",
    items: [
      { id: "a", symbol: "aapl", exchange: "NASDAQ" },
      { id: "b", symbol: "VWRP.L", exchange: "  " },
      { id: "a", symbol: "AAPL" },
    ],
  });
  assert.equal(parsed.range, "MAX");
  assert.deepEqual(parsed.items, [
    { id: "a", symbol: "aapl", exchange: "NASDAQ" },
    { id: "b", symbol: "VWRP.L", exchange: undefined },
  ]);
  assert.equal(parseChartBatchRequest({}).range, "1Y");
  assert.equal(parseChartBatchRequest({ range: "bogus" }).range, "1Y");
});

test("parseChartBatchRequest drops invalid entries and caps batch size", () => {
  const many = Array.from({ length: MAX_BATCH_CHARTS + 5 }, (_, i) => ({
    id: `id-${i}`,
    symbol: "AAPL",
  }));
  const parsed = parseChartBatchRequest({
    items: [
      null,
      { id: "", symbol: "AAPL" },
      { id: "bad", symbol: "not a symbol!!" },
      { id: "bad-exchange", symbol: "AAPL", exchange: "bad exchange !" },
      ...many,
    ],
  });
  assert.equal(parsed.items.length, MAX_BATCH_CHARTS);
  assert.equal(parsed.items[0]?.symbol, "AAPL");
  assert.ok(parsed.items.every((item) => item.symbol === "AAPL"));
  assert.deepEqual(parseChartBatchRequest(null).items, []);
});
