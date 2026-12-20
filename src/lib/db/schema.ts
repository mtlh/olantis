import {
  pgTable,
  text,
  numeric,
  integer,
  primaryKey,
  uniqueIndex,
  index,
  jsonb,
} from "drizzle-orm/pg-core";
import type { DashboardWidget } from "@/lib/dashboards";

/**
 * Money and share counts use `numeric` (unlimited-precision decimal) rather
 * than `real`/`double precision`. Postgres floats are binary approximations:
 * `real` carries only ~7 significant digits, so portfolio totals silently lose
 * pence above ~£100k and weighted-average cost drifts on every recalculation.
 * `numeric` stores exact decimal values. Drizzle maps them to JS `number` via
 * `mode: "number"` so call sites keep doing ordinary arithmetic; the exactness
 * benefit is at the storage/aggregation layer.
 */
const money = (name: string) => numeric(name, { mode: "number" });
const qty = (name: string) => numeric(name, { mode: "number" });

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    color: text("color"),
    /** Optional custom folder glyph (see lib/entity-icons.ts); null = default folder. */
    icon: text("icon"),
    sortOrder: integer("sort_order"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({ userIdIdx: index("accounts_user_id_idx").on(t.userId) }),
);

export const providers = pgTable(
  "providers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
    /** Overrides the fetched brand mark (see lib/entity-icons.ts); null = brand mark. */
    icon: text("icon"),
    sortOrder: integer("sort_order"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({
    userIdIdx: index("providers_user_id_idx").on(t.userId),
    accountIdIdx: index("providers_account_id_idx").on(t.accountId),
  }),
);

export const portfolios = pgTable(
  "portfolios",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    accountId: text("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    providerId: text("provider_id").references(() => providers.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    type: text("type").notNull(),
    color: text("color"),
    sortOrder: integer("sort_order"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({
    userIdIdx: index("portfolios_user_id_idx").on(t.userId),
    accountIdIdx: index("portfolios_account_id_idx").on(t.accountId),
    providerIdIdx: index("portfolios_provider_id_idx").on(t.providerId),
  }),
);

export const userSettings = pgTable("user_settings", {
  userId: text("user_id").primaryKey(),
  currency: text("currency"),
  dateFormat: text("date_format"),
  defaultRange: text("default_range"),
  showTradeMarkers: integer("show_trade_markers"),
  /** Opt-in sidebar section for user-built dashboards; off by default. */
  showCustomDashboards: integer("show_custom_dashboards"),
  updatedAt: integer("updated_at").notNull(),
});

export const fxRates = pgTable(
  "fx_rates",
  {
    currency: text("currency").notNull(),
    date: text("date").notNull(),
    rateToGbp: money("rate_to_gbp").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.currency, t.date] }) }),
);

export const holdings = pgTable(
  "holdings",
  {
    id: text("id").primaryKey(),
    portfolioId: text("portfolio_id").references(() => portfolios.id, { onDelete: "cascade" }),
    providerId: text("provider_id").references(() => providers.id, { onDelete: "cascade" }),
    accountId: text("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    shares: qty("shares").notNull(),
    avgPrice: money("avg_price").notNull(),
    currentPrice: money("current_price").notNull(),
    currency: text("currency"),
    sector: text("sector"),
    purchaseDate: text("purchase_date"),
    exchange: text("exchange"),
    lastRefreshedAt: integer("last_refreshed_at"),
    /** Unix seconds; NULL means the historical series has not been backfilled yet. */
    historyBackfilledAt: integer("history_backfilled_at"),
    /** Failed backfill attempts, so a delisted symbol is retried a few times, not forever. */
    historyBackfillAttempts: integer("history_backfill_attempts").notNull().default(0),
    historyBackfillError: text("history_backfill_error"),
  },
  (t) => ({
    userIdIdx: index("holdings_user_id_idx").on(t.userId),
    portfolioIdIdx: index("holdings_portfolio_id_idx").on(t.portfolioId),
    providerIdIdx: index("holdings_provider_id_idx").on(t.providerId),
    accountIdIdx: index("holdings_account_id_idx").on(t.accountId),
  }),
);

/**
 * `origin` separates values the app actually recorded (cron, client POST, demo
 * seed) from rows reconstructed by the history backfill. Only backfilled rows may
 * be deleted and rebuilt; recorded rows are ground truth and always win on
 * conflict.
 */
export const snapshots = pgTable(
  "snapshots",
  {
    userId: text("user_id").notNull(),
    date: text("date").notNull(),
    value: money("value").notNull(),
    origin: text("origin").notNull().default("recorded"),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.date] }) }),
);

export const portfolioSnapshots = pgTable(
  "portfolio_snapshots",
  {
    userId: text("user_id").notNull(),
    portfolioId: text("portfolio_id")
      .notNull()
      .references(() => portfolios.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    value: money("value").notNull(),
    origin: text("origin").notNull().default("recorded"),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.portfolioId, t.date] }) }),
);

export const holdingSnapshots = pgTable(
  "holding_snapshots",
  {
    userId: text("user_id").notNull(),
    holdingId: text("holding_id")
      .notNull()
      .references(() => holdings.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    value: money("value").notNull(),
    origin: text("origin").notNull().default("recorded"),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.holdingId, t.date] }) }),
);

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    portfolioId: text("portfolio_id").references(() => portfolios.id, { onDelete: "cascade" }),
    holdingId: text("holding_id").references(() => holdings.id, { onDelete: "set null" }),
    symbol: text("symbol").notNull(),
    name: text("name"),
    type: text("type").notNull(),
    shares: qty("shares").notNull(),
    price: money("price").notNull(),
    date: text("date").notNull(),
    note: text("note"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({
    userIdIdx: index("transactions_user_id_idx").on(t.userId),
    portfolioIdIdx: index("transactions_portfolio_id_idx").on(t.portfolioId),
    holdingIdIdx: index("transactions_holding_id_idx").on(t.holdingId),
  }),
);

/**
 * Named retirement plan profiles. A user can keep several what-if profiles
 * ("Retire at 64", "Save £200 more") and one is active at a time; the active
 * profile drives the sidebar, the Retirement page and the dashboard widget.
 * Only user inputs are stored: rates that change with the tax year live in the
 * versioned rulesets (lib/retirement-rules.ts), referenced by `rulesetVersion`,
 * and the State Pension amount is a nullable override (null = full rate from
 * the ruleset), so a tax-year rollover never needs a migration and no derived
 * £ figure can go stale in a row.
 */
export const retirementPlanProfiles = pgTable(
  "retirement_plans",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    isActive: integer("is_active").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    currentAge: integer("current_age").notNull(),
    retireAge: integer("retire_age").notNull(),
    planToAge: integer("plan_to_age").notNull(),
    monthlyContribution: money("monthly_contribution").notNull(),
    growthRate: money("growth_rate").notNull(),
    inflationRate: money("inflation_rate").notNull(),
    withdrawalRate: money("withdrawal_rate").notNull().default(0.04),
    targetIncomeMonthly: money("target_income_monthly"),
    includeStatePension: integer("include_state_pension").notNull().default(1),
    statePensionMonthly: money("state_pension_monthly"),
    rulesetVersion: text("ruleset_version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => ({ userIdIdx: index("retirement_plans_user_id_idx").on(t.userId) }),
);

export const watchlistItems = pgTable(
  "watchlist_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    exchange: text("exchange"),
    currency: text("currency"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({
    userSymbolUnique: uniqueIndex("watchlist_items_user_symbol_unique").on(t.userId, t.symbol),
  }),
);

export const goals = pgTable(
  "goals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    targetValue: money("target_value").notNull(),
    targetDate: text("target_date").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({ userIdIdx: index("goals_user_id_idx").on(t.userId) }),
);

/**
 * User-built dashboards. `widgets` is an ordered, validated layout (see
 * lib/dashboards.ts); it is JSON rather than a child table because a layout is
 * always read and written as one unit and never queried by widget.
 */
export const dashboards = pgTable(
  "dashboards",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    color: text("color"),
    widgets: jsonb("widgets").$type<DashboardWidget[]>().notNull(),
    sortOrder: integer("sort_order"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({ userIdIdx: index("dashboards_user_id_idx").on(t.userId) }),
);

/**
 * Daily closes for the market benchmarks the performance chart compares
 * against. Stored rather than fetched on every render so the series is stable,
 * cheap to read, and can be backfilled from the earliest portfolio date any
 * user has. `price` is the raw exchange close (no dividends), matching the
 * "price only" note on the chart.
 */
export const benchmarkDaily = pgTable(
  "benchmark_daily",
  {
    symbol: text("symbol").notNull(),
    date: text("date").notNull(),
    price: money("price").notNull(),
    currency: text("currency"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.symbol, t.date] }) }),
);

export const quoteDaily = pgTable(
  "quote_daily",
  {
    symbol: text("symbol").notNull(),
    date: text("date").notNull(),
    price: money("price").notNull(),
    currency: text("currency"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.symbol, t.date] }) }),
);
