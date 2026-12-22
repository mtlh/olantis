"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { fmtRatePercent, fmtRoundGBP } from "@/lib/format";
import {
  retirementCurrentPot,
  type RetirementIncomeItem,
  type RetirementIncomeKind,
  type RetirementProjection,
} from "@/lib/retirement";
import { cn } from "@/lib/utils";

type IncomeView = "split" | "takeHome" | "detail";

const VIEW_OPTIONS: ReadonlyArray<{ value: IncomeView; label: string }> = [
  { value: "split", label: "Split" },
  { value: "takeHome", label: "Take-home" },
  { value: "detail", label: "Detail" },
];

/** One colour per income slice, shared by the hero bar, the donut and the bars. */
export const RETIREMENT_KIND_COLORS: Record<RetirementIncomeKind, string> = {
  pension: "#34d399",
  isa: "#38bdf8",
  gia: "#facc15",
  other: "#a1a1aa",
  statePension: "#a78bfa",
};

const TAX_COLOR = "#fbbf24";

function sharePercent(fraction: number): string {
  const pct = Math.max(0, fraction * 100);
  return `${pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%`;
}

function taxLabel(value: number): string {
  return value >= 0.5 ? `−${fmtRoundGBP(value)}` : "£0";
}

function sourceBasis(entry: RetirementIncomeItem, statePensionAge: number): string {
  return entry.kind === "statePension"
    ? `From age ${statePensionAge} · ${entry.basis}`
    : entry.basis;
}

export function RetirementIncomeBreakdown({
  projection,
  currentValue,
}: {
  projection: RetirementProjection;
  currentValue: number;
}) {
  const [view, setView] = useState<IncomeView>("split");
  const [activeKind, setActiveKind] = useState<RetirementIncomeKind | null>(null);

  const grossItems = projection.incomeBreakdown.filter((entry) => entry.grossMonthlyToday > 0);
  if (grossItems.length === 0) return null;

  const detailItems = projection.incomeBreakdown.filter(
    (entry) => entry.grossMonthlyToday > 0 || entry.currentValueToday > 0,
  );
  const totalGross = projection.totalMonthlyToday;
  const totalTax = projection.estimatedTaxMonthlyToday;
  const totalNet = projection.netMonthlyToday;
  const activeItem =
    activeKind == null ? undefined : grossItems.find((entry) => entry.kind === activeKind);
  const ruleset = projection.ruleset;
  const allUnclassified =
    projection.incomeBreakdown.every(
      (entry) => entry.kind === "other" || entry.kind === "statePension",
    ) && currentValue > 0;

  const changeView = (next: IncomeView) => {
    setActiveKind(null);
    setView(next);
  };

  return (
    <section aria-labelledby="retirement-breakdown-heading" className="space-y-4">
      <SectionHeading
        id="retirement-breakdown-heading"
        title="Where the monthly income comes from"
        spacing="tight"
        divider
        action={
          <SegmentedControl<IncomeView>
            ariaLabel="Income visualisation"
            value={view}
            onChange={changeView}
            options={VIEW_OPTIONS}
          />
        }
      />

      <Card className="panel relative [--card-spacing:--spacing(5)]">
        <Popover>
          <PopoverTrigger
            aria-label={`How tax is estimated · ${ruleset.label}`}
            className="absolute right-3 top-3 z-10 grid h-7 w-7 place-items-center rounded-full text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40 data-popup-open:bg-white/[0.06] data-popup-open:text-white"
          >
            <Info aria-hidden="true" className="h-4 w-4" />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={4}
            className="w-[min(22rem,calc(100vw-2rem))] p-4"
          >
            <p className="text-xs font-medium text-white">
              How tax is estimated{" "}
              <span className="font-normal text-zinc-500">· {ruleset.label}</span>
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">
              Expected scenario, today’s money. Tax is estimated for a year once State Pension is in
              payment under {ruleset.label}: pension withdrawals and State Pension are taxed as
              income (Personal Allowance {fmtRoundGBP(ruleset.personalAllowance)}, tapered above{" "}
              {fmtRoundGBP(ruleset.personalAllowanceTaperThreshold)}; 20% to{" "}
              {fmtRoundGBP(ruleset.higherRateThreshold)}, 40% to{" "}
              {fmtRoundGBP(ruleset.additionalRateThreshold)}, then 45% — the next £1 of pension
              income is taxed at {fmtRatePercent(projection.marginalIncomeTaxRate)}% overall). ISA
              withdrawals are tax-free. GIA and unclassified holdings are treated as taxable sales:
              CGT at {fmtRatePercent(ruleset.cgtBasicRate)}%/
              {fmtRatePercent(ruleset.cgtHigherRate)}% on the estimated gain share above the{" "}
              {fmtRoundGBP(ruleset.cgtAnnualExemptAmount)} yearly exempt amount. Pension withdrawals
              are assumed fully taxable (the 25% tax-free cash is not modelled).
            </p>
          </PopoverContent>
        </Popover>
        <CardContent>
          <div key={view} className="space-panel-enter">
            {view === "split" && (
              <>
                <div className="grid gap-6 md:grid-cols-[minmax(0,230px)_minmax(0,1fr)] md:items-center">
                  <div className="relative mx-auto h-[190px] w-full max-w-[230px] shrink-0">
                    <div
                      role="img"
                      aria-label={`Monthly gross income ${fmtRoundGBP(totalGross)} split: ${grossItems
                        .map(
                          (entry) =>
                            `${entry.label} ${fmtRoundGBP(entry.grossMonthlyToday)} (${sharePercent(entry.grossMonthlyToday / totalGross)})`,
                        )
                        .join(", ")}`}
                      className="h-full w-full"
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={grossItems}
                            dataKey="grossMonthlyToday"
                            nameKey="label"
                            innerRadius="66%"
                            outerRadius="92%"
                            paddingAngle={grossItems.length > 1 ? 2 : 0}
                            cornerRadius={5}
                            stroke="none"
                            onMouseEnter={(_data, index) => {
                              setActiveKind(grossItems.at(index)?.kind ?? null);
                            }}
                            onMouseLeave={() => {
                              setActiveKind(null);
                            }}
                          >
                            {grossItems.map((entry) => (
                              <Cell
                                key={entry.kind}
                                fill={RETIREMENT_KIND_COLORS[entry.kind]}
                                fillOpacity={
                                  activeKind == null || activeKind === entry.kind ? 1 : 0.25
                                }
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(value, name) => [
                              `${fmtRoundGBP(Number(value))}/mo`,
                              String(name),
                            ]}
                            contentStyle={{
                              background: "#18181b",
                              border: "1px solid rgba(255,255,255,0.1)",
                              borderRadius: 12,
                              color: "#fff",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="pointer-events-none absolute inset-0 grid place-items-center">
                      <div className="w-full max-w-[112px] text-center">
                        {activeItem ? (
                          <>
                            <p className="truncate text-[11px] text-zinc-500">{activeItem.label}</p>
                            <p className="mt-0.5 truncate text-lg font-semibold leading-tight tabular-nums text-white">
                              {fmtRoundGBP(activeItem.grossMonthlyToday)}
                            </p>
                            <p className="text-[11px] tabular-nums text-zinc-500">
                              {sharePercent(activeItem.grossMonthlyToday / totalGross)} of gross
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-[11px] text-zinc-500">Gross income</p>
                            <p className="mt-0.5 truncate text-lg font-semibold leading-tight tabular-nums text-white">
                              {fmtRoundGBP(totalGross)}
                            </p>
                            <p className="text-[11px] text-zinc-500">per month</p>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <ul
                    aria-label="Income sources"
                    className="min-w-0 pr-7"
                    onMouseLeave={() => {
                      setActiveKind(null);
                    }}
                  >
                    {grossItems.map((entry) => {
                      const share = entry.grossMonthlyToday / totalGross;
                      const active = activeKind === entry.kind;
                      return (
                        <li
                          key={entry.kind}
                          onMouseEnter={() => {
                            setActiveKind(entry.kind);
                          }}
                          className={cn(
                            "flex items-center justify-between gap-4 border-b border-white/[0.05] px-1 py-2.5 last:border-b-0",
                            active && "rounded-md bg-white/[0.04]",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 text-sm text-zinc-200">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: RETIREMENT_KIND_COLORS[entry.kind] }}
                              />
                              <span className="truncate">{entry.label}</span>
                            </p>
                            <p className="mt-0.5 pl-4 text-[11px] text-zinc-500">
                              {sourceBasis(entry, ruleset.statePensionAge)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-sm font-medium tabular-nums text-white">
                              {fmtRoundGBP(entry.grossMonthlyToday)}
                              <span className="text-[11px] font-normal text-zinc-500">/mo</span>
                            </p>
                            <p className="text-[11px] tabular-nums text-zinc-500">
                              {sharePercent(share)}
                              {entry.estimatedTaxMonthlyToday >= 0.5 && (
                                <span className="text-amber-300">
                                  {" "}
                                  · {taxLabel(entry.estimatedTaxMonthlyToday)} tax
                                </span>
                              )}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <SummaryFooter
                  totalGross={totalGross}
                  totalTax={totalTax}
                  totalNet={totalNet}
                  effectiveTaxRate={projection.effectiveTaxRate}
                />
              </>
            )}

            {view === "takeHome" && (
              <>
                <ul aria-label="Take-home income by source" className="space-y-4 pr-7">
                  {grossItems.map((entry) => {
                    const net = Math.max(0, entry.netMonthlyToday);
                    const tax = Math.max(0, entry.estimatedTaxMonthlyToday);
                    const netShare = Math.min(1, net / totalGross);
                    const taxShare = Math.min(1 - netShare, tax / totalGross);
                    return (
                      <li key={entry.kind}>
                        <div className="flex items-baseline justify-between gap-4">
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 text-sm text-zinc-200">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: RETIREMENT_KIND_COLORS[entry.kind] }}
                              />
                              <span className="truncate">{entry.label}</span>
                            </p>
                            <p className="mt-0.5 pl-4 text-[11px] text-zinc-500">
                              {sourceBasis(entry, ruleset.statePensionAge)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-sm font-medium tabular-nums text-white">
                              {fmtRoundGBP(net)}
                              <span className="text-[11px] font-normal text-zinc-500">/mo net</span>
                            </p>
                            <p className="text-[11px] tabular-nums text-zinc-500">
                              {tax >= 0.5 ? (
                                <>
                                  {fmtRoundGBP(entry.grossMonthlyToday)} gross ·{" "}
                                  <span className="text-amber-300">{taxLabel(tax)} tax</span>
                                </>
                              ) : entry.kind === "isa" ? (
                                "Tax-free"
                              ) : (
                                "No estimated tax"
                              )}
                            </p>
                          </div>
                        </div>
                        <div
                          className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-white/[0.04]"
                          aria-hidden="true"
                        >
                          <span
                            className="h-full"
                            style={{
                              width: `${netShare * 100}%`,
                              backgroundColor: RETIREMENT_KIND_COLORS[entry.kind],
                            }}
                          />
                          {taxShare > 0 && (
                            <span
                              className="h-full"
                              style={{
                                width: `${taxShare * 100}%`,
                                backgroundColor: TAX_COLOR,
                                opacity: 0.7,
                              }}
                            />
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <p className="mt-4 text-right text-[11px] text-zinc-500">
                  Bars show after-tax income by source; amber is estimated tax.
                </p>

                <SummaryFooter
                  totalGross={totalGross}
                  totalTax={totalTax}
                  totalNet={totalNet}
                  effectiveTaxRate={projection.effectiveTaxRate}
                />
              </>
            )}

            {view === "detail" && (
              <div className="overflow-x-auto pr-7">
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
                    {detailItems.map((entry) => (
                      <tr key={entry.kind} className="border-b border-white/[0.05]">
                        <td className="py-2.5 pr-4 text-zinc-300">
                          <span
                            className="mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle"
                            style={{ backgroundColor: RETIREMENT_KIND_COLORS[entry.kind] }}
                          />
                          <span className="whitespace-nowrap">{entry.label}</span>
                          <span className="block text-[11px] text-zinc-500">
                            {sourceBasis(entry, ruleset.statePensionAge)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-zinc-400">
                          {entry.kind === "statePension"
                            ? "—"
                            : fmtRoundGBP(entry.currentValueToday)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-zinc-200">
                          {fmtRoundGBP(entry.grossMonthlyToday)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right tabular-nums ${entry.estimatedTaxMonthlyToday >= 0.5 ? "text-amber-300" : "text-zinc-500"}`}
                        >
                          {taxLabel(entry.estimatedTaxMonthlyToday)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-white">
                          {fmtRoundGBP(entry.netMonthlyToday)}
                        </td>
                        <td className="py-2.5 pl-4 text-right tabular-nums text-zinc-400">
                          {fmtRatePercent(entry.effectiveTaxRate)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="text-zinc-300">
                      <td className="py-2.5 pr-4 font-medium text-white">Total</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {fmtRoundGBP(retirementCurrentPot(currentValue))}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums text-white">
                        {fmtRoundGBP(totalGross)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-amber-300">
                        {taxLabel(totalTax)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums text-emerald-400">
                        {fmtRoundGBP(totalNet)}
                      </td>
                      <td className="py-2.5 pl-4 text-right tabular-nums">
                        {fmtRatePercent(projection.effectiveTaxRate)}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {allUnclassified && (
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Nothing here is recognised as a pension, ISA or GIA yet, so the whole pot sits in “Other /
          unclassified” and is assumed taxable. It is matched from names — call a portfolio “SIPP —
          …”, “ISA — …” or “GIA — …” (or name its account/provider that way) and it moves to the
          right slice.
        </p>
      )}
    </section>
  );
}

function SummaryFooter({
  totalGross,
  totalTax,
  totalNet,
  effectiveTaxRate,
}: {
  totalGross: number;
  totalTax: number;
  totalNet: number;
  effectiveTaxRate: number;
}) {
  return (
    <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-white/[0.06] pt-4">
      <div>
        <dt className="text-[11px] text-zinc-500">Gross</dt>
        <dd className="mt-1 text-sm font-medium tabular-nums text-white sm:text-base">
          {fmtRoundGBP(totalGross)}
          <span className="text-[11px] font-normal text-zinc-500">/mo</span>
        </dd>
      </div>
      <div>
        <dt className="text-[11px] text-zinc-500">Estimated tax</dt>
        <dd className="mt-1 text-sm font-medium tabular-nums text-amber-300 sm:text-base">
          {taxLabel(totalTax)}
          <span className="text-[11px] font-normal text-zinc-500">/mo</span>
        </dd>
      </div>
      <div>
        <dt className="text-[11px] text-zinc-500">
          After tax · {fmtRatePercent(effectiveTaxRate)}%
        </dt>
        <dd className="mt-1 text-sm font-medium tabular-nums text-emerald-400 sm:text-base">
          {fmtRoundGBP(totalNet)}
          <span className="text-[11px] font-normal text-zinc-500">/mo</span>
        </dd>
      </div>
    </dl>
  );
}
