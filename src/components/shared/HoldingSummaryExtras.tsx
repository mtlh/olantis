"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fmtGBP, fmtPct, fmtSignedGBP, pctChange } from "@/lib/format";
import { clamp, cn } from "@/lib/utils";

const PIE_CENTER = 16;
const PIE_RADIUS = 15;

/** A wedge from 12 o'clock clockwise between two fractions of the circle. */
function wedgePath(startFraction: number, endFraction: number) {
  const startAngle = startFraction * 2 * Math.PI;
  const endAngle = endFraction * 2 * Math.PI;
  const startX = PIE_CENTER + PIE_RADIUS * Math.sin(startAngle);
  const startY = PIE_CENTER - PIE_RADIUS * Math.cos(startAngle);
  const endX = PIE_CENTER + PIE_RADIUS * Math.sin(endAngle);
  const endY = PIE_CENTER - PIE_RADIUS * Math.cos(endAngle);
  const largeArc = endFraction - startFraction > 0.5 ? 1 : 0;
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
 * Cost-basis-vs-gain pie inside the whole portfolio: the muted circle is the
 * total portfolio, the holding's weight is a single wedge from 12 o'clock,
 * and that wedge splits into cost basis (white fill) and unrealized gain
 * (green fill) or loss (red fill). Hovering or focusing highlights the
 * holding's wedge and shows the value, cost basis, gain and portfolio weight.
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
  const weightShare =
    weightPct != null && Number.isFinite(weightPct) ? clamp(weightPct / 100, 0, 1) : 0;
  const gain = value - cost;
  const gainPct = pctChange(gain, cost);
  const positive = gain > 0;
  const negative = gain < 0;
  const costShare =
    positive && value > 0 ? weightShare * clamp(cost / value, 0, 1) : negative ? 0 : weightShare;
  const gainShare = weightShare - costShare;
  const sliceHover =
    "origin-center transition-[transform,filter] duration-150 ease-out group-hover:scale-[1.06] group-hover:brightness-110 group-focus-visible:scale-[1.06] group-focus-visible:brightness-110 group-data-[popup-open]:scale-[1.06] group-data-[popup-open]:brightness-110";

  const pie = (
    <svg viewBox="0 0 32 32" className="h-[28px] w-[28px]" aria-hidden="true">
      <circle
        cx={PIE_CENTER}
        cy={PIE_CENTER}
        r={PIE_RADIUS}
        className="fill-white/[0.08] transition-colors duration-150 group-hover:fill-white/[0.045] group-focus-visible:fill-white/[0.045] group-data-[popup-open]:fill-white/[0.045]"
      />
      {weightShare > 0.0005 && (
        <g
          className={sliceHover}
          style={{ transformBox: "view-box", transformOrigin: "16px 16px" }}
        >
          {costShare >= 0.999 ? (
            <circle cx={PIE_CENTER} cy={PIE_CENTER} r={PIE_RADIUS} className="fill-white" />
          ) : (
            costShare > 0.0005 && <path d={wedgePath(0, costShare)} className="fill-white" />
          )}
          {gainShare > 0.0005 &&
            (gainShare >= 0.999 ? (
              <circle
                cx={PIE_CENTER}
                cy={PIE_CENTER}
                r={PIE_RADIUS}
                className={positive ? "fill-emerald-400" : "fill-red-400"}
              />
            ) : (
              <path
                d={wedgePath(costShare, weightShare)}
                className={positive ? "fill-emerald-400" : "fill-red-400"}
              />
            ))}
        </g>
      )}
    </svg>
  );

  if (weightPct == null || !Number.isFinite(weightPct)) {
    return <span className="inline-flex shrink-0 items-center justify-center">{pie}</span>;
  }

  const gainTone = cn(
    "tabular-nums",
    positive && "text-emerald-300",
    negative && "text-red-300",
    !positive && !negative && "text-zinc-300",
  );

  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={`Portfolio weight: ${weightPct.toFixed(1)}%. Cost basis ${fmtGBP(cost)}, unrealized ${negative ? "loss" : "gain"} ${fmtSignedGBP(gain)} (${fmtPct(gainPct)})`}
        className="group -m-[3px] inline-flex shrink-0 cursor-help items-center justify-center rounded-full p-[3px] transition-colors hover:bg-white/[0.055] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 data-popup-open:bg-white/[0.055]"
      >
        {pie}
      </TooltipTrigger>
      <TooltipContent className="w-[244px]">
        <span className="block text-[11px] leading-none text-zinc-400">Portfolio weight</span>
        <span className="mt-1.5 block text-[19px] font-semibold leading-none tracking-[-0.025em] text-white tabular-nums">
          {weightPct.toFixed(1)}%
        </span>
        <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2.5 text-[11.5px] leading-none">
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-500">Value</span>
            <span className="text-zinc-200 tabular-nums">{fmtGBP(value)}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-500">Cost basis</span>
            <span className="text-zinc-200 tabular-nums">{fmtGBP(cost)}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-500">
              {negative ? "Unrealized loss" : "Unrealized gain"}
            </span>
            <span className={gainTone}>
              {fmtSignedGBP(gain)} ({fmtPct(gainPct)})
            </span>
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
