import assert from "node:assert/strict";
import test from "node:test";
import {
  CURRENT_RULESET_VERSION,
  resolveRetirementRuleset,
  statePensionMonthly,
} from "../src/lib/retirement-rules.ts";
import {
  DEFAULT_RETIREMENT_PLAN,
  effectiveStatePensionMonthly,
  parseRetirementPlan,
  projectRetirement,
  retirementPlanError,
  type RetirementInputs,
} from "../src/lib/retirement.ts";

const EXAMPLE: RetirementInputs = {
  ...DEFAULT_RETIREMENT_PLAN,
  currentPot: 84250,
  monthlyContribution: 600,
  targetIncomeMonthly: 2500,
};

test("the current ruleset is the verified UK 2026/27 snapshot", () => {
  const ruleset = resolveRetirementRuleset(CURRENT_RULESET_VERSION);
  assert.equal(ruleset.label, "UK 2026/27 rules");
  assert.equal(ruleset.statePensionWeekly, 241.3);
  // £241.30/week ≈ £1,046/mo average.
  assert.ok(Math.abs(statePensionMonthly(ruleset) - 1045.63) < 0.01);
  assert.equal(ruleset.personalAllowance, 12570);
  assert.equal(ruleset.isaAllowance, 20000);
  assert.equal(ruleset.pensionAnnualAllowance, 60000);
});

test("an unknown ruleset version falls back to the current ruleset", () => {
  assert.equal(resolveRetirementRuleset("UK-2099-00").version, CURRENT_RULESET_VERSION);
  assert.equal(resolveRetirementRuleset(null).version, CURRENT_RULESET_VERSION);
  assert.equal(resolveRetirementRuleset(undefined).version, CURRENT_RULESET_VERSION);
});

test("the worked example: pot at 67 and withdrawal income in today's money", () => {
  const projection = projectRetirement(EXAMPLE);
  assert.equal(projection.valid, true, projection.error ?? "");
  // £84,250 + £600/mo for 32y at 5% ≈ £983k nominal, £446k in today's money.
  assert.ok(Math.abs(projection.potAtRetirement - 982778) < 1500, String(projection.potAtRetirement));
  assert.ok(Math.abs(projection.potAtRetirementToday - 445956) < 1000, String(projection.potAtRetirementToday));
  // 4%/yr of the £446k pot (today's money) ≈ £1,487/mo, rising with inflation.
  assert.ok(Math.abs(projection.withdrawalMonthlyToday - 1487) < 15, String(projection.withdrawalMonthlyToday));
  assert.ok(Math.abs(projection.withdrawalMonthlyNominal - 3276) < 40, String(projection.withdrawalMonthlyNominal));
  // At 4%/yr with 5% growth the pot outlasts the plan, with ~£248k left at 90.
  assert.equal(projection.lastsToAge, null);
  assert.ok(Math.abs(projection.potAtPlanAgeToday - 248231) < 1500, String(projection.potAtPlanAgeToday));
});

test("a higher withdrawal rate pays more now but empties the pot early", () => {
  const projection = projectRetirement({ ...EXAMPLE, withdrawalRate: 0.12 });
  assert.ok(Math.abs(projection.withdrawalMonthlyToday - 4460) < 15, String(projection.withdrawalMonthlyToday));
  assert.equal(projection.lastsToAge, 77);
  assert.equal(projection.potAtPlanAgeToday, 0);
  assert.equal(projection.seriesToday.at(-1)?.expected, 0);
});

test("the default withdrawal rate is the 4% rule of thumb", () => {
  assert.equal(DEFAULT_RETIREMENT_PLAN.withdrawalRate, 0.04);
});

test("scenarios fan out in the expected order", () => {
  const projection = projectRetirement(EXAMPLE);
  const byKey = new Map(projection.scenarios.map((s) => [s.key, s]));
  const cautious = byKey.get("cautious");
  const expected = byKey.get("expected");
  const optimistic = byKey.get("optimistic");
  assert.ok(cautious && expected && optimistic);
  assert.ok(cautious.withdrawalMonthlyToday < expected.withdrawalMonthlyToday);
  assert.ok(expected.withdrawalMonthlyToday < optimistic.withdrawalMonthlyToday);
  // Same 4% withdrawal rate on each scenario's own pot.
  assert.ok(Math.abs(cautious.withdrawalMonthlyToday - 1031) < 15, String(cautious.withdrawalMonthlyToday));
  assert.ok(Math.abs(optimistic.withdrawalMonthlyToday - 2180) < 25, String(optimistic.withdrawalMonthlyToday));
});

test("required contribution for a £2,500/mo target at 4%/yr is about £1,310/mo", () => {
  const projection = projectRetirement(EXAMPLE);
  assert.ok(projection.requiredMonthlyForTarget != null);
  assert.ok(Math.abs(projection.requiredMonthlyForTarget - 1310) < 10, String(projection.requiredMonthlyForTarget));
});

test("no target means no required contribution", () => {
  const projection = projectRetirement({ ...EXAMPLE, targetIncomeMonthly: null });
  assert.equal(projection.requiredMonthlyForTarget, null);
});

test("a £0 pot with no contributions withdraws £0 and stays valid", () => {
  const projection = projectRetirement({ ...EXAMPLE, currentPot: 0, monthlyContribution: 0, targetIncomeMonthly: null });
  assert.equal(projection.potAtRetirement, 0);
  assert.equal(projection.withdrawalMonthlyToday, 0);
});

test("State Pension toggle and override drive the total", () => {
  const on = projectRetirement(EXAMPLE);
  assert.ok(Math.abs(on.statePensionMonthlyToday - 1045.63) < 0.01);
  assert.ok(Math.abs(on.totalMonthlyToday - (on.withdrawalMonthlyToday + 1045.63)) < 0.01);

  const off = projectRetirement({ ...EXAMPLE, includeStatePension: false });
  assert.equal(off.statePensionMonthlyToday, 0);
  assert.equal(off.totalMonthlyToday, off.withdrawalMonthlyToday);

  const overridden = { ...EXAMPLE, statePensionMonthly: 800 };
  assert.equal(effectiveStatePensionMonthly(overridden), 800);
  assert.equal(effectiveStatePensionMonthly({ ...overridden, includeStatePension: false }), 0);
});

test("the series starts at today's pot, peaks at retirement and ends with the 4% leftover", () => {
  const projection = projectRetirement(EXAMPLE);
  const series = projection.seriesToday;
  assert.equal(series.length, 90 - 35 + 1);
  assert.equal(series[0]?.age, 35);
  assert.equal(series[0]?.expected, 84250);
  assert.equal(series.at(-1)?.age, 90);
  assert.ok(Math.abs((series.at(-1)?.expected ?? 0) - 248231) < 1500, String(series.at(-1)?.expected));
  const atRetirement = series[67 - 35];
  assert.ok(atRetirement);
  assert.ok(Math.abs(atRetirement.expected - 445956) < 1000);
  // Nominal series peaks higher than today's-money at retirement.
  const nominal = projection.seriesNominal[67 - 35];
  assert.ok(nominal);
  assert.ok(nominal.expected > atRetirement.expected);
});

test("invalid age ordering is reported, not silently projected", () => {
  assert.match(retirementPlanError({ ...EXAMPLE, retireAge: 35 }) ?? "", /after your current age/);
  assert.match(retirementPlanError({ ...EXAMPLE, planToAge: 67 }) ?? "", /after your retirement age/);
  assert.match(retirementPlanError({ ...EXAMPLE, withdrawalRate: 0.25 }) ?? "", /Withdrawal rate/);
  assert.match(retirementPlanError({ ...EXAMPLE, withdrawalRate: -0.01 }) ?? "", /Withdrawal rate/);
  assert.equal(projectRetirement({ ...EXAMPLE, retireAge: 30 }).valid, false);
});

test("parseRetirementPlan normalises strings, empty target and defaults the ruleset", () => {
  const parsed = parseRetirementPlan({
    currentAge: "35",
    retireAge: 67,
    planToAge: 90,
    monthlyContribution: "600",
    growthRate: 0.05,
    inflationRate: 0.025,
    targetIncomeMonthly: "",
    includeStatePension: 1,
    statePensionMonthly: null,
  });
  assert.deepEqual(parsed, {
    plan: {
      currentAge: 35,
      retireAge: 67,
      planToAge: 90,
      monthlyContribution: 600,
      growthRate: 0.05,
      inflationRate: 0.025,
      // No withdrawalRate in the body (a pre-existing saved plan) → 4% default.
      withdrawalRate: 0.04,
      targetIncomeMonthly: null,
      includeStatePension: true,
      statePensionMonthly: null,
      rulesetVersion: CURRENT_RULESET_VERSION,
    },
  });
  const rejected = parseRetirementPlan({ currentAge: 35, retireAge: 30, planToAge: 90, monthlyContribution: 0, growthRate: 0.05, inflationRate: 0.02 });
  assert.ok("error" in rejected);
  const nullBody = parseRetirementPlan(null);
  assert.ok("error" in nullBody);
  const stringBody = parseRetirementPlan("nope");
  assert.ok("error" in stringBody);
});
