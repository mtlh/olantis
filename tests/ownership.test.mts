import assert from "node:assert/strict";
import test from "node:test";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/lib/db/schema.ts";
import {
  loadOwnedHolding,
  loadOwnedHoldings,
  ownedHoldingQuery,
  ownedHoldingsQuery,
} from "../src/lib/ownership.ts";

type HoldingRow = typeof schema.holdings.$inferSelect;

function mockDb() {
  return drizzle.mock({ schema });
}

test("ownedHoldingsQuery scopes every ownership path and hides empty positions by default", () => {
  const { sql, params } = ownedHoldingsQuery(mockDb(), "user-1").toSQL();
  assert.match(sql, /"holdings"\."user_id" = \$1/);
  assert.match(
    sql,
    /"holdings"\."portfolio_id" in \(select "id" from "portfolios" where "portfolios"\."user_id" = \$2\)/,
  );
  assert.match(
    sql,
    /"holdings"\."provider_id" in \(select "id" from "providers" where "providers"\."user_id" = \$3\)/,
  );
  assert.match(
    sql,
    /"holdings"\."account_id" in \(select "id" from "accounts" where "accounts"\."user_id" = \$4\)/,
  );
  assert.match(sql, /"holdings"\."shares" > \$5/);
  assert.deepEqual(params, ["user-1", "user-1", "user-1", "user-1", "0"]);
});

test("includeEmpty omits the shares filter", () => {
  const { sql, params } = ownedHoldingsQuery(mockDb(), "user-1", { includeEmpty: true }).toSQL();
  assert.doesNotMatch(sql, /"shares" >/);
  assert.deepEqual(params, ["user-1", "user-1", "user-1", "user-1"]);
});

test("portfolio, provider and account filters each narrow the query", () => {
  const filters: Array<[column: string, filter: Record<string, string>]> = [
    ["portfolio_id", { portfolioId: "pf-1" }],
    ["provider_id", { providerId: "pr-1" }],
    ["account_id", { accountId: "ac-1" }],
  ];
  for (const [column, filter] of filters) {
    const { sql, params } = ownedHoldingsQuery(mockDb(), "user-1", filter).toSQL();
    assert.match(sql, new RegExp(`"holdings"\\."${column}" = \\$\\d+`));
    assert.equal(params.at(-1), Object.values(filter)[0]);
  }
});

test("symbol filters are uppercased", () => {
  const { sql, params } = ownedHoldingsQuery(mockDb(), "user-1", {
    symbol: "voo",
    portfolioId: "pf-1",
    providerId: "pr-1",
    accountId: "ac-1",
  }).toSQL();
  assert.match(sql, /"holdings"\."symbol" = \$\d+/);
  assert.deepEqual(params.slice(-4), ["pf-1", "pr-1", "ac-1", "VOO"]);
});

test("ownedHoldingQuery scopes one holding to the owner and limits to one row", () => {
  const { sql, params } = ownedHoldingQuery(mockDb(), "user-1", "holding-1").toSQL();
  assert.match(sql, /"holdings"\."id" = \$1/);
  assert.match(sql, /"holdings"\."user_id" = \$2/);
  assert.match(sql, /"portfolios" where "portfolios"\."user_id" = \$3/);
  assert.match(sql, /"providers" where "providers"\."user_id" = \$4/);
  assert.match(sql, /"accounts" where "accounts"\."user_id" = \$5/);
  assert.match(sql, /limit \$6$/);
  assert.deepEqual(params, ["holding-1", "user-1", "user-1", "user-1", "user-1", 1]);
});

const THE_ROW: HoldingRow = {
  id: "holding-1",
  portfolioId: "pf-1",
  providerId: null,
  accountId: null,
  userId: "user-1",
  symbol: "VWRL",
  name: "Vanguard FTSE All-World",
  shares: 4,
  avgPrice: 80,
  currentPrice: 100,
  currency: "GBP",
  sector: null,
  purchaseDate: "2025-01-01",
  exchange: "LSE",
  lastRefreshedAt: null,
  historyBackfilledAt: null,
  historyBackfillAttempts: 0,
  historyBackfillError: null,
};

function fakeChainDb(rows: HoldingRow[]) {
  let limitCalls = 0;
  type Chain = {
    from: () => Chain;
    where: (condition: unknown) => Chain;
    limit: (count: number) => Chain;
    then: <TResult1 = HoldingRow[], TResult2 = never>(
      onfulfilled?: ((value: HoldingRow[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise<TResult1 | TResult2>;
  };
  const chain: Chain = {
    from: () => chain,
    where: () => chain,
    limit: () => {
      limitCalls += 1;
      return chain;
    },
    then: (onfulfilled, onrejected) => Promise.resolve(rows).then(onfulfilled, onrejected),
  };
  const db = mockDb();
  Object.assign(db, {
    select: (_fields?: unknown) => chain,
  });
  return { db, limitCalls: () => limitCalls };
}

test("loadOwnedHoldings returns the scoped rows from the query", async () => {
  const { db } = fakeChainDb([THE_ROW]);
  const rows = await loadOwnedHoldings(db, "user-1");
  assert.deepEqual(rows, [THE_ROW]);
});

test("loadOwnedHolding returns the first row and undefined when missing", async () => {
  const found = fakeChainDb([THE_ROW]);
  assert.deepEqual(await loadOwnedHolding(found.db, "user-1", "holding-1"), THE_ROW);
  assert.equal(found.limitCalls(), 1);

  const missing = fakeChainDb([]);
  assert.equal(await loadOwnedHolding(missing.db, "user-1", "holding-1"), undefined);
  assert.equal(missing.limitCalls(), 1);
});
