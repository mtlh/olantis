import { cn } from "@/lib/utils";

/** Small "Live"/"Manual" pill for a holding's own page: whether its price refreshes automatically or is entered manually. Lists omit it. */
export function HoldingKindBadge({
  manual = false,
  className,
}: {
  manual?: boolean;
  className?: string;
}) {
  return (
    <span
      title={manual ? "Price entered manually" : "Price updates automatically"}
      className={cn(
        "shrink-0 rounded-full border border-white/[0.06] bg-white/[0.02] px-1.5 py-px text-[11px] text-zinc-400",
        className,
      )}
    >
      {manual ? "Manual" : "Live"}
    </span>
  );
}
