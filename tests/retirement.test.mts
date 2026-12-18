import assert from "node:assert/strict";
import test from "node:test";
import {
  CURRENT_RULESET_VERSION,
  resolveRetirementRuleset,
  statePensionMonthly,
} from "../src/lib/retirement-rules.ts";
import {
  DEFAULT_RETIREMENT_PLAN,
  classifyRetirementAccount,
  effectivePersonalAllowance,
  effectiveStatePensionMonthly,
  incomeTaxAnnual,
  nextRetirementCopyName,
  normalizeRetirementPlanName,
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
  assert.equal(ruleset.higherRateThreshold, 50270);
  assert.equal(ruleset.additionalRateThreshold, 125140);
  assert.equal(ruleset.additionalRate, 0.45);
  assert.equal(ruleset.cgtHigherRate, 0.24);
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
  assert.ok(
    Math.abs(projection.potAtRetirement - 982778) < 1500,
    String(projection.potAtRetirement),
  );
  assert.ok(
    Math.abs(projection.potAtRetirementToday - 445956) < 1000,
    String(projection.potAtRetirementToday),
  );
  // 4%/yr of the £446k pot (today's money) ≈ £1,487/mo, rising with inflation.
  assert.ok(
    Math.abs(projection.withdrawalMonthlyToday - 1487) < 15,
    String(projection.withdrawalMonthlyToday),
  );
  assert.ok(
    Math.abs(projection.withdrawalMonthlyNominal - 3276) < 40,
    String(projection.withdrawalMonthlyNominal),
  );
  // At 4%/yr with 5% growth the pot outlasts the plan, with ~£248k left at 90.
  assert.equal(projection.lastsToAge, null);
  assert.ok(
    Math.abs(projection.potAtPlanAgeToday - 248231) < 1500,
    String(projection.potAtPlanAgeToday),
  );
});

test("a higher withdrawal rate pays more now but empties the pot early", () => {
  const projection = projectRetirement({ ...EXAMPLE, withdrawalRate: 0.12 });
  assert.ok(
    Math.abs(projection.withdrawalMonthlyToday - 4460) < 15,
    String(projection.withdrawalMonthlyToday),
  );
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
  assert.ok(
    Math.abs(cautious.withdrawalMonthlyToday - 1031) < 15,
    String(cautious.withdrawalMonthlyToday),
  );
  assert.ok(
    Math.abs(optimistic.withdrawalMonthlyToday - 2180) < 25,
    String(optimistic.withdrawalMonthlyToday),
  );
});

test("required contribution for a £2,500/mo target at 4%/yr is about £1,310/mo", () => {
  const projection = projectRetirement(EXAMPLE);
  assert.ok(projection.requiredMonthlyForTarget != null);
  assert.ok(
    Math.abs(projection.requiredMonthlyForTarget - 1310) < 10,
    String(projection.requiredMonthlyForTarget),
  );
});

test("no target means no required contribution", () => {
  const projection = projectRetirement({ ...EXAMPLE, targetIncomeMonthly: null });
  assert.equal(projection.requiredMonthlyForTarget, null);
});

test("a £0 pot with no contributions withdraws £0 and stays valid", () => {
  const projection = projectRetirement({
    ...EXAMPLE,
    currentPot: 0,
    monthlyContribution: 0,
    targetIncomeMonthly: null,
  });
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
  assert.ok(
    Math.abs((series.at(-1)?.expected ?? 0) - 248231) < 1500,
    String(series.at(-1)?.expected),
  );
  const atRetirement = series[67 - 35];
  assert.ok(atRetirement);
  assert.ok(Math.abs(atRetirement.expected - 445956) < 1000);
  // Nominal series peaks higher than today's-money at retirement.
  const nominal = projection.seriesNominal[67 - 35];
  assert.ok(nominal);
  assert.ok(nominal.expected > atRetirement.expected);
});

test("account types are classified from portfolio, account and provider names", () => {
  assert.equal(classifyRetirementAccount({ portfolioName: "SIPP — Retirement" }), "pension");
  assert.equal(classifyRetirementAccount({ portfolioName: "Workplace pension" }), "pension");
  assert.equal(classifyRetirementAccount({ portfolioName: "ISA — Global Tracker" }), "isa");
  assert.equal(classifyRetirementAccount({ portfolioName: "Growth", accountName: "ISA" }), "isa");
  assert.equal(classifyRetirementAccount({ portfolioName: "GIA — All-World" }), "gia");
  assert.equal(
    classifyRetirementAccount({ portfolioName: "Trading 212 — Growth", accountName: "Household" }),
    "other",
  );
  assert.equal(classifyRetirementAccount({}), "other");
  // An explicit wrapper token in the portfolio name beats a generic account.
  assert.equal(
    classifyRetirementAccount({ portfolioName: "ISA — Global Tracker", accountName: "Household" }),
    "isa",
  );
});

test("income tax bands apply the Personal Allowance and its £100k taper", () => {
  const ruleset = resolveRetirementRuleset(CURRENT_RULESET_VERSION);
  assert.equal(incomeTaxAnnual(ruleset, 0), 0);
  assert.equal(incomeTaxAnnual(ruleset, 12570), 0);
  // £50,270 = top of basic band: £37,700 at 20%.
  assert.ok(Math.abs(incomeTaxAnnual(ruleset, 50270) - 7540) < 0.01);
  // £125,140: allowance fully tapered away, so £37,700@20% + £74,870@40% + £12,570@45%.
  assert.equal(effectivePersonalAllowance(ruleset, 125140), 0);
  assert.ok(
    Math.abs(incomeTaxAnnual(ruleset, 125140) - (37700 * 0.2 + 74870 * 0.4 + 12570 * 0.45)) < 0.01,
  );
  // In the taper zone the marginal rate is 60% (40% + allowance loss).
  const marginal = (incomeTaxAnnual(ruleset, 111200) - incomeTaxAnnual(ruleset, 110000)) / 1200;
  assert.ok(Math.abs(marginal - 0.6) < 0.001, String(marginal));
});

const SPLIT_EXAMPLE: RetirementInputs = {
  ...EXAMPLE,
  buckets: [
    { kind: "pension", currentValue: 40000, costBasis: 32000 },
    { kind: "isa", currentValue: 20000, costBasis: 15000 },
    { kind: "gia", currentValue: 24250, costBasis: 8000 },
  ],
};

test("the monthly total splits by account type and the slices sum to it", () => {
  const projection = projectRetirement(SPLIT_EXAMPLE);
  assert.deepEqual(
    projection.incomeBreakdown.map((item) => item.kind),
    ["pension", "isa", "gia", "statePension"],
  );
  const grossSum = projection.incomeBreakdown.reduce(
    (sum, item) => sum + item.grossMonthlyToday,
    0,
  );
  assert.ok(
    Math.abs(grossSum - projection.totalMonthlyToday) < 2,
    `${grossSum} vs ${projection.totalMonthlyToday}`,
  );
  const netSum = projection.incomeBreakdown.reduce((sum, item) => sum + item.netMonthlyToday, 0);
  assert.ok(Math.abs(netSum - projection.netMonthlyToday) < 0.01);
  assert.ok(
    Math.abs(
      projection.netMonthlyToday -
        (projection.totalMonthlyToday - projection.estimatedTaxMonthlyToday),
    ) < 0.01,
  );
  const byKind = new Map(projection.incomeBreakdown.map((item) => [item.kind, item]));
  assert.equal(byKind.get("isa")?.currentValueToday, 20000);
  assert.equal(byKind.get("pension")?.currentValueToday, 40000);
});

test("estimated tax follows the wrapper: pension taxed, ISA free, GIA pays CGT on gains", () => {
  const projection = projectRetirement(SPLIT_EXAMPLE);
  const byKind = new Map(projection.incomeBreakdown.map((item) => [item.kind, item]));
  const isa = byKind.get("isa");
  const pension = byKind.get("pension");
  const gia = byKind.get("gia");
  assert.ok(isa && pension && gia);
  assert.equal(isa.estimatedTaxMonthlyToday, 0);
  assert.equal(isa.effectiveTaxRate, 0);
  assert.equal(isa.netMonthlyToday, isa.grossMonthlyToday);
  // Pension + State Pension together cross the Personal Allowance at 20%.
  assert.ok(pension.estimatedTaxMonthlyToday > 0, String(pension.estimatedTaxMonthlyToday));
  assert.ok(
    pension.effectiveTaxRate > 0 && pension.effectiveTaxRate <= 0.2,
    String(pension.effectiveTaxRate),
  );
  // GIA gains (about two-thirds of the pot) clear the £3,000 exempt amount
  // and sit in the unused basic band at 18% of the gain, well under 24% of gross.
  assert.ok(gia.estimatedTaxMonthlyToday > 0, String(gia.estimatedTaxMonthlyToday));
  assert.ok(gia.effectiveTaxRate > 0 && gia.effectiveTaxRate < 0.24, String(gia.effectiveTaxRate));
  assert.ok(
    projection.effectiveTaxRate > 0 && projection.effectiveTaxRate < 0.2,
    String(projection.effectiveTaxRate),
  );
  assert.ok(
    projection.marginalIncomeTaxRate >= 0.2 && projection.marginalIncomeTaxRate <= 0.4,
    String(projection.marginalIncomeTaxRate),
  );
});

test("an all-ISA pot with State Pension off pays no estimated tax", () => {
  const projection = projectRetirement({
    ...EXAMPLE,
    includeStatePension: false,
    targetIncomeMonthly: null,
    buckets: [{ kind: "isa", currentValue: EXAMPLE.currentPot }],
  });
  assert.equal(projection.estimatedTaxMonthlyToday, 0);
  assert.equal(projection.netMonthlyToday, projection.totalMonthlyToday);
  assert.equal(projection.effectiveTaxRate, 0);
});

test("a large pension income reaches the additional rate at the margin", () => {
  const projection = projectRetirement({
    ...EXAMPLE,
    currentPot: 3000000,
    targetIncomeMonthly: null,
    buckets: [{ kind: "pension", currentValue: 3000000, costBasis: 2000000 }],
  });
  assert.equal(projection.marginalIncomeTaxRate, 0.45);
  assert.ok(
    projection.effectiveTaxRate > 0.3 && projection.effectiveTaxRate < 0.45,
    String(projection.effectiveTaxRate),
  );
});

test("without buckets the pot falls back to one unclassified slice plus State Pension", () => {
  const projection = projectRetirement(EXAMPLE);
  assert.deepEqual(
    projection.incomeBreakdown.map((item) => item.kind),
    ["other", "statePension"],
  );
  const other = projection.incomeBreakdown.at(0);
  assert.ok(other);
  assert.ok(Math.abs(other.grossMonthlyToday - projection.withdrawalMonthlyToday) < 2);
  // No cost basis supplied, so no gain is assumed and no CGT is charged.
  assert.equal(other.estimatedTaxMonthlyToday, 0);
});

test("invalid age ordering is reported, not silently projected", () => {
  assert.match(retirementPlanError({ ...EXAMPLE, retireAge: 35 }) ?? "", /after your current age/);
  assert.match(
    retirementPlanError({ ...EXAMPLE, planToAge: 67 }) ?? "",
    /after your retirement age/,
  );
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
  const rejected = parseRetirementPlan({
    currentAge: 35,
    retireAge: 30,
    planToAge: 90,
    monthlyContribution: 0,
    growthRate: 0.05,
    inflationRate: 0.02,
  });
  assert.ok("error" in rejected);
  const nullBody = parseRetirementPlan(null);
  assert.ok("error" in nullBody);
  const stringBody = parseRetirementPlan("nope");
  assert.ok("error" in stringBody);
});

test("retirement plan profile names are trimmed, collapsed and bounded", () => {
  assert.equal(normalizeRetirementPlanName("  Retire at 64  "), "Retire at 64");
  assert.equal(normalizeRetirementPlanName("Retire\n\tat  64"), "Retire at 64");
  assert.equal(normalizeRetirementPlanName("x"), null);
  assert.equal(normalizeRetirementPlanName("x".repeat(41)), null);
  assert.equal(normalizeRetirementPlanName(42), null);
});

test("duplicate plan names pick the next free copy suffix within the limit", () => {
  assert.equal(nextRetirementCopyName("Base plan", ["Base plan"]), "Base plan copy");
  assert.equal(
    nextRetirementCopyName("Base plan", ["Base plan", "Base plan copy"]),
    "Base plan copy 2",
  );
  assert.equal(
    nextRetirementCopyName("Base plan", [
      "Base plan",
      "Base plan copy",
      "Base plan copy 2",
      "base plan copy 3",
    ]),
    "Base plan copy 4",
  );
  const long = nextRetirementCopyName("x".repeat(40), []);
  assert.ok(long.length <= 40);
  assert.match(long, / copy$/);
  const longAgain = nextRetirementCopyName("x".repeat(40), [long]);
  assert.ok(longAgain.length <= 40);
  assert.match(longAgain, / copy 2$/);
});
