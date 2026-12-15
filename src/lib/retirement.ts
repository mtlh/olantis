import {
  CURRENT_RULESET_VERSION,
  resolveRetirementRuleset,
  statePensionMonthly,
  type RetirementRuleset,
} from "./retirement-rules.ts";

/**
 * Projected retirement income: a pure monthly simulation shared by the page,
 * the dashboard widget and the tests. Deterministic (smooth assumed returns,
 * no Monte Carlo) and pre-tax aside from State Pension income itself — see
 * lib/retirement-rules.ts for the versioned UK figures it draws on.
 *
 * Rates are fractions (0.05 = 5%) everywhere in this module. Money is GBP.
 */
export type RetirementPlan = {
  currentAge: number;
  retireAge: number;
  planToAge: number;
  monthlyContribution: number;
  growthRate: number;
  inflationRate: number;
  /** Private-pot income target in today's money; null = no target set. */
  targetIncomeMonthly: number | null;
  includeStatePension: boolean;
  /** Per-user State Pension amount; null = full rate from the ruleset. */
  statePensionMonthly: number | null;
  rulesetVersion: string;
};

export type RetirementInputs = RetirementPlan & { currentPot: number };

export const DEFAULT_RETIREMENT_PLAN: RetirementPlan = {
  currentAge: 35,
  retireAge: 67,
  planToAge: 90,
  monthlyContribution: 0,
  growthRate: 0.05,
  inflationRate: 0.025,
  targetIncomeMonthly: null,
  includeStatePension: true,
  statePensionMonthly: null,
  rulesetVersion: CURRENT_RULESET_VERSION,
};

export type RetirementScenarioKey = "cautious" | "expected" | "optimistic";

export const RETIREMENT_SCENARIOS: ReadonlyArray<{ key: RetirementScenarioKey; label: string; growthOffset: number }> = [
  { key: "cautious", label: "Cautious", growthOffset: -0.015 },
  { key: "expected", label: "Expected", growthOffset: 0 },
  { key: "optimistic", label: "Optimistic", growthOffset: 0.015 },
];

export type RetirementScenario = {
  key: RetirementScenarioKey;
  label: string;
  growthRate: number;
  potAtRetirement: number;
  potAtRetirementToday: number;
  /** Inflation-linked private income the pot sustains to planToAge, today's money. */
  sustainableMonthlyToday: number;
};

export type RetirementPoint = {
  age: number;
  expected: number;
  cautious: number;
  optimistic: number;
};

export type RetirementProjection = {
  ruleset: RetirementRuleset;
  valid: boolean;
  error: string | null;
  yearsToRetirement: number;
  potAtRetirement: number;
  potAtRetirementToday: number;
  /** Expected-scenario sustainable income (today's money, per month). */
  sustainableMonthlyToday: number;
  /** The same income as the first nominal monthly payment at retirement. */
  sustainableMonthlyNominal: number;
  /** State Pension in today's money (0 when toggled off). */
  statePensionMonthlyToday: number;
  /** Private sustainable income + State Pension, once State Pension has started. */
  totalMonthlyToday: number;
  /** Monthly contribution needed for the target income; null when no target. */
  requiredMonthlyForTarget: number | null;
  scenarios: RetirementScenario[];
  /** Yearly pot values in today's money, today → planToAge. */
  seriesToday: RetirementPoint[];
  /** Yearly pot values in nominal money, today → planToAge. */
  seriesNominal: RetirementPoint[];
};

const AGE_MIN = 18;
const AGE_MAX = 100;
const CONTRIBUTION_MAX = 100000;
const GROWTH_MIN = -0.05;
const GROWTH_MAX = 0.15;
const INFLATION_MAX = 0.1;

/** Validate plan fields (everything except the live pot). Returns an error or null. */
export function retirementPlanError(plan: RetirementPlan): string | null {
  if (!Number.isInteger(plan.currentAge) || plan.currentAge < AGE_MIN || plan.currentAge > AGE_MAX) {
    return "Current age must be between 18 and 100.";
  }
  if (!Number.isInteger(plan.retireAge) || plan.retireAge < AGE_MIN || plan.retireAge > AGE_MAX) {
    return "Retirement age must be between 18 and 100.";
  }
  if (!Number.isInteger(plan.planToAge) || plan.planToAge < AGE_MIN || plan.planToAge > AGE_MAX) {
    return "Plan-to age must be between 18 and 100.";
  }
  if (plan.retireAge <= plan.currentAge) return "Retirement age must be after your current age.";
  if (plan.planToAge <= plan.retireAge) return "Plan-to age must be after your retirement age.";
  if (!Number.isFinite(plan.monthlyContribution) || plan.monthlyContribution < 0 || plan.monthlyContribution > CONTRIBUTION_MAX) {
    return "Monthly contribution must be £0–£100,000.";
  }
  if (!Number.isFinite(plan.growthRate) || plan.growthRate < GROWTH_MIN || plan.growthRate > GROWTH_MAX) {
    return "Assumed growth must be between −5% and 15%.";
  }
  if (!Number.isFinite(plan.inflationRate) || plan.inflationRate < 0 || plan.inflationRate > INFLATION_MAX) {
    return "Assumed inflation must be between 0% and 10%.";
  }
  if (plan.targetIncomeMonthly != null && (!Number.isFinite(plan.targetIncomeMonthly) || plan.targetIncomeMonthly < 0 || plan.targetIncomeMonthly > CONTRIBUTION_MAX)) {
    return "Target income must be £0–£100,000 per month.";
  }
  if (plan.statePensionMonthly != null && (!Number.isFinite(plan.statePensionMonthly) || plan.statePensionMonthly < 0 || plan.statePensionMonthly > 5000)) {
    return "State Pension must be £0–£5,000 per month.";
  }
  return null;
}

/**
 * Normalise an untrusted request body into a plan. Numeric fields accept
 * numbers or numeric strings; a target of 0 / "" means "no target". Returns
 * null plus a message the API can show when anything is out of range.
 */
export function parseRetirementPlan(value: unknown): { plan: RetirementPlan } | { error: string } {
  if (value == null || typeof value !== "object") return { error: "invalid body" };
  const record = value as Record<string, unknown>;
  const num = (key: string): number => {
    const raw = record[key];
    return typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  };
  const targetRaw = record.targetIncomeMonthly;
  const target = targetRaw == null || targetRaw === "" ? null : num("targetIncomeMonthly");
  const pensionRaw = record.statePensionMonthly;
  const plan: RetirementPlan = {
    currentAge: Math.round(num("currentAge")),
    retireAge: Math.round(num("retireAge")),
    planToAge: Math.round(num("planToAge")),
    monthlyContribution: num("monthlyContribution"),
    growthRate: num("growthRate"),
    inflationRate: num("inflationRate"),
    targetIncomeMonthly: target != null && target > 0 ? target : null,
    includeStatePension: record.includeStatePension === true || record.includeStatePension === 1,
    statePensionMonthly: pensionRaw == null || pensionRaw === "" ? null : num("statePensionMonthly"),
    rulesetVersion: typeof record.rulesetVersion === "string" && record.rulesetVersion.length > 0 && record.rulesetVersion.length <= 32
      ? record.rulesetVersion
      : CURRENT_RULESET_VERSION,
  };
  if (plan.statePensionMonthly != null && !(plan.statePensionMonthly > 0)) plan.statePensionMonthly = null;
  const error = retirementPlanError(plan);
  return error == null ? { plan } : { error };
}

/** Effective State Pension per month (today's money): user override or ruleset full rate. */
export function effectiveStatePensionMonthly(plan: RetirementPlan, ruleset?: RetirementRuleset): number {
  if (!plan.includeStatePension) return 0;
  if (plan.statePensionMonthly != null) return plan.statePensionMonthly;
  return statePensionMonthly(ruleset ?? resolveRetirementRuleset(plan.rulesetVersion));
}

function accumulate(currentPot: number, monthlyContribution: number, growthRate: number, years: number): number {
  const monthly = growthRate / 12;
  let balance = Math.max(0, currentPot);
  const months = Math.max(0, Math.round(years * 12));
  for (let m = 0; m < months; m++) balance = balance * (1 + monthly) + monthlyContribution;
  return balance;
}

/**
 * Starting monthly withdrawal (today's money, uprated yearly by inflation)
 * that exactly empties `potNominal` at retirement over `drawdownYears`.
 * Binary search on the monotone "survives the whole period" predicate.
 */
function sustainableMonthly(potNominal: number, growthRate: number, inflationRate: number, yearsToRetirement: number, drawdownYears: number): number {
  if (!(potNominal > 0) || drawdownYears <= 0) return 0;
  const monthly = growthRate / 12;
  const totalMonths = Math.round(drawdownYears * 12);
  const survives = (todayMonthly: number): boolean => {
    let balance = potNominal;
    for (let m = 0; m < totalMonths; m++) {
      const withdrawal = todayMonthly * (1 + inflationRate) ** (yearsToRetirement + Math.floor(m / 12));
      balance = balance * (1 + monthly) - withdrawal;
      if (balance < 0) return false;
    }
    return true;
  };
  let lo = 0;
  let hi = potNominal;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (survives(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Monthly contribution whose sustainable income reaches `targetToday`, or null if unreachable inputs. */
function requiredMonthlyForTarget(inputs: RetirementInputs, targetToday: number): number | null {
  const years = inputs.retireAge - inputs.currentAge;
  const drawdownYears = inputs.planToAge - inputs.retireAge;
  const reaches = (monthlyContribution: number): boolean => {
    const pot = accumulate(inputs.currentPot, monthlyContribution, inputs.growthRate, years);
    return sustainableMonthly(pot, inputs.growthRate, inputs.inflationRate, years, drawdownYears) >= targetToday;
  };
  if (reaches(0)) return 0;
  let lo = 0;
  let hi = CONTRIBUTION_MAX;
  if (!reaches(hi)) return null;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (reaches(mid)) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi);
}

function scenarioSeries(
  inputs: RetirementInputs,
  growthRate: number,
  sustainableToday: number,
): { today: number[]; nominal: number[] } {
  const years = inputs.retireAge - inputs.currentAge;
  const drawdownYears = inputs.planToAge - inputs.retireAge;
  const monthly = growthRate / 12;
  const today: number[] = [];
  const nominal: number[] = [];
  let balance = Math.max(0, inputs.currentPot);
  const snapshot = (yearOffset: number) => {
    today.push(Math.max(0, balance) / (1 + inputs.inflationRate) ** yearOffset);
    nominal.push(Math.max(0, balance));
  };
  snapshot(0);
  for (let y = 0; y < years + drawdownYears; y++) {
    for (let m = 0; m < 12; m++) {
      if (y < years) {
        balance = balance * (1 + monthly) + inputs.monthlyContribution;
      } else {
        const withdrawal = sustainableToday * (1 + inputs.inflationRate) ** (years + (y - years));
        balance = balance * (1 + monthly) - withdrawal;
      }
    }
    snapshot(y + 1);
  }
  return { today, nominal };
}

export function projectRetirement(inputs: RetirementInputs): RetirementProjection {
  const ruleset = resolveRetirementRuleset(inputs.rulesetVersion);
  const error = retirementPlanError(inputs) ?? (Number.isFinite(inputs.currentPot) && inputs.currentPot >= 0 ? null : "Current pot must be £0 or more.");
  const years = inputs.retireAge - inputs.currentAge;
  const drawdownYears = inputs.planToAge - inputs.retireAge;
  const inflationFactor = (1 + inputs.inflationRate) ** Math.max(0, years);

  const scenarios: RetirementScenario[] = RETIREMENT_SCENARIOS.map((scenario) => {
    const growthRate = inputs.growthRate + scenario.growthOffset;
    const pot = accumulate(inputs.currentPot, inputs.monthlyContribution, growthRate, years);
    return {
      key: scenario.key,
      label: scenario.label,
      growthRate,
      potAtRetirement: pot,
      potAtRetirementToday: pot / inflationFactor,
      sustainableMonthlyToday: sustainableMonthly(pot, growthRate, inputs.inflationRate, years, drawdownYears),
    };
  });

  const expected = scenarios.find((scenario) => scenario.key === "expected") ?? scenarios[0];
  const expectedPot = expected.potAtRetirement;
  const sustainableToday = expected.sustainableMonthlyToday;
  const statePensionToday = effectiveStatePensionMonthly(inputs, ruleset);

  const byScenario = new Map<RetirementScenarioKey, { today: number[]; nominal: number[] }>();
  for (const scenario of scenarios) {
    byScenario.set(scenario.key, scenarioSeries(inputs, scenario.growthRate, scenario.sustainableMonthlyToday));
  }
  const point = (index: number, key: "today" | "nominal"): RetirementPoint => ({
    age: inputs.currentAge + index,
    expected: byScenario.get("expected")?.[key].at(index) ?? 0,
    cautious: byScenario.get("cautious")?.[key].at(index) ?? 0,
    optimistic: byScenario.get("optimistic")?.[key].at(index) ?? 0,
  });
  const length = years + drawdownYears + 1;

  return {
    ruleset,
    valid: error == null,
    error,
    yearsToRetirement: Math.max(0, years),
    potAtRetirement: expectedPot,
    potAtRetirementToday: expectedPot / inflationFactor,
    sustainableMonthlyToday: sustainableToday,
    sustainableMonthlyNominal: sustainableToday * inflationFactor,
    statePensionMonthlyToday: statePensionToday,
    totalMonthlyToday: sustainableToday + statePensionToday,
    requiredMonthlyForTarget: error == null && inputs.targetIncomeMonthly != null && inputs.targetIncomeMonthly > 0
      ? requiredMonthlyForTarget(inputs, inputs.targetIncomeMonthly)
      : null,
    scenarios,
    seriesToday: Array.from({ length }, (_, index) => point(index, "today")),
    seriesNominal: Array.from({ length }, (_, index) => point(index, "nominal")),
  };
}
