"use client";

import { useMemo, useState } from "react";
import { Layers, Plus, Trash2 } from "lucide-react";
import { AllocationCard, type AllocationItem } from "@/components/dashboard/shared/AllocationCard";
import { BreakdownHeader, BreakdownRow } from "@/components/dashboard/shared/BreakdownList";
import { DashboardLevel } from "@/components/dashboard/shared/DashboardLevel";
import type { ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import { ValueTimeChart, type ValueTimeChartRow } from "@/components/dashboard/ValueTimeChart";
import { buildReturnChartRows, returnChangeOverRange, type ReturnPoint } from "@/lib/returns";
import { BrandIcon, ProviderIcon } from "@/components/BrandIcon";
import { EmptyState } from "@/components/shared/EmptyState";
import { SummaryHeader } from "@/components/shared/SummaryHeader";
import { NameEditDialog } from "@/components/shared/NameEditDialog";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import type { Snapshot } from "@/lib/store";
import {
  chartDateLabel,
  filterByRange,
  fmtGBP,
  fmtPct,
  fmtRelative,
  fmtSignedGBP,
  fmtSnapshotDate,
  percentOf,
  plural,
  todayISODate,
  valueChangeOverRange,
} from "@/lib/format";

type ProviderPortfolioSummary = {
  id: string;
  name: string;
  color: string;
  value: number;
  gain: number;
  holdingsCount: number;
};

type ProviderHoldingSummary = {
  id: string;
  symbol: string;
  name: string;
  exchange?: string | null;
  currency?: string | null;
  value: number;
  gain: number;
};

type ProviderDashboardProps = {
  name: string;
  /** Parent account, shown so the scope reads "in Household" without the sidebar. */
  accountName?: string | null;
  icon?: string | null;
  color: string;
  dateFormat: string;
  portfolios: ProviderPortfolioSummary[];
  directHoldings: ProviderHoldingSummary[];
  history: Snapshot[];
  returnHistory?: readonly ReturnPoint[];
  allocation: AllocationItem[];
  holdingCount: number;
  latestRefresh: number | null;
  staleCount: number;
  historyLoading?: boolean;
  value: number;
  cost: number;
  gain: number;
  gainPct: number;
  onRename: (name: string) => Promise<void>;
  onNewPortfolio: () => void;
  onDelete: () => void;
  onOpenPortfolio: (id: string) => void;
  onOpenHolding: (id: string) => void;
};

const NOOP = () => {};

export function ProviderDashboard({
  name,
  accountName,
  icon,
  color,
  dateFormat,
  portfolios,
  directHoldings,
  history,
  returnHistory = [],
  allocation,
  holdingCount,
  latestRefresh,
  staleCount,
  historyLoading = false,
  value,
  cost,
  gain,
  gainPct,
  onRename,
  onNewPortfolio,
  onDelete,
  onOpenPortfolio,
  onOpenHolding,
}: ProviderDashboardProps) {
  const [range, setRange] = useState<ChartRange>("1Y");
  const [editOpen, setEditOpen] = useState(false);
  const chartData = useMemo<ValueTimeChartRow[]>(() => {
    const rows = filterByRange(history, range);
    if (!rows.length)
      return [{ date: chartDateLabel(todayISODate()), dateISO: todayISODate(), total: value }];
    return rows.map((row) => ({
      date: chartDateLabel(row.date),
      dateISO: row.date,
      total: row.value,
    }));
  }, [history, range, value]);
  const returnData = useMemo<ValueTimeChartRow[]>(() => {
    if (!returnHistory.length) return [];
    return buildReturnChartRows([{ key: "total", data: returnHistory }], range).flatMap((row) =>
      typeof row.total === "number" ? [{ ...row, total: row.total }] : [],
    );
  }, [returnHistory, range]);
  const periodChange = useMemo(() => {
    const base = valueChangeOverRange(history, range, value);
    if (!base) return null;
    const adjusted = returnChangeOverRange(returnHistory, range);
    return adjusted ? { ...base, percent: adjusted.percent } : base;
  }, [history, range, value, returnHistory]);
  const hasPositions = portfolios.length > 0 || directHoldings.length > 0;

  return (
    <DashboardLevel label={`${name} provider`}>
      <PageHeader
        icon={<ProviderIcon provider={{ name, icon }} size={24} />}
        title={name}
        description={
          <>
            {plural(portfolios.length, "portfolio")}
            <span className="mx-1.5 text-zinc-700">·</span>
            {plural(holdingCount, "holding")}
          </>
        }
        mobileDescription={
          <>
            Prices updated {fmtRelative(latestRefresh, dateFormat)}
            {staleCount > 0 ? ` · ${staleCount} stale` : ""}
          </>
        }
        below={
          /* Every total on this page aggregates exactly these rows. Naming
             them up top — with values — stops a filtered total (e.g. one
             portfolio of a larger account) reading as the whole account. */
          <div
            className="mt-3 flex flex-wrap items-center gap-1.5"
            aria-label={`Included in ${name}`}
          >
            <span className="mr-0.5 text-[11px] text-zinc-500">Included in this total</span>
            {portfolios.map((portfolio) => (
              <button
                key={portfolio.id}
                type="button"
                onClick={() => onOpenPortfolio(portfolio.id)}
                title={`Open ${portfolio.name}`}
                className="flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
              >
                <span className="truncate">{portfolio.name}</span>
                <span className="shrink-0 tabular-nums text-zinc-400">
                  {fmtGBP(portfolio.value)}
                </span>
                {portfolio.value > 0 && (
                  <span className="shrink-0 tabular-nums text-zinc-500">
                    {percentOf(portfolio.value, value)}
                  </span>
                )}
              </button>
            ))}
            {directHoldings.map((holding) => (
              <button
                key={holding.id}
                type="button"
                onClick={() => onOpenHolding(holding.id)}
                title={`Open ${holding.symbol} — ${holding.name}`}
                className="flex max-w-full items-center gap-1.5 rounded-full border border-dashed border-white/15 bg-transparent px-2.5 py-1 text-[11px] text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
              >
                <span className="truncate">{holding.symbol}</span>
                <span className="shrink-0 text-[11px] text-zinc-500">direct</span>
                <span className="shrink-0 tabular-nums text-zinc-400">{fmtGBP(holding.value)}</span>
                {holding.value > 0 && (
                  <span className="shrink-0 tabular-nums text-zinc-500">
                    {percentOf(holding.value, value)}
                  </span>
                )}
              </button>
            ))}
            {!hasPositions && (
              <span className="text-[11px] text-zinc-500">
                Nothing yet — add a portfolio or a direct holding
              </span>
            )}
            {accountName && <span className="text-[11px] text-zinc-500">in {accountName}</span>}
          </div>
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full px-3 text-zinc-400 hover:bg-white/[0.05] hover:text-white"
              onClick={() => setEditOpen(true)}
            >
              Edit
            </Button>
            <Button
              size="sm"
              className="rounded-full bg-white px-3.5 text-black hover:bg-zinc-200"
              onClick={onNewPortfolio}
            >
              <Plus className="h-3.5 w-3.5" /> New portfolio
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete provider"
              className="rounded-full px-2.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 sm:px-3"
              onClick={onDelete}
            >
              <Trash2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Delete</span>
            </Button>
          </>
        }
      />

      <SummaryHeader
        ariaLabel="Provider summary"
        label="Total value"
        value={fmtGBP(value)}
        sub={
          <>
            Cost basis {fmtGBP(cost)} · {plural(holdingCount, "holding")} in{" "}
            {plural(portfolios.length, "portfolio")}
          </>
        }
        bar={{ value, cost }}
        metrics={[
          {
            label: "Unrealized gain",
            value: fmtSignedGBP(gain),
            pillPercent: gainPct,
          },
          {
            label: `Return · ${range}`,
            value: periodChange?.percent == null ? "—" : fmtPct(periodChange.percent),
            sub: periodChange
              ? `Since ${fmtSnapshotDate(periodChange.fromDate)} · ${fmtSignedGBP(periodChange.amount)} value change`
              : "More history needed",
          },
          {
            label: "Prices",
            tone: staleCount > 0 ? "text-amber-300/90" : undefined,
            value: staleCount > 0 ? `${staleCount} stale` : "Up to date",
            sub: `Updated ${fmtRelative(latestRefresh, dateFormat)}`,
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <ValueTimeChart
          data={chartData}
          returnData={returnData}
          defaultMode="value"
          title="Value over time"
          range={range}
          onRangeChange={setRange}
          color={color}
          totalName={name}
          surface="panel"
          className="min-w-0 lg:col-span-3"
          loading={historyLoading}
        />
        <div className="min-w-0 lg:col-span-2">
          <AllocationCard
            allocation={allocation}
            mode="holding"
            onModeChange={NOOP}
            layout="fill"
            showModeSelector={false}
            compactChart
            surface="panel"
            emptyMessage="No holdings in this provider yet"
          />
        </div>
      </div>

      <section aria-labelledby="provider-tree-heading">
        <SectionHeading id="provider-tree-heading" title="Portfolios & holdings" />
        {!hasPositions ? (
          <EmptyState
            bordered
            size="sm"
            title="Add a portfolio or holding to start tracking this provider."
          />
        ) : (
          <>
            <BreakdownHeader />
            <div className="divide-y divide-white/[0.05]">
              {portfolios.map((portfolio) => (
                <BreakdownRow
                  key={portfolio.id}
                  icon={<Layers className="h-3.5 w-3.5 shrink-0 text-zinc-400" />}
                  title={portfolio.name}
                  subtitle={
                    <>
                      {plural(portfolio.holdingsCount, "holding")}
                      <span className="hidden sm:inline">
                        {" "}
                        · {percentOf(portfolio.value, value)} of provider
                      </span>
                    </>
                  }
                  value={portfolio.value}
                  gain={portfolio.gain}
                  onClick={() => onOpenPortfolio(portfolio.id)}
                />
              ))}
              {directHoldings.map((holding) => (
                <BreakdownRow
                  key={holding.id}
                  icon={
                    <BrandIcon
                      symbol={holding.symbol}
                      name={holding.name}
                      exchange={holding.exchange}
                      currency={holding.currency}
                      size={28}
                    />
                  }
                  title={holding.symbol}
                  subtitle={
                    <>
                      Holding · {holding.name}
                      <span className="hidden sm:inline">
                        {" "}
                        · {percentOf(holding.value, value)} of provider
                      </span>
                    </>
                  }
                  value={holding.value}
                  gain={holding.gain}
                  onClick={() => onOpenHolding(holding.id)}
                />
              ))}
            </div>
          </>
        )}
      </section>

      {editOpen && (
        <NameEditDialog
          title="Edit provider"
          inputId="provider-name"
          initialName={name}
          successMessage="Provider renamed"
          onOpenChange={setEditOpen}
          onSave={onRename}
        />
      )}
    </DashboardLevel>
  );
}
