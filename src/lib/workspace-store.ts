// Client-side external store for the authenticated workspace. One instance is
// created per WorkspaceDataProvider (never a module-level singleton, so server
// renders cannot leak data across requests). Kept free of React and of the `@/`
// alias so tests can import it directly with node --test.
import { apiJson, type ApiJsonInit } from "./api-client.ts";
import { withDefaultFxRates, type FxRates } from "./format.ts";
import { DEFAULT_SETTINGS, normalizeSettings, type AppSettings } from "./settings.ts";
import {
  applyRowOrder,
  applySetAccounts,
  applySetHoldings,
  applySetPortfolios,
  applySetProviders,
  buildSettingsSave,
  createWorkspaceState,
  mergeHoldingUpdates,
  patchRow,
  replaceHoldingsFromApi,
  replacePortfoliosFromApi,
  resolveGoalsUpdate,
  withAccounts,
  withHoldings,
  withPortfolioRecords,
  withProviders,
  type Account,
  type Goal,
  type Holding,
  type Portfolio,
  type PortfolioRecord,
  type Provider,
  type SetStateAction,
  type WorkspaceOrderTable,
  type WorkspaceSeed,
  type WorkspaceState,
} from "./workspace-store-core.ts";

export type WorkspaceRequest = (input: string, init?: ApiJsonInit) => Promise<unknown>;

type HoldingsBody = {
  id?: string;
  portfolioId?: string | null;
  providerId?: string | null;
  accountId?: string | null;
  symbol: string;
  name: string;
  shares: number;
  avgPrice: number;
  currentPrice: number;
  currency: string;
  sector?: string | null;
  purchaseDate?: string;
  exchange?: string;
};

export type HoldingUpsert = Omit<Holding, "id"> & {
  id?: string;
  portfolioId?: string | null;
  providerId?: string | null;
  accountId?: string | null;
};

export type WorkspaceStoreActions = {
  applyOrder: (table: WorkspaceOrderTable, ids: string[]) => void;

  setAccounts: (update: SetStateAction<Account[]>) => void;
  createAccount: (name: string) => Promise<{ id: string }>;
  removeAccount: (id: string) => Promise<void>;
  renameAccount: (id: string, name: string, color?: string | null) => Promise<void>;
  setAccountColor: (id: string, color: string | null) => Promise<void>;
  setAccountIcon: (id: string, icon: string | null) => Promise<void>;
  refreshAccounts: () => Promise<void>;

  setProviders: (update: SetStateAction<Provider[]>) => void;
  removeProvider: (id: string) => Promise<void>;
  renameProvider: (id: string, name: string, color?: string | null) => Promise<void>;
  setProviderColor: (id: string, color: string | null) => Promise<void>;
  setProviderIcon: (id: string, icon: string | null) => Promise<void>;
  refreshProviders: () => Promise<void>;

  setPortfolios: (update: SetStateAction<Portfolio[]>) => void;
  createPortfolio: (
    name: string,
    type: "live" | "manual",
    accountId?: string | null,
    providerId?: string | null,
  ) => Promise<{ id: string }>;
  removePortfolio: (id: string) => Promise<void>;
  movePortfolio: (
    id: string,
    accountId: string | null,
    providerId?: string | null,
  ) => Promise<void>;
  setPortfolioColor: (id: string, color: string | null) => Promise<void>;
  upsertHolding: (
    targetId: string,
    holding: HoldingUpsert,
    kind?: "portfolio" | "provider" | "account",
  ) => Promise<void>;
  deleteHolding: (holdingId: string) => Promise<void>;
  moveHolding: (holdingId: string, portfolioId: string) => Promise<void>;
  updatePrices: (prices: Record<string, { price: number; currency: string }>) => Promise<Holding[]>;
  refreshPortfolios: () => Promise<void>;

  setHoldings: (update: SetStateAction<Holding[]>) => void;
  refreshHoldings: () => Promise<void>;

  setSettings: (update: SetStateAction<AppSettings>) => void;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  refreshSettings: () => Promise<void>;

  setGoals: (update: Goal[] | ((previous: Goal[] | null) => Goal[])) => void;
};

export type WorkspaceStore = {
  subscribe: (listener: () => void) => () => void;
  getState: () => WorkspaceState;
  actions: WorkspaceStoreActions;
};

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function parseList<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

function readResponseId(data: unknown, message: string): string {
  if (data && typeof data === "object" && "id" in data) {
    const id = (data as { id?: unknown }).id;
    if (typeof id === "string" && id) return id;
  }
  throw new Error(message);
}

function parseTouchedHoldings(data: unknown): Holding[] {
  if (!data || typeof data !== "object" || !("holdings" in data)) return [];
  const rows = (data as { holdings?: unknown }).holdings;
  return Array.isArray(rows) ? (rows as Holding[]) : [];
}

function parseFxRates(value: unknown): FxRates | undefined {
  if (!value || typeof value !== "object") return undefined;
  const rates: FxRates = {};
  for (const [code, rate] of Object.entries(value)) {
    if (typeof rate === "number" && Number.isFinite(rate)) rates[code] = rate;
  }
  return rates;
}

function parseFx(data: unknown): { rates: FxRates | undefined; date: string | null } {
  if (!data || typeof data !== "object") return { rates: undefined, date: null };
  const record = data as { rates?: unknown; date?: unknown };
  return {
    rates: parseFxRates(record.rates),
    date: typeof record.date === "string" ? record.date : null,
  };
}

export function createWorkspaceStore(
  seed: WorkspaceSeed | null = null,
  request: WorkspaceRequest = apiJson,
): WorkspaceStore {
  let state = createWorkspaceState(seed);
  const listeners = new Set<() => void>();

  function publish(update: (previous: WorkspaceState) => WorkspaceState) {
    const next = update(state);
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function getState() {
    return state;
  }

  function setGoals(update: Goal[] | ((previous: Goal[] | null) => Goal[])) {
    publish((previous) => {
      const goals = resolveGoalsUpdate(previous.goals, update);
      return goals === previous.goals ? previous : { ...previous, goals };
    });
  }

  function applyOrder(table: WorkspaceOrderTable, ids: string[]) {
    publish((previous) => {
      if (table === "accounts")
        return withAccounts(previous, applyRowOrder(previous.accounts, ids));
      if (table === "providers") {
        return withProviders(previous, applyRowOrder(previous.providers, ids));
      }
      return withPortfolioRecords(previous, applyRowOrder(previous.portfolioRecords, ids));
    });
  }

  function setAccounts(update: SetStateAction<Account[]>) {
    publish((previous) => applySetAccounts(previous, update));
  }

  async function refreshAccounts() {
    try {
      const data = await request("/api/accounts");
      const accounts = parseList<Account>(data);
      publish((previous) => ({
        ...withAccounts(previous, accounts),
        status: { ...previous.status, accounts: { ready: true, error: null } },
      }));
    } catch (cause: unknown) {
      const error = messageOf(cause, "Unable to load accounts");
      publish((previous) => ({
        ...previous,
        status: { ...previous.status, accounts: { ready: true, error } },
      }));
    }
  }

  async function createAccount(name: string) {
    const data = await request("/api/accounts", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    const id = readResponseId(data, "Unable to create account");
    const created: Account = {
      id,
      name,
      color: null,
      icon: null,
      userId: undefined,
      createdAt: Math.floor(Date.now() / 1000),
    };
    publish((previous) => withAccounts(previous, [...previous.accounts, created]));
    return { id };
  }

  async function removeAccount(id: string) {
    await request(`/api/accounts?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshAccounts();
  }

  async function renameAccount(id: string, name: string, color?: string | null) {
    const payload: { id: string; name: string; color?: string | null } = { id, name };
    if (color !== undefined) payload.color = color;
    await request("/api/accounts", { method: "POST", body: JSON.stringify(payload) });
    publish((previous) =>
      withAccounts(
        previous,
        patchRow(previous.accounts, id, {
          name,
          ...(color !== undefined ? { color: color ?? null } : {}),
        }),
      ),
    );
  }

  async function setAccountColor(id: string, color: string | null) {
    await request("/api/accounts", { method: "POST", body: JSON.stringify({ id, color }) });
    publish((previous) => withAccounts(previous, patchRow(previous.accounts, id, { color })));
  }

  async function setAccountIcon(id: string, icon: string | null) {
    await request("/api/accounts", { method: "POST", body: JSON.stringify({ id, icon }) });
    publish((previous) => withAccounts(previous, patchRow(previous.accounts, id, { icon })));
  }

  function setProviders(update: SetStateAction<Provider[]>) {
    publish((previous) => applySetProviders(previous, update));
  }

  async function refreshProviders() {
    try {
      const data = await request("/api/providers");
      const providers = parseList<Provider>(data);
      publish((previous) => ({
        ...withProviders(previous, providers),
        status: { ...previous.status, providers: { ready: true } },
      }));
    } catch {
      publish((previous) => ({
        ...withProviders(previous, []),
        status: { ...previous.status, providers: { ready: true } },
      }));
    }
  }

  async function removeProvider(id: string) {
    await request(`/api/providers?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshProviders();
  }

  async function renameProvider(id: string, name: string, color?: string | null) {
    const payload: { id: string; name: string; color?: string | null } = { id, name };
    if (color !== undefined) payload.color = color;
    await request("/api/providers", { method: "POST", body: JSON.stringify(payload) });
    publish((previous) =>
      withProviders(
        previous,
        patchRow(previous.providers, id, {
          name,
          ...(color !== undefined ? { color: color ?? null } : {}),
        }),
      ),
    );
  }

  async function setProviderColor(id: string, color: string | null) {
    await request("/api/providers", { method: "POST", body: JSON.stringify({ id, color }) });
    publish((previous) => withProviders(previous, patchRow(previous.providers, id, { color })));
  }

  async function setProviderIcon(id: string, icon: string | null) {
    await request("/api/providers", { method: "POST", body: JSON.stringify({ id, icon }) });
    publish((previous) => withProviders(previous, patchRow(previous.providers, id, { icon })));
  }

  function setPortfolios(update: SetStateAction<Portfolio[]>) {
    publish((previous) => applySetPortfolios(previous, update));
  }

  async function refreshPortfolios() {
    try {
      const data = await request("/api/portfolios");
      const portfolios = parseList<Portfolio>(data);
      publish((previous) => ({
        ...replacePortfoliosFromApi(previous, portfolios),
        status: { ...previous.status, portfolios: { ready: true, error: null } },
      }));
    } catch (cause: unknown) {
      const error = messageOf(cause, "Unable to load portfolios");
      publish((previous) => ({
        ...previous,
        status: { ...previous.status, portfolios: { ready: true, error } },
      }));
    }
  }

  async function createPortfolio(
    name: string,
    type: "live" | "manual",
    accountId?: string | null,
    providerId?: string | null,
  ) {
    const data = await request("/api/portfolios", {
      method: "POST",
      body: JSON.stringify({
        name,
        type,
        accountId: accountId ?? null,
        providerId: providerId ?? null,
      }),
    });
    const id = readResponseId(data, "Unable to create portfolio");
    const created: PortfolioRecord = {
      id,
      name,
      type,
      accountId: accountId ?? null,
      providerId: providerId ?? null,
      color: null,
      sortOrder: null,
      userId: undefined,
      createdAt: Math.floor(Date.now() / 1000),
    };
    publish((previous) => withPortfolioRecords(previous, [...previous.portfolioRecords, created]));
    return { id };
  }

  async function removePortfolio(id: string) {
    await request(`/api/portfolios?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await refreshPortfolios();
  }

  async function movePortfolio(id: string, accountId: string | null, providerId?: string | null) {
    await request("/api/portfolios", {
      method: "POST",
      body: JSON.stringify({ id, accountId, providerId: providerId ?? null }),
    });
    if (providerId) {
      await refreshPortfolios();
      return;
    }
    publish((previous) =>
      withPortfolioRecords(
        previous,
        patchRow(previous.portfolioRecords, id, { accountId, providerId: providerId ?? null }),
      ),
    );
  }

  async function setPortfolioColor(id: string, color: string | null) {
    await request("/api/portfolios", { method: "POST", body: JSON.stringify({ id, color }) });
    publish((previous) =>
      withPortfolioRecords(previous, patchRow(previous.portfolioRecords, id, { color })),
    );
  }

  async function upsertHolding(
    targetId: string,
    holding: HoldingUpsert,
    kind: "portfolio" | "provider" | "account" = "portfolio",
  ) {
    const body: HoldingsBody = { ...holding, id: holding.id };
    if (kind === "portfolio") body.portfolioId = targetId;
    else if (kind === "provider") body.providerId = targetId;
    else body.accountId = targetId;
    if (holding.portfolioId !== undefined) body.portfolioId = holding.portfolioId;
    if (holding.providerId !== undefined) body.providerId = holding.providerId;
    if (holding.accountId !== undefined) body.accountId = holding.accountId;
    await request("/api/holdings", { method: "POST", body: JSON.stringify(body) });
    await refreshPortfolios();
  }

  async function deleteHolding(holdingId: string) {
    await request(`/api/holdings?id=${encodeURIComponent(holdingId)}`, { method: "DELETE" });
    await refreshPortfolios();
  }

  async function moveHolding(holdingId: string, portfolioId: string) {
    await request("/api/holdings", {
      method: "POST",
      body: JSON.stringify({ id: holdingId, portfolioId }),
    });
    await refreshPortfolios();
  }

  async function updatePrices(prices: Record<string, { price: number; currency: string }>) {
    const data = await request("/api/holdings", {
      method: "PATCH",
      body: JSON.stringify({ symbols: prices }),
    });
    // The route echoes the rows it touched, so apply them without a re-read.
    const touched = parseTouchedHoldings(data);
    if (touched.length > 0) {
      publish((previous) =>
        withHoldings(previous, mergeHoldingUpdates(previous.holdings, touched)),
      );
    }
    return touched;
  }

  function setHoldings(update: SetStateAction<Holding[]>) {
    publish((previous) => applySetHoldings(previous, update));
  }

  async function refreshHoldings() {
    try {
      const data = await request("/api/holdings");
      const holdings = parseList<Holding>(data);
      publish((previous) => ({
        ...replaceHoldingsFromApi(previous, holdings),
        status: { ...previous.status, holdings: { ready: true, error: null } },
      }));
    } catch (cause: unknown) {
      const error = messageOf(cause, "Unable to load holdings");
      publish((previous) => ({
        ...previous,
        status: { ...previous.status, holdings: { ready: true, error } },
      }));
    }
  }

  function setSettings(update: SetStateAction<AppSettings>) {
    publish((previous) => {
      const settings = typeof update === "function" ? update(previous.settings) : update;
      return settings === previous.settings ? previous : { ...previous, settings };
    });
  }

  async function refreshSettings() {
    try {
      const [rawSettings, rawFx] = await Promise.all([
        request("/api/settings"),
        request("/api/fx").catch(() => null),
      ]);
      const normalized = normalizeSettings(rawSettings);
      const fx = parseFx(rawFx);
      publish((previous) => ({
        ...previous,
        settings: {
          ...normalized,
          fxRates: withDefaultFxRates(fx.rates),
          fxDate: fx.date,
        },
        status: { ...previous.status, settings: { ready: true } },
      }));
    } catch {
      publish((previous) => ({
        ...previous,
        settings: DEFAULT_SETTINGS,
        status: { ...previous.status, settings: { ready: true } },
      }));
    }
  }

  async function saveSettings(patch: Partial<AppSettings>) {
    const { body, settings: optimistic } = buildSettingsSave(patch);
    // Publish before the request so every subscriber repaints together; a
    // rejected save restores the previous values and rethrows to the caller.
    const previous = state.settings;
    publish((current) => ({ ...current, settings: { ...current.settings, ...optimistic } }));
    try {
      await request("/api/settings", { method: "POST", body: JSON.stringify(body) });
      await refreshSettings();
    } catch (error) {
      publish((current) => ({ ...current, settings: previous }));
      throw error;
    }
  }

  const actions: WorkspaceStoreActions = {
    applyOrder,
    setAccounts,
    createAccount,
    removeAccount,
    renameAccount,
    setAccountColor,
    setAccountIcon,
    refreshAccounts,
    setProviders,
    removeProvider,
    renameProvider,
    setProviderColor,
    setProviderIcon,
    refreshProviders,
    setPortfolios,
    createPortfolio,
    removePortfolio,
    movePortfolio,
    setPortfolioColor,
    upsertHolding,
    deleteHolding,
    moveHolding,
    updatePrices,
    refreshPortfolios,
    setHoldings,
    refreshHoldings,
    setSettings,
    saveSettings,
    refreshSettings,
    setGoals,
  };

  return { subscribe, getState, actions };
}
