import assert from "node:assert/strict";
import test from "node:test";
import {
  holdingSector,
  sectorForSymbol,
  splitHoldingsForSectorLookup,
  UNCLASSIFIED_SECTOR,
} from "../src/lib/sectors.ts";

test("classifies known tickers and index funds", () => {
  assert.equal(sectorForSymbol("AAPL"), "Technology");
  assert.equal(sectorForSymbol("aapl"), "Technology");
  assert.equal(sectorForSymbol("VWRP"), "Global Equity");
  assert.equal(sectorForSymbol("VWRP.L"), "Global Equity");
  assert.equal(sectorForSymbol("ZZZZ"), null);
});

test("an explicit sector wins over the static map", () => {
  assert.equal(holdingSector({ symbol: "AAPL", sector: "Custom sleeve" }), "Custom sleeve");
  assert.equal(holdingSector({ symbol: "AAPL", sector: "   " }), "Technology");
  assert.equal(holdingSector({ symbol: "ZZZZ" }), UNCLASSIFIED_SECTOR);
  // A stored negative-cache sentinel falls back to the static map if one exists.
  assert.equal(holdingSector({ symbol: "VWRP", sector: UNCLASSIFIED_SECTOR }), "Global Equity");
  assert.equal(holdingSector({ symbol: "ZZZZ", sector: UNCLASSIFIED_SECTOR }), UNCLASSIFIED_SECTOR);
});

test("splitHoldingsForSectorLookup resolves static sectors locally and caps Yahoo lookups", () => {
  const result = splitHoldingsForSectorLookup(
    [
      { symbol: "VWRP", exchange: "LSE", sector: null },
      { symbol: "VWRP.L", exchange: "LSE", sector: "" },
      { symbol: "AAPL", exchange: "NASDAQ", sector: "Technology" },
      { symbol: "CASH", exchange: null, sector: null },
      { symbol: "FUND1", exchange: "LSE", sector: null },
      { symbol: "FUND2", exchange: "LSE", sector: null },
      { symbol: "FUND2", exchange: "LSE", sector: null },
      { symbol: "FUND3", exchange: "XETRA", sector: UNCLASSIFIED_SECTOR },
    ],
    3,
  );
  assert.deepEqual(result.staticUpdates, [
    { symbol: "VWRP", sector: "Global Equity" },
    { symbol: "VWRP.L", sector: "Global Equity" },
  ]);
  assert.deepEqual(result.missing, [
    { symbol: "FUND1", exchange: "LSE" },
    { symbol: "FUND2", exchange: "LSE" },
  ]);
});
