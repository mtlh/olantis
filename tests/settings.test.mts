import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/lib/settings.ts";

test("normalizeSettings falls back to defaults for missing or malformed input", () => {
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({}), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings("junk"), DEFAULT_SETTINGS);
});

test("normalizeSettings keeps valid ranges and currencies, defaults the rest", () => {
  assert.equal(normalizeSettings({ defaultRange: "3M" }).defaultRange, "3M");
  assert.equal(normalizeSettings({ defaultRange: "MAX" }).defaultRange, "MAX");
  assert.equal(normalizeSettings({ defaultRange: "1y" }).defaultRange, "1Y");
  assert.equal(normalizeSettings({ defaultRange: "5Y" }).defaultRange, "1Y");
  assert.equal(normalizeSettings({ currency: "USD" }).currency, "USD");
  assert.equal(normalizeSettings({ currency: "" }).currency, "GBP");
  assert.equal(normalizeSettings({ dateFormat: "en-US" }).dateFormat, "en-US");
  assert.equal(normalizeSettings({ dateFormat: "" }).dateFormat, "en-GB");
});

test("normalizeSettings coerces booleans by Number(...) !== 0", () => {
  assert.equal(normalizeSettings({ showTradeMarkers: 0 }).showTradeMarkers, false);
  assert.equal(normalizeSettings({ showTradeMarkers: 1 }).showTradeMarkers, true);
  assert.equal(normalizeSettings({ showTradeMarkers: 2 }).showTradeMarkers, true);
  // Pins current behaviour: "false" is not numeric, Number("false") is NaN,
  // and NaN !== 0, so the string reads as true.
  assert.equal(normalizeSettings({ showTradeMarkers: "false" }).showTradeMarkers, true);
  assert.equal(normalizeSettings({ showCustomDashboards: null }).showCustomDashboards, false);
  assert.equal(normalizeSettings({ showCustomDashboards: 1 }).showCustomDashboards, true);
});

test("normalizeSettings always resets fx state to the defaults", () => {
  const out = normalizeSettings({ fxRates: { USD: 1 }, fxDate: "2026-01-01" });
  assert.equal(out.fxRates, DEFAULT_SETTINGS.fxRates);
  assert.equal(out.fxDate, null);
});
