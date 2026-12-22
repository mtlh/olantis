"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";
import { RailTip } from "@/components/sidebar/Rail";
import { cn } from "@/lib/utils";

/**
 * Shared building blocks for the contextual sidebar panels. The visual
 * grammar mirrors the portfolio tree (uppercase 10px section labels, compact
 * rows, one selected fill, hairline accents) so swapping tabs changes the
 * nouns, not the language.
 */
export const PANEL_SELECTED_ROW_CLASS = "bg-white/[0.09] ring-1 ring-inset ring-white/[0.10]";
export const PANEL_ROW_HOVER_CLASS = "hover:bg-white/[0.04]";

export function PanelTop({
  title,
  meta,
  actions,
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-7 items-center gap-2 px-1">
      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-300">
        {title}
      </span>
      {meta != null ? (
        <span className="min-w-0 flex-1 truncate text-[10px] tabular-nums text-zinc-500">
          {meta}
        </span>
      ) : (
        <span className="flex-1" />
      )}
      {actions != null && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
    </div>
  );
}

export function PanelSection({
  label,
  meta,
  first = false,
  groupRole,
  groupLabel,
  children,
}: {
  label: string;
  meta?: ReactNode;
  first?: boolean;
  groupRole?: "group" | "radiogroup";
  groupLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn(!first && "mt-5")}>
      <div className="mb-1.5 flex items-center gap-2 px-1">
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
          {label}
        </span>
        {meta != null && (
          <span className="min-w-0 flex-1 truncate text-right text-[10px] tabular-nums text-zinc-500">
            {meta}
          </span>
        )}
      </div>
      <div className="space-y-0.5" role={groupRole} aria-label={groupLabel}>
        {children}
      </div>
    </section>
  );
}

export function PanelRowButton({
  selected = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(
        "relative flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
        selected ? PANEL_SELECTED_ROW_CLASS : PANEL_ROW_HOVER_CLASS,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function PanelRailButton({
  title,
  subtitle,
  active = false,
  accentColor,
  onClick,
  children,
}: {
  /** Name shown in the hover card and used as the accessible label. */
  title: string;
  subtitle?: string;
  active?: boolean;
  /** Tints the tile border so collapsed icons stay distinguishable at a glance. */
  accentColor?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const tinted = accentColor != null;
  return (
    <RailTip title={title} subtitle={subtitle} anchorClassName="mx-auto block w-fit">
      <button
        type="button"
        onClick={onClick}
        aria-label={title}
        aria-pressed={active}
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-lg border transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
          tinted
            ? active
              ? "bg-white/[0.08] text-white"
              : "border-dashed opacity-45 hover:opacity-100"
            : active
              ? "border-white/10 bg-white/[0.09] text-white ring-1 ring-inset ring-white/10"
              : "border-transparent text-zinc-400",
        )}
        style={tinted ? { borderColor: accentColor } : undefined}
      >
        {children}
      </button>
    </RailTip>
  );
}

export function PanelSwitch({ on, color }: { on: boolean; color?: string }) {
  const tinted = on && color != null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative ml-auto h-5 w-9 shrink-0 rounded-full border transition-colors",
        on ? "border-white/[0.14] bg-white/[0.12]" : "border-white/10 bg-white/[0.04]",
      )}
      style={tinted ? { backgroundColor: color, borderColor: color } : undefined}
    >
      <span
        className={cn(
          "absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full shadow-sm transition-all",
          on ? "left-[18px] bg-zinc-100" : "left-[3px] bg-zinc-500",
        )}
      />
    </span>
  );
}

export function PanelShowAllButton({
  onReset,
  label = "Show all",
}: {
  onReset: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onReset}
      aria-label={label}
      title={label}
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[10px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
    >
      Show all
    </button>
  );
}

export function PanelRadio({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border transition-colors",
        selected ? "border-zinc-200" : "border-zinc-600",
      )}
    >
      {selected && <span className="h-1.5 w-1.5 rounded-full bg-zinc-100" />}
    </span>
  );
}

export function PanelEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-5 text-center">
      <p className="text-xs text-zinc-300">{title}</p>
      {description && (
        <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">{description}</p>
      )}
      {action != null && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

const SKELETON_SLOTS = ["one", "two", "three", "four", "five"] as const;

/**
 * Loading rows for the contextual sidebar panels. Matches the real
 * PanelSection row rhythm (`space-y-0.5`, `py-1.5` watches / `py-2` goals)
 * so swapping in real rows does not move the panel below them.
 */
export function PanelSkeleton({
  rows = 3,
  variant = "row",
}: {
  rows?: number;
  variant?: "row" | "goal";
}) {
  return (
    <div className="space-y-0.5" aria-busy="true">
      {SKELETON_SLOTS.slice(0, rows).map((slot) => (
        <div
          key={slot}
          className={cn(
            "flex w-full min-w-0 items-center rounded-lg px-2",
            variant === "goal" ? "gap-2 py-2" : "gap-2 py-1.5",
          )}
        >
          {variant === "goal" ? (
            <Skeleton className="h-6 w-6 shrink-0 rounded-full bg-white/[0.04]" />
          ) : (
            <Skeleton className="h-[22px] w-[22px] shrink-0 rounded-md bg-white/[0.04]" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-zinc-200">
              <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.04]" />
            </div>
            <div className="mt-0.5 text-[10px] text-zinc-500">
              <InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.04]" />
            </div>
          </div>
          <div className="shrink-0 text-right text-[10px] text-zinc-500">
            <InlineSkeleton className="h-[0.8em] w-12 bg-white/[0.04]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PanelNote({ children }: { children: ReactNode }) {
  return <p className="mt-4 px-1 text-[10px] leading-relaxed text-zinc-500">{children}</p>;
}
