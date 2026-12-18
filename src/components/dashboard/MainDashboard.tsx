import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { DashboardLevel } from "@/components/dashboard/shared/DashboardLevel";
import { PageHeader } from "@/components/shared/PageHeader";
import { SummaryHeader, SummaryHeaderSkeleton } from "@/components/shared/SummaryHeader";
import { Button } from "@/components/ui/button";
import {
  fmtGBP,
  fmtPct,
  fmtSignedGBP,
  fmtSnapshotDate,
  plural,
  type ValueChange,
} from "@/lib/format";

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
          <Button
            size="sm"
            className="rounded-full bg-white px-3.5 text-black hover:bg-zinc-200"
            onClick={onNewPortfolio}
          >
            <Plus className="h-3.5 w-3.5" /> New portfolio
          </Button>
        }
        below={
          portfoliosCount === 0 ? (
            <Button
              variant="link"
              size="xs"
              className="mt-1 h-auto p-0 text-xs text-zinc-400"
              onClick={onCreateFirstPortfolio}
            >
              Create your first portfolio
            </Button>
          ) : null
        }
      />

      {isLoading ? (
        <SummaryHeaderSkeleton sideCount={2} />
      ) : (
        <SummaryHeader
          ariaLabel="Portfolio summary"
          label="Total value"
          value={fmtGBP(totalValue)}
          sub={
            <>
              Cost basis {fmtGBP(totalCost)} · {plural(holdingCount, "holding")} in{" "}
              {plural(portfoliosCount, "portfolio")}
            </>
          }
          bar={{ value: totalValue, cost: totalCost }}
          metrics={[
            {
              label: "Unrealized gain",
              value: fmtSignedGBP(totalGain),
              pillPercent: totalGainPct,
            },
            {
              label: `Return · ${range}`,
              value: periodChange?.percent == null ? "—" : fmtPct(periodChange.percent),
              sub: periodChange
                ? `Since ${fmtSnapshotDate(periodChange.fromDate)} · ${fmtSignedGBP(periodChange.amount)} value change`
                : "More history needed",
            },
          ]}
        />
      )}

      {children}
    </DashboardLevel>
  );
}
