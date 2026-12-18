"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  evenAxisTicks,
  fmtGBP,
  gbpAxisFormatter,
  holdingCostGBP,
  holdingValueGBP,
  holdingsCostGBP,
  holdingsValueGBP,
  withDefaultFxRates,
} from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { useChartAnimation } from "@/lib/use-chart-animation";
import {
  classifyRetirementAccount,
  projectRetirement,
  retirementPlanError,
  type RetirementBucketInput,
  type RetirementPlan,
} from "@/lib/retirement";
import { useWorkspaceBootstrap } from "@/lib/store";
import {
  RetirementIncomeBreakdown,
  RETIREMENT_KIND_COLORS,
} from "@/components/RetirementIncomeBreakdown";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import { SectionHeading } from "@/components/shared/SectionHeading";

type MoneyMode = "today" | "nominal";

const FALLBACK_COLORS = ["#34d399", "#a1a1aa", "#60a5fa"] as const;

function roundMoney(value: number): number {
  return Math.round(value);
}

function percent(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

export function RetirementPanel({
  currentValue,
  plan,
}: {
  currentValue: number;
  /** Shared with the Retirement sidebar panel, where the plan is edited. */
  plan: RetirementPlan;
}) {
  const boot = useWorkspaceBootstrap();
  const palette = usePalette();
  const [moneyMode, setMoneyMode] = useState<MoneyMode>("today");

  const color = (index: number) => palette.at(index)?.value ?? FALLBACK_COLORS[index];

  // Split today's pot by account type from the workspace itself: each
  // portfolio (plus direct holdings) is classified by the names around it,
  // valued in GBP, with its cost basis for the taxable-gain share. The model
  // rescales these to the live `currentValue` total, so the slices always
  // sum to the headline pot.
  const accountBuckets = useMemo<RetirementBucketInput[]>(() => {
    if (!boot) return [];
    const fxRates = withDefaultFxRates(boot.fx.rates);
    const accountNameById = new Map(boot.accounts.map((account) => [account.id, account.name]));
    const providerNameById = new Map(
      boot.providers.map((provider) => [provider.id, provider.name]),
    );
    const buckets: RetirementBucketInput[] = [];
    for (const portfolio of boot.portfolios) {
      const value = holdingsValueGBP(portfolio.holdings, fxRates);
      const cost = holdingsCostGBP(portfolio.holdings, fxRates);
      if (!(value > 0 || cost > 0)) continue;
      buckets.push({
        kind: classifyRetirementAccount({
          portfolioName: portfolio.name,
          accountName: portfolio.accountId ? accountNameById.get(portfolio.accountId) : null,
          providerName: portfolio.providerId ? providerNameById.get(portfolio.providerId) : null,
        }),
        currentValue: value,
        costBasis: cost,
      });
    }
    for (const holding of boot.holdings) {
      if (holding.portfolioId) continue;
      const value = holdingValueGBP(holding, fxRates);
      if (!(value > 0)) continue;
      buckets.push({
        kind: classifyRetirementAccount({
          accountName: holding.accountId ? accountNameById.get(holding.accountId) : null,
          providerName: holding.providerId ? providerNameById.get(holding.providerId) : null,
        }),
        currentValue: value,
        costBasis: holdingCostGBP(holding, fxRates),
      });
    }
    return buckets;
  }, [boot]);

  const planError = retirementPlanError(plan);
  const projection = useMemo(
    () =>
      projectRetirement({
        ...plan,
        currentPot: Math.max(0, currentValue),
        buckets: accountBuckets,
      }),
    [plan, currentValue, accountBuckets],
  );
  const valid = projection.valid ? projection : null;
  const laterProjection = useMemo(() => {
    if (plan.retireAge + 3 >= plan.planToAge) return null;
    const later = projectRetirement({
      ...plan,
      retireAge: plan.retireAge + 3,
      currentPot: Math.max(0, currentValue),
      buckets: accountBuckets,
    });
    return later.valid ? later : null;
  }, [plan, currentValue, accountBuckets]);

  const ruleset = projection.ruleset;
  const target = plan.targetIncomeMonthly;
  const required = valid?.requiredMonthlyForTarget ?? null;
  const extraNeeded =
    required != null && target != null ? required - plan.monthlyContribution : null;
  const hasWithdrawal = (valid?.withdrawalMonthlyToday ?? 0) > 0;
  const lastsToAge = valid?.lastsToAge ?? null;

  const series = moneyMode === "today" ? valid?.seriesToday : valid?.seriesNominal;
  const animateSeries = useChartAnimation(series?.length ?? 0);
  const axisValues = useMemo(
    () => [
      0,
      ...(series ?? []).flatMap((point) => [point.expected, point.cautious, point.optimistic]),
    ],
    [series],
  );
  const axis = useMemo(() => evenAxisTicks(axisValues), [axisValues]);
  const axisFormatter = useMemo(
    () => gbpAxisFormatter(axisValues, axis?.ticks),
    [axis, axisValues],
  );
  const ageTicks = [...new Set([plan.currentAge, plan.retireAge, plan.planToAge])];

  return (
    <div className="space-y-8">
      {/* Retirement-specific summary (not the shared MetricStrip): the total
          income figure leads, the private/State Pension split bar sits under
          it with the numbers on hover, and the supporting stats sit tight
          under their labels. */}
      <section
        aria-label="Retirement projection summary"
        className="border-y border-white/[0.06] py-4"
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-x-10">
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <p className="text-[11px] text-zinc-500">
              Projected monthly income (gross, before tax) · from age {plan.retireAge}
            </p>
            {valid ? (
              <div
                className="group relative mt-2 w-full max-w-md cursor-help"
                tabIndex={0}
                role="img"
                aria-label={`Total projected gross income ${fmtGBP(roundMoney(valid.totalMonthlyToday))} per month in today’s money (${valid.incomeBreakdown
                  .filter((entry) => entry.grossMonthlyToday > 0)
                  .map((entry) => `${entry.label} ${fmtGBP(roundMoney(entry.grossMonthlyToday))}`)
                  .join(
                    ", ",
                  )}), estimated tax ${fmtGBP(roundMoney(valid.estimatedTaxMonthlyToday))} per month, net ${fmtGBP(roundMoney(valid.netMonthlyToday))} per month, at ${(plan.withdrawalRate * 100).toFixed(1)}% of the pot at ${plan.retireAge} a year, rising with inflation`}
              >
                <p className="text-[28px] font-medium leading-none tracking-tight tabular-nums text-white sm:text-[32px]">
                  {fmtGBP(roundMoney(valid.totalMonthlyToday))}
                  <span className="ml-1 text-sm font-normal text-zinc-500">/mo</span>
                </p>
                {valid.totalMonthlyToday > 0 && (
                  <>
                    <div className="mt-3 flex h-1 w-full min-w-40 overflow-hidden rounded-full bg-white/[0.07]">
                      {valid.incomeBreakdown
                        .filter((entry) => entry.grossMonthlyToday > 0)
                        .map((entry) => (
                          <span
                            key={entry.kind}
                            className="h-full"
                            style={{
                              width: `${(entry.grossMonthlyToday / valid.totalMonthlyToday) * 100}%`,
                              backgroundColor: RETIREMENT_KIND_COLORS[entry.kind],
                            }}
                          />
                        ))}
                    </div>
                    <div className="invisible absolute left-0 top-full z-30 mt-2 w-64 rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-3 opacity-0 shadow-xl transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                      {valid.incomeBreakdown
                        .filter((entry) => entry.grossMonthlyToday > 0)
                        .map((entry) => (
                          <div
                            key={entry.kind}
                            className="flex items-center justify-between gap-3 text-[11px] [&+&]:mt-1.5"
                          >
                            <span className="inline-flex items-center gap-1.5 text-zinc-400">
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: RETIREMENT_KIND_COLORS[entry.kind] }}
                              />
                              {entry.label}
                              {entry.kind === "statePension"
                                ? ` from ${ruleset.statePensionAge}`
                                : ""}
                            </span>
                            <span className="tabular-nums text-zinc-200">
                              {fmtGBP(roundMoney(entry.grossMonthlyToday))}/mo
                            </span>
                          </div>
                        ))}
                      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-2.5 text-[11px]">
                        <span className="text-zinc-400">Gross total</span>
                        <span className="font-medium tabular-nums text-white">
                          {fmtGBP(roundMoney(valid.totalMonthlyToday))}/mo
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-zinc-400">
                          Estimated tax ({percent(valid.effectiveTaxRate)})
                        </span>
                        <span className="tabular-nums text-amber-300">
                          −{fmtGBP(roundMoney(valid.estimatedTaxMonthlyToday))}/mo
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-zinc-400">After tax</span>
                        <span className="font-medium tabular-nums text-emerald-400">
                          {fmtGBP(roundMoney(valid.netMonthlyToday))}/mo
                        </span>
                      </div>
                      <p className="mt-2 text-[10px] leading-snug text-zinc-500">
                        In today’s money — {(plan.withdrawalRate * 100).toFixed(1)}% of the pot at{" "}
                        {plan.retireAge} a year, rising with inflation. Full split below in the
                        visualisations.
                      </p>
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                      After estimated tax:{" "}
                      <span className="text-zinc-300">
                        {fmtGBP(roundMoney(valid.netMonthlyToday))}/mo
                      </span>{" "}
                      ({percent(valid.effectiveTaxRate)} effective)
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
                <p className="mt-2 text-[28px] font-medium leading-none tracking-tight tabular-nums text-white sm:text-[32px]">
                  —
                </p>
                <p className="mt-1 max-w-md text-[11px] leading-snug text-zinc-500">
                  Set valid ages to see a projection.
                </p>
              </>
            )}
          </div>

          <div className="min-w-0 lg:border-l lg:border-white/[0.06] lg:pl-8">
            <p className="text-[11px] text-zinc-500">Pot at {plan.retireAge}</p>
            <p className="mt-2 text-lg font-medium leading-none tracking-tight tabular-nums text-white sm:text-xl">
              {valid ? fmtGBP(roundMoney(valid.potAtRetirement)) : "—"}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-zinc-500">
              {valid ? `${fmtGBP(roundMoney(valid.potAtRetirementToday))} in today’s money` : "—"}
            </p>
          </div>

          <div className="min-w-0 lg:border-l lg:border-white/[0.06] lg:pl-8">
            <p className="text-[11px] text-zinc-500">You have now</p>
            <p className="mt-2 text-lg font-medium leading-none tracking-tight tabular-nums text-white sm:text-xl">
              {fmtGBP(roundMoney(Math.max(0, currentValue)))}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-zinc-500">
              {plan.monthlyContribution > 0
                ? `Growing with ${fmtGBP(roundMoney(plan.monthlyContribution))}/mo added`
                : "No monthly contributions set yet"}
            </p>
          </div>

          <div className="min-w-0 lg:border-l lg:border-white/[0.06] lg:pl-8">
            <p className="text-[11px] text-zinc-500">Lasts to</p>
            <p
              className={`mt-2 text-lg font-medium leading-none tracking-tight tabular-nums sm:text-xl ${hasWithdrawal && lastsToAge == null ? "text-emerald-400" : lastsToAge != null ? "text-amber-300" : "text-zinc-400"}`}
            >
              {hasWithdrawal
                ? lastsToAge == null
                  ? `${plan.planToAge} ✓`
                  : String(lastsToAge)
                : "—"}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-zinc-500">
              {hasWithdrawal && valid
                ? lastsToAge == null
                  ? `At ${(plan.withdrawalRate * 100).toFixed(1)}%/yr, ${fmtGBP(roundMoney(valid.potAtPlanAgeToday))} left at ${plan.planToAge}`
                  : `Runs out at ${(plan.withdrawalRate * 100).toFixed(1)}%/yr, before ${plan.planToAge}`
                : "—"}
            </p>
          </div>
        </div>
      </section>

      {valid && valid.totalMonthlyToday > 0 && (
        <RetirementIncomeBreakdown projection={valid} currentValue={currentValue} />
      )}

      <div className="min-w-0">
        <Card className="panel [--card-spacing:--spacing(5)]">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <CardTitle className="min-w-0 truncate text-[15px] font-medium text-white">
              Pot over time — build up, then draw down
            </CardTitle>
            <SegmentedControl<MoneyMode>
              ariaLabel="Money values"
              value={moneyMode}
              onChange={setMoneyMode}
              options={[
                { value: "today", label: "Today’s money" },
                { value: "nominal", label: "Nominal" },
              ]}
            />
          </CardHeader>
          <CardContent>
            {series && series.length > 1 ? (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                  {[
                    { label: "Expected", color: color(0) },
                    { label: "Cautious", color: color(1) },
                    { label: "Optimistic", color: color(2) },
                  ].map((entry) => (
                    <span key={entry.label} className="inline-flex items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: entry.color }}
                      />
                      <span className="text-[11px] text-zinc-400">{entry.label}</span>
                    </span>
                  ))}
                </div>
                <div className="h-[320px] w-full sm:h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={series} margin={{ top: 12, right: 18, left: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="retirementExpectedFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={color(0)} stopOpacity={0.28} />
                          <stop offset="100%" stopColor={color(0)} stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
                      <XAxis
                        dataKey="age"
                        type="number"
                        domain={[plan.currentAge, plan.planToAge]}
                        ticks={ageTicks}
                        tick={{ fontSize: 11, fill: "#8b8b94" }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(value: number) => `Age ${value}`}
                      />
                      <YAxis
                        domain={axis?.domain ?? ["auto", "auto"]}
                        ticks={axis?.ticks}
                        tickFormatter={axisFormatter}
                        tick={{ fontSize: 11, fill: "#8b8b94" }}
                        axisLine={false}
                        tickLine={false}
                        width={64}
                      />
                      <Tooltip
                        labelFormatter={(label) =>
                          typeof label === "number" ? `Age ${label}` : "Age"
                        }
                        formatter={(value, name) => [fmtGBP(Number(value)), String(name)]}
                        contentStyle={{
                          background: "#18181b",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: 12,
                          color: "#fff",
                        }}
                      />
                      <ReferenceLine
                        x={plan.retireAge}
                        stroke="rgba(161,161,170,0.5)"
                        strokeDasharray="5 5"
                        label={{
                          value: "Retire",
                          fill: "#8b8b94",
                          fontSize: 11,
                          position: "insideTopRight",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="optimistic"
                        name="Optimistic"
                        stroke={color(2)}
                        strokeWidth={1.5}
                        strokeDasharray="2 4"
                        fill={color(2)}
                        fillOpacity={0.03}
                        dot={false}
                        isAnimationActive={animateSeries}
                        activeDot={{ r: 4, fill: color(2), stroke: "#09090b", strokeWidth: 2 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="expected"
                        name="Expected"
                        stroke={color(0)}
                        strokeWidth={2}
                        fill="url(#retirementExpectedFill)"
                        dot={false}
                        isAnimationActive={animateSeries}
                        activeDot={{ r: 5, fill: color(0), stroke: "#09090b", strokeWidth: 2 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cautious"
                        name="Cautious"
                        stroke={color(1)}
                        strokeWidth={1.5}
                        strokeDasharray="5 4"
                        fill={color(1)}
                        fillOpacity={0.03}
                        dot={false}
                        isAnimationActive={animateSeries}
                        activeDot={{ r: 4, fill: color(1), stroke: "#09090b", strokeWidth: 2 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <p className="mt-3 text-[11px] text-zinc-400">
                  Each scenario withdraws {(plan.withdrawalRate * 100).toFixed(1)}% of its pot at
                  retirement each year, rising with inflation. A line reaching £0 has run out before{" "}
                  {plan.planToAge} — the height of the peak is the difference.
                </p>
              </>
            ) : (
              <p className="py-10 text-center text-sm text-zinc-400">
                {planError ?? "Set valid ages to see the projection."}
              </p>
            )}
          </CardContent>
        </Card>

        <section aria-labelledby="retirement-insights-heading" className="mt-8 space-y-4">
          <SectionHeading
            id="retirement-insights-heading"
            title="What would need to change?"
            spacing="tight"
            divider
          />
          {valid ? (
            <ul className="divide-y divide-white/[0.05] text-sm">
              {target != null && target > 0 ? (
                <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                  <span className="text-zinc-300">
                    To reach <span className="text-white">{fmtGBP(target)}/mo</span> in today’s
                    money
                    {extraNeeded != null && extraNeeded > 0 && (
                      <>
                        {" "}
                        — save{" "}
                        <span className="text-amber-300">
                          +{fmtGBP(roundMoney(extraNeeded))}/mo
                        </span>{" "}
                        instead of {fmtGBP(roundMoney(plan.monthlyContribution))}
                      </>
                    )}
                    {extraNeeded != null && extraNeeded <= 0 && (
                      <>
                        {" "}
                        — you are <span className="text-emerald-400">on track</span> at{" "}
                        {fmtGBP(roundMoney(plan.monthlyContribution))}/mo
                      </>
                    )}
                    {extraNeeded == null && <> — not reachable even at £100,000/mo in this model</>}
                  </span>
                  <span className="tabular-nums text-zinc-400">
                    {required != null ? `${fmtGBP(roundMoney(required))}/mo needed` : ""}
                  </span>
                </li>
              ) : (
                <li className="py-3 text-zinc-400">
                  Add a target income to see the monthly saving it needs.
                </li>
              )}
              {laterProjection && (
                <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                  <span className="text-zinc-300">
                    Retiring at <span className="text-white">{plan.retireAge + 3}</span> instead of{" "}
                    {plan.retireAge} — income rises to{" "}
                    <span className="text-emerald-400">
                      {fmtGBP(roundMoney(laterProjection.withdrawalMonthlyToday))}/mo
                    </span>
                  </span>
                  <span className="tabular-nums text-zinc-400">
                    +
                    {fmtGBP(
                      roundMoney(
                        laterProjection.withdrawalMonthlyToday - valid.withdrawalMonthlyToday,
                      ),
                    )}
                    /mo
                  </span>
                </li>
              )}
              {valid.lastsToAge != null && (
                <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                  <span className="text-zinc-300">
                    At{" "}
                    <span className="text-white">{(plan.withdrawalRate * 100).toFixed(1)}%/yr</span>{" "}
                    the pot runs out at <span className="text-amber-300">{valid.lastsToAge}</span> —
                    lower the withdrawal rate, retire later, or save more.
                  </span>
                  <span className="tabular-nums text-zinc-400">
                    {plan.planToAge - valid.lastsToAge} yrs short
                  </span>
                </li>
              )}
              {plan.includeStatePension && valid.statePensionMonthlyToday > 0 && (
                <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                  <span className="text-zinc-300">
                    With State Pension from age {ruleset.statePensionAge} — total income{" "}
                    <span className="text-white">
                      {fmtGBP(roundMoney(valid.totalMonthlyToday))}/mo
                    </span>{" "}
                    in today’s money
                  </span>
                  <span className="tabular-nums text-zinc-400">{ruleset.label}</span>
                </li>
              )}
            </ul>
          ) : (
            <p className="py-3 text-sm text-zinc-400">{planError}</p>
          )}

          {valid && (
            <div className="grid gap-3 sm:grid-cols-3">
              {valid.scenarios.map((scenario) => (
                <div
                  key={scenario.key}
                  className="rounded-xl border border-white/[0.055] bg-white/[0.02] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-300">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            scenario.key === "expected"
                              ? color(0)
                              : scenario.key === "cautious"
                                ? color(1)
                                : color(2),
                        }}
                      />
                      {scenario.label}
                    </span>
                    <span className="text-[11px] tabular-nums text-zinc-500">
                      {(scenario.growthRate * 100).toFixed(1)}% growth
                    </span>
                  </div>
                  <p className="mt-3 text-lg font-medium tabular-nums leading-none text-white">
                    {fmtGBP(roundMoney(scenario.withdrawalMonthlyToday))}
                    <span className="ml-1 text-[11px] font-normal text-zinc-500">/mo today</span>
                  </p>
                  <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                    {fmtGBP(roundMoney(scenario.potAtRetirement))} pot at {plan.retireAge}
                  </p>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-zinc-400">
            Illustration only — not financial advice. Assumes smooth returns with no crashes, fees
            or salary growth; withdrawals are your withdrawal rate of the pot at retirement, rising
            with inflation each year — at higher rates the pot can run out before your plan-to age,
            at lower rates some may be left. The tax figures are estimates under {ruleset.label} for
            a year once State Pension is in payment — they ignore the pension tax-free cash,
            dividend income and any other income you have. State Pension is shown at the full rate
            under {ruleset.label} (35 qualifying years) from age {ruleset.statePensionAge}; your own
            amount may differ.
          </p>
        </section>
      </div>
    </div>
  );
}
