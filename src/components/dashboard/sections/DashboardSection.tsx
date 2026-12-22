"use client";

import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";
import { WizardSection } from "@/components/dashboard/sections/WizardSection";
import { HoldingDrilldown } from "@/components/dashboard/sections/HoldingDrilldown";
import { AccountDrilldown } from "@/components/dashboard/sections/AccountDrilldown";
import { ProviderDrilldown } from "@/components/dashboard/sections/ProviderDrilldown";
import { PortfolioDrilldown } from "@/components/dashboard/sections/PortfolioDrilldown";
import { DashboardOverview } from "@/components/dashboard/sections/DashboardOverview";

export function DashboardSection() {
  const { wizardContext, viewHolding, activeAccount, activeProvider, active } = useWorkspaceShell();

  return (
    <WorkspaceSectionFrame>
      {wizardContext ? (
        <WizardSection />
      ) : viewHolding ? (
        <HoldingDrilldown />
      ) : activeAccount ? (
        <AccountDrilldown />
      ) : activeProvider ? (
        <ProviderDrilldown />
      ) : active ? (
        <PortfolioDrilldown />
      ) : (
        <DashboardOverview />
      )}
    </WorkspaceSectionFrame>
  );
}
