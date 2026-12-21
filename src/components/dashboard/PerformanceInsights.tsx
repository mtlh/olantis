"use client";

import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import type { PerformanceSeries } from "@/lib/performance";
import {
  annualizedVolatility,
  currentDrawdownOverRange,
  decomposeValueChange,
  returnChangeOverRange,
  type ReturnPoint,
  type ReturnSeriesMap,
} from "@/lib/returns";
import { chartDateLabel, fmtPct, fmtSignedGBP, fmtSnapshotDate } from "@/lib/format";
import { signedTone } from "@/components/shared/SignedValue";
import type { Snapshot } from "@/lib/store";

const MATRIX_RANGES: readonly ChartRange[] = ["1M", "3M", "1Y", "MAX"];
const EMPTY_RETURNS: readonly ReturnPoint[] = [];

type PerformanceInsightsProps = {
  series: PerformanceSeries[];
  hiddenSeries: ReadonlySet<string>;
  returns?: ReturnSeriesMap;
  snapshots: Snapshot[];
  benchmarkName: string | null;
  benchmarkPoints: readonly ReturnPoint[];
  range: ChartRange;
  excessVsBenchmark: number | null;
};

type MatrixRow = {
  key: string;
  name: string;
  cells: Array<number | null>;
};

function percentTone(value: number | null): string {
  if (value == null) return "text-zinc-500";
  return signedTone(value);
}

export function PerformanceInsights({
  series,
  hiddenSeries,
  returns,
  snapshots,
  benchmarkName,
  benchmarkPoints,
  range,
  excessVsBenchmark,
}: PerformanceInsightsProps) {
  const totalReturns = returns?.total ?? EMPTY_RETURNS;

  const decomposition = useMemo(
    () => decomposeValueChange(snapshots, totalReturns, range),
    [snapshots, totalReturns, range],
  );
  const drawdown = useMemo(
    () => currentDrawdownOverRange(totalReturns, range),
    [totalReturns, range],
  );
  const volatility = useMemo(
    () => annualizedVolatility(totalReturns, range),
    [totalReturns, range],
  );

  const matrix = useMemo<MatrixRow[]>(() => {
    const rows: Array<{ key: string; name: string; data: readonly ReturnPoint[] }> = [
      { key: "total", name: "Total portfolio", data: totalReturns },
    ];
    for (const item of series) {
      if (hiddenSeries.has(item.key)) continue;
      rows.push({
        key: item.key,
        name: item.name,
        data: returns?.byPortfolio[item.key] ?? EMPTY_RETURNS,
      });
    }
    if (benchmarkName && benchmarkPoints.length && !hiddenSeries.has("benchmark")) {
      rows.push({ key: "benchmark", name: benchmarkName, data: benchmarkPoints });
    }
    return rows.map((row) => ({
      key: row.key,
      name: row.name,
      cells: MATRIX_RANGES.map(
        (option) => returnChangeOverRange(row.data, option)?.percent ?? null,
      ),
    }));
  }, [benchmarkName, benchmarkPoints, hiddenSeries, returns, series, totalReturns]);

  const valueChange = decomposition ? decomposition.endValue - decomposition.startValue : null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <Card className="panel min-w-0 overflow-hidden [--card-spacing:--spacing(5)] lg:col-span-3">
        <CardHeader>
          <CardTitle className="text-[15px] font-medium text-white">Period returns</CardTitle>
          <CardDescription className="mt-1 text-xs text-zinc-500">
            Time-weighted, net of contributions and trades
          </CardDescription>
        </CardHeader>
        <CardContent>
          {matrix.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">
              Returns appear once there is enough history.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[420px]">
                <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(4rem,auto))] gap-x-3 border-b border-white/[0.06] pb-2 text-[11px] text-zinc-500">
                  <span>Scope</span>
                  {MATRIX_RANGES.map((option) => (
                    <span
                      key={option}
                      className={`text-right ${option === range ? "text-zinc-200" : ""}`}
                    >
                      {option}
                    </span>
                  ))}
                </div>
                <div className="divide-y divide-white/[0.05]">
                  {matrix.map((row) => (
                    <div
                      key={row.key}
                      className="grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(4rem,auto))] items-center gap-x-3 py-2.5"
                    >
                      <span
                        className={`truncate text-xs ${row.key === "benchmark" ? "text-zinc-400" : "text-zinc-200"}`}
                        title={row.name}
                      >
                        {row.name}
                      </span>
                      {MATRIX_RANGES.map((option, index) => {
                        const value = row.cells[index] ?? null;
                        return (
                          <span
                            key={option}
                            className={`text-right text-xs tabular-nums ${percentTone(value)} ${option === range ? "font-medium" : ""}`}
                          >
                            {value == null ? "—" : fmtPct(value)}
                          </span>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
        <Card className="panel min-w-0 overflow-hidden [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle className="text-[15px] font-medium text-white">Risk & benchmark</CardTitle>
            <CardDescription className="mt-1 text-xs text-zinc-500">
              Based on the time-weighted total return · {range}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-white/[0.05] text-xs">
              <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                <dt className="text-zinc-500">Annualised volatility</dt>
                <dd className="tabular-nums text-zinc-200">
                  {volatility == null ? "—" : `${volatility.toFixed(1)}%`}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-zinc-500">
                  Current drawdown
                  {drawdown && drawdown.percent < 0 ? (
                    <span className="ml-1.5 text-[10px] text-zinc-600">
                      peak {chartDateLabel(drawdown.peakDate)}
                    </span>
                  ) : null}
                </dt>
                <dd
                  className={`tabular-nums ${drawdown ? percentTone(drawdown.percent) : "text-zinc-500"}`}
                >
                  {drawdown == null ? "—" : fmtPct(drawdown.percent)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <dt className="truncate text-zinc-500">
                  {benchmarkName ? `Excess vs ${benchmarkName}` : "Excess vs benchmark"}
                </dt>
                <dd
                  className={`tabular-nums ${excessVsBenchmark == null ? "text-zinc-500" : signedTone(excessVsBenchmark)}`}
                >
                  {excessVsBenchmark == null
                    ? "—"
                    : `${excessVsBenchmark >= 0 ? "+" : "−"}${Math.abs(excessVsBenchmark).toFixed(1)} pts`}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="panel min-w-0 overflow-hidden [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle className="text-[15px] font-medium text-white">
              Growth vs contributions
            </CardTitle>
            <CardDescription className="mt-1 text-xs text-zinc-500">
              {decomposition
                ? `${fmtSnapshotDate(decomposition.fromDate)} – ${fmtSnapshotDate(decomposition.toDate)}`
                : `Value change breakdown · ${range}`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {decomposition ? (
              <dl className="divide-y divide-white/[0.05] text-xs">
                <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                  <dt className="text-zinc-500">Investment growth</dt>
                  <dd className={`tabular-nums ${signedTone(decomposition.growth)}`}>
                    {fmtSignedGBP(decomposition.growth)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-zinc-500">Net contributions</dt>
                  <dd className="tabular-nums text-zinc-200">
                    {fmtSignedGBP(decomposition.netFlows)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                  <dt className="text-zinc-500">
                    Value change
                    <span className="ml-1.5 text-[10px] text-zinc-600">
                      {fmtPct(decomposition.returnPct)} return
                    </span>
                  </dt>
                  <dd
                    className={`tabular-nums ${valueChange == null ? "text-zinc-500" : signedTone(valueChange)}`}
                  >
                    {valueChange == null ? "—" : fmtSignedGBP(valueChange)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="py-3 text-xs text-zinc-500">
                Not enough history for this range to separate growth from contributions.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
