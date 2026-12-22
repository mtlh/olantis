"use client";

import {
  type Portfolio,
  type Account,
  type Provider,
  type Holding,
  type Goal,
  type SavedDashboard,
  useSettings,
  useWorkspaceBootstrap,
} from "@/lib/store";
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  useSidebarCollapsed,
  useSidebarWidth,
} from "@/lib/sidebar-layout";
import { fmtRelative } from "@/lib/format";
import { spaceForPath, type SpaceId } from "@/lib/spaces";
import {
  defaultRetirementProfile,
  type RetirementPlan,
  type RetirementPlanProfile,
} from "@/lib/retirement";
import type { PerformanceSeries } from "@/lib/performance";
import { Button } from "@/components/ui/button";
import { Menu } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { usePathname } from "next/navigation";
import { SidebarMobileHeader, SidebarSearchSlot } from "@/components/sidebar/SidebarChrome";
import { SidebarToolRow } from "@/components/sidebar/SidebarToolRow";
import { SidebarSpaceContent, type SidebarPanelProps } from "@/components/sidebar/SidebarPanels";
import { AccountTree } from "@/components/sidebar/AccountTree";
import { SidebarDashboardSection } from "@/components/sidebar/SidebarDashboards";
import { RailDashboardNav } from "@/components/sidebar/RailTree";
import { useDesktopLayout } from "@/components/sidebar/use-desktop-layout";
import { useSidebarTree } from "@/components/sidebar/use-sidebar-tree";
import { useSidebarTreeInteraction } from "@/components/sidebar/use-sidebar-tree-interaction";
import { useSidebarDialogs } from "@/components/sidebar/use-sidebar-dialogs";

const EMPTY_PERFORMANCE_SERIES: PerformanceSeries[] = [];
const EMPTY_PERFORMANCE_CHANGES: Record<string, number | null> = {};
const EMPTY_HIDDEN_SERIES: ReadonlySet<string> = new Set();

export const Sidebar = memo(function Sidebar({
  accounts,
  providers,
  portfolios,
  holdings,
  dashboards = [],
  activeId,
  activeHoldingId,
  activeProviderId,
  activeAccountId,
  onSelect,
  onSelectProvider,
  onSelectAccount,
  onSelectHolding,
  onCreateAccount,
  onOpenWizard,
  onRefresh,
  isDemo,
  accountsReady,
  portfoliosReady,
  dashboardsReady,
  onRenameAccount,
  onRenameProvider,
  onRenamePortfolio,
  onDeleteAccount,
  onDeletePortfolio,
  onCreateDashboard,
  onEditDashboard,
  onDeleteDashboard,
  performanceSeries = EMPTY_PERFORMANCE_SERIES,
  hiddenSeries = EMPTY_HIDDEN_SERIES,
  onTogglePerformanceSeries,
  onResetPerformanceSeries,
  benchmark = "__none__",
  onBenchmarkChange,
  performanceChanges = EMPTY_PERFORMANCE_CHANGES,
  retirementPlans = [defaultRetirementProfile()],
  onRetirementPlanChange,
  onSelectRetirementPlan,
  onCreateRetirementPlan,
  onDuplicateRetirementPlan,
  onRenameRetirementPlan,
  onDeleteRetirementPlan,
  retirementSaveHint = "",
  retirementSaveError = "",
}: {
  accounts: Account[];
  providers: Provider[];
  portfolios: Portfolio[];
  holdings?: Holding[];
  dashboards?: SavedDashboard[];
  activeId: string | null;
  activeHoldingId?: string | null;
  activeProviderId?: string | null;
  activeAccountId?: string | null;
  onSelect: (id: string | null) => void;
  onSelectProvider?: (id: string) => void;
  onSelectAccount?: (id: string) => void;
  onSelectHolding?: (h: Holding) => void;
  onCreateAccount: (name: string) => Promise<unknown>;
  onOpenWizard: (accountId: string | null, providerId?: string | null) => void;
  onRefresh?: () => Promise<void>;
  isDemo?: boolean;
  accountsReady?: boolean;
  portfoliosReady?: boolean;
  dashboardsReady?: boolean;
  onRenameAccount?: (id: string, name: string) => Promise<void>;
  onRenameProvider?: (id: string, name: string) => Promise<void>;
  onRenamePortfolio?: (
    id: string,
    patch: { name?: string; type?: string; accountId?: string | null; providerId?: string | null },
  ) => Promise<void>;
  onDeleteAccount?: (a: Account) => void;
  onDeletePortfolio?: (p: Portfolio) => void;
  onCreateDashboard?: () => void;
  onEditDashboard?: (dashboard: SavedDashboard) => void;
  onDeleteDashboard?: (dashboard: SavedDashboard) => void;
  /** Performance canvas state shared with the Performance panel. */
  performanceSeries?: PerformanceSeries[];
  hiddenSeries?: ReadonlySet<string>;
  onTogglePerformanceSeries?: (key: string) => void;
  onResetPerformanceSeries?: () => void;
  benchmark?: string;
  onBenchmarkChange?: (benchmark: string) => void;
  /** Period change (%) per chart series for the active range. */
  performanceChanges?: Record<string, number | null>;
  /** Retirement plan profiles shared between the sidebar, page and widget. */
  retirementPlans?: RetirementPlanProfile[];
  /** Patch the active retirement plan from the sidebar inputs. */
  onRetirementPlanChange?: (patch: Partial<RetirementPlan>) => void;
  onSelectRetirementPlan?: (id: string) => Promise<void>;
  onCreateRetirementPlan?: (name: string) => Promise<unknown>;
  onDuplicateRetirementPlan?: (id: string) => Promise<unknown>;
  onRenameRetirementPlan?: (id: string, name: string) => Promise<unknown>;
  onDeleteRetirementPlan?: (id: string) => Promise<unknown>;
  retirementSaveHint?: string;
  retirementSaveError?: string;
}) {
  const boot = useWorkspaceBootstrap();
  const bootGoals: Goal[] | undefined = boot?.goals;
  const { settings } = useSettings();
  const pathname = usePathname();
  const activeSpace = spaceForPath(pathname);
  // The search slot is shared by every space; its query is remembered per
  // space for the session, so swapping tabs leaves the input in place.
  const [spaceQueries, setSpaceQueries] = useState<Partial<Record<SpaceId, string>>>({});
  const q = spaceQueries[activeSpace.id] ?? "";
  const setQ = useCallback(
    (value: string) => {
      setSpaceQueries((current) =>
        current[activeSpace.id] === value ? current : { ...current, [activeSpace.id]: value },
      );
    },
    [activeSpace.id],
  );
  const clearQuery = useCallback(() => setQ(""), [setQ]);
  const activeDashboardId = pathname.startsWith("/dashboards/")
    ? (pathname.split("/").filter(Boolean)[1] ?? null)
    : null;

  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const closeMobileMenu = useCallback(() => setMobileOpen(false), []);

  const [editMode, setEditMode] = useState(false);

  const [resizingSidebar, setResizingSidebar] = useState(false);
  const {
    width: sidebarWidth,
    widthRef: sidebarWidthRef,
    applyWidth: applySidebarWidth,
    persistWidth: persistSidebarWidth,
  } = useSidebarWidth();
  const { collapsed: sidebarCollapsed, setCollapsed: setSidebarCollapsed } = useSidebarCollapsed();
  const desktopLayout = useDesktopLayout();
  const focusSearchOnExpandRef = useRef(false);
  const resizePointerIdRef = useRef<number | null>(null);
  const asideRef = useRef<HTMLElement>(null);

  // The search input is in the SSR HTML, so it exists before React hydrates
  // it — but typing into it then is lost when hydration resets the controlled
  // value. Marking the node from the ref callback gives automation (Pulse's
  // sidebar-search action) a post-hydration signal to fill against.
  const searchInputRefCallback = useCallback((el: HTMLInputElement | null) => {
    if (!el) return;
    el.dataset.searchReady = "true";
    if (!focusSearchOnExpandRef.current) return;
    focusSearchOnExpandRef.current = false;
    window.requestAnimationFrame(() => el.focus());
  }, []);

  const toggleSidebar = () => setSidebarCollapsed(!sidebarCollapsed);
  const expandSearch = () => {
    focusSearchOnExpandRef.current = true;
    setSidebarCollapsed(false);
  };

  useEffect(() => {
    if (!resizingSidebar) return;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [resizingSidebar]);

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    resizePointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizingSidebar(true);
  };

  const moveSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (resizePointerIdRef.current !== event.pointerId) return;
    // Pointer samples arrive far faster than React can paint, and each state
    // write here would re-render the whole sidebar and remeasure every chart
    // inside the main column. The width goes straight to the element instead;
    // state and storage catch up once the drag ends.
    const next = clampSidebarWidth(event.clientX);
    if (next === sidebarWidthRef.current) return;
    sidebarWidthRef.current = next;
    const aside = asideRef.current;
    if (aside) aside.style.width = `${next}px`;
  };

  const commitSidebarWidth = () => {
    applySidebarWidth(sidebarWidthRef.current);
    persistSidebarWidth();
  };

  const endSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (resizePointerIdRef.current === null) return;
    resizePointerIdRef.current = null;
    setResizingSidebar(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    commitSidebarWidth();
  };

  // An unrelated render mid-drag would put the last committed width back on the
  // aside, so replay the in-flight one before the frame paints.
  useLayoutEffect(() => {
    if (resizePointerIdRef.current === null) return;
    const aside = asideRef.current;
    if (aside) aside.style.width = `${sidebarWidthRef.current}px`;
  });

  const handleSidebarResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = sidebarWidthRef.current - step;
    else if (event.key === "ArrowRight") next = sidebarWidthRef.current + step;
    else if (event.key === "Home") next = SIDEBAR_MIN_WIDTH;
    else if (event.key === "End") next = SIDEBAR_MAX_WIDTH;
    if (next === null) return;
    event.preventDefault();
    applySidebarWidth(next);
    persistSidebarWidth();
  };

  const resetSidebarWidth = () => {
    applySidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    persistSidebarWidth();
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const menu = mobileMenuRef.current;
    const trigger = mobileMenuTriggerRef.current;
    const getFocusableItems = () =>
      Array.from(
        menu?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
    const handleKeyDown = (event: KeyboardEvent) => {
      // Let any form dialog opened from the menu handle its own Escape and Tab keys.
      if (document.querySelector('[data-slot="dialog-content"]')) return;

      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }

      if (event.key !== "Tab") return;
      const focusableItems = getFocusableItems();
      const first = focusableItems.at(0);
      const last = focusableItems.at(-1);
      const activeElement = document.activeElement;

      if (!first || !last) {
        event.preventDefault();
        menu?.focus();
      } else if (event.shiftKey && (activeElement === first || !menu?.contains(activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (activeElement === last || !menu?.contains(activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    menu?.querySelector<HTMLElement>('[aria-label="Close menu"]')?.focus();
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      trigger?.focus();
    };
  }, [mobileOpen]);

  const tree = useSidebarTree({
    accounts,
    providers,
    portfolios,
    holdings,
    activeId,
    activeHoldingId,
    activeProviderId,
    activeAccountId,
    query: q,
    fxRates: settings.fxRates,
  });
  const interaction = useSidebarTreeInteraction({
    activeId,
    searchTerm: tree.searchTerm,
    onSelect,
    onSelectHolding,
    onCloseMobile: closeMobileMenu,
  });
  const prevActivePortfolioIdRef = useRef<string | null>(activeId);
  const pinPortfolioOpen = interaction.pinPortfolioOpen;
  useEffect(() => {
    const previous = prevActivePortfolioIdRef.current;
    prevActivePortfolioIdRef.current = activeId;
    if (previous && previous !== activeId) pinPortfolioOpen(previous);
  }, [activeId, pinPortfolioOpen]);

  // Jump rows scroll the canvas to a section and focus its first control. The
  // mobile drawer closes first so the target is visible when the page settles.
  const jumpToTarget = useCallback((targetId: string) => {
    setMobileOpen(false);
    // Let the mobile drawer unmount first: its focus trap restores focus to
    // the menu trigger on close, so the target must claim focus afterwards.
    window.setTimeout(() => {
      const target = document.getElementById(targetId);
      if (!target) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      const focusTarget = target.matches("input, select, textarea, button")
        ? target
        : target.querySelector<HTMLElement>(
            "input:not([type='hidden']), select, textarea, button, [tabindex]:not([tabindex='-1'])",
          );
      focusTarget?.focus({ preventScroll: true });
    }, 0);
  }, []);

  const sidebarDialogs = useSidebarDialogs({
    accounts,
    providers,
    currency: settings.currency || "GBP",
    onCreateAccount,
    onRenameAccount,
    onRenameProvider,
    onRenamePortfolio,
    onRefresh,
  });

  const selectProvider = (id: string) => {
    onSelectProvider?.(id);
    setMobileOpen(false);
  };
  const selectAccount = (id: string) => {
    onSelectAccount?.(id);
    setMobileOpen(false);
  };
  const openWizard = (accountId: string | null = null, providerId: string | null = null) => {
    onOpenWizard(accountId, providerId);
    setMobileOpen(false);
  };

  const loading = accountsReady === false || portfoliosReady === false;
  const panelProps: SidebarPanelProps = {
    activeSpace,
    query: q,
    onClearQuery: clearQuery,
    performanceSeries,
    hiddenSeries,
    onTogglePerformanceSeries,
    onResetPerformanceSeries,
    benchmark,
    onBenchmarkChange,
    performanceChanges,
    initialGoals: bootGoals,
    workspaceTotal: tree.workspaceTotal,
    dateFormat: settings.dateFormat,
    onNavigate: closeMobileMenu,
    retirementPlans,
    onRetirementPlanChange,
    onSelectRetirementPlan,
    onCreateRetirementPlan,
    onDuplicateRetirementPlan,
    onRenameRetirementPlan,
    onDeleteRetirementPlan,
    retirementSaveHint,
    retirementSaveError,
    onExpand: toggleSidebar,
    jumpToTarget,
  };

  const renderSidebar = (rail: boolean, isDesktop = true) => (
    <>
      <SidebarMobileHeader onClose={closeMobileMenu} />
      {!rail && (
        <SidebarSearchSlot
          activeSpace={activeSpace}
          query={q}
          onQueryChange={setQ}
          searchInputRef={searchInputRefCallback}
          isDesktop={isDesktop}
          onCollapse={toggleSidebar}
        />
      )}
      {activeSpace.id === "dashboard" ? (
        <nav
          key={`dashboard:${rail ? "rail" : "full"}`}
          aria-label={activeSpace.navLabel}
          className={`space-panel-enter flex-1 overflow-y-auto ${rail ? "p-2 xl:pt-4" : "px-3 pb-3 pt-1"}`}
        >
          {rail ? (
            <RailDashboardNav
              tree={tree}
              interaction={interaction}
              query={q}
              onQueryChange={setQ}
              loading={loading}
              dashboards={dashboards}
              activeDashboardId={activeDashboardId}
              showCustomDashboards={Boolean(settings.showCustomDashboards)}
              onExpand={toggleSidebar}
              onExpandSearch={expandSearch}
              onSelect={onSelect}
              onSelectAccount={selectAccount}
              onSelectHolding={onSelectHolding}
              onOpenWizard={openWizard}
              onCloseMobile={closeMobileMenu}
              onCreateDashboard={onCreateDashboard}
              dialogActions={sidebarDialogs}
            />
          ) : (
            <>
              <AccountTree
                tree={tree}
                interaction={interaction}
                query={q}
                onQueryChange={setQ}
                loading={loading}
                editMode={editMode}
                onToggleEditMode={() => setEditMode((value) => !value)}
                lastRefresh={tree.lastRefresh}
                dateFormat={settings.dateFormat}
                activeAccountId={activeAccountId}
                activeProviderId={activeProviderId}
                onSelectAccount={selectAccount}
                onSelectProvider={selectProvider}
                onSelectHolding={onSelectHolding}
                onOpenWizard={openWizard}
                onDeleteAccount={onDeleteAccount}
                onDeletePortfolio={onDeletePortfolio}
                dialogActions={sidebarDialogs}
              />
              {settings.showCustomDashboards && (
                <SidebarDashboardSection
                  dashboards={dashboards}
                  activeDashboardId={activeDashboardId}
                  editMode={editMode}
                  dashboardsReady={dashboardsReady}
                  onCreateDashboard={onCreateDashboard}
                  onEditDashboard={onEditDashboard}
                  onDeleteDashboard={onDeleteDashboard}
                  onCloseMobile={closeMobileMenu}
                />
              )}
            </>
          )}
        </nav>
      ) : (
        <nav
          key={`${activeSpace.id}:${rail ? "rail" : "full"}`}
          aria-label={activeSpace.navLabel}
          className={`space-panel-enter flex-1 overflow-y-auto ${rail ? "p-2 xl:pt-4" : "px-3 pb-3 pt-1"}`}
        >
          <SidebarSpaceContent {...panelProps} rail={rail} />
        </nav>
      )}
      <SidebarToolRow
        onSelect={onSelect}
        onClose={closeMobileMenu}
        lastRefreshLabel={
          tree.lastRefresh ? fmtRelative(tree.lastRefresh, settings.dateFormat) : null
        }
        isDemo={isDemo}
        rail={rail}
      />
    </>
  );

  return (
    <>
      <Button
        ref={mobileMenuTriggerRef}
        variant="ghost"
        size="icon"
        className="xl:hidden fixed top-3 left-3 z-40 !size-11 bg-black/70 backdrop-blur border border-white/10"
        onClick={() => setMobileOpen(true)}
        aria-label="Open menu"
        aria-controls="mobile-navigation"
        aria-expanded={mobileOpen}
      >
        <Menu className="w-4 h-4" />
      </Button>
      <aside
        ref={asideRef}
        aria-label="Workspace navigation"
        className="hidden xl:flex relative shrink-0 flex-col h-screen sticky top-0 border-r bg-black"
        style={{
          width: sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : sidebarWidth,
          borderColor: "rgba(255,255,255,0.07)",
        }}
      >
        {desktopLayout ? (
          <>
            {renderSidebar(sidebarCollapsed)}
            {!sidebarCollapsed && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize sidebar"
                aria-valuemin={SIDEBAR_MIN_WIDTH}
                aria-valuemax={SIDEBAR_MAX_WIDTH}
                aria-valuenow={sidebarWidth}
                tabIndex={0}
                title="Drag to resize · double-click to reset"
                onPointerDown={startSidebarResize}
                onPointerMove={moveSidebarResize}
                onPointerUp={endSidebarResize}
                onPointerCancel={endSidebarResize}
                onLostPointerCapture={endSidebarResize}
                onKeyDown={handleSidebarResizeKeyDown}
                onDoubleClick={resetSidebarWidth}
                className="group absolute inset-y-0 right-0 z-30 flex w-2 cursor-col-resize touch-none select-none items-center justify-center focus-visible:outline-none"
              >
                <span
                  aria-hidden
                  className={`h-full w-px transition-colors duration-150 ${
                    resizingSidebar
                      ? "bg-white/45"
                      : "bg-transparent group-hover:bg-white/20 group-focus-visible:bg-white/45"
                  }`}
                />
              </div>
            )}
          </>
        ) : null}
      </aside>
      {mobileOpen && !desktopLayout && (
        <div
          ref={mobileMenuRef}
          id="mobile-navigation"
          className="fixed inset-0 z-50 xl:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          tabIndex={-1}
        >
          <div className="w-[85vw] max-w-[380px] bg-black border-r border-white/10 flex flex-col h-full overflow-hidden">
            {renderSidebar(false, false)}
          </div>
          <div
            aria-hidden
            className="flex-1 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}
      {sidebarDialogs.dialogs}
    </>
  );
});
