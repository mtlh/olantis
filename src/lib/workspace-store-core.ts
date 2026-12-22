// Pure state model for the authenticated workspace. Kept free of React and of
// the `@/` alias so the node test runner can load it directly (see settings.ts).
import { withDefaultFxRates, type FxRates } from "./format.ts";
import { DEFAULT_SETTINGS, normalizeSettings, type AppSettings } from "./settings.ts";

export type Holding = {
  id: string;
  symbol: string;
  name: string;
  shares: number;
  avgPrice: number;
  currentPrice: number;
  currency: string;
  sector?: string | null;
  purchaseDate: string;
  exchange?: string;
  portfolioId?: string | null;
  providerId?: string | null;
  accountId?: string | null;
  userId?: string | null;
  lastRefreshedAt?: number | null;
};
export type Portfolio = {
  id: string;
  name: string;
  type: "live" | "manual";
  accountId: string | null;
  providerId: string | null;
  color: string | null;
  sortOrder?: number | null;
  holdings: Holding[];
  userId?: string;
  createdAt?: number;
};
/** Canonical portfolio row; holdings live once in the flat canonical list. */
export type PortfolioRecord = Omit<Portfolio, "holdings">;
export type Account = {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  sortOrder?: number | null;
  userId?: string;
  createdAt?: number;
};
export type Provider = {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  accountId: string;
  sortOrder?: number | null;
  userId?: string;
  createdAt?: number;
};
export type Goal = { id: string; name: string; targetValue: number; targetDate: string };

export type WorkspaceOrderTable = "accounts" | "providers" | "portfolios";
export type WorkspaceRowPatch = {
  name?: string;
  color?: string | null;
  icon?: string | null;
};

/** The bootstrap fields the store seeds from (the full bootstrap is a superset). */
export type WorkspaceSeed = {
  accounts: Account[];
  providers: Provider[];
  portfolios: Portfolio[];
  holdings: Holding[];
  settings: Record<string, unknown>;
  fx: { date: string | null; rates: FxRates };
  goals?: Goal[];
};

export type WorkspaceSliceStatus = { ready: boolean; error: string | null };

export type WorkspaceState = {
  accounts: Account[];
  providers: Provider[];
  portfolioRecords: PortfolioRecord[];
  /** Canonical by id; includes direct holdings (portfolioId null/undefined). */
  holdings: Holding[];
  /** Derived from portfolioRecords + holdings; cached on the state object. */
  portfolios: Portfolio[];
  settings: AppSettings;
  /** Null until the bootstrap or GoalPanel's /api/goals fallback supplies them. */
  goals: Goal[] | null;
  status: {
    accounts: WorkspaceSliceStatus;
    providers: { ready: boolean };
    portfolios: WorkspaceSliceStatus;
    holdings: WorkspaceSliceStatus;
    settings: { ready: boolean };
  };
};

export type SetStateAction<T> = T | ((previous: T) => T);

function stripHoldings(portfolio: Portfolio): PortfolioRecord {
  const { holdings: _holdings, ...record } = portfolio;
  return record;
}

function groupHoldings(holdings: readonly Holding[]): Map<string, Holding[]> {
  const byPortfolio = new Map<string, Holding[]>();
  for (const holding of holdings) {
    if (!holding.portfolioId) continue;
    const list = byPortfolio.get(holding.portfolioId) ?? [];
    list.push(holding);
    byPortfolio.set(holding.portfolioId, list);
  }
  return byPortfolio;
}

/** Build the nested Portfolio.holdings view consumers expect from canonical state. */
export function derivePortfolios(
  records: readonly PortfolioRecord[],
  holdings: readonly Holding[],
): Portfolio[] {
  const byPortfolio = groupHoldings(holdings);
  return records.map((record) => ({
    ...record,
    holdings: byPortfolio.get(record.id) ?? [],
  }));
}

function dedupeHoldings(pools: ReadonlyArray<readonly Holding[]>): Holding[] {
  const byId = new Map<string, Holding>();
  for (const pool of pools) {
    for (const holding of pool) {
      if (!byId.has(holding.id)) byId.set(holding.id, holding);
    }
  }
  return Array.from(byId.values());
}

function splitPortfolios(portfolios: readonly Portfolio[]): {
  records: PortfolioRecord[];
  nested: Holding[];
} {
  return {
    records: portfolios.map(stripHoldings),
    nested: dedupeHoldings(portfolios.map((portfolio) => portfolio.holdings)),
  };
}

/**
 * Merge portfolio-held rows from a portfolio snapshot while keeping direct
 * holdings and preserving the canonical order of rows that still exist.
 */
function mergePortfolioHoldings(
  previous: readonly Holding[],
  nested: readonly Holding[],
): Holding[] {
  const nestedById = new Map(nested.map((holding) => [holding.id, holding]));
  const used = new Set<string>();
  const next: Holding[] = [];
  for (const holding of previous) {
    const replacement = nestedById.get(holding.id);
    if (replacement) {
      next.push(replacement);
      used.add(holding.id);
      continue;
    }
    if (holding.portfolioId == null) next.push(holding);
  }
  for (const holding of nested) {
    if (!used.has(holding.id)) next.push(holding);
  }
  return next;
}

function seedSettings(seed: WorkspaceSeed | null): { settings: AppSettings; ready: boolean } {
  if (!seed) return { settings: DEFAULT_SETTINGS, ready: false };
  return {
    settings: {
      ...normalizeSettings(seed.settings),
      fxRates: withDefaultFxRates(seed.fx.rates),
      fxDate: seed.fx.date,
    },
    ready: true,
  };
}

export function createWorkspaceState(seed: WorkspaceSeed | null): WorkspaceState {
  const portfolioRecords = (seed?.portfolios ?? []).map(stripHoldings);
  const holdings = seed
    ? dedupeHoldings([seed.holdings, ...seed.portfolios.map((portfolio) => portfolio.holdings)])
    : [];
  const seeded = seedSettings(seed);
  return {
    accounts: seed ? [...seed.accounts] : [],
    providers: seed ? [...seed.providers] : [],
    portfolioRecords,
    holdings,
    portfolios: derivePortfolios(portfolioRecords, holdings),
    settings: seeded.settings,
    // An empty bootstrap goals array still means "loaded, no goals"; only an
    // absent field stays null so GoalPanel fetches /api/goals.
    goals: seed?.goals ? [...seed.goals] : null,
    status: {
      accounts: { ready: Boolean(seed), error: null },
      providers: { ready: Boolean(seed) },
      portfolios: { ready: Boolean(seed), error: null },
      holdings: { ready: Boolean(seed), error: null },
      settings: { ready: seeded.ready },
    },
  };
}

/** Accepts a reorder by stamping sortOrder on the rows it lists. */
export function applyRowOrder<T extends { id: string; sortOrder?: number | null }>(
  rows: T[],
  ids: readonly string[],
): T[] {
  if (ids.length === 0) return rows;
  const order = new Map(ids.map((id, index) => [id, index]));
  const next = rows.map((row) => {
    const sortOrder = order.get(row.id);
    if (sortOrder === undefined || sortOrder === row.sortOrder) return row;
    return { ...row, sortOrder };
  });
  return next.some((row, index) => row !== rows[index]) ? next : rows;
}

/** Applies a row edit (name/color/icon) in place of ids; reuses untouched rows. */
export function patchRow<T extends { id: string }>(rows: T[], id: string, patch: Partial<T>): T[] {
  const next = rows.map((row) => {
    if (row.id !== id) return row;
    return { ...row, ...patch };
  });
  return next.some((row, index) => row !== rows[index]) ? next : rows;
}

export function withAccounts(state: WorkspaceState, accounts: Account[]): WorkspaceState {
  return accounts === state.accounts ? state : { ...state, accounts };
}

export function withProviders(state: WorkspaceState, providers: Provider[]): WorkspaceState {
  return providers === state.providers ? state : { ...state, providers };
}

export function withPortfolioRecords(
  state: WorkspaceState,
  portfolioRecords: PortfolioRecord[],
): WorkspaceState {
  if (portfolioRecords === state.portfolioRecords) return state;
  return {
    ...state,
    portfolioRecords,
    portfolios: derivePortfolios(portfolioRecords, state.holdings),
  };
}

export function withHoldings(state: WorkspaceState, holdings: Holding[]): WorkspaceState {
  if (holdings === state.holdings) return state;
  return {
    ...state,
    holdings,
    portfolios: derivePortfolios(state.portfolioRecords, holdings),
  };
}

/**
 * Replace portfolios and their nested holdings from /api/portfolios while
 * keeping direct holdings (which that route never returns) intact.
 */
export function replacePortfoliosFromApi(
  state: WorkspaceState,
  portfolios: readonly Portfolio[],
): WorkspaceState {
  const { records, nested } = splitPortfolios(portfolios);
  const holdings = mergePortfolioHoldings(state.holdings, nested);
  return {
    ...state,
    portfolioRecords: records,
    holdings,
    portfolios: derivePortfolios(records, holdings),
  };
}

/** Replace all canonical holdings from /api/holdings; portfolios re-derive. */
export function replaceHoldingsFromApi(
  state: WorkspaceState,
  holdings: readonly Holding[],
): WorkspaceState {
  const canonical = [...holdings];
  return {
    ...state,
    holdings: canonical,
    portfolios: derivePortfolios(state.portfolioRecords, canonical),
  };
}

export function applySetAccounts(
  state: WorkspaceState,
  update: SetStateAction<Account[]>,
): WorkspaceState {
  const accounts = typeof update === "function" ? update(state.accounts) : update;
  return withAccounts(state, accounts);
}

export function applySetProviders(
  state: WorkspaceState,
  update: SetStateAction<Provider[]>,
): WorkspaceState {
  const providers = typeof update === "function" ? update(state.providers) : update;
  return withProviders(state, providers);
}

export function applySetHoldings(
  state: WorkspaceState,
  update: SetStateAction<Holding[]>,
): WorkspaceState {
  const holdings = typeof update === "function" ? update(state.holdings) : update;
  return withHoldings(state, holdings);
}

/**
 * Backwards-compatible functional setter for the derived Portfolio[] view.
 * Portfolio-held rows become canonical again (direct holdings stay put), so a
 * caller that edits nested holdings updates both hooks at once.
 */
export function applySetPortfolios(
  state: WorkspaceState,
  update: SetStateAction<Portfolio[]>,
): WorkspaceState {
  const previous = state.portfolios;
  const portfolios = typeof update === "function" ? update(previous) : update;
  if (portfolios === previous) return state;
  const { records, nested } = splitPortfolios(portfolios);
  const holdings = mergePortfolioHoldings(state.holdings, nested);
  return {
    ...state,
    portfolioRecords: records,
    holdings,
    portfolios: derivePortfolios(records, holdings),
  };
}

/** Patch the existing canonical holding rows with rows echoed by PATCH /holdings. */
export function mergeHoldingUpdates(holdings: Holding[], touched: readonly Holding[]): Holding[] {
  if (touched.length === 0) return holdings;
  const byId = new Map(touched.map((holding) => [holding.id, holding]));
  const next = holdings.map((holding) => byId.get(holding.id) ?? holding);
  return next.some((holding, index) => holding !== holdings[index]) ? next : holdings;
}

export function sameGoals(a: readonly Goal[], b: readonly Goal[]): boolean {
  return (
    a.length === b.length &&
    a.every((goal, index) => {
      const other = b[index];
      return (
        goal.id === other.id &&
        goal.name === other.name &&
        goal.targetValue === other.targetValue &&
        goal.targetDate === other.targetDate
      );
    })
  );
}

export function resolveGoalsUpdate(
  current: Goal[] | null,
  update: Goal[] | ((previous: Goal[] | null) => Goal[]),
): Goal[] | null {
  const next = typeof update === "function" ? update(current) : update;
  if (current !== null && sameGoals(current, next)) return current;
  return next;
}

export type SettingsSave = {
  body: Record<string, unknown>;
  settings: Partial<AppSettings>;
};

/** Translate the supported settings patch into the API body and optimistic state. */
export function buildSettingsSave(patch: Partial<AppSettings>): SettingsSave {
  const body: Record<string, unknown> = {};
  const settings: Partial<AppSettings> = {};
  if (patch.currency !== undefined) {
    body.currency = patch.currency;
    settings.currency = patch.currency;
  }
  if (patch.dateFormat !== undefined) {
    body.dateFormat = patch.dateFormat;
    settings.dateFormat = patch.dateFormat;
  }
  if (patch.defaultRange !== undefined) {
    body.defaultRange = patch.defaultRange;
    settings.defaultRange = patch.defaultRange;
  }
  if (patch.showTradeMarkers !== undefined) {
    body.showTradeMarkers = patch.showTradeMarkers ? 1 : 0;
    settings.showTradeMarkers = patch.showTradeMarkers;
  }
  if (patch.showCustomDashboards !== undefined) {
    body.showCustomDashboards = patch.showCustomDashboards ? 1 : 0;
    settings.showCustomDashboards = patch.showCustomDashboards;
  }
  return { body, settings };
}
