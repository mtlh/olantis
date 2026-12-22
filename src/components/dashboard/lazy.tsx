"use client";

import dynamic from "next/dynamic";
import { ChartCardSkeleton } from "@/components/dashboard/OverviewSkeleton";
import {
  AccountFallback,
  AllocationFallback,
  BelowFoldInsightsFallback,
  BreakdownFallback,
  ChartFallback,
  CustomDashboardFallback,
  DashboardsHomeFallback,
  GoalsFallback,
  HoldingsTableFallback,
  PerformanceFallback,
  PortfolioFallback,
  ProviderFallback,
  RetirementFallback,
  SettingsFallback,
  SidebarPlaceholder,
  StockFallback,
  TradeHistoryFallback,
  WatchlistFallback,
  WizardFallback,
} from "@/components/dashboard/fallbacks";

// Sections and dialogs that are not part of the default dashboard view each get
// their own chunk, so the first paint of a workspace route never parses views it
// does not show. The placeholders copy each section's stable frame (heading,
// hairlines, card edges) so a late chunk cannot move what is already on screen.
// The sidebar ships in its own chunk and only mounts at idle (see the
// idleReady gate at the render site): its tree, search, dialogs and icon set
// are the largest single block of hydration work on every workspace route,
// and none of it is needed for the first paint of the page it frames. The
// placeholder reserves the exact desktop width (and the mobile menu button's
// fixed spot) so the late mount cannot shift layout.
export const Sidebar = dynamic(
  () => import("@/components/Sidebar").then((module) => module.Sidebar),
  {
    ssr: false,
    loading: () => <SidebarPlaceholder />,
  },
);
export const PortfolioInsightsSection = dynamic(
  () =>
    import("@/components/dashboard/PortfolioInsightsSection").then(
      (module) => module.PortfolioInsightsSection,
    ),
  { ssr: false, loading: () => <BelowFoldInsightsFallback /> },
);
export const PortfolioTradeHistory = dynamic(
  () =>
    import("@/components/dashboard/PortfolioTradeHistory").then(
      (module) => module.PortfolioTradeHistory,
    ),
  { ssr: false, loading: () => <TradeHistoryFallback /> },
);
export const SettingsView = dynamic(
  () => import("@/components/Settings").then((module) => module.SettingsView),
  { loading: () => <SettingsFallback /> },
);
// Only one dashboard level renders at a time, so the account, provider and
// holding trees (and the performance page) are split out of the overview chunk
// and loaded when the user actually opens them.
export const PerformanceChart = dynamic(
  () => import("@/components/dashboard/PerformanceChart").then((module) => module.PerformanceChart),
  { loading: () => <PerformanceFallback /> },
);
export const IndividualDashboard = dynamic(
  () =>
    import("@/components/dashboard/IndividualDashboard").then(
      (module) => module.IndividualDashboard,
    ),
  { loading: () => <StockFallback /> },
);
export const AccountDashboard = dynamic(
  () => import("@/components/dashboard/AccountDashboard").then((module) => module.AccountDashboard),
  { loading: () => <AccountFallback /> },
);
export const ProviderDashboard = dynamic(
  () =>
    import("@/components/dashboard/ProviderDashboard").then((module) => module.ProviderDashboard),
  { loading: () => <ProviderFallback /> },
);
// The portfolio level pulls in HoldingsTable, whose row-actions menu and sort
// select are the only eager users of Base UI's menu/select primitives — and
// those drag the whole floating-ui stack (~65KB gzip) into the first load.
// The overview never shows a holdings table, so the level ships as its own
// chunk like the account and provider drill-downs above.
export const PortfolioDashboard = dynamic(
  () =>
    import("@/components/dashboard/PortfolioDashboard").then((module) => module.PortfolioDashboard),
  { loading: () => <PortfolioFallback /> },
);
export const HoldingsTable = dynamic(
  () => import("@/components/dashboard/HoldingsTable").then((module) => module.HoldingsTable),
  { loading: () => <HoldingsTableFallback /> },
);
export const WatchlistPanel = dynamic(
  () => import("@/components/WatchlistPanel").then((module) => module.WatchlistPanel),
  { loading: () => <WatchlistFallback /> },
);
export const GoalPanel = dynamic(
  () => import("@/components/GoalPanel").then((module) => module.GoalPanel),
  { loading: () => <GoalsFallback /> },
);
export const RetirementPanel = dynamic(
  () => import("@/components/RetirementPanel").then((module) => module.RetirementPanel),
  { loading: () => <RetirementFallback /> },
);
export const CreatePortfolioWizard = dynamic(
  () => import("@/components/CreatePortfolioWizard").then((module) => module.CreatePortfolioWizard),
  { ssr: false, loading: () => <WizardFallback /> },
);
export const HoldingDialog = dynamic(
  () => import("@/components/dashboard/HoldingDialog").then((module) => module.HoldingDialog),
  { ssr: false },
);
export const TradeDialog = dynamic(
  () => import("@/components/TradeDialog").then((module) => module.TradeDialog),
  { ssr: false },
);
export const AssignHoldingDialog = dynamic(
  () =>
    import("@/components/dashboard/AssignHoldingDialog").then(
      (module) => module.AssignHoldingDialog,
    ),
  { ssr: false },
);
export const EditPortfolioDialog = dynamic(
  () =>
    import("@/components/dashboard/EditPortfolioDialog").then(
      (module) => module.EditPortfolioDialog,
    ),
  { ssr: false },
);
export const DashboardCreatorDialog = dynamic(
  () =>
    import("@/components/dashboard/DashboardCreatorDialog").then(
      (module) => module.DashboardCreatorDialog,
    ),
  { ssr: false },
);
export const CustomDashboardView = dynamic(
  () => import("@/components/dashboard/CustomDashboard").then((module) => module.CustomDashboard),
  { loading: () => <CustomDashboardFallback /> },
);
export const CustomDashboardHome = dynamic(
  () =>
    import("@/components/dashboard/CustomDashboardHome").then(
      (module) => module.CustomDashboardHome,
    ),
  { loading: () => <DashboardsHomeFallback /> },
);
export const DeleteConfirmationDialog = dynamic(
  () =>
    import("@/components/dashboard/shared/DeleteConfirmationDialog").then(
      (module) => module.DeleteConfirmationDialog,
    ),
  { ssr: false },
);
// Recharts pulls ~100KB+ into the critical bundle. The overview and
// portfolio charts load after first paint; the fallbacks below keep their
// panel frames stable so nothing shifts when the chunk lands.
const loadValueTimeChart = () =>
  import("@/components/dashboard/ValueTimeChart").then((module) => ({
    default: module.ValueTimeChart,
  }));
export const ValueTimeChart = dynamic(loadValueTimeChart, {
  ssr: false,
  loading: () => <ChartFallback />,
});
export const PortfolioValueTimeChart = dynamic(loadValueTimeChart, {
  ssr: false,
  loading: () => <ChartCardSkeleton showSeriesToggle={false} className="lg:col-span-3" />,
});
const loadAllocationCard = () =>
  import("@/components/dashboard/shared/AllocationCard").then((module) => ({
    default: module.AllocationCard,
  }));
export const AllocationCard = dynamic(loadAllocationCard, {
  ssr: false,
  loading: () => <AllocationFallback />,
});
export const PortfolioAllocationCard = dynamic(loadAllocationCard, {
  ssr: false,
  loading: () => <AllocationFallback fillsCard />,
});
export const AccountBreakdownCard = dynamic(
  () =>
    import("@/components/dashboard/AccountBreakdownCard").then((module) => ({
      default: module.AccountBreakdownCard,
    })),
  { ssr: false, loading: () => <BreakdownFallback /> },
);
