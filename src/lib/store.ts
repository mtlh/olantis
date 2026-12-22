"use client";
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  useCallback,
  useRef,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  DEFAULT_FX_RATES,
  holdingValueGBP,
  holdingsValueGBP,
  type FxRates,
  type ValueChange,
} from "@/lib/format";
import type { DashboardWidget } from "@/lib/dashboards";
import type { ReturnSeriesMap } from "@/lib/returns";
import type { RetirementPlanProfile } from "@/lib/retirement";
import { DEFAULT_SETTINGS, normalizeSettings, type AppSettings } from "@/lib/settings";
import { bySortOrder } from "@/lib/utils";
import { apiFetch, apiJson } from "@/lib/api-client";
import { createWorkspaceStore, type WorkspaceStore } from "@/lib/workspace-store";
import type {
  Account,
  Goal,
  Holding,
  Portfolio,
  Provider,
  WorkspaceState,
} from "@/lib/workspace-store-core";

export { DEFAULT_SETTINGS, normalizeSettings, type AppSettings };
export type { Account, Goal, Holding, Portfolio, Provider };

export type Snapshot = { date: string; value: number };
/** Per-range move of one holding, precomputed on the server (see lib/bootstrap.ts). */
export type HoldingMoverChanges = {
  change1M: ValueChange | null;
  change3M: ValueChange | null;
  change1Y: ValueChange | null;
  changeMax: ValueChange | null;
};
export type SnapResponse = {
  total: Snapshot[];
  byPortfolio: Record<string, { name: string; data: Snapshot[] }>;
  /**
   * Full series for direct holdings only (no portfolioId), which drive the
   * account/provider history. Portfolio holdings already ship through
   * byPortfolio. `/api/snapshots?holdingId=` still returns any single series.
   */
  byHolding?: Record<string, { symbol: string; name: string; data: Snapshot[] }>;
  /**
   * 1M/3M/1Y/MAX move per holding so the dashboard's strongest/weakest movers
   * do not need a full series for every holding in the payload.
   */
  moverChanges?: Record<string, HoldingMoverChanges>;
  /** Flow-adjusted growth-index series (time-weighted returns), when available. */
  returns?: ReturnSeriesMap;
};
export type Transaction = {
  id: string;
  userId?: string;
  portfolioId?: string | null;
  holdingId?: string | null;
  symbol: string;
  name?: string;
  type: "buy" | "sell";
  shares: number;
  price: number;
  date: string;
  note?: string | null;
  createdAt: number;
};
export type SavedDashboard = {
  id: string;
  name: string;
  color: string | null;
  widgets: DashboardWidget[];
  sortOrder?: number | null;
  userId?: string;
  createdAt?: number;
};

/**
 * Workspace data resolved on the server (see lib/bootstrap.ts) and handed to
 * the client tree. Hooks initialise from it so the server HTML and the first
 * client render agree, and skip their mount fetch entirely.
 */
export type WorkspaceBootstrap = {
  accounts: Account[];
  providers: Provider[];
  portfolios: Portfolio[];
  holdings: Holding[];
  snapshots: SnapResponse;
  /** Deferred after paint; useTransactions fetches via /api/transactions when undefined. */
  transactions?: Transaction[];
  /** Deferred after paint; GoalPanel / DashboardGoalCard fetch via /api/goals when undefined. */
  goals?: Goal[];
  /** The user's named retirement plan profiles, ordered; empty until the first edit. */
  retirementPlans: RetirementPlanProfile[];
  settings: Record<string, unknown>;
  fx: { date: string | null; rates: FxRates };
  /**
   * True when the snapshot history above already contains today's row, i.e.
   * the server handed the client today's values. A plain page view must not
   * write them again — only a real value change should.
   */
  snapshotsFresh: boolean;
  /**
   * True when byPortfolio/byHolding were omitted for FCP. useSnapshots then
   * refreshes via /api/snapshots after paint instead of trusting the partial.
   */
  snapshotsDeferred?: boolean;
  /**
   * True when the server bootstrap skipped snapshot history entirely because
   * the route does not render it (settings/watchlist/retirement). The shell
   * persists across soft navigation, so useSnapshots must fetch /api/snapshots
   * once the user moves to a section that needs totals or history.
   */
  snapshotsOmitted?: boolean;
};

const WorkspaceBootstrapContext = createContext<WorkspaceBootstrap | null>(null);
const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null);

/**
 * One workspace store per mounted layout. The store is created in a state
 * initializer (never at module scope) so each server request and each client
 * hydration gets its own copy seeded from the same bootstrap payload.
 */
export function WorkspaceDataProvider({
  value,
  children,
}: {
  value: WorkspaceBootstrap | null;
  children: ReactNode;
}) {
  const [store] = useState(() => createWorkspaceStore(value));
  return createElement(
    WorkspaceBootstrapContext.Provider,
    { value },
    createElement(WorkspaceStoreContext.Provider, { value: store }, children),
  );
}

export function useWorkspaceBootstrap(): WorkspaceBootstrap | null {
  return useContext(WorkspaceBootstrapContext);
}

function useWorkspaceStore(): WorkspaceStore {
  const store = useContext(WorkspaceStoreContext);
  if (!store) throw new Error("Workspace hooks must be used inside WorkspaceDataProvider");
  return store;
}

function useWorkspaceState(): WorkspaceState {
  const store = useWorkspaceStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Stable store actions for components that only need commands (e.g. reorder). */
export function useWorkspaceStoreActions() {
  return useWorkspaceStore().actions;
}

function api(path: string, opts?: RequestInit) {
  return apiJson(path, opts);
}

function parseList<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

function useVisibilityRefresh(refresh: () => void) {
  // An Effect Event always sees the latest refresh without being a dependency,
  // so the listener effect can stay mounted for the life of the page.
  const onRefresh = useEffectEvent(refresh);
  const lastRef = useRef(0);
  const mountedAtRef = useRef(0);
  useEffect(() => {
    // Anchor the TTI quiet window so a visibility event racing first paint
    // never triggers a fetch in the first 2s after mount.
    mountedAtRef.current = Date.now();
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      if (readSaveDataMode()) return;
      if (Date.now() - mountedAtRef.current < TTI_QUIET_MS) return;
      const now = Date.now();
      if (now - lastRef.current >= 60000) {
        lastRef.current = now;
        onRefresh();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
}

function useAsyncInit(load: () => Promise<void>, key = "") {
  // Effect Event keeps the latest loader without retriggering on its identity;
  // the effect only reruns when the key changes.
  const onLoad = useEffectEvent(load);
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await onLoad();
    };
    const p = Promise.resolve().then(run);
    void p;
    return () => {
      cancelled = true;
    };
  }, [key]);
}

export function useAccounts() {
  const boot = useWorkspaceBootstrap();
  const store = useWorkspaceStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { refreshAccounts } = store.actions;
  useAsyncInit(() => (boot ? Promise.resolve() : refreshAccounts()));
  return {
    accounts: state.accounts,
    ready: state.status.accounts.ready,
    error: state.status.accounts.error,
    create: store.actions.createAccount,
    remove: store.actions.removeAccount,
    rename: store.actions.renameAccount,
    setColor: store.actions.setAccountColor,
    setIcon: store.actions.setAccountIcon,
    refresh: refreshAccounts,
    setAccounts: store.actions.setAccounts,
  };
}

export function useProviders() {
  const boot = useWorkspaceBootstrap();
  const store = useWorkspaceStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { refreshProviders } = store.actions;
  useAsyncInit(() => (boot ? Promise.resolve() : refreshProviders()));
  return {
    providers: state.providers,
    ready: state.status.providers.ready,
    remove: store.actions.removeProvider,
    rename: store.actions.renameProvider,
    setColor: store.actions.setProviderColor,
    setIcon: store.actions.setProviderIcon,
    refresh: refreshProviders,
    setProviders: store.actions.setProviders,
  };
}

export function usePortfolios() {
  const boot = useWorkspaceBootstrap();
  const store = useWorkspaceStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { refreshPortfolios } = store.actions;
  useAsyncInit(() => (boot ? Promise.resolve() : refreshPortfolios()));
  useVisibilityRefresh(refreshPortfolios);
  return {
    portfolios: state.portfolios,
    ready: state.status.portfolios.ready,
    error: state.status.portfolios.error,
    create: store.actions.createPortfolio,
    remove: store.actions.removePortfolio,
    move: store.actions.movePortfolio,
    setColor: store.actions.setPortfolioColor,
    upsertHolding: store.actions.upsertHolding,
    deleteHolding: store.actions.deleteHolding,
    moveHolding: store.actions.moveHolding,
    updatePrices: store.actions.updatePrices,
    refresh: refreshPortfolios,
    setPortfolios: store.actions.setPortfolios,
  };
}

const SNAPSHOT_DEBOUNCE_MS = 2000;

/**
 * Quiet window after mount: snapshot writes, history backfills and visibility
 * refetches must never fire inside it, so they cannot contend with first
 * paint or input.
 */
const TTI_QUIET_MS = 2000;

/** Backfill starts just after the snapshot write window, so the two never contend. */
const BACKFILL_DELAY_MS = 2500;

type IdleWindow = Omit<Window, "requestIdleCallback" | "cancelIdleCallback"> & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/** True when the OS/browser reports data-saver: bulk/prefetch work stays off. */
function readSaveDataMode(): boolean {
  const connection = (window.navigator as Navigator & { connection?: { saveData?: boolean } })
    .connection;
  return connection?.saveData === true;
}

export function useSnapshots(
  portfolios: Portfolio[],
  directHoldings: Holding[] = [],
  fxRates: FxRates = DEFAULT_FX_RATES,
  options?: { enabled?: boolean },
) {
  const enabled = options?.enabled ?? true;
  const boot = useWorkspaceBootstrap();
  const [data, setData] = useState<SnapResponse>(boot?.snapshots ?? { total: [], byPortfolio: {} });
  const [loadedFull, setLoadedFull] = useState(() =>
    Boolean(boot && !boot.snapshotsDeferred && !boot.snapshotsOmitted),
  );
  const historyLoading = enabled && !loadedFull;
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      // The trimmed bootstrap payload omits byPortfolio/byHolding; never let a
      // cached pre-repair response stand in for the full series.
      const j = await apiJson("/api/snapshots", { cache: "no-store" });
      if (Array.isArray(j)) setData({ total: j as Snapshot[], byPortfolio: {} });
      else setData(j as SnapResponse);
    } catch {
      /* keep previous data */
    } finally {
      setLoadedFull(true);
    }
  }, [enabled]);
  // A trimmed first payload (snapshotsDeferred) carries total + moverChanges
  // only; fill in the full byPortfolio/byHolding history after paint. Routes
  // that only render the bootstrapped total skip the request entirely; they
  // start it if the user navigates to a route that needs the full payload.
  // A route whose server bootstrap omitted snapshots altogether
  // (snapshotsOmitted) takes the same post-paint path on soft navigation, so
  // the persistent shell never leaves a chart section with empty history.
  const needsFullHistory =
    enabled &&
    (!boot || Boolean(boot.snapshotsDeferred) || Boolean(boot.snapshotsOmitted)) &&
    !loadedFull;
  useAsyncInit(() => (needsFullHistory ? refresh() : Promise.resolve()), enabled ? "on" : "off");
  useVisibilityRefresh(refresh);

  const pfVals = useMemo(
    () => portfolios.map((p) => ({ id: p.id, value: holdingsValueGBP(p.holdings, fxRates) })),
    [portfolios, fxRates],
  );
  const hVals = useMemo(() => {
    const out: Array<{ id: string; value: number }> = [];
    for (const p of portfolios)
      for (const h of p.holdings) out.push({ id: h.id, value: holdingValueGBP(h, fxRates) });
    for (const h of directHoldings) out.push({ id: h.id, value: holdingValueGBP(h, fxRates) });
    return out;
  }, [portfolios, directHoldings, fxRates]);
  const totalValue = useMemo(
    () => pfVals.reduce((s, p) => s + p.value, 0) + holdingsValueGBP(directHoldings, fxRates),
    [pfVals, directHoldings, fxRates],
  );

  const lastPosted = useRef<{ day: string; value: number } | null>(null);
  useEffect(() => {
    // Sections that do not render history (and may have an omitted bootstrap)
    // do not record today's snapshot; the chart sections and cron still do.
    if (!enabled) return;
    if (!portfolios.length && !directHoldings.length) return;
    if (totalValue === 0) return;
    const day = new Date().toISOString().slice(0, 10);
    const prev = lastPosted.current;
    if (prev?.day === day && Math.abs(prev.value - totalValue) < 0.01) return;
    const hasTodayRow = data.total.some((row) => row.date === day);
    if (!prev && (boot?.snapshotsFresh || hasTodayRow)) {
      // The server render (or a post-paint /api/snapshots refresh after an
      // omitted bootstrap) already contained today's snapshot, so this page
      // view has nothing new to record. Seed the guard with the value we were
      // given; a later price/trade change will still POST.
      lastPosted.current = { day, value: totalValue };
      return;
    }
    // Idle write: nothing posts from a hidden tab, and the POST itself waits
    // out the debounce and then yields to idle so it never blocks input. The
    // guard stays unset on a skip, so the next value change retries.
    if (document.visibilityState === "hidden") return;
    const win = window as IdleWindow;
    let idleHandle: number | undefined;
    const post = () => {
      if (document.visibilityState === "hidden") return;
      lastPosted.current = { day, value: totalValue };
      void apiFetch("/api/snapshots", {
        method: "POST",
        body: JSON.stringify({ value: totalValue, portfolios: pfVals, holdings: hVals }),
      }).catch(() => {});
    };
    const timer = window.setTimeout(() => {
      if (win.requestIdleCallback) {
        idleHandle = win.requestIdleCallback(post, { timeout: 2000 });
      } else {
        post();
      }
    }, SNAPSHOT_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      if (idleHandle !== undefined) win.cancelIdleCallback?.(idleHandle);
    };
  }, [
    enabled,
    totalValue,
    data.total,
    portfolios.length,
    directHoldings.length,
    pfVals,
    hVals,
    refresh,
    boot,
  ]);

  // Fill in history from before the account existed: if the saved series starts
  // later than the oldest purchase, ask the server to reconstruct it once. The
  // server marks completed holdings, so repeat calls are cheap no-ops.
  const earliestPurchase = useMemo<string | null>(() => {
    let earliest: string | null = null;
    const consider = (date?: string | null) => {
      const day = date?.slice(0, 10);
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
      if (!earliest || day < earliest) earliest = day;
    };
    for (const p of portfolios) for (const h of p.holdings) consider(h.purchaseDate);
    for (const h of directHoldings) consider(h.purchaseDate);
    return earliest;
  }, [portfolios, directHoldings]);

  const backfillRequestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !earliestPurchase) return;
    const firstSnapshot = data.total[0]?.date;
    if (firstSnapshot && firstSnapshot <= earliestPurchase) return;
    if (backfillRequestedFor.current === earliestPurchase) return;
    // Idle-only prefetch: never contend with first paint, a hidden tab, or a
    // data-saver connection. Guards run before the request is marked, so a
    // skip retries naturally when snapshot data refreshes.
    if (document.visibilityState === "hidden") return;
    if (readSaveDataMode()) return;
    const storageKey = "olantis:history-backfill";
    try {
      if (sessionStorage.getItem(storageKey) === earliestPurchase) return;
      sessionStorage.setItem(storageKey, earliestPurchase);
    } catch {
      /* sessionStorage may be unavailable (private mode); the server still dedupes */
    }
    backfillRequestedFor.current = earliestPurchase;
    let cancelled = false;
    let idleHandle: number | undefined;
    const win = window as IdleWindow;
    const run = async () => {
      let filled = 0;
      // Follow the pending count for a few rounds so a large import completes in
      // one page load instead of waiting for the daily cron.
      for (let round = 0; round < 3 && !cancelled; round++) {
        let result: { holdingsBackfilled?: number; pending?: number };
        try {
          result = await apiJson<{ holdingsBackfilled?: number; pending?: number }>(
            "/api/snapshots/backfill",
            { method: "POST", body: "{}" },
          );
        } catch {
          break;
        }
        const count = result.holdingsBackfilled ?? 0;
        filled += count;
        if (count === 0 || (result.pending ?? 0) === 0) break;
      }
      if (!cancelled && filled > 0) void refresh();
    };
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (document.visibilityState === "hidden" || readSaveDataMode()) return;
      if (win.requestIdleCallback) {
        idleHandle = win.requestIdleCallback(
          () => {
            void run().catch(() => {});
          },
          { timeout: 3000 },
        );
      } else {
        void run().catch(() => {});
      }
    }, BACKFILL_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idleHandle !== undefined) win.cancelIdleCallback?.(idleHandle);
    };
  }, [enabled, earliestPurchase, data.total, refresh]);

  return {
    snapshots: data.total,
    byPortfolio: data.byPortfolio,
    byHolding: data.byHolding,
    moverChanges: data.moverChanges,
    returns: data.returns,
    historyLoading,
    refresh,
  };
}

export function useHoldings() {
  const boot = useWorkspaceBootstrap();
  const store = useWorkspaceStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { refreshHoldings } = store.actions;
  useAsyncInit(() => (boot ? Promise.resolve() : refreshHoldings()));
  useVisibilityRefresh(refreshHoldings);
  return {
    holdings: state.holdings,
    ready: state.status.holdings.ready,
    error: state.status.holdings.error,
    refresh: refreshHoldings,
    setHoldings: store.actions.setHoldings,
  };
}

/**
 * User preferences, shared across the dashboard. Previously these were written
 * by /settings but never read anywhere — chart range, trade markers and
 * currency were all hardcoded. Consumers now subscribe here.
 */
export function useSettings() {
  const boot = useWorkspaceBootstrap();
  const store = useWorkspaceStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { refreshSettings } = store.actions;
  useAsyncInit(() => (boot ? Promise.resolve() : refreshSettings()));
  return {
    settings: state.settings,
    ready: state.status.settings.ready,
    save: store.actions.saveSettings,
    refresh: refreshSettings,
    setSettings: store.actions.setSettings,
  };
}

/** Goals shared by GoalPanel and GoalsSidebarPanel; null until seeded/fetched. */
export function useGoals(): Goal[] | null {
  return useWorkspaceState().goals;
}

export function useSetGoals() {
  return useWorkspaceStore().actions.setGoals;
}

export function useTransactions(
  portfolioId?: string | null,
  symbol?: string | null,
  holdingId?: string | null,
  options?: { enabled?: boolean },
) {
  const enabled = options?.enabled ?? true;
  const boot = useWorkspaceBootstrap();
  const hasFilter = [portfolioId, symbol, holdingId].some((v) => Boolean(v));
  const [transactions, setTransactions] = useState<Transaction[]>(
    boot?.transactions && !hasFilter ? boot.transactions : [],
  );
  const [ready, setReady] = useState(Boolean(boot?.transactions) && !hasFilter);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const qs = new URLSearchParams();
      if (portfolioId) qs.set("portfolioId", portfolioId);
      if (symbol) qs.set("symbol", symbol);
      if (holdingId) qs.set("holdingId", holdingId);
      const q = qs.toString() ? `?${qs}` : "";
      setTransactions(parseList<Transaction>(await api(`/api/transactions${q}`)));
    } catch {
      setTransactions([]);
    }
    setReady(true);
  }, [enabled, portfolioId, symbol, holdingId]);
  const fetchIfNeeded = useEffectEvent(async () => {
    if (!enabled) return;
    if (boot?.transactions && !hasFilter) return;
    await refresh();
  });
  useEffect(() => {
    let cancelled = false;
    const p = Promise.resolve().then(async () => {
      if (cancelled) return;
      await fetchIfNeeded();
    });
    void p;
    return () => {
      cancelled = true;
    };
  }, [refresh]);
  const create = async (payload: {
    portfolioId?: string | null;
    holdingId?: string | null;
    symbol?: string;
    name?: string;
    type: "buy" | "sell";
    shares: number;
    price: number;
    date?: string;
    note?: string;
  }) => {
    const r = (await api("/api/transactions", {
      method: "POST",
      body: JSON.stringify(payload),
    })) as { transaction?: Transaction; holding?: Holding | null };
    // Paint the new trade immediately; the caller reconciles in parallel.
    const created = r.transaction;
    const visible =
      created &&
      (!portfolioId || created.portfolioId === portfolioId) &&
      (!symbol || created.symbol === symbol.toUpperCase()) &&
      (!holdingId || created.holdingId === holdingId);
    if (created && visible) {
      setTransactions((prev) =>
        [created, ...prev.filter((t) => t.id !== created.id)].sort(
          (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
        ),
      );
    }
    return { holding: r.holding ?? null };
  };
  const remove = async (id: string) => {
    const r = (await api(`/api/transactions?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    })) as { holding?: Holding | null };
    // Drop the row now so the list and the recalculated position update together.
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    return { holding: r.holding ?? null };
  };
  return { transactions, ready, refresh, create, remove };
}

/**
 * Custom dashboards, loaded after paint like goals and transactions so the
 * first HTML stays small. The API remains the source of truth for ordering;
 * the local rows only exist to paint a create/edit/delete immediately.
 */
export function useDashboards(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const [rows, setRows] = useState<SavedDashboard[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      setRows(parseList<SavedDashboard>(await api("/api/dashboards")));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load dashboards");
    } finally {
      setReady(true);
    }
  }, [enabled]);
  const needsFetch = enabled && !ready;
  useAsyncInit(() => (needsFetch ? refresh() : Promise.resolve()), enabled ? "on" : "off");

  const dashboards = useMemo(
    () => [...rows].sort((a, b) => bySortOrder(a, b) || (a.createdAt ?? 0) - (b.createdAt ?? 0)),
    [rows],
  );

  const create = useCallback(
    async (name: string, widgets: DashboardWidget[], color: string | null = null) => {
      const r = (await api("/api/dashboards", {
        method: "POST",
        body: JSON.stringify({ name, widgets, color }),
      })) as { id: string };
      const created: SavedDashboard = {
        id: r.id,
        name,
        color,
        widgets,
        sortOrder: null,
        createdAt: Math.floor(Date.now() / 1000),
      };
      setRows((prev) => [...prev, created]);
      return created;
    },
    [],
  );

  const update = useCallback(
    async (
      id: string,
      next: { name: string; widgets: DashboardWidget[]; color: string | null },
    ) => {
      await api("/api/dashboards", { method: "POST", body: JSON.stringify({ id, ...next }) });
      setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...next } : row)));
    },
    [],
  );

  const remove = useCallback(async (id: string) => {
    await api(`/api/dashboards?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setRows((prev) => prev.filter((row) => row.id !== id));
  }, []);

  return { dashboards, ready, error, create, update, remove, refresh };
}
