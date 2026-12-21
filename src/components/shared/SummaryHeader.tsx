"use client";

import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";
import { fmtPct } from "@/lib/format";
import { clamp, cn } from "@/lib/utils";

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

export type SummaryMetric = {
  label: string;
  value: ReactNode;
  /** Signed percent rendered as a pill beside the value; omit for plain amounts/counts. */
  pillPercent?: number | null;
  /** Supporting line under the value (e.g. "Since 15 Dec 2025"). */
  sub?: ReactNode;
  /** Value colour class; defaults to white — signed colour lives in the pill. */
  tone?: string;
  className?: string;
};

type SummaryHeaderProps = {
  /** Accessible name for the band, e.g. "Portfolio summary". */
  ariaLabel: string;
  /** Hero label in sentence case, e.g. "Total value". */
  label: string;
  value: ReactNode;
  /** Inline controls beside the hero value (e.g. holding gain % + cost-basis pie). */
  valueAddon?: ReactNode;
  /** Supporting line (or block) under the hero value, e.g. the cost-basis line. */
  sub?: ReactNode;
  /**
   * GBP value/cost pair for the thin cost-vs-value bar under the hero sub.
   * The invested (cost) share of the larger of value/cost is the base slice,
   * then the gain/loss slice — omit on pages with no cost basis.
   */
  bar?: { value: number; cost: number };
  metrics: SummaryMetric[];
  /**
   * `default` is the shared hero + side-metric row. `ledger` is the holding
   * layout: plain gain % + cost-basis pie beside the value, with the side
   * facts sitting to the right at a wide container and stacking below when narrow.
   */
  layout?: "default" | "ledger";
  className?: string;
};

const SUMMARY_ROW_CLASS = "flex flex-wrap items-end justify-between gap-x-12 gap-y-6";
const SUMMARY_SIDE_CLASS =
  "flex flex-wrap gap-x-8 gap-y-6 sm:gap-x-10 lg:border-l lg:border-white/[0.06] lg:pl-10 xl:gap-x-12";
const LEDGER_SECTION_CLASS = "@container";
const LEDGER_GRID_CLASS =
  "grid grid-cols-1 gap-x-5 gap-y-5 @min-[21rem]:grid-cols-2 @min-[54rem]:grid-cols-[minmax(0,2.25fr)_repeat(3,minmax(0,1fr))] @min-[54rem]:items-end @min-[54rem]:gap-x-[26px]";

/**
 * The standard top section for the dashboard and every portfolio, account,
 * provider and holding page: a large hero value on the left with its
 * supporting line (and cost/value bar) under it, then the remaining metrics
 * grouped behind a single hairline on the right. Labels are sentence case,
 * amounts stay white, and signed percents ride in a pill beside the amount
 * they belong to.
 */
export function SummaryHeader({
  ariaLabel,
  label,
  value,
  valueAddon,
  sub,
  bar,
  metrics,
  layout = "default",
  className,
}: SummaryHeaderProps) {
  // Statement bar shares: the smaller of value/cost is the base slice and
  // the difference is the gain/loss slice, coloured by direction.
  const barTotal = bar ? Math.max(bar.value, bar.cost) : 0;
  const barGain = bar ? bar.value - bar.cost : 0;
  const valueShare = barTotal > 0 && bar ? clamp((bar.value / barTotal) * 100, 0, 100) : 0;
  const costShare = barTotal > 0 && bar ? clamp((bar.cost / barTotal) * 100, 0, 100) : 0;
  const baseShare = barGain >= 0 ? costShare : valueShare;
  const deltaShare = Math.abs(costShare - valueShare);

  if (layout === "ledger") {
    return (
      <section aria-label={ariaLabel} className={cn(LEDGER_SECTION_CLASS, className)}>
        <div className={LEDGER_GRID_CLASS}>
          <div className="col-span-full min-w-0 @min-[54rem]:col-span-1">
            <p className="text-[12.5px] leading-none text-zinc-500">{label}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
              <p className="text-[42px] font-semibold leading-none tracking-[-0.035em] text-white tabular-nums">
                {value}
              </p>
              {valueAddon}
            </div>
            {sub != null && (
              <div className="mt-[11px] text-[12px] leading-[1.35] text-zinc-500">{sub}</div>
            )}
          </div>

          {metrics.map((metric) => (
            <dl key={metric.label} className={cn("min-w-0", metric.className)}>
              <dt className="text-[12.5px] leading-none text-zinc-500">{metric.label}</dt>
              <dd className="mt-2.5 flex items-center gap-2">
                <span
                  className={cn(
                    "text-[21px] font-medium leading-none tracking-[-0.02em] text-white tabular-nums",
                    metric.tone,
                  )}
                >
                  {metric.value}
                </span>
                {metric.pillPercent != null && <DeltaPill percent={metric.pillPercent} />}
              </dd>
              {metric.sub != null && (
                <dd className="mt-[9px] text-[11.5px] leading-[1.3] text-zinc-500">{metric.sub}</dd>
              )}
            </dl>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={ariaLabel} className={cn(SUMMARY_ROW_CLASS, className)}>
      <div className="min-w-0">
        <p className="text-[13px] text-zinc-500">{label}</p>
        <p className="mt-1.5 text-[40px] font-semibold leading-none tracking-tight text-white tabular-nums">
          {value}
        </p>
        {sub != null && <div className="mt-2.5 text-[13px] text-zinc-500">{sub}</div>}
        {bar != null && barTotal > 0 && (
          <div
            className="mt-3.5 flex h-1 w-full max-w-[300px] overflow-hidden rounded-full bg-white/[0.07]"
            aria-hidden="true"
          >
            <div className="h-full bg-zinc-500/70" style={{ width: `${baseShare}%` }} />
            <div
              className={cn("h-full", barGain >= 0 ? "bg-emerald-400/80" : "bg-red-400/80")}
              style={{ width: `${deltaShare}%` }}
            />
          </div>
        )}
      </div>

      {metrics.length > 0 && (
        <dl className={SUMMARY_SIDE_CLASS}>
          {metrics.map((metric) => (
            <div key={metric.label} className={cn("min-w-0", metric.className)}>
              <dt className="text-[13px] text-zinc-500">{metric.label}</dt>
              <dd className="mt-1.5 flex items-center gap-2">
                <span
                  className={cn(
                    "text-lg font-medium leading-none tracking-tight text-white tabular-nums",
                    metric.tone,
                  )}
                >
                  {metric.value}
                </span>
                {metric.pillPercent != null && <DeltaPill percent={metric.pillPercent} />}
              </dd>
              {metric.sub != null && (
                <dd className="mt-1.5 text-[11px] text-zinc-500">{metric.sub}</dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export type SummaryHeaderSkeletonMetric = {
  /** Reserve the percent pill beside the value. */
  pill?: boolean;
  /** Reserve the supporting line under the value. */
  sub?: boolean;
};

/**
 * Loading frame with the hero + side-metric shape, so a late chunk cannot
 * shift the band. Pass `metrics` for pages whose side metrics differ in pill
 * or supporting-line shape; the default matches the overview's two metrics.
 * `layout="ledger"` reserves the holding's gain % + cost-basis pie beside the
 * value and the three side facts on the right at a wide container.
 */
const SIDE_SKELETON_SLOTS = ["side-1", "side-2", "side-3", "side-4", "side-5", "side-6"] as const;
const LEDGER_DEFAULT_METRICS: readonly SummaryHeaderSkeletonMetric[] = [
  { pill: false, sub: true },
  { pill: false, sub: true },
  { pill: false, sub: true },
];

export function SummaryHeaderSkeleton({
  sideCount = 2,
  metrics,
  layout = "default",
  className,
}: {
  sideCount?: number;
  metrics?: readonly SummaryHeaderSkeletonMetric[];
  /** Match the rendered header's layout frame. */
  layout?: "default" | "ledger";
  className?: string;
}) {
  const items: readonly SummaryHeaderSkeletonMetric[] =
    metrics ??
    (layout === "ledger"
      ? LEDGER_DEFAULT_METRICS
      : Array.from({ length: sideCount }, (_, index) => ({
          pill: true,
          sub: index === sideCount - 1,
        })));
  const slots = items.map((item, index) => ({
    item,
    slot: SIDE_SKELETON_SLOTS[index] ?? "side-overflow",
  }));

  if (layout === "ledger") {
    return (
      <div className={cn(LEDGER_SECTION_CLASS, className)} aria-busy="true">
        <div className={LEDGER_GRID_CLASS}>
          <div className="col-span-full min-w-0 @min-[54rem]:col-span-1">
            <p className="text-[12.5px] leading-none text-zinc-500">
              <InlineSkeleton className="h-[0.75em] w-10 bg-white/5" />
            </p>
            <div className="mt-2.5 flex items-center gap-2.5">
              <p className="text-[42px] font-semibold leading-none tracking-[-0.035em] text-white tabular-nums">
                <InlineSkeleton className="h-[0.8em] w-44 bg-white/10" />
              </p>
              <Skeleton className="h-[16px] w-14 shrink-0 rounded-md bg-white/5" />
              <Skeleton className="h-[28px] w-[28px] shrink-0 rounded-full bg-white/5" />
            </div>
            <p className="mt-[11px] text-[12px]">
              <InlineSkeleton className="h-[0.75em] w-28 bg-white/5" />
            </p>
          </div>
          {slots.map(({ item, slot }) => (
            <dl key={slot} className="min-w-0">
              <dt className="text-[12.5px] leading-none text-zinc-500">
                <InlineSkeleton className="h-[0.75em] w-14 bg-white/5" />
              </dt>
              <dd className="mt-2.5 flex items-center gap-2">
                <span className="text-[21px] font-medium leading-none tracking-[-0.02em] text-white tabular-nums">
                  <InlineSkeleton className="h-[1em] w-16 bg-white/5" />
                </span>
                {item.pill === true && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-medium">
                    <InlineSkeleton className="h-[1.2em] w-8 bg-white/5" />
                  </span>
                )}
              </dd>
              {item.sub !== false && (
                <dd className="mt-[9px] text-[11.5px] text-zinc-500">
                  <InlineSkeleton className="h-[0.75em] w-20 bg-white/5" />
                </dd>
              )}
            </dl>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn(SUMMARY_ROW_CLASS, className)} aria-busy="true">
      <div className="min-w-0">
        <p className="text-[13px] text-zinc-500">
          <InlineSkeleton className="h-[0.75em] w-20 bg-white/5" />
        </p>
        <p className="mt-1.5 text-[40px] font-semibold leading-none tracking-tight text-white tabular-nums">
          <InlineSkeleton className="h-[0.8em] w-44 bg-white/10" />
        </p>
        <p className="mt-2.5 text-[13px] text-zinc-500">
          <InlineSkeleton className="h-[0.75em] w-56 bg-white/5" />
        </p>
        <div
          className="mt-3.5 flex h-1 w-full max-w-[300px] overflow-hidden rounded-full bg-white/[0.07]"
          aria-hidden="true"
        >
          <Skeleton className="h-full w-2/3 bg-white/5" />
        </div>
      </div>
      {items.length > 0 && (
        <dl className={SUMMARY_SIDE_CLASS}>
          {slots.map(({ item, slot }) => (
            <div key={slot} className="min-w-0">
              <dt className="text-[13px] text-zinc-500">
                <InlineSkeleton className="h-[0.75em] w-20 bg-white/5" />
              </dt>
              <dd className="mt-1.5 flex items-center gap-2">
                <span className="text-lg font-medium leading-none tracking-tight text-white tabular-nums">
                  <InlineSkeleton className="h-[1em] w-16 bg-white/5" />
                </span>
                {item.pill !== false && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-medium">
                    <InlineSkeleton className="h-[1.2em] w-8 bg-white/5" />
                  </span>
                )}
              </dd>
              {item.sub === true && (
                <dd className="mt-1.5 text-[11px] text-zinc-500">
                  <InlineSkeleton className="h-[0.75em] w-24 bg-white/5" />
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
