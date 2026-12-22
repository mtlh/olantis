import assert from "node:assert/strict";
import test from "node:test";
import type { ApiJsonInit } from "../src/lib/api-client.ts";
import { DEFAULT_SETTINGS } from "../src/lib/settings.ts";
import {
  createWorkspaceStore,
  type WorkspaceRequest,
  type WorkspaceStore,
} from "../src/lib/workspace-store.ts";
import type {
  Account,
  Goal,
  Holding,
  Portfolio,
  Provider,
  WorkspaceSeed,
} from "../src/lib/workspace-store-core.ts";

type RecordedCall = { input: string; init?: ApiJsonInit };

function makeRequest(handler: (input: string, init?: ApiJsonInit) => unknown): {
  request: WorkspaceRequest;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const request: WorkspaceRequest = (input, init) => {
    calls.push({ input, init });
    return Promise.resolve(handler(input, init));
  };
  return { request, calls };
}

function parseBody(body: BodyInit | null | undefined): unknown {
  return typeof body === "string" ? (JSON.parse(body) as unknown) : null;
}

const accountRows: Account[] = [
  { id: "a1", name: "ISA", color: "#111111", icon: null, sortOrder: 1 },
  { id: "a2", name: "Pension", color: null, icon: "bank", sortOrder: 0 },
];
const providerRows: Provider[] = [
  { id: "pr1", name: "Broker", color: null, icon: null, accountId: "a1", sortOrder: 0 },
];
const holding1: Holding = {
  id: "h1",
  symbol: "VWRL",
  name: "Vanguard FTSE All-World",
  shares: 10,
  avgPrice: 80,
  currentPrice: 100,
  currency: "GBP",
  purchaseDate: "2025-01-01",
  portfolioId: "p1",
  accountId: "a1",
};
const holding2: Holding = {
  id: "h2",
  symbol: "CASH",
  name: "Cash",
  shares: 500,
  avgPrice: 1,
  currentPrice: 1,
  currency: "GBP",
  purchaseDate: "2025-01-02",
  portfolioId: "p2",
};
const directHolding: Holding = {
  id: "hd",
  symbol: "MSFT",
  name: "Microsoft",
  shares: 2,
  avgPrice: 300,
  currentPrice: 350,
  currency: "USD",
  purchaseDate: "2025-02-01",
  portfolioId: null,
  accountId: "a1",
};
const portfolioRows: Portfolio[] = [
  {
    id: "p1",
    name: "Growth",
    type: "live",
    accountId: "a1",
    providerId: "pr1",
    color: "#222222",
    sortOrder: 0,
    holdings: [holding1],
  },
  {
    id: "p2",
    name: "Savings",
    type: "manual",
    accountId: "a1",
    providerId: null,
    color: null,
    sortOrder: 1,
    holdings: [holding2],
  },
];
const goalRows: Goal[] = [
  { id: "g1", name: "House deposit", targetValue: 50000, targetDate: "2030-01-01" },
];

function makeSeed(overrides: Partial<WorkspaceSeed> = {}): WorkspaceSeed {
  return {
    accounts: accountRows,
    providers: providerRows,
    portfolios: portfolioRows,
    holdings: [holding1, directHolding],
    settings: { currency: "GBP", showTradeMarkers: 1 },
    fx: { date: "2026-01-02", rates: { USD: 0.8 } },
    goals: goalRows,
    ...overrides,
  };
}

function noRequest(): WorkspaceStore {
  return createWorkspaceStore(makeSeed(), () => Promise.resolve({}));
}

test("seeding from bootstrap normalizes portfolios, holdings, settings and goals", () => {
  const state = noRequest().getState();
  assert.deepEqual(
    state.accounts.map((account) => account.id),
    ["a1", "a2"],
  );
  assert.deepEqual(
    state.providers.map((provider) => provider.id),
    ["pr1"],
  );
  // Canonical portfolio records never carry nested holdings.
  assert.deepEqual(
    state.portfolioRecords.map((record) => record.id),
    ["p1", "p2"],
  );
  assert.equal("holdings" in state.portfolioRecords[0], false);
  // Flat seed holdings win, nested-only holdings are folded in, duplicates collapse.
  assert.deepEqual(
    state.holdings.map((holding) => holding.id),
    ["h1", "hd", "h2"],
  );
  assert.deepEqual(
    state.portfolios[0].holdings.map((holding) => holding.id),
    ["h1"],
  );
  assert.deepEqual(
    state.portfolios[1].holdings.map((holding) => holding.id),
    ["h2"],
  );
  assert.equal(state.settings.currency, "GBP");
  assert.equal(state.settings.fxDate, "2026-01-02");
  assert.equal(state.settings.fxRates.USD, 0.8);
  assert.equal(state.settings.fxRates.GBP, 1);
  assert.deepEqual(state.goals, goalRows);
  assert.equal(state.status.accounts.ready, true);
  assert.equal(state.status.portfolios.ready, true);
  assert.equal(state.status.holdings.ready, true);
  assert.equal(state.status.settings.ready, true);
});

test("a missing bootstrap seeds unready empty state and fetchable goals", () => {
  const state = createWorkspaceStore(null).getState();
  assert.deepEqual(state.accounts, []);
  assert.deepEqual(state.providers, []);
  assert.deepEqual(state.portfolios, []);
  assert.deepEqual(state.holdings, []);
  assert.deepEqual(state.settings, DEFAULT_SETTINGS);
  assert.equal(state.goals, null);
  assert.equal(state.status.accounts.ready, false);
  assert.equal(state.status.portfolios.ready, false);
  assert.equal(state.status.holdings.ready, false);
  assert.equal(state.status.settings.ready, false);
});

test("a bootstrap goals array (even empty) counts as loaded", () => {
  const state = createWorkspaceStore(makeSeed({ goals: [] })).getState();
  assert.deepEqual(state.goals, []);
});

test("applyOrder stamps canonical sortOrder on the addressed rows", () => {
  const store = noRequest();
  store.actions.applyOrder("accounts", ["a2", "a1"]);
  assert.equal(store.getState().accounts.find((row) => row.id === "a2")?.sortOrder, 0);
  assert.equal(store.getState().accounts.find((row) => row.id === "a1")?.sortOrder, 1);

  store.actions.applyOrder("portfolios", ["p2", "p1"]);
  assert.equal(store.getState().portfolioRecords.find((row) => row.id === "p2")?.sortOrder, 0);
  assert.equal(store.getState().portfolios.find((row) => row.id === "p1")?.sortOrder, 1);

  // Rolling back with the previous order restores the original sortOrder.
  store.actions.applyOrder("accounts", ["a1", "a2"]);
  assert.equal(store.getState().accounts.find((row) => row.id === "a1")?.sortOrder, 0);
});

test("row patches update the canonical row for every consumer", async () => {
  const { request, calls } = makeRequest((input, init) => {
    if (input === "/api/accounts" && init?.method === "POST") return { id: "a1" };
    if (input === "/api/providers" && init?.method === "POST") return { id: "pr1" };
    if (input === "/api/portfolios" && init?.method === "POST") return { id: "p1" };
    return {};
  });
  const store = createWorkspaceStore(makeSeed(), request);

  await store.actions.renameAccount("a1", "Stocks & Shares", "#abcdef");
  assert.equal(store.getState().accounts[0].name, "Stocks & Shares");
  assert.equal(store.getState().accounts[0].color, "#abcdef");
  assert.equal(store.getState().accounts[1].name, "Pension");

  await store.actions.setAccountIcon("a1", "wallet");
  assert.equal(store.getState().accounts[0].icon, "wallet");
  assert.deepEqual(parseBody(calls.at(-1)?.init?.body), { id: "a1", icon: "wallet" });

  await store.actions.renameProvider("pr1", "New Broker");
  assert.equal(store.getState().providers[0].name, "New Broker");
  assert.equal(store.getState().providers[0].accountId, "a1");

  await store.actions.setPortfolioColor("p1", "#123456");
  assert.equal(store.getState().portfolios[0].color, "#123456");
  assert.equal(store.getState().portfolioRecords[0].color, "#123456");
});

test("setHoldings re-derives nested portfolios and keeps canonical holdings unique", () => {
  const store = noRequest();
  store.actions.setHoldings((previous) =>
    previous
      .filter((holding) => holding.id !== "h2")
      .map((holding) => (holding.id === "h1" ? { ...holding, shares: 12 } : holding)),
  );
  const state = store.getState();
  assert.deepEqual(
    state.holdings.map((holding) => holding.id),
    ["h1", "hd"],
  );
  assert.equal(state.portfolios[0].holdings[0].shares, 12);
  assert.deepEqual(state.portfolios[1].holdings, []);

  // Functional setPortfolios interprets the nested view and updates both hooks.
  store.actions.setPortfolios((previous) =>
    previous.map((portfolio) =>
      portfolio.id === "p1"
        ? {
            ...portfolio,
            name: "Growth ISA",
            holdings: [...portfolio.holdings, { ...holding2, portfolioId: "p1" }],
          }
        : portfolio,
    ),
  );
  const next = store.getState();
  assert.equal(next.portfolios[0].name, "Growth ISA");
  assert.equal(next.portfolioRecords[0].name, "Growth ISA");
  assert.deepEqual(
    next.portfolios[0].holdings.map((holding) => holding.id),
    ["h1", "h2"],
  );
  assert.deepEqual(
    next.holdings.map((holding) => holding.id),
    ["h1", "hd", "h2"],
  );
});

test("refreshPortfolios keeps direct holdings while replacing portfolio holdings", async () => {
  const { request } = makeRequest((input) => {
    if (input === "/api/portfolios") {
      return [
        {
          ...portfolioRows[0],
          holdings: [
            { ...holding1, shares: 15 },
            { ...holding2, id: "h3", portfolioId: "p1", symbol: "BND" },
          ],
        },
      ];
    }
    return {};
  });
  const store = createWorkspaceStore(makeSeed(), request);
  await store.actions.refreshPortfolios();
  const state = store.getState();
  assert.deepEqual(
    state.portfolioRecords.map((record) => record.id),
    ["p1"],
  );
  // Direct holding survives; stale portfolio holding h2 is gone; h1 is updated.
  assert.deepEqual(
    state.holdings.map((holding) => holding.id),
    ["h1", "hd", "h3"],
  );
  assert.equal(state.portfolios[0].holdings.length, 2);
  assert.equal(state.portfolios[0].holdings[0].shares, 15);
  assert.equal(state.status.portfolios.error, null);
});

test("updatePrices applies echoed rows to canonical and nested holdings", async () => {
  const { request } = makeRequest((input, init) => {
    if (input === "/api/holdings" && init?.method === "PATCH") {
      return { holdings: [{ ...holding1, currentPrice: 111 }] };
    }
    return {};
  });
  const store = createWorkspaceStore(makeSeed(), request);
  const touched = await store.actions.updatePrices({ VWRL: { price: 111, currency: "GBP" } });
  assert.equal(touched.length, 1);
  assert.equal(store.getState().holdings.find((holding) => holding.id === "h1")?.currentPrice, 111);
  assert.equal(store.getState().portfolios[0].holdings[0].currentPrice, 111);
  assert.equal(store.getState().holdings.find((holding) => holding.id === "hd")?.currentPrice, 350);
});

test("settings save is optimistic across subscribers and rolls back on failure", async () => {
  const { request } = makeRequest((input) => {
    if (input === "/api/settings") return Promise.reject(new Error("network down"));
    return {};
  });
  const store = createWorkspaceStore(makeSeed(), request);
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });

  const pending = store.actions.saveSettings({ currency: "USD", showCustomDashboards: true });
  // Published synchronously before the request resolves.
  assert.equal(store.getState().settings.currency, "USD");
  assert.equal(store.getState().settings.showCustomDashboards, true);
  assert.equal(notifications, 1);

  await assert.rejects(pending, /network down/);
  assert.equal(store.getState().settings.currency, "GBP");
  assert.equal(store.getState().settings.showCustomDashboards, false);
  assert.equal(notifications, 2);
});

test("settings save posts the API body then reconciles with /api/settings and /api/fx", async () => {
  const { request, calls } = makeRequest((input, init) => {
    if (input === "/api/settings") {
      if (init?.method === "POST") return {};
      return {
        currency: "EUR",
        dateFormat: "en-US",
        defaultRange: "3M",
        showTradeMarkers: 0,
        showCustomDashboards: 1,
      };
    }
    if (input === "/api/fx") return { date: "2026-03-04", rates: { USD: 0.9 } };
    return {};
  });
  const store = createWorkspaceStore(makeSeed(), request);
  await store.actions.saveSettings({
    currency: "EUR",
    showTradeMarkers: false,
    showCustomDashboards: true,
  });
  const post = calls.find((call) => call.input === "/api/settings" && call.init?.method === "POST");
  assert.deepEqual(parseBody(post?.init?.body), {
    currency: "EUR",
    showTradeMarkers: 0,
    showCustomDashboards: 1,
  });
  assert.equal(
    calls.some((call) => call.input === "/api/fx"),
    true,
  );
  const settings = store.getState().settings;
  assert.equal(settings.currency, "EUR");
  assert.equal(settings.dateFormat, "en-US");
  assert.equal(settings.defaultRange, "3M");
  assert.equal(settings.showTradeMarkers, false);
  assert.equal(settings.showCustomDashboards, true);
  assert.equal(settings.fxRates.USD, 0.9);
  assert.equal(settings.fxRates.GBP, 1);
  assert.equal(settings.fxDate, "2026-03-04");
  assert.equal(store.getState().status.settings.ready, true);
});

test("goals updates dedupe identical lists and can seed the fallback fetch", () => {
  const store = createWorkspaceStore(makeSeed({ goals: undefined }), () => Promise.resolve({}));
  assert.equal(store.getState().goals, null);
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });
  store.actions.setGoals(goalRows);
  assert.equal(notifications, 1);
  assert.deepEqual(store.getState().goals, goalRows);

  store.actions.setGoals((previous) => [...(previous ?? []), { ...goalRows[0], id: "g2" }]);
  assert.equal(store.getState().goals?.length, 2);
  assert.equal(notifications, 2);

  // Same values in a new array are a no-op, matching the old goals-store guard.
  store.actions.setGoals(store.getState().goals ?? []);
  assert.equal(notifications, 2);
});
