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

test("the worked example: pot at 67 and sustainable income in today's money", () => {
  const projection = projectRetirement(EXAMPLE);
  assert.equal(projection.valid, true, projection.error ?? "");
  // £84,250 + £600/mo for 32y at 5% ≈ £983k nominal, £446k in today's money.
  assert.ok(Math.abs(projection.potAtRetirement - 982778) < 1500, String(projection.potAtRetirement));
  assert.ok(Math.abs(projection.potAtRetirementToday - 445956) < 1000, String(projection.potAtRetirementToday));
  // Inflation-linked income that empties the pot at 90 ≈ £2,160/mo today.
  assert.ok(Math.abs(projection.sustainableMonthlyToday - 2160) < 15, String(projection.sustainableMonthlyToday));
  assert.ok(Math.abs(projection.sustainableMonthlyNominal - 4760) < 40, String(projection.sustainableMonthlyNominal));
});

test("scenarios fan out in the expected order", () => {
  const projection = projectRetirement(EXAMPLE);
  const byKey = new Map(projection.scenarios.map((s) => [s.key, s]));
  const cautious = byKey.get("cautious");
  const expected = byKey.get("expected");
  const optimistic = byKey.get("optimistic");
  assert.ok(cautious && expected && optimistic);
  assert.ok(cautious.sustainableMonthlyToday < expected.sustainableMonthlyToday);
  assert.ok(expected.sustainableMonthlyToday < optimistic.sustainableMonthlyToday);
  assert.ok(Math.abs(cautious.sustainableMonthlyToday - 1275) < 25, String(cautious.sustainableMonthlyToday));
  assert.ok(Math.abs(optimistic.sustainableMonthlyToday - 3684) < 40, String(optimistic.sustainableMonthlyToday));
});

test("required contribution for a £2,500/mo target is about +£164/mo over £600", () => {
  const projection = projectRetirement(EXAMPLE);
  assert.ok(projection.requiredMonthlyForTarget != null);
  assert.ok(Math.abs(projection.requiredMonthlyForTarget - 764) < 10, String(projection.requiredMonthlyForTarget));
});

test("no target means no required contribution", () => {
  const projection = projectRetirement({ ...EXAMPLE, targetIncomeMonthly: null });
  assert.equal(projection.requiredMonthlyForTarget, null);
});

test("a £0 pot with no contributions sustains £0 and stays valid", () => {
  const projection = projectRetirement({ ...EXAMPLE, currentPot: 0, monthlyContribution: 0, targetIncomeMonthly: null });
  assert.equal(projection.potAtRetirement, 0);
  assert.equal(projection.sustainableMonthlyToday, 0);
});

test("State Pension toggle and override drive the total", () => {
  const on = projectRetirement(EXAMPLE);
  assert.ok(Math.abs(on.statePensionMonthlyToday - 1045.63) < 0.01);
  assert.ok(Math.abs(on.totalMonthlyToday - (on.sustainableMonthlyToday + 1045.63)) < 0.01);

  const off = projectRetirement({ ...EXAMPLE, includeStatePension: false });
  assert.equal(off.statePensionMonthlyToday, 0);
  assert.equal(off.totalMonthlyToday, off.sustainableMonthlyToday);

  const overridden = { ...EXAMPLE, statePensionMonthly: 800 };
  assert.equal(effectiveStatePensionMonthly(overridden), 800);
  assert.equal(effectiveStatePensionMonthly({ ...overridden, includeStatePension: false }), 0);
});

test("the series starts at today's pot, peaks at retirement and ends near zero", () => {
  const projection = projectRetirement(EXAMPLE);
  const series = projection.seriesToday;
  assert.equal(series.length, 90 - 35 + 1);
  assert.equal(series[0]?.age, 35);
  assert.equal(series[0]?.expected, 84250);
  assert.equal(series.at(-1)?.age, 90);
  assert.ok((series.at(-1)?.expected ?? 1) < 5000);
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
