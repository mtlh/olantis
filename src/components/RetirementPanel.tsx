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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtGBP, gbpAxisFormatter, holdingCostGBP, holdingValueGBP, holdingsCostGBP, holdingsValueGBP, withDefaultFxRates } from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { useChartAnimation } from "@/lib/use-chart-animation";
import {
  DEFAULT_RETIREMENT_PLAN,
  classifyRetirementAccount,
  projectRetirement,
  retirementPlanError,
  type RetirementBucketInput,
  type RetirementIncomeKind,
  type RetirementPlan,
} from "@/lib/retirement";
import { statePensionMonthly } from "@/lib/retirement-rules";
import { useWorkspaceBootstrap } from "@/lib/store";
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

/** One colour per income slice, shared by the hero bar and the breakdown table. */
const KIND_COLORS: Record<RetirementIncomeKind, string> = {
  pension: "#34d399",
  isa: "#38bdf8",
  gia: "#facc15",
  other: "#a1a1aa",
  statePension: "#a78bfa",
};

export function RetirementPanel({ currentValue, plan: controlledPlan, onPlanChange }: {
  currentValue: number;
  /** Shared with the Retirement sidebar panel; falls back to local state when omitted. */
  plan?: RetirementPlan;
  onPlanChange?: (plan: RetirementPlan) => void;
}) {
  const boot = useWorkspaceBootstrap();
  const palette = usePalette();
  const [localDraft, setLocalDraft] = useState<RetirementPlan>(() => boot?.retirementPlan ?? DEFAULT_RETIREMENT_PLAN);
  const draft = controlledPlan ?? localDraft;
  const [moneyMode, setMoneyMode] = useState<MoneyMode>("today");
  const [saveHint, setSaveHint] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saveTimer, setSaveTimer] = useState<ReturnType<typeof setTimeout> | null>(null);

  const color = (index: number) => palette.at(index)?.value ?? FALLBACK_COLORS[index];

  const savePlan = async (nextPlan: RetirementPlan) => {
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
    } catch (e) {
      setSaveHint("");
      setSaveError(e instanceof Error ? e.message : "Could not save your plan — it will retry on your next change.");
    }
  };

  const update = (patch: Partial<RetirementPlan>) => {
    const next = { ...draft, ...patch };
    if (onPlanChange) onPlanChange(next);
    else setLocalDraft(next);
    setSaveHint("");
    if (saveTimer != null) clearTimeout(saveTimer);
    if (retirementPlanError(next) == null) {
      setSaveTimer(setTimeout(() => void savePlan(next), 700));
    }
  };

  // Split today's pot by account type from the workspace itself: each
  // portfolio (plus direct holdings) is classified by the names around it,
  // valued in GBP, with its cost basis for the taxable-gain share. The model
  // rescales these to the live `currentValue` total, so the slices always
  // sum to the headline pot.
  const accountBuckets = useMemo<RetirementBucketInput[]>(() => {
    if (!boot) return [];
    const fxRates = withDefaultFxRates(boot.fx.rates);
    const accountNameById = new Map(boot.accounts.map((account) => [account.id, account.name]));
    const providerNameById = new Map(boot.providers.map((provider) => [provider.id, provider.name]));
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

  const planError = retirementPlanError(draft);
  const projection = useMemo(
    () => projectRetirement({ ...draft, currentPot: Math.max(0, currentValue), buckets: accountBuckets }),
    [draft, currentValue, accountBuckets],
  );
  const valid = projection.valid ? projection : null;
  const laterProjection = useMemo(() => {
    if (draft.retireAge + 3 >= draft.planToAge) return null;
    const later = projectRetirement({ ...draft, retireAge: draft.retireAge + 3, currentPot: Math.max(0, currentValue), buckets: accountBuckets });
    return later.valid ? later : null;
  }, [draft, currentValue, accountBuckets]);

  const ruleset = projection.ruleset;
  const fullPension = statePensionMonthly(ruleset);
  const target = draft.targetIncomeMonthly;
  const required = valid?.requiredMonthlyForTarget ?? null;
  const extraNeeded = required != null && target != null ? required - draft.monthlyContribution : null;
  const hasWithdrawal = (valid?.withdrawalMonthlyToday ?? 0) > 0;
  const lastsToAge = valid?.lastsToAge ?? null;

  const series = moneyMode === "today" ? valid?.seriesToday : valid?.seriesNominal;
  const animateSeries = useChartAnimation(series?.length ?? 0);
  const axisFormatter = useMemo(
    () => gbpAxisFormatter((series ?? []).flatMap((point) => [point.expected, point.cautious, point.optimistic])),
    [series],
  );
  const ageTicks = [...new Set([draft.currentAge, draft.retireAge, draft.planToAge])];

  const sliderField = (
    label: string,
    display: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (next: number) => void,
  ) => (
    <div>
      <div className="flex items-center justify-between gap-3">
        <Label>{label}</Label>
        <span className="text-sm tabular-nums text-white">{display}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        className="mt-2 w-full accent-emerald-400"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );

  return (
    <div className="space-y-8">
      {/* Retirement-specific summary (not the shared MetricStrip): the total
          income figure leads, the private/State Pension split bar sits under
          it with the numbers on hover, and the supporting stats sit tight
          under their labels. */}
      <section aria-label="Retirement projection summary" className="border-y border-white/[0.06] py-4">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-x-10">
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <p className="text-[11px] text-zinc-500">Projected monthly income (gross, before tax) · from age {draft.retireAge}</p>
            {valid ? (
              <div
                className="group relative mt-2 w-full max-w-md cursor-help"
                tabIndex={0}
                role="img"
                aria-label={`Total projected gross income ${fmtGBP(roundMoney(valid.totalMonthlyToday))} per month in today’s money (${valid.incomeBreakdown.filter((entry) => entry.grossMonthlyToday > 0).map((entry) => `${entry.label} ${fmtGBP(roundMoney(entry.grossMonthlyToday))}`).join(", ")}), estimated tax ${fmtGBP(roundMoney(valid.estimatedTaxMonthlyToday))} per month, net ${fmtGBP(roundMoney(valid.netMonthlyToday))} per month, at ${(draft.withdrawalRate * 100).toFixed(1)}% of the pot at ${draft.retireAge} a year, rising with inflation`}
              >
                <p className="text-[28px] font-medium leading-none tracking-tight tabular-nums text-white sm:text-[32px]">
                  {fmtGBP(roundMoney(valid.totalMonthlyToday))}
                  <span className="ml-1 text-sm font-normal text-zinc-500">/mo</span>
                </p>
                {valid.totalMonthlyToday > 0 && (
                  <>
                    <div className="mt-3 flex h-1 w-full min-w-40 overflow-hidden rounded-full bg-white/[0.07]">
                      {valid.incomeBreakdown.filter((entry) => entry.grossMonthlyToday > 0).map((entry) => (
                        <span
                          key={entry.kind}
                          className="h-full"
                          style={{ width: `${(entry.grossMonthlyToday / valid.totalMonthlyToday) * 100}%`, backgroundColor: KIND_COLORS[entry.kind] }}
                        />
                      ))}
                    </div>
                    <div className="invisible absolute left-0 top-full z-30 mt-2 w-64 rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-3 opacity-0 shadow-xl transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                      {valid.incomeBreakdown.filter((entry) => entry.grossMonthlyToday > 0).map((entry) => (
                        <div key={entry.kind} className="flex items-center justify-between gap-3 text-[11px] [&+&]:mt-1.5">
                          <span className="inline-flex items-center gap-1.5 text-zinc-400">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: KIND_COLORS[entry.kind] }} />
                            {entry.label}{entry.kind === "statePension" ? ` from ${ruleset.statePensionAge}` : ""}
                          </span>
                          <span className="tabular-nums text-zinc-200">{fmtGBP(roundMoney(entry.grossMonthlyToday))}/mo</span>
                        </div>
                      ))}
                      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-2.5 text-[11px]">
                        <span className="text-zinc-400">Gross total</span>
                        <span className="font-medium tabular-nums text-white">{fmtGBP(roundMoney(valid.totalMonthlyToday))}/mo</span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-zinc-400">Estimated tax ({percent(valid.effectiveTaxRate)})</span>
                        <span className="tabular-nums text-amber-300">−{fmtGBP(roundMoney(valid.estimatedTaxMonthlyToday))}/mo</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-zinc-400">After tax</span>
                        <span className="font-medium tabular-nums text-emerald-400">{fmtGBP(roundMoney(valid.netMonthlyToday))}/mo</span>
                      </div>
                      <p className="mt-2 text-[10px] leading-snug text-zinc-500">
                        In today’s money — {(draft.withdrawalRate * 100).toFixed(1)}% of the pot at {draft.retireAge} a year, rising with inflation. Full split below.
                      </p>
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                      After estimated tax: <span className="text-zinc-300">{fmtGBP(roundMoney(valid.netMonthlyToday))}/mo</span> ({percent(valid.effectiveTaxRate)} effective)
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
                <p className="mt-2 text-[28px] font-medium leading-none tracking-tight tabular-nums text-white sm:text-[32px]">—</p>
                <p className="mt-1 max-w-md text-[11px] leading-snug text-zinc-500">Set valid ages to see a projection.</p>
              </>
            )}
          </div>

          <div className="min-w-0 lg:border-l lg:border-white/[0.06] lg:pl-8">
            <p className="text-[11px] text-zinc-500">Pot at {draft.retireAge}</p>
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
              {draft.monthlyContribution > 0
                ? `Growing with ${fmtGBP(roundMoney(draft.monthlyContribution))}/mo added`
                : "No monthly contributions set yet"}
            </p>
          </div>

          <div className="min-w-0 lg:border-l lg:border-white/[0.06] lg:pl-8">
            <p className="text-[11px] text-zinc-500">Lasts to</p>
            <p className={`mt-2 text-lg font-medium leading-none tracking-tight tabular-nums sm:text-xl ${hasWithdrawal && lastsToAge == null ? "text-emerald-400" : lastsToAge != null ? "text-amber-300" : "text-zinc-400"}`}>
              {hasWithdrawal ? (lastsToAge == null ? `${draft.planToAge} ✓` : String(lastsToAge)) : "—"}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-zinc-500">
              {hasWithdrawal && valid
                ? lastsToAge == null
                  ? `At ${(draft.withdrawalRate * 100).toFixed(1)}%/yr, ${fmtGBP(roundMoney(valid.potAtPlanAgeToday))} left at ${draft.planToAge}`
                  : `Runs out at ${(draft.withdrawalRate * 100).toFixed(1)}%/yr, before ${draft.planToAge}`
                : "—"}
            </p>
          </div>
        </div>
      </section>

      {valid && valid.totalMonthlyToday > 0 && (
        <section aria-labelledby="retirement-breakdown-heading" className="space-y-4">
          <SectionHeading
            id="retirement-breakdown-heading"
            title="Where the monthly income comes from"
            spacing="tight"
            divider
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-left text-[11px] font-normal text-zinc-500">
                  <th className="py-2 pr-4 font-normal">Source</th>
                  <th className="px-4 py-2 text-right font-normal">You have now</th>
                  <th className="px-4 py-2 text-right font-normal">Gross/mo</th>
                  <th className="px-4 py-2 text-right font-normal">Est. tax/mo</th>
                  <th className="px-4 py-2 text-right font-normal">Net/mo</th>
                  <th className="py-2 pl-4 text-right font-normal">Effective tax</th>
                </tr>
              </thead>
              <tbody>
                {valid.incomeBreakdown
                  .filter((entry) => entry.grossMonthlyToday > 0 || entry.currentValueToday > 0)
                  .map((entry) => (
                    <tr key={entry.kind} className="border-b border-white/[0.05]">
                      <td className="py-2.5 pr-4 text-zinc-300">
                        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ backgroundColor: KIND_COLORS[entry.kind] }} />
                        <span className="whitespace-nowrap">{entry.label}</span>
                        <span className="block text-[11px] text-zinc-500">
                          {entry.kind === "statePension" ? `From age ${ruleset.statePensionAge} · ${entry.basis}` : entry.basis}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-zinc-400">
                        {entry.kind === "statePension" ? "—" : fmtGBP(roundMoney(entry.currentValueToday))}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-zinc-200">{fmtGBP(roundMoney(entry.grossMonthlyToday))}</td>
                      <td className={`px-4 py-2.5 text-right tabular-nums ${entry.estimatedTaxMonthlyToday > 0 ? "text-amber-300" : "text-zinc-500"}`}>
                        {entry.estimatedTaxMonthlyToday > 0 ? `−${fmtGBP(roundMoney(entry.estimatedTaxMonthlyToday))}` : "£0"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-white">{fmtGBP(roundMoney(entry.netMonthlyToday))}</td>
                      <td className="py-2.5 pl-4 text-right tabular-nums text-zinc-400">{percent(entry.effectiveTaxRate)}</td>
                    </tr>
                  ))}
              </tbody>
              <tfoot>
                <tr className="text-zinc-300">
                  <td className="py-2.5 pr-4 font-medium text-white">Total</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmtGBP(roundMoney(Math.max(0, currentValue)))}</td>
                  <td className="px-4 py-2.5 text-right font-medium tabular-nums text-white">{fmtGBP(roundMoney(valid.totalMonthlyToday))}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-amber-300">−{fmtGBP(roundMoney(valid.estimatedTaxMonthlyToday))}</td>
                  <td className="px-4 py-2.5 text-right font-medium tabular-nums text-emerald-400">{fmtGBP(roundMoney(valid.netMonthlyToday))}</td>
                  <td className="py-2.5 pl-4 text-right tabular-nums">{percent(valid.effectiveTaxRate)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            Expected scenario, today’s money. Tax is estimated for a year once State Pension is in payment under {ruleset.label}:{" "}
            pension withdrawals and State Pension are taxed as income (Personal Allowance {fmtGBP(roundMoney(ruleset.personalAllowance))}, tapered above{" "}
            {fmtGBP(roundMoney(ruleset.personalAllowanceTaperThreshold))}; 20% to {fmtGBP(roundMoney(ruleset.higherRateThreshold))}, 40% to{" "}
            {fmtGBP(roundMoney(ruleset.additionalRateThreshold))}, then 45% — the next £1 of pension income is taxed at {percent(valid.marginalIncomeTaxRate)} overall).
            ISA withdrawals are tax-free. GIA and unclassified holdings are treated as taxable sales: CGT at {percent(ruleset.cgtBasicRate)}/
            {percent(ruleset.cgtHigherRate)} on the estimated gain share above the {fmtGBP(roundMoney(ruleset.cgtAnnualExemptAmount))} yearly exempt amount.
            Pension withdrawals are assumed fully taxable (the 25% tax-free cash is not modelled).
          </p>
          {valid.incomeBreakdown.every((entry) => entry.kind === "other" || entry.kind === "statePension") && currentValue > 0 && (
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Nothing here is recognised as a pension, ISA or GIA yet, so the whole pot sits in “Other / unclassified” and is assumed taxable.
              It is matched from names — call a portfolio “SIPP — …”, “ISA — …” or “GIA — …” (or name its account/provider that way) and it moves to the right slice.
            </p>
          )}
        </section>
      )}

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-0">
        <div className="min-w-0 xl:pr-8">
          <Card className="panel [--card-spacing:--spacing(5)]">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <CardTitle className="min-w-0 truncate text-[15px] font-medium text-white">Pot over time — build up, then draw down</CardTitle>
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
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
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
                          domain={[draft.currentAge, draft.planToAge]}
                          ticks={ageTicks}
                          tick={{ fontSize: 11, fill: "#8b8b94" }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(value: number) => `Age ${value}`}
                        />
                        <YAxis
                          tickFormatter={axisFormatter}
                          tick={{ fontSize: 11, fill: "#8b8b94" }}
                          axisLine={false}
                          tickLine={false}
                          width={64}
                        />
                        <Tooltip
                          labelFormatter={(label) => (typeof label === "number" ? `Age ${label}` : "Age")}
                          formatter={(value, name) => [fmtGBP(Number(value)), String(name)]}
                          contentStyle={{ background: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#fff" }}
                        />
                        <ReferenceLine x={draft.retireAge} stroke="rgba(161,161,170,0.5)" strokeDasharray="5 5" label={{ value: "Retire", fill: "#8b8b94", fontSize: 11, position: "insideTopRight" }} />
                        <Area type="monotone" dataKey="optimistic" name="Optimistic" stroke={color(2)} strokeWidth={1.5} strokeDasharray="2 4" fill={color(2)} fillOpacity={0.03} dot={false} isAnimationActive={animateSeries} activeDot={{ r: 4, fill: color(2), stroke: "#09090b", strokeWidth: 2 }} />
                        <Area type="monotone" dataKey="expected" name="Expected" stroke={color(0)} strokeWidth={2} fill="url(#retirementExpectedFill)" dot={false} isAnimationActive={animateSeries} activeDot={{ r: 5, fill: color(0), stroke: "#09090b", strokeWidth: 2 }} />
                        <Area type="monotone" dataKey="cautious" name="Cautious" stroke={color(1)} strokeWidth={1.5} strokeDasharray="5 4" fill={color(1)} fillOpacity={0.03} dot={false} isAnimationActive={animateSeries} activeDot={{ r: 4, fill: color(1), stroke: "#09090b", strokeWidth: 2 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-3 text-[11px] text-zinc-400">Each scenario withdraws {(draft.withdrawalRate * 100).toFixed(1)}% of its pot at retirement each year, rising with inflation. A line reaching £0 has run out before {draft.planToAge} — the height of the peak is the difference.</p>
                </>
              ) : (
                <p className="py-10 text-center text-sm text-zinc-400">{planError ?? "Set valid ages to see the projection."}</p>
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
                      To reach <span className="text-white">{fmtGBP(target)}/mo</span> in today’s money
                      {extraNeeded != null && extraNeeded > 0 && (
                        <> — save <span className="text-amber-300">+{fmtGBP(roundMoney(extraNeeded))}/mo</span> instead of {fmtGBP(roundMoney(draft.monthlyContribution))}</>
                      )}
                      {extraNeeded != null && extraNeeded <= 0 && (
                        <> — you are <span className="text-emerald-400">on track</span> at {fmtGBP(roundMoney(draft.monthlyContribution))}/mo</>
                      )}
                      {extraNeeded == null && <> — not reachable even at £100,000/mo in this model</>}
                    </span>
                    <span className="tabular-nums text-zinc-400">{required != null ? `${fmtGBP(roundMoney(required))}/mo needed` : ""}</span>
                  </li>
                ) : (
                  <li className="py-3 text-zinc-400">Add a target income to see the monthly saving it needs.</li>
                )}
                {laterProjection && (
                  <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <span className="text-zinc-300">
                      Retiring at <span className="text-white">{draft.retireAge + 3}</span> instead of {draft.retireAge} — income rises to{" "}
                      <span className="text-emerald-400">{fmtGBP(roundMoney(laterProjection.withdrawalMonthlyToday))}/mo</span>
                    </span>
                    <span className="tabular-nums text-zinc-400">+{fmtGBP(roundMoney(laterProjection.withdrawalMonthlyToday - valid.withdrawalMonthlyToday))}/mo</span>
                  </li>
                )}
                {valid.lastsToAge != null && (
                  <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <span className="text-zinc-300">
                      At <span className="text-white">{(draft.withdrawalRate * 100).toFixed(1)}%/yr</span> the pot runs out at{" "}
                      <span className="text-amber-300">{valid.lastsToAge}</span> — lower the withdrawal rate, retire later, or save more.
                    </span>
                    <span className="tabular-nums text-zinc-400">{draft.planToAge - valid.lastsToAge} yrs short</span>
                  </li>
                )}
                {draft.includeStatePension && valid.statePensionMonthlyToday > 0 && (
                  <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <span className="text-zinc-300">
                      With State Pension from age {ruleset.statePensionAge} — total income{" "}
                      <span className="text-white">{fmtGBP(roundMoney(valid.totalMonthlyToday))}/mo</span> in today’s money
                    </span>
                    <span className="tabular-nums text-zinc-400">{ruleset.label}</span>
                  </li>
                )}
              </ul>
            ) : (
              <p className="py-3 text-sm text-zinc-400">{planError}</p>
            )}

            {valid && (
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-left text-[11px] font-normal text-zinc-500">
                      <th className="py-2 pr-4 font-normal">Scenario</th>
                      <th className="px-4 py-2 text-right font-normal">Pot at {draft.retireAge}</th>
                      <th className="px-4 py-2 text-right font-normal">Income/mo today</th>
                    </tr>
                  </thead>
                  <tbody>
                    {valid.scenarios.map((scenario) => (
                      <tr key={scenario.key} className="border-b border-white/[0.05] last:border-b-0">
                        <td className="py-2.5 pr-4 text-zinc-300">
                          {scenario.key === "expected" ? <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ backgroundColor: color(0) }} /> : null}
                          {scenario.label} <span className="text-zinc-500">({(scenario.growthRate * 100).toFixed(1)}%)</span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{fmtGBP(roundMoney(scenario.potAtRetirement))}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{fmtGBP(roundMoney(scenario.withdrawalMonthlyToday))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Illustration only — not financial advice. Assumes smooth returns with no crashes, fees or salary growth;
              withdrawals are your withdrawal rate of the pot at retirement, rising with inflation each year — at higher rates the pot can
              run out before your plan-to age, at lower rates some may be left. The tax figures are estimates under {ruleset.label} for a
              year once State Pension is in payment — they ignore the pension tax-free cash, dividend income and any other income you have.
              State Pension is shown at the full rate under {ruleset.label} (35 qualifying years) from age {ruleset.statePensionAge}; your own amount may differ.
            </p>
          </section>
        </div>

        <aside className="xl:border-l xl:border-white/[0.06] xl:pl-8" aria-labelledby="retirement-assumptions-heading">
          <div className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] pb-2">
            <h2 id="retirement-assumptions-heading" className="text-[15px] font-medium text-white">Your assumptions</h2>
            <span className="text-[11px] tabular-nums text-zinc-500">{saveError ? "Not saved" : saveHint || "Autosaves"}</span>
          </div>
          <div className="space-y-5 pt-4">
            <div id="retirement-timeline" className="space-y-5">
              {sliderField("Current age", String(draft.currentAge), draft.currentAge, 18, 90, 1, (value) => update({ currentAge: Math.round(value) }))}
              {sliderField("Retire at", String(draft.retireAge), draft.retireAge, 30, 90, 1, (value) => update({ retireAge: Math.round(value) }))}
              <div>
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="retirement-plan-to">Plan to age</Label>
                  <span className="text-sm tabular-nums text-white">{draft.planToAge}</span>
                </div>
                <input
                  id="retirement-plan-to"
                  type="range"
                  aria-label="Plan to age"
                  className="mt-2 w-full accent-emerald-400"
                  min={50}
                  max={100}
                  step={1}
                  value={draft.planToAge}
                  onChange={(event) => update({ planToAge: Math.round(Number(event.target.value)) })}
                />
              </div>
            </div>
            <div id="retirement-contributions">
              <Label htmlFor="retirement-contribution">Monthly contribution (£)</Label>
              <Input
                id="retirement-contribution"
                type="number"
                min="0"
                step="50"
                className="mt-1.5"
                value={draft.monthlyContribution === 0 ? "" : draft.monthlyContribution}
                placeholder="0"
                onChange={(event) => update({ monthlyContribution: event.target.value === "" ? 0 : Number(event.target.value) })}
              />
              <input
                type="range"
                aria-label="Monthly contribution"
                className="mt-2 w-full accent-emerald-400"
                min={0}
                max={3000}
                step={50}
                value={Math.min(draft.monthlyContribution, 3000)}
                onChange={(event) => update({ monthlyContribution: Number(event.target.value) })}
              />
            </div>
            <div id="retirement-assumptions" className="space-y-5">
            <div>
              <Label htmlFor="retirement-growth">Assumed growth (%)</Label>
              <Input
                id="retirement-growth"
                type="number"
                min="-5"
                max="15"
                step="0.5"
                className="mt-1.5"
                value={Number((draft.growthRate * 100).toFixed(1))}
                onChange={(event) => update({ growthRate: Number(event.target.value) / 100 })}
              />
            </div>
            <div>
              <Label htmlFor="retirement-inflation">Assumed inflation (%)</Label>
              <Input
                id="retirement-inflation"
                type="number"
                min="0"
                max="10"
                step="0.5"
                className="mt-1.5"
                value={Number((draft.inflationRate * 100).toFixed(1))}
                onChange={(event) => update({ inflationRate: Number(event.target.value) / 100 })}
              />
            </div>
            <div>
              <Label htmlFor="retirement-withdrawal">Withdrawal rate (%/yr)</Label>
              <Input
                id="retirement-withdrawal"
                type="number"
                min="0"
                max="20"
                step="0.1"
                className="mt-1.5"
                value={Number((draft.withdrawalRate * 100).toFixed(1))}
                onChange={(event) => update({ withdrawalRate: Number(event.target.value) / 100 })}
              />
              <p className="mt-1.5 text-[11px] leading-snug text-zinc-500">
                Share of the pot at {draft.retireAge} withdrawn each year, rising with inflation. 4% is a common rule of
                thumb — higher pays more now but may run out sooner.
              </p>
            </div>
            </div>
            <div id="retirement-target-group">
              <Label htmlFor="retirement-target">Target income (£/mo, today’s money)</Label>
              <Input
                id="retirement-target"
                type="number"
                min="0"
                step="50"
                className="mt-1.5"
                value={draft.targetIncomeMonthly ?? ""}
                placeholder="Optional"
                onChange={(event) => update({ targetIncomeMonthly: event.target.value === "" ? null : Number(event.target.value) })}
              />
            </div>
            <div id="retirement-state-pension-group">
              <div className="flex items-center justify-between gap-3">
                <Label>State Pension</Label>
                <SegmentedControl<"on" | "off">
                  ariaLabel="Include State Pension"
                  value={draft.includeStatePension ? "on" : "off"}
                  onChange={(value) => update({ includeStatePension: value === "on" })}
                  options={[
                    { value: "on", label: "On" },
                    { value: "off", label: "Off" },
                  ]}
                />
              </div>
              {draft.includeStatePension && (
                <div className="mt-3">
                  <Label htmlFor="retirement-state-pension">State Pension (£/mo)</Label>
                  <Input
                    id="retirement-state-pension"
                    type="number"
                    min="0"
                    step="10"
                    className="mt-1.5"
                    value={draft.statePensionMonthly ?? ""}
                    placeholder={fmtGBP(roundMoney(fullPension))}
                    onChange={(event) => update({ statePensionMonthly: event.target.value === "" ? null : Number(event.target.value) })}
                  />
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-500">
                    {ruleset.label} full rate from age {ruleset.statePensionAge}. Leave blank for the full rate, or set your own expected amount.
                    {draft.statePensionMonthly != null && (
                      <button type="button" className="ml-1 text-zinc-300 underline-offset-2 hover:underline" onClick={() => update({ statePensionMonthly: null })}>
                        Use full rate
                      </button>
                    )}
                  </p>
                </div>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Your current pot ({fmtGBP(roundMoney(Math.max(0, currentValue)))}) is read live from your workspace total — it updates itself.
              Everything on this page is saved to your account.
            </p>
            {saveError && <p role="alert" className="text-xs text-amber-300">{saveError}</p>}
            {planError && <p role="alert" className="text-xs text-amber-300">{planError}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
