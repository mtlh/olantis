"use client";

import { useCallback, useRef, useState } from "react";
import {
  LOCAL_RETIREMENT_PROFILE_ID,
  defaultRetirementProfile,
  normalizeRetirementPlanName,
  retirementPlanError,
  type RetirementPlan,
  type RetirementPlanProfile,
} from "@/lib/retirement";
import { useWorkspaceBootstrap } from "@/lib/store";

const EMPTY_PROFILES: RetirementPlanProfile[] = [];

function planInputs(profile: RetirementPlanProfile): RetirementPlan {
  return {
    currentAge: profile.currentAge,
    retireAge: profile.retireAge,
    planToAge: profile.planToAge,
    monthlyContribution: profile.monthlyContribution,
    growthRate: profile.growthRate,
    inflationRate: profile.inflationRate,
    withdrawalRate: profile.withdrawalRate,
    targetIncomeMonthly: profile.targetIncomeMonthly,
    includeStatePension: profile.includeStatePension,
    statePensionMonthly: profile.statePensionMonthly,
    rulesetVersion: profile.rulesetVersion,
  };
}

async function postRetirement<T>(body: unknown): Promise<T> {
  const response = await fetch("/api/retirement", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data != null && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : "Could not save your retirement plans";
    throw new Error(message);
  }
  return data as T;
}

/**
 * Shared retirement plan profiles: seeded from the workspace bootstrap, edited
 * from the contextual sidebar and autosaved to /api/retirement after a short
 * debounce. Lives in the Dashboard so the sidebar, page and widget see the
 * same list and active profile; switching profiles swaps every surface at once.
 */
export function useRetirementPlan() {
  const boot = useWorkspaceBootstrap();
  const [override, setOverride] = useState<RetirementPlanProfile[] | null>(null);
  const [saveHint, setSaveHint] = useState("");
  const [saveError, setSaveError] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<RetirementPlanProfile | null>(null);
  const localResolvedId = useRef<string | null>(null);

  const bootPlans = boot?.retirementPlans ?? EMPTY_PROFILES;
  const storedPlans = override ?? bootPlans;
  const plans = storedPlans.length > 0 ? storedPlans : [defaultRetirementProfile()];
  const activePlan = plans.find((plan) => plan.isActive) ?? plans[0];

  const saveProfile = useCallback(async (profile: RetirementPlanProfile) => {
    try {
      if (profile.id === LOCAL_RETIREMENT_PROFILE_ID) {
        if (localResolvedId.current != null) {
          await postRetirement({
            ...planInputs(profile),
            action: "save",
            id: localResolvedId.current,
          });
        } else {
          const created = await postRetirement<RetirementPlanProfile>({
            ...planInputs(profile),
            action: "create",
            name: profile.name,
          });
          localResolvedId.current = created.id;
          setOverride((current) => {
            const base = current ?? [];
            if (!base.some((plan) => plan.id === LOCAL_RETIREMENT_PROFILE_ID)) return base;
            return base.map((plan) =>
              plan.id === LOCAL_RETIREMENT_PROFILE_ID
                ? { ...created, ...planInputs(plan), id: created.id, name: plan.name }
                : plan,
            );
          });
        }
      } else {
        await postRetirement({ ...planInputs(profile), action: "save", id: profile.id });
      }
      setSaveHint("Saved");
      setSaveError("");
    } catch (error) {
      setSaveHint("");
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not save your plan — it will retry on your next change.",
      );
    }
  }, []);

  const runPendingSave = useCallback(async () => {
    saveTimer.current = null;
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (pending) await saveProfile(pending);
  }, [saveProfile]);

  const flushPendingSave = useCallback(async () => {
    if (saveTimer.current != null) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (pending) await saveProfile(pending);
  }, [saveProfile]);

  const updatePlan = useCallback(
    (patch: Partial<RetirementPlan>) => {
      const next: RetirementPlanProfile = { ...activePlan, ...patch };
      setOverride((current) => {
        const base = current ?? bootPlans;
        const withLocal = base.length > 0 ? base : [activePlan];
        return withLocal.map((plan) => (plan.id === activePlan.id ? next : plan));
      });
      setSaveHint("");
      if (saveTimer.current != null) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      pendingSave.current = null;
      if (retirementPlanError(next) == null) {
        pendingSave.current = next;
        saveTimer.current = setTimeout(() => {
          void runPendingSave();
        }, 700);
      }
    },
    [activePlan, bootPlans, runPendingSave],
  );

  const selectPlan = useCallback(
    async (id: string) => {
      if (id === activePlan.id) return;
      setOverride((current) =>
        (current ?? bootPlans).map((plan) => ({ ...plan, isActive: plan.id === id })),
      );
      setSaveHint("");
      setSaveError("");
      try {
        await Promise.all([flushPendingSave(), postRetirement({ action: "activate", id })]);
      } catch (error) {
        setOverride((current) =>
          (current ?? bootPlans).map((plan) => ({ ...plan, isActive: plan.id === activePlan.id })),
        );
        setSaveError(error instanceof Error ? error.message : "Could not switch plan");
      }
    },
    [activePlan.id, bootPlans, flushPendingSave],
  );

  const ensureLocalSaved = useCallback(async () => {
    if (activePlan.id !== LOCAL_RETIREMENT_PROFILE_ID || localResolvedId.current != null) return;
    const base = await postRetirement<RetirementPlanProfile>({
      ...planInputs(activePlan),
      action: "create",
      name: activePlan.name,
    });
    localResolvedId.current = base.id;
    setOverride([base]);
  }, [activePlan]);

  const createPlan = useCallback(
    async (name: string): Promise<RetirementPlanProfile> => {
      await flushPendingSave();
      await ensureLocalSaved();
      const created = await postRetirement<RetirementPlanProfile>({
        ...planInputs(activePlan),
        action: "create",
        name,
      });
      setOverride((current) => {
        const base = current ?? bootPlans;
        return [...base.map((plan) => ({ ...plan, isActive: false })), created];
      });
      setSaveHint("");
      setSaveError("");
      return created;
    },
    [activePlan, bootPlans, ensureLocalSaved, flushPendingSave],
  );

  const duplicatePlan = useCallback(
    async (id: string): Promise<RetirementPlanProfile> => {
      await flushPendingSave();
      await ensureLocalSaved();
      const targetId = id === LOCAL_RETIREMENT_PROFILE_ID ? (localResolvedId.current ?? id) : id;
      const created = await postRetirement<RetirementPlanProfile>({
        action: "duplicate",
        id: targetId,
      });
      setOverride((current) => {
        const base = current ?? bootPlans;
        return [...base.map((plan) => ({ ...plan, isActive: false })), created];
      });
      setSaveHint("");
      setSaveError("");
      return created;
    },
    [bootPlans, ensureLocalSaved, flushPendingSave],
  );

  const renamePlan = useCallback(
    async (id: string, name: string) => {
      const normalized = normalizeRetirementPlanName(name);
      if (!normalized) throw new Error("name must be 2–40 characters");
      if (id === LOCAL_RETIREMENT_PROFILE_ID) {
        if (pendingSave.current?.id === LOCAL_RETIREMENT_PROFILE_ID) {
          pendingSave.current = { ...pendingSave.current, name: normalized };
        }
        setOverride((current) => {
          const base = current ?? bootPlans;
          const withLocal = base.length > 0 ? base : [defaultRetirementProfile()];
          return withLocal.map((plan) =>
            plan.id === LOCAL_RETIREMENT_PROFILE_ID ? { ...plan, name: normalized } : plan,
          );
        });
        return;
      }
      const result = await postRetirement<{ id: string; name: string }>({
        action: "rename",
        id,
        name: normalized,
      });
      setOverride((current) =>
        (current ?? bootPlans).map((plan) =>
          plan.id === result.id ? { ...plan, name: result.name } : plan,
        ),
      );
    },
    [bootPlans],
  );

  const deletePlan = useCallback(
    async (id: string) => {
      await flushPendingSave();
      const result = await postRetirement<{ activePlanId: string }>({ action: "delete", id });
      setOverride((current) =>
        (current ?? bootPlans)
          .filter((plan) => plan.id !== id)
          .map((plan) => ({ ...plan, isActive: plan.id === result.activePlanId })),
      );
      setSaveHint("");
      setSaveError("");
    },
    [bootPlans, flushPendingSave],
  );

  return {
    plans,
    activePlan,
    updatePlan,
    selectPlan,
    createPlan,
    duplicatePlan,
    renamePlan,
    deletePlan,
    saveHint,
    saveError,
  };
}
