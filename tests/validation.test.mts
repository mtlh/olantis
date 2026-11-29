import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanText,
  isIsoDate,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  normalizeColor,
  normalizeSymbol,
  parseHoldingCurrency,
  parsePriceUpdates,
  parseSettingCurrency,
} from "../src/lib/validation.ts";

test("colours are canonical hex or a clear, never arbitrary CSS", () => {
  assert.equal(normalizeColor("#60A5FA"), "#60a5fa");
  assert.equal(normalizeColor("  #ffffff "), "#ffffff");
  assert.equal(normalizeColor(null), null);
  assert.equal(normalizeColor(""), null);
  assert.equal(normalizeColor("red"), undefined);
  assert.equal(normalizeColor("url(javascript:alert(1))"), undefined);
  assert.equal(normalizeColor("#fff"), undefined);
  assert.equal(normalizeColor(42), undefined);
});

test("the settings currency is one the UI can offer", () => {
  assert.equal(parseSettingCurrency("gbp"), "GBP");
  assert.equal(parseSettingCurrency("USD"), "USD");
  assert.equal(parseSettingCurrency("EUR"), "EUR");
  assert.equal(parseSettingCurrency("GBX"), null);
  assert.equal(parseSettingCurrency("ABC"), null);
  assert.equal(parseSettingCurrency("US"), null);
  assert.equal(parseSettingCurrency(null), null);
});

test("instrument currencies accept ISO codes and the pence pseudo-codes", () => {
  assert.equal(parseHoldingCurrency("usd"), "USD");
  assert.equal(parseHoldingCurrency("jpy"), "JPY");
  assert.equal(parseHoldingCurrency("GBX"), "GBX");
  assert.equal(parseHoldingCurrency("GBp"), "GBp");
  assert.equal(parseHoldingCurrency("XYZ"), null);
  assert.equal(parseHoldingCurrency("<script>"), null);
  assert.equal(parseHoldingCurrency(undefined), null);
});

test("dates must be a real calendar day", () => {
  assert.equal(isIsoDate("2024-02-29"), true);
  assert.equal(isIsoDate("2026-11-29"), true);
  assert.equal(isIsoDate("2023-02-29"), false);
  assert.equal(isIsoDate("2026-02-30"), false);
  assert.equal(isIsoDate("2026-13-01"), false);
  assert.equal(isIsoDate("2026-1-01"), false);
  assert.equal(isIsoDate("2026-01-01T00:00:00Z"), false);
  assert.equal(isIsoDate(20260101), false);
});

test("symbols are canonical tickers or rejected outright", () => {
  assert.equal(normalizeSymbol(" aapl "), "AAPL");
  assert.equal(normalizeSymbol("vwrl.l"), "VWRL.L");
  assert.equal(normalizeSymbol("BRK-B"), "BRK-B");
  assert.equal(normalizeSymbol("^gspc"), null);
  assert.equal(normalizeSymbol("THIS-IS-TOO-LONG"), null);
  assert.equal(normalizeSymbol("bad symbol"), null);
  assert.equal(normalizeSymbol(""), null);
  assert.equal(normalizeSymbol(undefined), null);
});

test("free text is trimmed, control characters stripped and capped", () => {
  assert.equal(cleanText("  Lunch\u0000 money  ", MAX_NAME_LENGTH), "Lunch  money");
  assert.equal(cleanText(undefined, 10), "");
  assert.equal(cleanText("x".repeat(600), MAX_NOTE_LENGTH).length, MAX_NOTE_LENGTH);
});

test("a bulk price refresh drops entries that cannot be stored safely", () => {
  const updates = parsePriceUpdates({
    aapl: { price: 182.4, currency: "usd" },
    "VWRL.L": { price: 106.4, currency: "GBP" },
    CASH: { price: 1, currency: "USD" },
    BADPRICE: { price: Number.NaN, currency: "USD" },
    NEGATIVE: { price: -1, currency: "USD" },
    ZERO: { price: 0, currency: "USD" },
    INFINITY: { price: Number.POSITIVE_INFINITY, currency: "USD" },
    BADCURRENCY: { price: 10, currency: "<script>" },
    "BAD SYMBOL": { price: 10, currency: "USD" },
    NONOBJECT: "nope",
    NULLENTRY: null,
  });
  assert.deepEqual([...updates.keys()].sort(), ["AAPL", "CASH", "VWRL.L"]);
  assert.deepEqual(updates.get("AAPL"), { price: 182.4, currency: "USD" });
  assert.deepEqual(updates.get("CASH"), { price: 1, currency: "USD" });
  assert.equal(parsePriceUpdates(null).size, 0);
  assert.equal(parsePriceUpdates("nope").size, 0);
});

test("the bulk price refresh is capped", () => {
  const payload: Record<string, { price: number; currency: string }> = {};
  for (let i = 0; i < 20; i += 1) payload[`S${i}`] = { price: 1, currency: "USD" };
  assert.equal(parsePriceUpdates(payload, 10).size, 10);
});
