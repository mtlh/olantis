"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fmtGBP, fmtPct, fmtSignedGBP } from "@/lib/format";
import { clamp, cn } from "@/lib/utils";

const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Portfolio weight is drawn as a ring with no resting percentage label; the
 * share and value split appear on hover/focus.
 */
export function PortfolioWeightRing({
  value,
  portfolioValue,
  weightPct,
}: {
  value: number;
  portfolioValue: number;
  weightPct: number;
}) {
  const arc = clamp(weightPct, 0, 100) * 0.01 * RING_CIRCUMFERENCE;

  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={`Portfolio weight: ${weightPct.toFixed(1)}% of portfolio`}
        className="-m-[3px] inline-flex shrink-0 cursor-help items-center justify-center rounded-full p-[3px] text-zinc-300 transition-colors hover:bg-white/[0.055] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 data-popup-open:bg-white/[0.055] data-popup-open:text-white"
      >
        <svg viewBox="0 0 36 36" className="h-[30px] w-[30px] -rotate-90" aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="3.2"
            className="stroke-white/[0.09]"
          />
          {arc > 0 && (
            <circle
              cx="18"
              cy="18"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={`${arc} ${RING_CIRCUMFERENCE}`}
              className="stroke-current transition-colors"
            />
          )}
        </svg>
      </TooltipTrigger>
      <TooltipContent className="w-[186px]">
        <span className="block text-[11px] leading-none text-zinc-400">Portfolio weight</span>
        <span className="mt-1.5 block text-[19px] font-semibold leading-none tracking-[-0.025em] text-white tabular-nums">
          {weightPct.toFixed(1)}%
        </span>
        <span className="mt-1.5 block text-[11px] leading-tight text-zinc-500 tabular-nums">
          {fmtGBP(value)} of {fmtGBP(portfolioValue)}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The holding's unrealized gain sits as a quiet pill beside the hero value; the
 * £ amount, % and cost-basis comparison appear on hover/focus.
 */
export function GainChip({
  value,
  cost,
  gain,
  pct,
}: {
  value: number;
  cost: number;
  gain: number;
  pct: number;
}) {
  const positive = gain > 0;
  const negative = gain < 0;
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;
  const label = positive ? "Gain" : negative ? "Loss" : "Flat";
  const title = negative ? "Unrealized loss" : "Unrealized gain";
  const chipTone = positive
    ? "bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/[0.17] data-popup-open:bg-emerald-400/[0.17]"
    : negative
      ? "bg-red-400/10 text-red-300 hover:bg-red-400/[0.17] data-popup-open:bg-red-400/[0.17]"
      : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1] data-popup-open:bg-white/[0.1]";
  const pillTone = positive
    ? "bg-emerald-400/10 text-emerald-300"
    : negative
      ? "bg-red-400/10 text-red-300"
      : "bg-white/[0.06] text-zinc-300";

  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={`${title}: ${fmtSignedGBP(gain)}, ${fmtPct(pct)}`}
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium leading-none tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
          chipTone,
        )}
      >
        <Icon className="h-3 w-3" aria-hidden="true" />
        <span>{label}</span>
      </TooltipTrigger>
      <TooltipContent className="w-[236px]">
        <span className="block text-[11px] leading-none text-zinc-400">{title}</span>
        <span className="mt-1.5 flex items-center gap-2">
          <span className="text-[19px] font-semibold leading-none tracking-[-0.025em] text-white tabular-nums">
            {fmtSignedGBP(gain)}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-1 text-[10.5px] font-medium leading-none tabular-nums",
              pillTone,
            )}
          >
            <Icon className="h-3 w-3" aria-hidden="true" />
            {fmtPct(pct)}
          </span>
        </span>
        <span className="mt-1.5 block text-[11px] leading-tight text-zinc-500 tabular-nums">
          Value {fmtGBP(value)} − cost basis {fmtGBP(cost)}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
