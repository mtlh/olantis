"use client";

import { CreatePortfolioWizard } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";

export function WizardSection() {
  const {
    wizardContext,
    closeWizard,
    accounts,
    providers,
    handleWizardCreate,
    handleCreateAccount,
  } = useWorkspaceShell();

  if (!wizardContext) return null;

  return (
    <CreatePortfolioWizard
      // Remounting is the reset: a new wizard context means fresh
      // defaults, so no effect has to copy props into state.
      key={`${wizardContext.accountId ?? "none"}:${wizardContext.providerId ?? "none"}`}
      open
      onOpenChange={(open) => {
        if (!open) closeWizard();
      }}
      accounts={accounts}
      providers={providers}
      defaultAccountId={wizardContext.accountId}
      defaultProviderId={wizardContext.providerId}
      onCreate={handleWizardCreate}
      onCreateAccount={handleCreateAccount}
      inline
    />
  );
}
