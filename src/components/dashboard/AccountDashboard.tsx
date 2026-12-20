"use client";

import { useMemo, useState } from "react";
import { Layers, Plus, Trash2 } from "lucide-react";
import { AllocationCard, type AllocationItem } from "@/components/dashboard/shared/AllocationCard";
import { BreakdownHeader, BreakdownRow } from "@/components/dashboard/shared/BreakdownList";
import { DashboardLevel } from "@/components/dashboard/shared/DashboardLevel";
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

export type AccountProviderSummary = {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  portfoliosCount: number;
  holdingsCount: number;
  value: number;
  gain: number;
};

export type AccountPortfolioSummary = {
  id: string;
  name: string;
  color: string;
  holdingsCount: number;
  value: number;
  gain: number;
};

export type AccountHoldingSummary = {
  id: string;
  symbol: string;
  name: string;
  exchange?: string | null;
  currency?: string | null;
  value: number;
  gain: number;
};

type AccountDashboardProps = {
  name: string;
  color: string;
  dateFormat: string;
  providers: AccountProviderSummary[];
  portfolios: AccountPortfolioSummary[];
  directHoldings: AccountHoldingSummary[];
  history: Snapshot[];
  returnHistory?: readonly ReturnPoint[];
  allocation: AllocationItem[];
  portfolioCount: number;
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
  onOpenProvider: (id: string) => void;
  onOpenPortfolio: (id: string) => void;
  onOpenHolding: (id: string) => void;
};

const NOOP = () => {};

export function AccountDashboard({
  name,
  color,
  dateFormat,
  providers,
  portfolios,
  directHoldings,
  history,
  returnHistory = [],
  allocation,
  portfolioCount,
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
  onOpenProvider,
  onOpenPortfolio,
  onOpenHolding,
}: AccountDashboardProps) {
  const [range, setRange] = useState<"1M" | "3M" | "1Y" | "MAX">("1Y");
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
  const hasChildren = providers.length + portfolios.length + directHoldings.length > 0;

  return (
    <DashboardLevel label={`${name} account`}>
      <PageHeader
        title={name}
        description={
          <>
            {plural(providers.length, "provider")}
            <span className="mx-1.5 text-zinc-700">·</span>
            {plural(portfolioCount, "portfolio")}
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
              <Plus className="h-3.5 w-3.5" /> Add portfolio
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete account"
              className="rounded-full px-2.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 sm:px-3"
              onClick={onDelete}
            >
              <Trash2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Delete</span>
            </Button>
          </>
        }
      />

      <SummaryHeader
        ariaLabel="Account summary"
        label="Total value"
        value={fmtGBP(value)}
        sub={
          <>
            Cost basis {fmtGBP(cost)} · {plural(holdingCount, "holding")} in{" "}
            {plural(portfolioCount, "portfolio")}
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
            emptyMessage="No holdings in this account yet"
          />
        </div>
      </div>

      <section aria-labelledby="account-tree-heading">
        <SectionHeading id="account-tree-heading" title="Providers & portfolios" />
        {!hasChildren ? (
          <EmptyState
            bordered
            size="sm"
            title="Create a portfolio to start tracking this account."
          />
        ) : (
          <>
            <BreakdownHeader />
            <div className="divide-y divide-white/[0.05]">
              {providers.map((provider) => (
                <BreakdownRow
                  key={provider.id}
                  icon={<ProviderIcon provider={provider} size={28} />}
                  title={provider.name}
                  subtitle={
                    <>
                      {plural(provider.portfoliosCount, "portfolio")} ·{" "}
                      {plural(provider.holdingsCount, "holding")}
                      <span className="hidden sm:inline">
                        {" "}
                        · {percentOf(provider.value, value)} of account
                      </span>
                    </>
                  }
                  value={provider.value}
                  gain={provider.gain}
                  onClick={() => onOpenProvider(provider.id)}
                />
              ))}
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
                        · {percentOf(portfolio.value, value)} of account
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
                        · {percentOf(holding.value, value)} of account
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
          title="Edit account"
          inputId="account-name"
          initialName={name}
          successMessage="Account renamed"
          onOpenChange={setEditOpen}
          onSave={onRename}
        />
      )}
    </DashboardLevel>
  );
}
