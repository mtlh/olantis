"use client";

import { useCallback, useRef, useState } from "react";
import { DEFAULT_RETIREMENT_PLAN, retirementPlanError, type RetirementPlan } from "@/lib/retirement";
import { useWorkspaceBootstrap } from "@/lib/store";

/**
 * Shared retirement plan state: seeded from the workspace bootstrap, edited
 * from the contextual sidebar and autosaved to /api/retirement after a short
 * debounce. Lives in the Dashboard so the sidebar and page see one plan.
 */
export function useRetirementPlan() {
  const boot = useWorkspaceBootstrap();
  const [override, setOverride] = useState<RetirementPlan | null>(null);
  const [saveHint, setSaveHint] = useState("");
  const [saveError, setSaveError] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const plan = override ?? boot?.retirementPlan ?? DEFAULT_RETIREMENT_PLAN;

  const savePlan = useCallback(async (nextPlan: RetirementPlan) => {
    try {
      const response = await fetch("/api/retirement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextPlan),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(data?.error ?? "Could not save");
      }
      setSaveHint("Saved");
      setSaveError("");
    } catch (error) {
      setSaveHint("");
      setSaveError(error instanceof Error ? error.message : "Could not save your plan — it will retry on your next change.");
    }
  }, []);

  const updatePlan = useCallback((patch: Partial<RetirementPlan>) => {
    const next = { ...plan, ...patch };
    setOverride(next);
    setSaveHint("");
    if (saveTimer.current != null) clearTimeout(saveTimer.current);
    if (retirementPlanError(next) == null) {
      saveTimer.current = setTimeout(() => void savePlan(next), 700);
    }
  }, [plan, savePlan]);

  return { plan, updatePlan, saveHint, saveError };
}
