"use client";

import { fmtGBP, fmtSignedGBP } from "@/lib/format";
import { clamp, cn } from "@/lib/utils";

/**
 * Holding hero diagram: a neutral weight ring answers "how much of the
 * portfolio is this?" and the cost-vs-value meter beside it answers "how much
 * of this is my money?" — so the bar no longer looks like the weight percent.
 */
type CostBasisDiagramProps = {
  /** Current GBP value of the holding. */
  value: number;
  /** GBP cost basis of the holding. */
  cost: number;
  /** Share of the portfolio in percent; omit when the holding has no weight. */
  weightPct?: number | null;
};

const TRACK = "bg-white/[0.07]";
const COST_FILL = "bg-zinc-500/80";
const GAIN_FILL = "bg-emerald-400/80";
const LOSS_FILL = "bg-red-400/80";

/** Cost-vs-value split on a 0–100 scale (cost is the base, gain/loss the delta). */
function costSplit(value: number, cost: number) {
  const scale = Math.max(value, cost, 0);
  const gain = value - cost;
  const valueShare = scale > 0 ? clamp((value / scale) * 100, 0, 100) : 0;
  const costShare = scale > 0 ? clamp((cost / scale) * 100, 0, 100) : 0;
  return {
    gain,
    baseShare: gain >= 0 ? costShare : valueShare,
    deltaShare: Math.abs(valueShare - costShare),
  };
}

function gainText(gain: number) {
  if (gain > 0) return `Gain ${fmtSignedGBP(gain)}`;
  if (gain < 0) return `Loss ${fmtSignedGBP(gain)}`;
  return "No change";
}

function WeightRing({ weightPct }: { weightPct: number }) {
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const arc = clamp(weightPct, 0, 100) * 0.01 * circumference;

  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <svg viewBox="0 0 36 36" className="h-9 w-9 shrink-0 -rotate-90" aria-hidden="true">
        <circle
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          strokeWidth="3"
          className="stroke-white/[0.08]"
        />
        {arc > 0 && (
          <circle
            cx="18"
            cy="18"
            r={radius}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${arc} ${circumference}`}
            className="stroke-zinc-200"
          />
        )}
      </svg>
      <div className="min-w-0">
        <div className="text-[15px] font-medium leading-none tracking-tight text-white tabular-nums">
          {weightPct.toFixed(1)}%
        </div>
        <div className="mt-1 text-[11px] leading-none text-zinc-500">of portfolio</div>
      </div>
    </div>
  );
}

export function CostBasisDiagram({ value, cost, weightPct }: CostBasisDiagramProps) {
  const { gain, baseShare, deltaShare } = costSplit(value, cost);

  const meter = (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
        <span className="text-zinc-500">
          Cost basis <span className="text-zinc-300 tabular-nums">{fmtGBP(cost)}</span>
        </span>
        <span
          className={cn(
            "text-[11px] tabular-nums",
            gain > 0 && "text-emerald-300",
            gain < 0 && "text-red-300",
            gain === 0 && "text-zinc-500",
          )}
        >
          {gainText(gain)}
        </span>
      </div>
      <div
        className={cn("mt-2 flex h-1.5 w-full overflow-hidden rounded-full", TRACK)}
        aria-hidden="true"
      >
        <div className={cn("h-full", COST_FILL)} style={{ width: `${baseShare}%` }} />
        <div
          className={cn("h-full", gain >= 0 ? GAIN_FILL : LOSS_FILL)}
          style={{ width: `${deltaShare}%` }}
        />
      </div>
    </div>
  );

  if (weightPct == null || !Number.isFinite(weightPct)) {
    return <div className="flex w-full max-w-[280px] items-center">{meter}</div>;
  }

  return (
    <div className="flex w-full max-w-[340px] items-center gap-3.5">
      <WeightRing weightPct={weightPct} />
      <div className="h-9 w-px shrink-0 bg-white/[0.06]" aria-hidden="true" />
      {meter}
    </div>
  );
}
