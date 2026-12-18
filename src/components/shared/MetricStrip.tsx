import type { ComponentProps, ReactNode } from "react";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Shared type rhythm for the label above a metric value. Sentence case at
 * 11px keeps the band reading as prose, not as a row of shouted tags. */
export const METRIC_LABEL = "text-[11px] font-normal text-zinc-500";
/** Shared type rhythm for the supporting line under a metric label. */
export const METRIC_SUB = "mt-1 text-[11px] leading-snug text-zinc-500";

export type MetricStripVariant =
  "performance" | "watchlist" | "settings" | "goals" | "goals-empty" | "retirement";

const STRIP_BASE =
  "grid grid-cols-2 gap-x-6 gap-y-5 border-y border-white/[0.06] py-4 sm:gap-x-10 lg:gap-0";

const STRIP_VARIANTS: Record<MetricStripVariant, string> = {
  performance: "sm:grid-cols-3 lg:grid-cols-[1.35fr_1fr_1fr_1fr]",
  watchlist: "lg:grid-cols-[1.6fr_1fr_1fr]",
  settings: "gap-y-4 sm:grid-cols-4 sm:gap-x-0",
  goals: "sm:grid-cols-3 lg:grid-cols-[1.3fr_1fr_1fr_1fr]",
  "goals-empty": "sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr]",
  retirement: "sm:grid-cols-3 lg:grid-cols-[1.3fr_1fr_1fr_1fr]",
};

export type MetricPosition =
  "none" | "first" | "middle" | "last" | "tight-first" | "tight-middle" | "tight-last";

/** The divider treatment that turns sibling metrics into one band. */
const POSITION_CLASSES: Record<MetricPosition, string> = {
  none: "",
  first: "lg:pr-8",
  middle: "lg:border-l lg:border-white/[0.06] lg:px-8",
  last: "lg:border-l lg:border-white/[0.06] lg:pl-8",
  "tight-first": "lg:pr-6",
  "tight-middle": "lg:border-l lg:border-white/[0.06] lg:px-6",
  "tight-last": "lg:border-l lg:border-white/[0.06] lg:pl-6",
};

/** The three value sizes used across dashboards. Medium weight matches the
 * SummaryHeader side metrics so the two bands read as one system. */
const VALUE_CLASSES = {
  hero: "mt-auto pt-2.5 text-[28px] font-medium leading-none tracking-tight tabular-nums sm:text-[32px]",
  default: "mt-auto pt-2.5 text-lg font-medium leading-none tracking-tight tabular-nums sm:text-xl",
  compact: "mt-auto pt-2.5 text-xl font-medium leading-none tracking-tight tabular-nums",
} as const;

type MetricStripProps = ComponentProps<"div"> & { variant?: MetricStripVariant };

/**
 * The hairline metric band for the performance, watchlist, goals and settings
 * top sections. Children should be `Metric` (or `MetricSkeleton` while
 * loading) so the label/caption/value rhythm and the vertical dividers stay
 * identical across pages. Portfolio/account/provider/holding pages use
 * `SummaryHeader` instead.
 */
export function MetricStrip({
  variant = "performance",
  className,
  children,
  ...props
}: MetricStripProps) {
  return (
    <div className={cn(STRIP_BASE, STRIP_VARIANTS[variant], className)} {...props}>
      {children}
    </div>
  );
}

type MetricProps = {
  label: ReactNode;
  /** Supporting line, rendered under the label and above the primary value. */
  sub?: ReactNode;
  value: ReactNode;
  /** Text colour for the value, usually `signedTone(...)`. */
  tone?: string;
  size?: keyof typeof VALUE_CLASSES;
  position?: MetricPosition;
  /** Hero metrics span both mobile columns. */
  wide?: boolean;
  className?: string;
  labelClassName?: string;
  valueClassName?: string;
  subClassName?: string;
  title?: string;
};

/**
 * One number in the band. The label and its supporting line form a caption block
 * at the top; the primary value sits on a shared baseline at the bottom so every
 * column lines up whatever the caption length.
 */
export function Metric({
  label,
  sub,
  value,
  tone = "text-white",
  size = "default",
  position = "none",
  wide = false,
  className,
  labelClassName,
  valueClassName,
  subClassName,
  title,
}: MetricProps) {
  return (
    <div
      className={cn(
        "min-w-0",
        wide && "col-span-2 lg:col-span-1",
        POSITION_CLASSES[position],
        className,
      )}
    >
      <div className="flex h-full min-w-0 flex-col">
        <div
          className={cn(METRIC_LABEL, labelClassName)}
          title={typeof label === "string" ? title : undefined}
        >
          {label}
        </div>
        {sub != null && (
          <div
            className={cn(METRIC_SUB, subClassName)}
            title={typeof sub === "string" ? sub : undefined}
          >
            {sub}
          </div>
        )}
        <div className={cn(VALUE_CLASSES[size], tone, valueClassName)}>{value}</div>
      </div>
    </div>
  );
}

export function MetricSkeleton({
  emphasis = false,
  size,
  position = "none",
  wide = false,
  sub = true,
  progress = false,
  className,
}: {
  emphasis?: boolean;
  /** Explicit value size; defaults to the hero/default pair selected by `emphasis`. */
  size?: keyof typeof VALUE_CLASSES;
  position?: MetricPosition;
  wide?: boolean;
  /** Reserve the supporting line under the label. */
  sub?: boolean;
  /** Reserve a progress track inside the value block (the Goals hero). */
  progress?: boolean;
  className?: string;
}) {
  const valueSize = size ?? (emphasis ? "hero" : "default");
  return (
    <div
      className={cn(
        "min-w-0",
        wide && "col-span-2 lg:col-span-1",
        POSITION_CLASSES[position],
        className,
      )}
    >
      <div className="flex h-full min-w-0 flex-col">
        <div className={METRIC_LABEL}>
          <InlineSkeleton className="h-[0.75em] w-20 bg-white/[0.05]" />
        </div>
        {sub && (
          <div className={METRIC_SUB}>
            <InlineSkeleton className="h-[0.75em] w-16 bg-white/[0.04]" />
          </div>
        )}
        <div className={VALUE_CLASSES[valueSize]}>
          <InlineSkeleton
            className={cn(
              "h-[1em]",
              valueSize === "hero" && "w-24 bg-white/[0.09] sm:w-28",
              valueSize === "default" && "w-20 bg-white/[0.05]",
              valueSize === "compact" && "w-16 bg-white/[0.07]",
            )}
          />
          {progress && (
            <div className="mt-3 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-white/[0.07]">
              <Skeleton className="h-full w-2/3 bg-white/[0.05]" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const SKELETON_CELLS = ["cell-1", "cell-2", "cell-3", "cell-4", "cell-5"] as const;

/** Placeholder that keeps a metric band's exact frame while its chunk loads. */
export function MetricStripSkeleton({
  variant = "performance",
  cells,
  className,
  hideLastOnMobile = false,
}: {
  variant?: MetricStripVariant;
  /** Non-hero cells to draw; defaults match each variant's real metric count. */
  cells?: number;
  className?: string;
  /** @deprecated The real bands show every cell on mobile; kept for callers. */
  hideLastOnMobile?: boolean;
}) {
  if (variant === "settings") {
    const count = cells ?? 4;
    return (
      <MetricStrip variant="settings" className={className} aria-busy="true">
        {SKELETON_CELLS.slice(0, count).map((slot, index) => (
          <MetricSkeleton
            key={slot}
            size="compact"
            sub={false}
            className={index === 0 ? "sm:pr-8" : "sm:border-l sm:border-white/[0.06] sm:pl-8"}
          />
        ))}
      </MetricStrip>
    );
  }

  const sideCells = cells ?? 3;
  const isPerformance = variant === "performance";
  return (
    <MetricStrip variant={variant} className={className} aria-busy="true">
      <MetricSkeleton
        emphasis
        wide
        position="first"
        className={isPerformance ? "sm:col-span-3" : undefined}
      />
      {SKELETON_CELLS.slice(0, sideCells).map((slot, index) => {
        const isLast = index === sideCells - 1;
        return (
          <MetricSkeleton
            key={slot}
            position={isLast ? "last" : "middle"}
            className={cn(
              isPerformance && isLast && "col-span-2 sm:col-span-1",
              hideLastOnMobile && isLast && "hidden lg:block",
            )}
          />
        );
      })}
    </MetricStrip>
  );
}
