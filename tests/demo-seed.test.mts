import assert from "node:assert/strict";
import test from "node:test";
import {
  applyDemoSeedQuotes,
  DEMO_SEED_HOLDINGS,
  demoSeedLegacyCostFor,
  demoSeedPlaceholderFor,
  demoSeedQuoteRequests,
} from "../src/lib/demo-seed.ts";

test("demo seed quote requests cover every seed holding on its exchange", () => {
  const requests = demoSeedQuoteRequests();
  assert.deepEqual(requests, [
    { symbol: "VWRP", exchange: "LSE" },
    { symbol: "AAPL", exchange: "NASDAQ" },
    { symbol: "NVDA", exchange: "NASDAQ" },
    { symbol: "VUAG", exchange: "LSE" },
    { symbol: "VWCE", exchange: "XETRA" },
  ]);
});

test("applyDemoSeedQuotes overlays live prices and currencies over fallbacks", () => {
  const quoted = applyDemoSeedQuotes({
    "NVDA:NASDAQ": { price: 134.16, currency: "USD" },
    "VWRP:LSE": { price: 139.4, currency: "GBp" },
    "VWCE:XETRA": { price: 165.96, currency: "EUR" },
  });
  const nvda = quoted.p1.find((holding) => holding.symbol === "NVDA");
  assert.ok(nvda);
  assert.equal(nvda.currentPrice, 134.16);
  assert.equal(nvda.currency, "USD");
  assert.equal(nvda.liveQuote, true);

  const vwrp = quoted.p1.find((holding) => holding.symbol === "VWRP");
  assert.ok(vwrp);
  assert.equal(vwrp.currency, "GBp");

  // Missing quote keeps the predefined fallback and is not marked live.
  const aapl = quoted.p1.find((holding) => holding.symbol === "AAPL");
  assert.ok(aapl);
  assert.equal(aapl.currentPrice, 178);
  assert.equal(aapl.liveQuote, false);
  assert.equal(quoted.p2[0]?.currentPrice, 74.2);
});

test("demoSeedPlaceholderFor matches old hardcoded prices regardless of exchange", () => {
  assert.equal(demoSeedPlaceholderFor({ symbol: "NVDA", currentPrice: 485 })?.exchange, "NASDAQ");
  // Legacy VWCE rows were stored on LSE; the real quote is XETRA.
  assert.equal(demoSeedPlaceholderFor({ symbol: "VWCE", currentPrice: 102.3 })?.exchange, "XETRA");
  assert.equal(demoSeedPlaceholderFor({ symbol: "nvda", currentPrice: 134.16 }), null);
  assert.equal(demoSeedPlaceholderFor({ symbol: "APPL", currentPrice: 178 }), null);
});

test("demoSeedLegacyCostFor only matches old seeded cost bases", () => {
  assert.equal(
    demoSeedLegacyCostFor({ symbol: "NVDA", avgPrice: 420, purchaseDate: "2024-05-20" })?.symbol,
    "NVDA",
  );
  assert.equal(
    demoSeedLegacyCostFor({ symbol: "NVDA", avgPrice: 94.78, purchaseDate: "2024-05-20" }),
    null,
  );
  assert.equal(
    demoSeedLegacyCostFor({ symbol: "NVDA", avgPrice: 420, purchaseDate: "2025-01-01" }),
    null,
  );
});

test("seed dataset lists VWCE on XETRA so its quote resolves", () => {
  const vwce = DEMO_SEED_HOLDINGS.p3.find((holding) => holding.symbol === "VWCE");
  assert.ok(vwce);
  assert.equal(vwce.exchange, "XETRA");
});

test("demo seed placeholder matching ignores live quotes", () => {
  assert.equal(demoSeedPlaceholderFor({ symbol: "NVDA", currentPrice: 134.16 }), null);
});
