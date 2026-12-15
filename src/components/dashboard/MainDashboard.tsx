import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Plus } from "lucide-react";
import { DashboardLevel } from "@/components/dashboard/shared/DashboardLevel";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtGBP, fmtPct, fmtSnapshotDate, plural, type ValueChange } from "@/lib/format";
import { cn } from "@/lib/utils";

type MainDashboardProps = {
  accountsCount: number;
  providersCount: number;
  portfoliosCount: number;
  latestSnapshot: string;
  holdingCount: number;
  totalValue: number;
  totalCost: number;
  totalGain: number;
  totalGainPct: number;
  periodChange: ValueChange | null;
  range: "1M" | "3M" | "1Y" | "MAX";
  isLoading: boolean;
  onNewPortfolio: () => void;
  onCreateFirstPortfolio: () => void;
  children: ReactNode;
};

/** Signed percent as a quiet pill; colour carries the direction, not the amount. */
function DeltaPill({ percent }: { percent: number }) {
  const Icon = percent > 0 ? ArrowUpRight : percent < 0 ? ArrowDownRight : null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        percent > 0 && "bg-emerald-400/10 text-emerald-300",
        percent < 0 && "bg-red-400/10 text-red-300",
        percent === 0 && "bg-white/[0.06] text-zinc-300",
      )}
    >
      {Icon != null && <Icon className="h-3 w-3" aria-hidden="true" />}
      {fmtPct(percent)}
    </span>
  );
}

function signedAmount(amount: number): string {
  return `${amount >= 0 ? "+" : "−"}${fmtGBP(Math.abs(amount))}`;
}

export function MainDashboard({
  accountsCount,
  providersCount,
  portfoliosCount,
  latestSnapshot,
  holdingCount,
  totalValue,
  totalCost,
  totalGain,
  totalGainPct,
  periodChange,
  range,
  isLoading,
  onNewPortfolio,
  onCreateFirstPortfolio,
  children,
}: MainDashboardProps) {
  // Statement bar: the invested (cost) share of the larger of value/cost, then the gain/loss slice.
  const barTotal = Math.max(totalValue, totalCost);
  const valueShare = barTotal > 0 ? Math.min(100, Math.max(0, (totalValue / barTotal) * 100)) : 0;
  const costShare = barTotal > 0 ? Math.min(100, Math.max(0, (totalCost / barTotal) * 100)) : 0;
  const baseShare = totalGain >= 0 ? costShare : valueShare;
  const deltaShare = Math.abs(costShare - valueShare);

  return (
    <DashboardLevel label="Main dashboard">
      <PageHeader
        title="Dashboard"
        description={
          <>
            {accountsCount} accounts · {providersCount} providers · {portfoliosCount} portfolios
            <span className="mx-1.5 text-zinc-700">·</span>
            <span className="whitespace-nowrap">Updated {fmtSnapshotDate(latestSnapshot)}</span>
          </>
        }
        actions={
          <Button size="sm" className="rounded-full bg-white px-3.5 text-black hover:bg-zinc-200" onClick={onNewPortfolio}>
            <Plus className="h-3.5 w-3.5" /> New portfolio
          </Button>
        }
        below={portfoliosCount === 0 ? (
          <Button variant="link" size="xs" className="mt-1 h-auto p-0 text-xs text-zinc-400" onClick={onCreateFirstPortfolio}>
            Create your first portfolio
          </Button>
        ) : null}
      />

      {isLoading ? (
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6" aria-busy="true">
          <div>
            <Skeleton className="h-3 w-20 bg-white/[0.05]" />
            <Skeleton className="mt-2 h-[42px] w-44 bg-white/[0.09]" />
            <Skeleton className="mt-3 h-3 w-56 bg-white/[0.04]" />
          </div>
          <div className="flex gap-10 sm:gap-12">
            <div>
              <Skeleton className="h-3 w-24 bg-white/[0.05]" />
              <Skeleton className="mt-2 h-6 w-32 bg-white/[0.05]" />
            </div>
            <div>
              <Skeleton className="h-3 w-20 bg-white/[0.05]" />
              <Skeleton className="mt-2 h-6 w-28 bg-white/[0.05]" />
            </div>
          </div>
        </div>
      ) : (
        <section aria-label="Portfolio summary" className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
          <div className="min-w-0">
            <p className="text-xs text-zinc-400">Total value</p>
            <p className="mt-1 text-[42px] font-semibold leading-none tracking-tight text-white tabular-nums">{fmtGBP(totalValue)}</p>
            <p className="mt-2.5 text-xs text-zinc-400">
              Cost basis {fmtGBP(totalCost)} · {plural(holdingCount, "holding")} in {plural(portfoliosCount, "portfolio")}
            </p>
            {barTotal > 0 && (
              <div className="mt-3 flex h-1 w-full max-w-[340px] overflow-hidden rounded-full bg-white/[0.07]" aria-hidden="true">
                <div className="h-full bg-zinc-500/70" style={{ width: `${baseShare}%` }} />
                <div
                  className={cn("h-full", totalGain >= 0 ? "bg-emerald-400/80" : "bg-red-400/80")}
                  style={{ width: `${deltaShare}%` }}
                />
              </div>
            )}
          </div>

          <dl className="flex gap-10 sm:gap-12 lg:border-l lg:border-white/[0.06] lg:pl-10">
            <div>
              <dt className="text-xs text-zinc-400">Unrealized gain</dt>
              <dd className="mt-1.5 flex items-center gap-2">
                <span className="text-xl font-medium leading-none tracking-tight text-white tabular-nums">{signedAmount(totalGain)}</span>
                <DeltaPill percent={totalGainPct} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-400">Change · {range}</dt>
              <dd className="mt-1.5 flex items-center gap-2">
                <span className="text-xl font-medium leading-none tracking-tight text-white tabular-nums">
                  {periodChange ? signedAmount(periodChange.amount) : "—"}
                </span>
                {periodChange?.percent != null && <DeltaPill percent={periodChange.percent} />}
              </dd>
              <dd className="mt-1.5 text-[11px] text-zinc-500">
                {periodChange ? `Since ${fmtSnapshotDate(periodChange.fromDate)}` : "More history needed"}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {children}
    </DashboardLevel>
  );
}
