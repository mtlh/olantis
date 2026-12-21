"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fmtPct } from "@/lib/format";
import { clamp, cn } from "@/lib/utils";

const PIE_CENTER = 16;
const PIE_RADIUS = 15;

/** A wedge from 12 o'clock clockwise, as a fraction of the full circle. */
function wedgePath(fraction: number) {
  const angle = fraction * 2 * Math.PI;
  const startX = PIE_CENTER;
  const startY = PIE_CENTER - PIE_RADIUS;
  const endX = PIE_CENTER + PIE_RADIUS * Math.sin(angle);
  const endY = PIE_CENTER - PIE_RADIUS * Math.cos(angle);
  const largeArc = fraction > 0.5 ? 1 : 0;
  return `M ${PIE_CENTER} ${PIE_CENTER} L ${startX} ${startY} A ${PIE_RADIUS} ${PIE_RADIUS} 0 ${largeArc} 1 ${endX} ${endY} Z`;
}

/**
 * The plain signed unrealized return beside the hero value; colour carries the
 * direction, and the pie next to it shows how much of the value is cost basis
 * versus gain/loss.
 */
export function GainPercent({ gain, pct }: { gain: number; pct: number }) {
  const positive = gain > 0;
  const negative = gain < 0;
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-[14px] font-medium leading-none tabular-nums",
        positive && "text-emerald-300",
        negative && "text-red-300",
        !positive && !negative && "text-zinc-300",
      )}
      aria-label={`${negative ? "Unrealized loss" : "Unrealized gain"}: ${fmtPct(pct)}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {fmtPct(pct)}
    </span>
  );
}

/**
 * Cost-basis-vs-gain pie: white is the invested base, the coloured slice is
 * the unrealized gain (green) or loss (red). Portfolio weight stays available
 * from the hover/focus tooltip.
 */
export function CostBasisPie({
  value,
  cost,
  weightPct,
}: {
  value: number;
  cost: number;
  weightPct?: number | null;
}) {
  const total = Math.max(value, cost, 0);
  const gain = value - cost;
  const sliceShare = total > 0 ? clamp(Math.abs(gain) / total, 0, 1) : 0;
  const hasSlice = sliceShare > 0.0005;
  const isFull = sliceShare >= 0.999;
  const sliceTone = gain >= 0 ? "fill-emerald-400" : "fill-red-400";

  const pie = (
    <svg viewBox="0 0 32 32" className="h-[28px] w-[28px]" aria-hidden="true">
      <circle
        cx={PIE_CENTER}
        cy={PIE_CENTER}
        r={PIE_RADIUS}
        className={total > 0 ? "fill-white" : "fill-white/[0.08]"}
      />
      {total > 0 && hasSlice && isFull && (
        <circle cx={PIE_CENTER} cy={PIE_CENTER} r={PIE_RADIUS} className={sliceTone} />
      )}
      {total > 0 && hasSlice && !isFull && <path d={wedgePath(sliceShare)} className={sliceTone} />}
    </svg>
  );

  if (weightPct == null || !Number.isFinite(weightPct)) {
    return <span className="inline-flex shrink-0 items-center justify-center">{pie}</span>;
  }

  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={`Gain versus cost basis. Portfolio weight: ${weightPct.toFixed(1)}% of portfolio`}
        className="-m-[3px] inline-flex shrink-0 cursor-help items-center justify-center rounded-full p-[3px] transition-colors hover:bg-white/[0.055] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 data-popup-open:bg-white/[0.055]"
      >
        {pie}
      </TooltipTrigger>
      <TooltipContent className="w-[150px]">
        <span className="block text-[11px] leading-none text-zinc-400">Portfolio weight</span>
        <span className="mt-1.5 block text-[19px] font-semibold leading-none tracking-[-0.025em] text-white tabular-nums">
          {weightPct.toFixed(1)}%
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
