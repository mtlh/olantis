import assert from "node:assert/strict";
import test from "node:test";
import {
  PALETTE,
  paletteColorAt,
  portfolioTint,
  resolveAccountColor,
  resolvePortfolioColor,
  resolveProviderColor,
  tintColor,
} from "../src/lib/colors.ts";

test("tintColor shifts hex and rgb channels, clamps, and passes invalid input through", () => {
  assert.equal(tintColor("#60a5fa", 0), "rgb(96, 165, 250)");
  assert.equal(tintColor("#60a5fa", 1), "rgb(255, 255, 255)");
  assert.equal(tintColor("#60a5fa", -1), "rgb(0, 0, 0)");
  assert.equal(tintColor("rgb(96, 165, 250)", 0), "rgb(96, 165, 250)");
  assert.equal(tintColor("rgba(96, 165, 250, 0.5)", 0), "rgb(96, 165, 250)");
  assert.equal(tintColor("#fff", 0.2), "#fff");
  assert.equal(tintColor("red", 0.2), "red");
  assert.equal(tintColor("", 0.2), "");
});

test("portfolioTint wraps the palette and the tint steps, including negative indexes", () => {
  assert.equal(portfolioTint(null, 0), PALETTE[0].value);
  assert.equal(portfolioTint(null, -3), PALETTE[0].value);
  assert.equal(portfolioTint(null, PALETTE.length), PALETTE[0].value);
  assert.equal(portfolioTint(undefined, 1), PALETTE[1].value);
  assert.equal(portfolioTint("#60a5fa", 0), "rgb(96, 165, 250)");
  assert.equal(portfolioTint("#60a5fa", 1), "rgb(142, 211, 255)");
  assert.equal(portfolioTint("#60a5fa", 7), "rgb(96, 165, 250)");
  // Regression: index -1 used to select TINT_STEPS[-1] === undefined and
  // produce "rgb(NaN, NaN, NaN)".
  assert.equal(portfolioTint("#60a5fa", -1), "rgb(65, 134, 219)");
});

test("resolveAccountColor prefers the explicit colour, then array position", () => {
  const accounts = [
    { id: "a1", color: "#ff0000" },
    { id: "a2", color: null },
    { id: "a3", color: null },
  ];
  assert.equal(resolveAccountColor(accounts[0], accounts), "#ff0000");
  assert.equal(resolveAccountColor(accounts[1], accounts), PALETTE[1].value);
  assert.equal(resolveAccountColor(accounts[2], accounts), PALETTE[2].value);
  assert.equal(resolveAccountColor({ id: "ghost", color: null }, accounts), PALETTE[0].value);
  // An empty custom palette falls back to the default palette's first colour.
  assert.equal(resolveAccountColor(accounts[1], accounts, []), PALETTE[0].value);
});

test("resolveAccountColor caches positions by array identity (store replaces arrays)", () => {
  const accounts = [{ id: "a1", color: null }];
  assert.equal(resolveAccountColor(accounts[0], accounts), PALETTE[0].value);
  // Mutating the same array in place does not refresh the cached index: the
  // new account resolves as position 0. This pins the documented assumption
  // that store updates always replace the array.
  accounts.push({ id: "a2", color: null });
  assert.equal(resolveAccountColor(accounts[1], accounts), PALETTE[0].value);
});

test("resolveProviderColor tints the account colour by sibling sortOrder", () => {
  const accounts = [{ id: "acc", color: "#60a5fa" }];
  const providers = [
    { id: "p2", color: null, accountId: "acc", sortOrder: 2 },
    { id: "p1", color: null, accountId: "acc", sortOrder: 1 },
  ];
  assert.equal(resolveProviderColor(providers[1], providers, accounts), "rgb(96, 165, 250)");
  assert.equal(resolveProviderColor(providers[0], providers, accounts), "rgb(142, 211, 255)");
  assert.equal(
    resolveProviderColor({ id: "px", color: "#123456", accountId: "acc" }, providers, accounts),
    "#123456",
  );
  // Unknown account: palette[0] tinted at step 0.
  assert.equal(
    resolveProviderColor({ id: "pz", color: null, accountId: "ghost" }, providers, accounts),
    "rgb(96, 165, 250)",
  );
});

test("paletteColorAt wraps the palette and falls back when empty or negative", () => {
  const palette = [{ value: "#111111" }, { value: "#222222" }];
  assert.equal(paletteColorAt(palette, 0, "#fallback"), "#111111");
  assert.equal(paletteColorAt(palette, 3, "#fallback"), "#222222");
  assert.equal(paletteColorAt([], 0, "#fallback"), "#fallback");
  assert.equal(paletteColorAt(palette, -1, "#fallback"), "#fallback");
});

test("resolvePortfolioColor chains provider, then account, then palette", () => {
  const accounts = [{ id: "acc", color: "#60a5fa" }];
  const providers = [{ id: "prov", color: "#fb7185", accountId: "acc" }];
  const portfolios = [
    { id: "f2", color: null, accountId: "acc", providerId: "prov", sortOrder: 2 },
    { id: "f1", color: null, accountId: "acc", providerId: "prov", sortOrder: 1 },
    { id: "fa", color: null, accountId: "acc", providerId: null, sortOrder: 0 },
    { id: "fu", color: null, accountId: null, providerId: null, sortOrder: 0 },
  ];
  // Provider chain: explicit provider colour, tinted by position among the
  // provider's portfolios (f1 first despite array order).
  assert.equal(
    resolvePortfolioColor(portfolios[1], portfolios, providers, accounts),
    "rgb(251, 113, 133)",
  );
  assert.equal(
    resolvePortfolioColor(portfolios[0], portfolios, providers, accounts),
    portfolioTint("#fb7185", 1),
  );
  // Account chain (no provider): account colour at step 0.
  assert.equal(
    resolvePortfolioColor(portfolios[2], portfolios, providers, accounts),
    "rgb(96, 165, 250)",
  );
  // Unassigned: palette colour by position.
  assert.equal(
    resolvePortfolioColor(portfolios[3], portfolios, providers, accounts),
    PALETTE[0].value,
  );
  // Explicit portfolio colour always wins.
  assert.equal(
    resolvePortfolioColor({ ...portfolios[3], color: "#abcdef" }, portfolios, providers, accounts),
    "#abcdef",
  );
});
