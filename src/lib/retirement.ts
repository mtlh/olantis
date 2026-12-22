import {
  CURRENT_RULESET_VERSION,
  resolveRetirementRuleset,
  statePensionMonthly,
  type RetirementRuleset,
} from "./retirement-rules.ts";

/**
 * Projected retirement income: a pure monthly simulation shared by the page,
 * the dashboard widget and the tests. Deterministic (smooth assumed returns,
 * no Monte Carlo). Gross income is drawn from the whole pot, then split by
 * account type (pension / ISA / GIA / other) with an estimated tax bill that
 * applies the ruleset income-tax bands to pension + State Pension income and
 * CGT to taxable-account gains — see lib/retirement-rules.ts for the figures.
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
  /** Share of the pot at retirement withdrawn per year (inflation-uprated yearly). */
  withdrawalRate: number;
  /** Private-pot income target in today's money; null = no target set. */
  targetIncomeMonthly: number | null;
  includeStatePension: boolean;
  /** Per-user State Pension amount; null = full rate from the ruleset. */
  statePensionMonthly: number | null;
  rulesetVersion: string;
};

/**
 * Account wrapper inferred from a portfolio's/account's/provider's name —
 * the workspace has no explicit wrapper field, so users name things
 * "ISA — Global Tracker" or "SIPP — Retirement". "other" is anything the
 * name gives no wrapper away for, and is taxed as a taxable account.
 */
export type RetirementAccountKind = "pension" | "isa" | "gia" | "other";

const RETIREMENT_ACCOUNT_LABELS: Record<RetirementAccountKind, string> = {
  pension: "Pension",
  isa: "ISA",
  gia: "GIA (taxable)",
  other: "Other / unclassified",
};

/** Today's value in one account type; `costBasis` feeds the GIA gain share. */
export type RetirementBucketInput = {
  kind: RetirementAccountKind;
  currentValue: number;
  costBasis?: number;
};

export type RetirementInputs = RetirementPlan & {
  currentPot: number;
  /**
   * Split of `currentPot` by account type. Omit it (older callers, the
   * widget) and the whole pot is treated as one unclassified bucket.
   * Buckets are merged by kind and rescaled so they sum to `currentPot`;
   * the monthly contribution is shared between them pro-rata to value.
   */
  buckets?: readonly RetirementBucketInput[];
};

/**
 * Classify a portfolio from the names attached to it, most specific first:
 * an explicit wrapper token in the portfolio name wins over the account it
 * sits in, which wins over the provider. Pension beats ISA beats GIA when a
 * name carries more than one token.
 */
export function classifyRetirementAccount(names: {
  portfolioName?: string | null;
  accountName?: string | null;
  providerName?: string | null;
}): RetirementAccountKind {
  const haystack = [names.portfolioName, names.accountName, names.providerName]
    .filter((name): name is string => name != null && name.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (/\b(sipp|ssas|pension)\b/.test(haystack)) return "pension";
  if (/\bisa\b/.test(haystack) || haystack.includes("individual savings account")) return "isa";
  if (
    /\bgia\b/.test(haystack) ||
    haystack.includes("general investment account") ||
    /taxable (investment )?account/.test(haystack)
  )
    return "gia";
  return "other";
}

/** Default drawdown share of the pot at retirement withdrawn per year — the classic 4% rule of thumb. */
const DEFAULT_WITHDRAWAL_RATE = 0.04;

export const DEFAULT_RETIREMENT_PLAN: RetirementPlan = {
  currentAge: 35,
  retireAge: 67,
  planToAge: 90,
  monthlyContribution: 0,
  growthRate: 0.05,
  inflationRate: 0.025,
  withdrawalRate: DEFAULT_WITHDRAWAL_RATE,
  targetIncomeMonthly: null,
  includeStatePension: true,
  statePensionMonthly: null,
  rulesetVersion: CURRENT_RULESET_VERSION,
};

/** Current pot passed to projections: a negative portfolio value counts as zero. */
export function retirementCurrentPot(currentValue: number): number {
  return Math.max(0, currentValue);
}

/** A named, switchable retirement what-if profile stored per user. */
export type RetirementPlanProfile = RetirementPlan & {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export const RETIREMENT_PLAN_NAME_MIN = 2;
export const RETIREMENT_PLAN_NAME_MAX = 40;
export const DEFAULT_RETIREMENT_PLAN_NAME = "Base plan";
/**
 * Client-only placeholder id used until a brand-new workspace saves its first
 * profile. It is never written to the database.
 */
export const LOCAL_RETIREMENT_PROFILE_ID = "local-base-plan";

export function defaultRetirementProfile(): RetirementPlanProfile {
  return {
    ...DEFAULT_RETIREMENT_PLAN,
    id: LOCAL_RETIREMENT_PROFILE_ID,
    name: DEFAULT_RETIREMENT_PLAN_NAME,
    isActive: true,
    sortOrder: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

/** Trim, collapse whitespace and strip control characters; null when invalid. */
export function normalizeRetirementPlanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (name.length < RETIREMENT_PLAN_NAME_MIN || name.length > RETIREMENT_PLAN_NAME_MAX) return null;
  return name;
}

/** First available "<source> copy" / "<source> copy 2" name within the limit. */
export function nextRetirementCopyName(
  sourceName: string,
  existingNames: Iterable<string>,
): string {
  const base = normalizeRetirementPlanName(sourceName) ?? DEFAULT_RETIREMENT_PLAN_NAME;
  const taken = new Set([...existingNames].map((name) => name.trim().toLowerCase()));
  const suffix = " copy";
  let counter = 1;
  while (true) {
    const extra = counter === 1 ? "" : ` ${counter}`;
    const room = RETIREMENT_PLAN_NAME_MAX - suffix.length - extra.length;
    const candidate = `${base.slice(0, room).trimEnd()}${suffix}${extra}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
    counter += 1;
  }
}

export type RetirementScenarioKey = "cautious" | "expected" | "optimistic";

const RETIREMENT_SCENARIOS: ReadonlyArray<{
  key: RetirementScenarioKey;
  label: string;
  growthOffset: number;
}> = [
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
  /** First monthly withdrawal at the plan's withdrawal rate, today's money. */
  withdrawalMonthlyToday: number;
  /** Age the pot reaches £0 under this scenario; null = still funded at planToAge. */
  lastsToAge: number | null;
  /** Pot left at planToAge in today's money (£0 when it runs out early). */
  potAtPlanAgeToday: number;
};

export type RetirementPoint = {
  age: number;
  expected: number;
  cautious: number;
  optimistic: number;
};

export type RetirementIncomeKind = RetirementAccountKind | "statePension";

/** One slice of the expected monthly income, with its estimated tax. */
export type RetirementIncomeItem = {
  kind: RetirementIncomeKind;
  label: string;
  /** Value in this wrapper today (£); 0 for State Pension. */
  currentValueToday: number;
  /** Gross income this slice pays per month, today's money (expected scenario). */
  grossMonthlyToday: number;
  /** Estimated tax on that slice per month, today's money. */
  estimatedTaxMonthlyToday: number;
  netMonthlyToday: number;
  /** Estimated tax as a fraction of this slice's gross income (0 when gross is 0). */
  effectiveTaxRate: number;
  /** How the slice is taxed, in words for the breakdown table. */
  basis: string;
};

export type RetirementProjection = {
  ruleset: RetirementRuleset;
  valid: boolean;
  error: string | null;
  yearsToRetirement: number;
  potAtRetirement: number;
  potAtRetirementToday: number;
  /** Expected-scenario first monthly withdrawal (today's money). */
  withdrawalMonthlyToday: number;
  /** The same withdrawal as the first nominal monthly payment at retirement. */
  withdrawalMonthlyNominal: number;
  /** Age the expected pot reaches £0; null = still funded at planToAge. */
  lastsToAge: number | null;
  /** Expected pot left at planToAge in today's money (£0 when it runs out early). */
  potAtPlanAgeToday: number;
  /** State Pension in today's money (0 when toggled off). */
  statePensionMonthlyToday: number;
  /** Private withdrawal + State Pension, once State Pension has started. */
  totalMonthlyToday: number;
  /** Monthly contribution needed for the target income; null when no target. */
  requiredMonthlyForTarget: number | null;
  /**
   * Expected gross income split by account type (+ State Pension), each
   * slice with its estimated tax. Slices' gross sums to
   * `totalMonthlyToday` (within solver tolerance).
   */
  incomeBreakdown: RetirementIncomeItem[];
  /** Estimated tax on the total monthly income (today's money). */
  estimatedTaxMonthlyToday: number;
  /** Total monthly income after that estimated tax (today's money). */
  netMonthlyToday: number;
  /** Estimated tax as a fraction of `totalMonthlyToday` (0 when total is 0). */
  effectiveTaxRate: number;
  /** Income-tax rate on the next £1 of pension income (taper included). */
  marginalIncomeTaxRate: number;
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
const WITHDRAWAL_MAX = 0.2;

/** Validate plan fields (everything except the live pot). Returns an error or null. */
export function retirementPlanError(plan: RetirementPlan): string | null {
  if (
    !Number.isInteger(plan.currentAge) ||
    plan.currentAge < AGE_MIN ||
    plan.currentAge > AGE_MAX
  ) {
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
  if (
    !Number.isFinite(plan.monthlyContribution) ||
    plan.monthlyContribution < 0 ||
    plan.monthlyContribution > CONTRIBUTION_MAX
  ) {
    return "Monthly contribution must be £0–£100,000.";
  }
  if (
    !Number.isFinite(plan.growthRate) ||
    plan.growthRate < GROWTH_MIN ||
    plan.growthRate > GROWTH_MAX
  ) {
    return "Assumed growth must be between −5% and 15%.";
  }
  if (
    !Number.isFinite(plan.inflationRate) ||
    plan.inflationRate < 0 ||
    plan.inflationRate > INFLATION_MAX
  ) {
    return "Assumed inflation must be between 0% and 10%.";
  }
  if (
    !Number.isFinite(plan.withdrawalRate) ||
    plan.withdrawalRate < 0 ||
    plan.withdrawalRate > WITHDRAWAL_MAX
  ) {
    return "Withdrawal rate must be between 0% and 20% per year.";
  }
  if (
    plan.targetIncomeMonthly != null &&
    (!Number.isFinite(plan.targetIncomeMonthly) ||
      plan.targetIncomeMonthly < 0 ||
      plan.targetIncomeMonthly > CONTRIBUTION_MAX)
  ) {
    return "Target income must be £0–£100,000 per month.";
  }
  if (
    plan.statePensionMonthly != null &&
    (!Number.isFinite(plan.statePensionMonthly) ||
      plan.statePensionMonthly < 0 ||
      plan.statePensionMonthly > 5000)
  ) {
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
  const withdrawalRaw = record.withdrawalRate;
  const plan: RetirementPlan = {
    currentAge: Math.round(num("currentAge")),
    retireAge: Math.round(num("retireAge")),
    planToAge: Math.round(num("planToAge")),
    monthlyContribution: num("monthlyContribution"),
    growthRate: num("growthRate"),
    inflationRate: num("inflationRate"),
    // Plans saved before the withdrawal-rate assumption existed have no field;
    // they fall back to the 4% default rather than failing validation.
    withdrawalRate:
      withdrawalRaw == null || withdrawalRaw === ""
        ? DEFAULT_WITHDRAWAL_RATE
        : num("withdrawalRate"),
    targetIncomeMonthly: target != null && target > 0 ? target : null,
    includeStatePension: record.includeStatePension === true || record.includeStatePension === 1,
    statePensionMonthly:
      pensionRaw == null || pensionRaw === "" ? null : num("statePensionMonthly"),
    rulesetVersion:
      typeof record.rulesetVersion === "string" &&
      record.rulesetVersion.length > 0 &&
      record.rulesetVersion.length <= 32
        ? record.rulesetVersion
        : CURRENT_RULESET_VERSION,
  };
  if (plan.statePensionMonthly != null && !(plan.statePensionMonthly > 0))
    plan.statePensionMonthly = null;
  const error = retirementPlanError(plan);
  return error == null ? { plan } : { error };
}

/** Effective State Pension per month (today's money): user override or ruleset full rate. */
export function effectiveStatePensionMonthly(
  plan: RetirementPlan,
  ruleset?: RetirementRuleset,
): number {
  if (!plan.includeStatePension) return 0;
  if (plan.statePensionMonthly != null) return plan.statePensionMonthly;
  return statePensionMonthly(ruleset ?? resolveRetirementRuleset(plan.rulesetVersion));
}

function accumulate(
  currentPot: number,
  monthlyContribution: number,
  growthRate: number,
  years: number,
): number {
  const monthly = growthRate / 12;
  let balance = Math.max(0, currentPot);
  const months = Math.max(0, Math.round(years * 12));
  for (let m = 0; m < months; m++) balance = balance * (1 + monthly) + monthlyContribution;
  return balance;
}

/**
 * First monthly withdrawal (today's money) at the plan's withdrawal rate:
 * `withdrawalRate` of the pot at retirement per year, uprated by inflation
 * each year of drawdown (see scenarioSeries). £0 when there is no pot or
 * the rate is 0.
 */
function withdrawalMonthlyToday(
  potNominal: number,
  withdrawalRate: number,
  inflationRate: number,
  yearsToRetirement: number,
): number {
  if (!(potNominal > 0) || !(withdrawalRate > 0)) return 0;
  return (withdrawalRate * potNominal) / (1 + inflationRate) ** Math.max(0, yearsToRetirement) / 12;
}

/** Monthly contribution whose first withdrawal reaches `targetToday`, or null if unreachable inputs. */
function requiredMonthlyForTarget(inputs: RetirementInputs, targetToday: number): number | null {
  const years = inputs.retireAge - inputs.currentAge;
  const reaches = (monthlyContribution: number): boolean => {
    const pot = accumulate(inputs.currentPot, monthlyContribution, inputs.growthRate, years);
    return (
      withdrawalMonthlyToday(pot, inputs.withdrawalRate, inputs.inflationRate, years) >= targetToday
    );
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
  withdrawalToday: number,
): { today: number[]; nominal: number[]; lastsToAge: number | null } {
  const years = inputs.retireAge - inputs.currentAge;
  const drawdownYears = inputs.planToAge - inputs.retireAge;
  const monthly = growthRate / 12;
  const today: number[] = [];
  const nominal: number[] = [];
  let balance = Math.max(0, inputs.currentPot);
  let lastsToAge: number | null = null;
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
        const withdrawal = withdrawalToday * (1 + inputs.inflationRate) ** (years + (y - years));
        balance = Math.max(0, balance * (1 + monthly) - withdrawal);
      }
    }
    snapshot(y + 1);
    // First year-end at £0 during drawdown (yearly granularity, like the
    // series itself). A £0 withdrawal or pot never "runs out" — lastsToAge
    // stays null and the £0 income is surfaced via the withdrawal amount.
    if (y >= years && lastsToAge == null && withdrawalToday > 0 && balance <= 0) {
      lastsToAge = inputs.currentAge + y + 1;
    }
  }
  return { today, nominal, lastsToAge };
}

/** Personal Allowance after the £100k taper (£1 lost per £2 of income over it). */
export function effectivePersonalAllowance(
  ruleset: RetirementRuleset,
  annualIncome: number,
): number {
  const over = Math.max(0, annualIncome - ruleset.personalAllowanceTaperThreshold);
  return Math.max(0, ruleset.personalAllowance - over / 2);
}

/**
 * UK income tax on an annual income under the ruleset bands (England rates).
 * Band widths are the taxable-income widths between the thresholds, so the
 * tapered Personal Allowance widens the taxable slice rather than moving
 * the band edges.
 */
export function incomeTaxAnnual(ruleset: RetirementRuleset, annualIncome: number): number {
  const taxable = Math.max(0, annualIncome - effectivePersonalAllowance(ruleset, annualIncome));
  const basicWidth = Math.max(0, ruleset.higherRateThreshold - ruleset.personalAllowance);
  const higherWidth = Math.max(0, ruleset.additionalRateThreshold - ruleset.higherRateThreshold);
  const inBasic = Math.min(taxable, basicWidth);
  const inHigher = Math.min(Math.max(0, taxable - basicWidth), higherWidth);
  const inAdditional = Math.max(0, taxable - basicWidth - higherWidth);
  return (
    inBasic * ruleset.basicRate +
    inHigher * ruleset.higherRate +
    inAdditional * ruleset.additionalRate
  );
}

const BUCKET_ORDER: readonly RetirementAccountKind[] = ["pension", "isa", "gia", "other"];

type NormalisedBucket = {
  kind: RetirementAccountKind;
  currentValue: number;
  costBasis: number | null;
};

function normaliseBuckets(inputs: RetirementInputs): NormalisedBucket[] {
  const merged = new Map<RetirementAccountKind, NormalisedBucket>();
  for (const bucket of inputs.buckets ?? []) {
    if (!Number.isFinite(bucket.currentValue) || bucket.currentValue < 0) continue;
    const existing = merged.get(bucket.kind);
    const cost =
      bucket.costBasis != null && Number.isFinite(bucket.costBasis) && bucket.costBasis >= 0
        ? bucket.costBasis
        : null;
    if (existing) {
      existing.currentValue += bucket.currentValue;
      existing.costBasis =
        existing.costBasis == null && cost == null ? null : (existing.costBasis ?? 0) + (cost ?? 0);
    } else {
      merged.set(bucket.kind, {
        kind: bucket.kind,
        currentValue: bucket.currentValue,
        costBasis: cost,
      });
    }
  }
  const pot = Math.max(0, inputs.currentPot);
  if (merged.size === 0) return [{ kind: "other", currentValue: pot, costBasis: null }];
  const total = [...merged.values()].reduce((sum, bucket) => sum + bucket.currentValue, 0);
  if (total > 0) {
    const scale = pot / total;
    for (const bucket of merged.values()) {
      bucket.currentValue *= scale;
      if (bucket.costBasis != null) bucket.costBasis *= scale;
    }
  } else if (pot > 0) {
    const fallback = merged.get("other") ?? merged.get("pension") ?? [...merged.values()].at(0);
    if (fallback) fallback.currentValue = pot;
  }
  return BUCKET_ORDER.flatMap((kind) => {
    const bucket = merged.get(kind);
    return bucket ? [bucket] : [];
  });
}

function incomeBreakdown(
  inputs: RetirementInputs,
  ruleset: RetirementRuleset,
  growthRate: number,
  statePensionToday: number,
): {
  items: RetirementIncomeItem[];
  estimatedTaxMonthlyToday: number;
  marginalIncomeTaxRate: number;
} {
  const years = inputs.retireAge - inputs.currentAge;
  const buckets = normaliseBuckets(inputs);
  const totalValue = buckets.reduce((sum, bucket) => sum + bucket.currentValue, 0);

  // Contributions follow the money already there; with an empty pot they go
  // to the pension bucket if there is one, else the first bucket listed.
  const contributionFor = (bucket: NormalisedBucket): number => {
    if (totalValue > 0) return (bucket.currentValue / totalValue) * inputs.monthlyContribution;
    const preferred =
      buckets.find((entry) => entry.kind === "pension")?.kind ?? buckets.at(0)?.kind;
    return bucket.kind === preferred ? inputs.monthlyContribution : 0;
  };

  const grossByKind = new Map<RetirementAccountKind, number>();
  for (const bucket of buckets) {
    const pot = accumulate(bucket.currentValue, contributionFor(bucket), growthRate, years);
    grossByKind.set(
      bucket.kind,
      withdrawalMonthlyToday(pot, inputs.withdrawalRate, inputs.inflationRate, years),
    );
  }

  // Gains are realised pro-rata as a taxable bucket is drawn: only the gain
  // share of each withdrawal is a chargeable gain.
  const gainByKind = new Map<RetirementAccountKind, number>();
  for (const bucket of buckets) {
    if (bucket.kind !== "gia" && bucket.kind !== "other") continue;
    const fraction =
      bucket.costBasis != null && bucket.currentValue > 0
        ? Math.min(1, Math.max(0, (bucket.currentValue - bucket.costBasis) / bucket.currentValue))
        : 0;
    gainByKind.set(bucket.kind, (grossByKind.get(bucket.kind) ?? 0) * 12 * fraction);
  }
  const pensionAnnual = (grossByKind.get("pension") ?? 0) * 12;
  const stateAnnual = statePensionToday * 12;
  const totalGain = [...gainByKind.values()].reduce((sum, gain) => sum + gain, 0);
  const taxableGain = Math.max(0, totalGain - ruleset.cgtAnnualExemptAmount);
  // Gains first fill any basic-rate band the pension/State Pension left unused.
  const basicRoom = Math.max(0, ruleset.higherRateThreshold - (stateAnnual + pensionAnnual));
  const gainInBasic = Math.min(taxableGain, basicRoom);
  const cgtAnnual =
    gainInBasic * ruleset.cgtBasicRate + (taxableGain - gainInBasic) * ruleset.cgtHigherRate;

  // Stack State Pension below the private pension: it uses the Personal
  // Allowance first, so the pension slice pays the tax its income adds.
  const stateTaxAnnual = statePensionToday > 0 ? incomeTaxAnnual(ruleset, stateAnnual) : 0;
  const pensionTaxAnnual = Math.max(
    0,
    incomeTaxAnnual(ruleset, stateAnnual + pensionAnnual) - stateTaxAnnual,
  );

  const basisByKind: Record<RetirementAccountKind, string> = {
    pension: "Taxed as income",
    isa: "Tax-free",
    gia: "CGT on gains above the yearly exempt amount",
    other: "Assumed taxable — CGT on gains",
  };
  const item = (
    kind: RetirementIncomeKind,
    label: string,
    currentValueToday: number,
    grossMonthlyToday: number,
    taxAnnual: number,
    basis: string,
  ): RetirementIncomeItem => ({
    kind,
    label,
    currentValueToday,
    grossMonthlyToday,
    estimatedTaxMonthlyToday: taxAnnual / 12,
    netMonthlyToday: grossMonthlyToday - taxAnnual / 12,
    effectiveTaxRate: grossMonthlyToday > 0 ? taxAnnual / (grossMonthlyToday * 12) : 0,
    basis,
  });

  const items: RetirementIncomeItem[] = buckets.map((bucket) => {
    const gross = grossByKind.get(bucket.kind) ?? 0;
    const taxAnnual =
      bucket.kind === "pension"
        ? pensionTaxAnnual
        : bucket.kind === "isa"
          ? 0
          : totalGain > 0
            ? cgtAnnual * ((gainByKind.get(bucket.kind) ?? 0) / totalGain)
            : 0;
    return item(
      bucket.kind,
      RETIREMENT_ACCOUNT_LABELS[bucket.kind],
      bucket.currentValue,
      gross,
      taxAnnual,
      basisByKind[bucket.kind],
    );
  });
  items.push(
    item("statePension", "State Pension", 0, statePensionToday, stateTaxAnnual, "Taxed as income"),
  );

  const incomeAnnual = stateAnnual + pensionAnnual;
  const marginalIncomeTaxRate = Math.min(
    1,
    Math.max(
      0,
      (incomeTaxAnnual(ruleset, incomeAnnual + 1200) - incomeTaxAnnual(ruleset, incomeAnnual)) /
        1200,
    ),
  );
  return {
    items,
    estimatedTaxMonthlyToday: items.reduce((sum, entry) => sum + entry.estimatedTaxMonthlyToday, 0),
    marginalIncomeTaxRate,
  };
}

export function projectRetirement(inputs: RetirementInputs): RetirementProjection {
  const ruleset = resolveRetirementRuleset(inputs.rulesetVersion);
  const error =
    retirementPlanError(inputs) ??
    (Number.isFinite(inputs.currentPot) && inputs.currentPot >= 0
      ? null
      : "Current pot must be £0 or more.");
  const years = inputs.retireAge - inputs.currentAge;
  const drawdownYears = inputs.planToAge - inputs.retireAge;
  const inflationFactor = (1 + inputs.inflationRate) ** Math.max(0, years);

  const baseScenarios = RETIREMENT_SCENARIOS.map((scenario) => {
    const growthRate = inputs.growthRate + scenario.growthOffset;
    const pot = accumulate(inputs.currentPot, inputs.monthlyContribution, growthRate, years);
    const potToday = pot / inflationFactor;
    return {
      key: scenario.key,
      label: scenario.label,
      growthRate,
      potAtRetirement: pot,
      potAtRetirementToday: potToday,
      withdrawalMonthlyToday: withdrawalMonthlyToday(
        pot,
        inputs.withdrawalRate,
        inputs.inflationRate,
        years,
      ),
    };
  });

  const byScenario = new Map<
    RetirementScenarioKey,
    { today: number[]; nominal: number[]; lastsToAge: number | null }
  >();
  for (const scenario of baseScenarios) {
    byScenario.set(
      scenario.key,
      scenarioSeries(inputs, scenario.growthRate, scenario.withdrawalMonthlyToday),
    );
  }
  const scenarios: RetirementScenario[] = baseScenarios.map((scenario) => {
    const series = byScenario.get(scenario.key);
    return {
      ...scenario,
      lastsToAge: series?.lastsToAge ?? null,
      potAtPlanAgeToday: series?.today.at(-1) ?? 0,
    };
  });

  const expected = scenarios.find((scenario) => scenario.key === "expected") ?? scenarios[0];
  const expectedPot = expected.potAtRetirement;
  const withdrawalToday = expected.withdrawalMonthlyToday;
  const statePensionToday = effectiveStatePensionMonthly(inputs, ruleset);
  const point = (index: number, key: "today" | "nominal"): RetirementPoint => ({
    age: inputs.currentAge + index,
    expected: byScenario.get("expected")?.[key].at(index) ?? 0,
    cautious: byScenario.get("cautious")?.[key].at(index) ?? 0,
    optimistic: byScenario.get("optimistic")?.[key].at(index) ?? 0,
  });
  const length = years + drawdownYears + 1;
  const breakdown = incomeBreakdown(inputs, ruleset, inputs.growthRate, statePensionToday);
  const totalMonthly = withdrawalToday + statePensionToday;

  return {
    ruleset,
    valid: error == null,
    error,
    yearsToRetirement: Math.max(0, years),
    potAtRetirement: expectedPot,
    potAtRetirementToday: expectedPot / inflationFactor,
    withdrawalMonthlyToday: withdrawalToday,
    withdrawalMonthlyNominal: withdrawalToday * inflationFactor,
    lastsToAge: expected.lastsToAge,
    potAtPlanAgeToday: expected.potAtPlanAgeToday,
    statePensionMonthlyToday: statePensionToday,
    totalMonthlyToday: withdrawalToday + statePensionToday,
    requiredMonthlyForTarget:
      error == null && inputs.targetIncomeMonthly != null && inputs.targetIncomeMonthly > 0
        ? requiredMonthlyForTarget(inputs, inputs.targetIncomeMonthly)
        : null,
    incomeBreakdown: breakdown.items,
    estimatedTaxMonthlyToday: breakdown.estimatedTaxMonthlyToday,
    netMonthlyToday: totalMonthly - breakdown.estimatedTaxMonthlyToday,
    effectiveTaxRate: totalMonthly > 0 ? breakdown.estimatedTaxMonthlyToday / totalMonthly : 0,
    marginalIncomeTaxRate: breakdown.marginalIncomeTaxRate,
    scenarios,
    seriesToday: Array.from({ length }, (_, index) => point(index, "today")),
    seriesNominal: Array.from({ length }, (_, index) => point(index, "nominal")),
  };
}
