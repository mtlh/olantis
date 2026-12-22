import assert from "node:assert/strict";
import test from "node:test";
import {
  accountIdForHolding,
  accountIdForPortfolio,
  buildAccountTotals,
  buildPortfolioValuations,
  filterTreeAccounts,
  filterTreePortfolios,
  latestPortfolioRefreshTimestamp,
  matchesPortfolioQuery,
  portfolioContextLabel,
  resolveSelectedTreePath,
  validateEntityName,
} from "../src/lib/sidebar-tree.ts";
import { createSearchQuery } from "../src/lib/search.ts";
import type { Account, Holding, Portfolio, Provider } from "../src/lib/workspace-store-core.ts";

const accounts: Account[] = [
  { id: "acc-1", name: "Household", color: null, icon: null, sortOrder: 1 },
  { id: "acc-2", name: "ISA", color: "#fff", icon: null, sortOrder: 0 },
];

const providers: Provider[] = [
  {
    id: "prov-1",
    name: "Vanguard",
    color: null,
    icon: null,
    accountId: "acc-1",
    sortOrder: 0,
  },
];

const holding = (overrides: Partial<Holding>): Holding => ({
  id: "h-1",
  symbol: "VWRP",
  name: "Vanguard FTSE All-World",
  shares: 10,
  avgPrice: 100,
  currentPrice: 120,
  currency: "GBP",
  purchaseDate: "2026-01-01",
  ...overrides,
});

const portfolios: Portfolio[] = [
  {
    id: "p-1",
    name: "Pension",
    type: "live",
    accountId: null,
    providerId: "prov-1",
    color: null,
    sortOrder: 2,
    holdings: [holding({ id: "h-1", portfolioId: "p-1", lastRefreshedAt: 100 })],
  },
  {
    id: "p-2",
    name: "GIA",
    type: "live",
    accountId: "acc-2",
    providerId: null,
    color: null,
    sortOrder: 1,
    holdings: [
      holding({
        id: "h-2",
        symbol: "MSFT",
        name: "Microsoft",
        portfolioId: "p-2",
        shares: 2,
        currentPrice: 300,
        lastRefreshedAt: 250,
      }),
    ],
  },
  {
    id: "p-3",
    name: "Loose",
    type: "manual",
    accountId: null,
    providerId: null,
    color: null,
    sortOrder: 0,
    holdings: [],
  },
];

const directHoldings: Holding[] = [
  holding({
    id: "d-1",
    symbol: "AAPL",
    name: "Apple",
    accountId: "acc-1",
    shares: 1,
    currentPrice: 200,
  }),
  holding({
    id: "d-2",
    symbol: "CASH",
    name: "Cash",
    portfolioId: "p-2",
    shares: 5,
    currentPrice: 1,
  }),
];

test("account resolution inherits the provider account when present", () => {
  const providerById = new Map(providers.map((p) => [p.id, p]));
  assert.equal(accountIdForPortfolio(portfolios[0], providerById), "acc-1");
  assert.equal(accountIdForPortfolio(portfolios[1], providerById), "acc-2");
  assert.equal(accountIdForPortfolio(portfolios[2], providerById), null);
  assert.equal(
    accountIdForHolding(holding({ providerId: "prov-1", accountId: "acc-2" }), providerById),
    "acc-1",
  );
  assert.equal(accountIdForHolding(holding({ accountId: "acc-2" }), providerById), "acc-2");
});

test("portfolio context label prefers provider, then direct, then unassigned", () => {
  const providerById = new Map(providers.map((p) => [p.id, p]));
  assert.equal(portfolioContextLabel(portfolios[0], providerById), "Vanguard");
  assert.equal(portfolioContextLabel(portfolios[1], providerById), "Direct portfolio");
  assert.equal(portfolioContextLabel(portfolios[2], providerById), "Unassigned");
});

test("portfolio matching covers context and holdings", () => {
  const providerById = new Map(providers.map((p) => [p.id, p]));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  assert.equal(
    matchesPortfolioQuery(portfolios[0], createSearchQuery("vanguard"), providerById, accountById),
    true,
  );
  assert.equal(
    matchesPortfolioQuery(portfolios[0], createSearchQuery("household"), providerById, accountById),
    true,
  );
  assert.equal(
    matchesPortfolioQuery(portfolios[1], createSearchQuery("msft"), providerById, accountById),
    true,
  );
  assert.equal(
    matchesPortfolioQuery(portfolios[1], createSearchQuery("vwrp"), providerById, accountById),
    false,
  );
});

test("tree filtering keeps accounts matched by name, portfolio or direct holding", () => {
  const providerById = new Map(providers.map((p) => [p.id, p]));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const search = createSearchQuery("household");
  const filtered = filterTreeAccounts({
    accounts,
    portfolios,
    directHoldings,
    search,
    providerById,
    accountById,
  });
  assert.deepEqual(
    filtered.map((a) => a.id),
    ["acc-1"],
  );

  const filteredByHolding = filterTreeAccounts({
    accounts,
    portfolios,
    directHoldings,
    search: createSearchQuery("aapl"),
    providerById,
    accountById,
  });
  assert.deepEqual(
    filteredByHolding.map((a) => a.id),
    ["acc-1"],
  );
});

test("portfolio filtering respects the search and showAll flag", () => {
  const providerById = new Map(providers.map((p) => [p.id, p]));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const all = filterTreePortfolios(portfolios, {
    search: createSearchQuery(""),
    providerById,
    accountById,
  });
  assert.deepEqual(
    all.map((p) => p.id),
    ["p-3", "p-2", "p-1"],
  );
  const matched = filterTreePortfolios(portfolios, {
    search: createSearchQuery("vanguard"),
    providerById,
    accountById,
  });
  assert.deepEqual(
    matched.map((p) => p.id),
    ["p-1"],
  );
  const showAll = filterTreePortfolios(portfolios, {
    search: createSearchQuery("vanguard"),
    providerById,
    accountById,
    showAll: true,
  });
  assert.equal(showAll.length, 3);
});

test("valuations and account totals follow holding values", () => {
  const valuations = buildPortfolioValuations(portfolios, {});
  assert.equal(valuations.get("p-1")?.total, 1200);
  assert.equal(valuations.get("p-2")?.total, 600);
  assert.deepEqual(
    valuations.get("p-1")?.holdings.map((h) => h.id),
    ["h-1"],
  );

  const providerById = new Map(providers.map((p) => [p.id, p]));
  const totals = buildAccountTotals({
    accounts,
    portfolios,
    directHoldings,
    portfolioValuations: valuations,
    providerById,
    fxRates: {},
  });
  assert.equal(totals.get("acc-1"), 1200 + 200);
  assert.equal(totals.get("acc-2"), 600);
});

test("selected path resolves holding, portfolio and provider drill-downs", () => {
  const providerById = new Map(providers.map((p) => [p.id, p]));
  const base = {
    portfolios,
    directHoldings,
    activeId: null,
    providerById,
  };
  assert.deepEqual(resolveSelectedTreePath({ ...base, activeHoldingId: "h-1" }), {
    accountId: "acc-1",
    providerId: "prov-1",
    portfolioId: "p-1",
  });
  assert.deepEqual(resolveSelectedTreePath({ ...base, activeHoldingId: "d-1" }), {
    accountId: "acc-1",
    providerId: null,
    portfolioId: null,
  });
  assert.deepEqual(resolveSelectedTreePath({ ...base, activeId: "p-1" }), {
    accountId: "acc-1",
    providerId: "prov-1",
    portfolioId: "p-1",
  });
  assert.deepEqual(
    resolveSelectedTreePath({ ...base, activeProviderId: "prov-1", activeAccountId: "acc-2" }),
    { accountId: "acc-1", providerId: "prov-1", portfolioId: null },
  );
  assert.deepEqual(resolveSelectedTreePath({ ...base, activeAccountId: "acc-2" }), {
    accountId: "acc-2",
    providerId: null,
    portfolioId: null,
  });
});

test("refresh timestamp only looks at portfolio holdings", () => {
  assert.equal(latestPortfolioRefreshTimestamp(portfolios), 250);
  assert.equal(latestPortfolioRefreshTimestamp([]), null);
  assert.equal(latestPortfolioRefreshTimestamp([{ ...portfolios[2], holdings: [] }]), null);
});

test("entity name validation requires two non-space characters", () => {
  assert.equal(validateEntityName("a"), "Min 2 characters");
  assert.equal(validateEntityName(" a "), "Min 2 characters");
  assert.equal(validateEntityName("ab"), "");
});
