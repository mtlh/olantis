"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import type { WorkspaceData } from "@/components/dashboard/workspace/useWorkspaceData";
import type { WorkspaceUiState } from "@/components/dashboard/workspace/useWorkspaceUiState";
import { useToast } from "@/components/ui/toast";
import { apiFetch, apiJson } from "@/lib/api-client";
import { fmtPrice, lookupQuote, todayISODate } from "@/lib/format";
import {
  parseSymbolSearchResults,
  resolveNewHoldingSymbol,
  type ResolvedNewHolding,
} from "@/lib/holding-symbol";
import type { DashboardDraft } from "@/components/dashboard/DashboardCreatorDialog";
import type { HoldingFormData } from "@/components/dashboard/HoldingDialog";
import type { Holding } from "@/lib/store";

type PortfolioUpdateBody = {
  id: string;
  name?: string;
  type?: string;
  accountId?: string | null;
  providerId?: string | null;
};

/**
 * Workspace mutation handlers: trades and transaction deletes, collection
 * CRUD wrappers, dashboard persistence, holding saves and the portfolio
 * wizard's create-with-first-holding flow.
 */
export function useWorkspaceActions(workspaceData: WorkspaceData, ui: WorkspaceUiState) {
  const router = useRouter();
  const { toast } = useToast();
  const {
    activeId,
    allHoldingsList,
    createAccount,
    createDashboard,
    createPortfolio,
    createTx,
    portfolios,
    providers,
    refreshAllHoldings,
    refreshPortfolios,
    refreshTx,
    removeDashboard,
    removeTx,
    renameAccount,
    renameProvider,
    setAllHoldings,
    setPortfolios,
    settings,
    activeDashboardId,
    updateDashboard,
    upsertHolding,
  } = workspaceData;
  const { tradeRequest, dashboardEditor, dashboardToDelete } = ui;

  // Merge rows returned by a mutation into both holdings views so the table,
  // portfolio totals and trade list update before the reconciliation reads land.
  const applyHoldings = useCallback(
    (rows: Holding[]) => {
      if (!rows.length) return;
      const byId = new Map(rows.map((h) => [h.id, h]));
      const removed = new Set(rows.filter((h) => h.shares <= 0).map((h) => h.id));
      setAllHoldings((prev) => {
        const next = prev.filter((h) => !removed.has(h.id)).map((h) => byId.get(h.id) ?? h);
        for (const h of rows) if (h.shares > 0 && !prev.some((p) => p.id === h.id)) next.push(h);
        return next;
      });
      setPortfolios((prev) =>
        prev.map((p) => {
          const next = p.holdings.filter((h) => !removed.has(h.id)).map((h) => byId.get(h.id) ?? h);
          for (const h of rows)
            if (h.portfolioId === p.id && h.shares > 0 && !p.holdings.some((x) => x.id === h.id))
              next.push(h);
          return next.length === p.holdings.length && next.every((h, i) => h === p.holdings[i])
            ? p
            : { ...p, holdings: next };
        }),
      );
    },
    [setAllHoldings, setPortfolios],
  );
  const handleTrade = async (form: { shares: number; price: number; date: string }) => {
    if (!tradeRequest) {
      toast({ title: "Cannot trade", description: "No holding selected", variant: "error" });
      return;
    }
    try {
      const result = await createTx({
        portfolioId: tradeRequest.holding.portfolioId ?? null,
        holdingId: tradeRequest.holding.id,
        type: tradeRequest.type,
        shares: form.shares,
        price: form.price,
        date: form.date,
      });
      applyHoldings(result.holding ? [result.holding] : []);
      await Promise.all([refreshPortfolios(), refreshTx()]);
      toast({
        title: tradeRequest.type === "buy" ? "Buy recorded" : "Sell recorded",
        description: `${tradeRequest.type === "buy" ? "+" : "-"}${form.shares} ${tradeRequest.holding.symbol} @ ${fmtPrice(form.price, tradeRequest.holding.currency)}`,
        variant: "success",
      });
    } catch (e: unknown) {
      toast({
        title: "Trade failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
      throw e;
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!window.confirm("Delete this trade and recalculate the position?")) return;
    try {
      const result = await removeTx(id);
      applyHoldings(result.holding ? [result.holding] : []);
      await Promise.all([refreshPortfolios(), refreshAllHoldings(), refreshTx()]);
      toast({
        title: "Trade deleted",
        description: "The affected position was recalculated.",
        variant: "success",
      });
    } catch (error) {
      toast({
        title: "Could not delete trade",
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  };

  const handleCreate = async (
    name: string,
    type: "live" | "manual",
    accountId?: string | null,
    providerId?: string | null,
  ) => {
    try {
      const r = await createPortfolio(name, type, accountId ?? null, providerId ?? null);
      toast({ title: "Portfolio created", description: name, variant: "success" });
      return r;
    } catch (e: unknown) {
      toast({
        title: "Failed to create portfolio",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
      throw e;
    }
  };
  const handleCreateAccount = useCallback(
    async (name: string) => {
      try {
        return await createAccount(name);
      } catch (e: unknown) {
        toast({
          title: "Failed",
          description: e instanceof Error ? e.message : String(e),
          variant: "error",
        });
        throw e;
      }
    },
    [createAccount, toast],
  );
  const handleRenameAccount = useCallback(
    async (id: string, name: string) => {
      await renameAccount(id, name);
    },
    [renameAccount],
  );
  const handleRenameProvider = useCallback(
    async (id: string, name: string) => {
      await renameProvider(id, name);
    },
    [renameProvider],
  );
  const handleRenamePortfolio = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        type?: string;
        accountId?: string | null;
        providerId?: string | null;
      },
    ) => {
      if (
        patch.accountId !== undefined ||
        patch.providerId !== undefined ||
        patch.name !== undefined ||
        patch.type !== undefined
      ) {
        const body: PortfolioUpdateBody = { id };
        if (patch.name !== undefined) body.name = patch.name;
        if (patch.type !== undefined) body.type = patch.type;
        if (patch.accountId !== undefined) body.accountId = patch.accountId;
        if (patch.providerId !== undefined) body.providerId = patch.providerId;
        await apiJson("/api/portfolios", {
          method: "POST",
          body: JSON.stringify(body),
        });
        const derivedAccountId = patch.providerId
          ? (providers.find((p) => p.id === patch.providerId)?.accountId ?? patch.accountId ?? null)
          : (patch.accountId ?? null);
        setPortfolios((prev) =>
          prev.map((p) => {
            if (p.id !== id) return p;
            const next = { ...p };
            if (patch.name !== undefined) next.name = patch.name;
            if (patch.type !== undefined) next.type = patch.type as "live" | "manual";
            if (patch.providerId !== undefined) {
              next.providerId = patch.providerId;
              next.accountId = derivedAccountId;
            } else if (patch.accountId !== undefined) {
              next.accountId = patch.accountId;
            }
            return next;
          }),
        );
      }
    },
    [setPortfolios, providers],
  );

  const handleSaveDashboard = useCallback(
    async (draft: DashboardDraft) => {
      const editing = dashboardEditor?.dashboard ?? null;
      try {
        if (editing) {
          await updateDashboard(editing.id, draft);
          toast({ title: "Dashboard updated", description: draft.name, variant: "success" });
          return;
        }
        const created = await createDashboard(draft.name, draft.widgets, draft.color);
        toast({ title: "Dashboard created", description: draft.name, variant: "success" });
        router.push(`/dashboards/${created.id}`);
      } catch (error: unknown) {
        toast({
          title: "Could not save dashboard",
          description: error instanceof Error ? error.message : String(error),
          variant: "error",
        });
        throw error;
      }
    },
    [createDashboard, dashboardEditor, router, toast, updateDashboard],
  );
  const confirmDeleteDashboard = useCallback(async () => {
    if (!dashboardToDelete) return;
    try {
      await removeDashboard(dashboardToDelete.id);
      if (activeDashboardId === dashboardToDelete.id) router.push("/dashboards");
      toast({
        title: "Dashboard deleted",
        description: dashboardToDelete.name,
        variant: "success",
      });
    } catch (error: unknown) {
      toast({
        title: "Could not delete dashboard",
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
      throw error;
    }
  }, [activeDashboardId, dashboardToDelete, removeDashboard, router, toast]);
  const goToGoals = useCallback(() => router.push("/goals"), [router]);
  const goToRetirement = useCallback(() => router.push("/retirement"), [router]);

  const saveHolding = async (holdingId: string | null, form: HoldingFormData) => {
    // Editing from the holding detail header has no portfolio in the URL, so
    // fall back to the holding's own portfolio; direct holdings keep their
    // (null) portfolio/provider/account linkage instead of being moved.
    const existing = holdingId
      ? (allHoldingsList.find((holding) => holding.id === holdingId) ??
        portfolios
          .flatMap((portfolio) => portfolio.holdings)
          .find((holding) => holding.id === holdingId))
      : undefined;
    const targetId = activeId ?? existing?.portfolioId ?? null;
    if (targetId === null && !existing)
      throw new Error("Select a portfolio before saving a holding");
    await upsertHolding(targetId ?? "", {
      ...form,
      id: holdingId ?? undefined,
      ...(existing
        ? {
            portfolioId: existing.portfolioId ?? null,
            providerId: existing.providerId ?? null,
            accountId: existing.accountId ?? null,
          }
        : {}),
    });
  };

  const handleWizardCreate = async (
    name: string,
    type: "live" | "manual",
    accountId: string | null,
    providerId: string | null,
    extra?: { symbol?: string; shares?: string },
  ) => {
    const created = await handleCreate(name, type, accountId, providerId);
    if (extra?.symbol && created.id) {
      try {
        const input = extra.symbol.toUpperCase().trim();
        let resolved: ResolvedNewHolding | null = null;
        try {
          const data = await apiJson(`/api/search?q=${encodeURIComponent(input)}`);
          resolved = resolveNewHoldingSymbol(input, parseSymbolSearchResults(data));
        } catch {}
        let price = resolved?.price ?? null;
        if (price == null) {
          try {
            const params = new URLSearchParams({ symbol: resolved?.symbol ?? input });
            if (resolved?.exchange) params.set("exchange", resolved.exchange);
            const data = await apiJson(`/api/quote?${params.toString()}`);
            const quotes =
              data && typeof data === "object" && !Array.isArray(data)
                ? (data as Record<string, { price?: number } | undefined>)
                : {};
            const hit = lookupQuote(quotes, resolved?.symbol ?? input, resolved?.exchange);
            if (typeof hit?.price === "number" && Number.isFinite(hit.price) && hit.price > 0)
              price = hit.price;
          } catch {}
        }
        const finalPrice = price ?? 100;
        await apiFetch("/api/holdings", {
          method: "POST",
          body: JSON.stringify({
            portfolioId: created.id,
            symbol: resolved?.symbol ?? input,
            name: resolved?.name ?? input,
            shares: Number(extra.shares ?? 1),
            avgPrice: finalPrice,
            currentPrice: finalPrice,
            currency: resolved?.currency ?? (settings.currency || "GBP"),
            exchange: resolved?.exchange ?? undefined,
            purchaseDate: todayISODate(),
          }),
        });
        await refreshPortfolios();
      } catch {}
    }
  };

  return {
    saveHolding,
    handleTrade,
    handleDeleteTransaction,
    handleSaveDashboard,
    confirmDeleteDashboard,
    handleCreateAccount,
    handleRenameAccount,
    handleRenameProvider,
    handleRenamePortfolio,
    handleWizardCreate,
    goToGoals,
    goToRetirement,
  };
}

export type WorkspaceActions = ReturnType<typeof useWorkspaceActions>;
