/**
 * Versioned UK tax-year rules for the retirement projection.
 *
 * Figures that change with each tax year live here — and only here — keyed by
 * tax year, so rolling forward is adding one entry and bumping
 * CURRENT_RULESET_VERSION. Nothing tax-derived is stored in the database:
 * a saved plan records the ruleset version it was made under, and amounts are
 * resolved through this module at read time, so a stale £ figure can never be
 * baked into a row. The UI labels which tax year's rules a figure uses.
 */
export type RetirementRuleset = {
  /** Stable key stored on the plan row, e.g. "UK-2026-27". */
  version: string;
  /** Human label shown in the UI, e.g. "UK 2026/27 rules". */
  label: string;
  /** Full new State Pension, £ per week (DWP rate for the tax year). */
  statePensionWeekly: number;
  /**
   * Age State Pension income starts in the projection. This is the age for
   * the current cohort (66 → 67 phased by date of birth, 68 scheduled
   * 2044–46); individual entitlement depends on the NI record, hence the
   * per-user override on the plan.
   */
  statePensionAge: number;
  personalAllowance: number;
  /** Top of the basic-rate band as a total-income limit (£50,270 in 2026/27). */
  higherRateThreshold: number;
  /** Top of the higher-rate band as a total-income limit (£125,140 in 2026/27). */
  additionalRateThreshold: number;
  /** Income above this loses £1 of Personal Allowance per £2 over it. */
  personalAllowanceTaperThreshold: number;
  basicRate: number;
  higherRate: number;
  additionalRate: number;
  /** CGT on share gains inside the unused basic-rate band. */
  cgtBasicRate: number;
  /** CGT on share gains above the basic-rate band. */
  cgtHigherRate: number;
  isaAllowance: number;
  pensionAnnualAllowance: number;
  moneyPurchaseAnnualAllowance: number;
  cgtAnnualExemptAmount: number;
  dividendAllowance: number;
};

/** Full new State Pension needs 35 qualifying NI years (minimum 10 for any). */
export const UK_2026_27: RetirementRuleset = {
  version: "UK-2026-27",
  label: "UK 2026/27 rules",
  statePensionWeekly: 241.3,
  statePensionAge: 67,
  personalAllowance: 12570,
  higherRateThreshold: 50270,
  additionalRateThreshold: 125140,
  personalAllowanceTaperThreshold: 100000,
  basicRate: 0.2,
  higherRate: 0.4,
  additionalRate: 0.45,
  cgtBasicRate: 0.18,
  cgtHigherRate: 0.24,
  isaAllowance: 20000,
  pensionAnnualAllowance: 60000,
  moneyPurchaseAnnualAllowance: 10000,
  cgtAnnualExemptAmount: 3000,
  dividendAllowance: 500,
};

export const RETIREMENT_RULESETS: Readonly<Record<string, RetirementRuleset>> = {
  [UK_2026_27.version]: UK_2026_27,
};

export const CURRENT_RULESET_VERSION = UK_2026_27.version;

/**
 * Resolve a stored version to its ruleset. An unknown version (a row written
 * by a newer build, read by this one) falls back to the current ruleset
 * rather than failing — the amounts are still the best available estimate.
 */
export function resolveRetirementRuleset(version: string | null | undefined): RetirementRuleset {
  if (version == null) return UK_2026_27;
  return RETIREMENT_RULESETS[version] ?? UK_2026_27;
}

/** Full new State Pension as an average £ per month (weekly × 52 / 12). */
export function statePensionMonthly(ruleset: RetirementRuleset): number {
  return (ruleset.statePensionWeekly * 52) / 12;
}
