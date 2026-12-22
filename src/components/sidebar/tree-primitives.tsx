"use client";

import { ChevronDown } from "lucide-react";

// The provider named under a portfolio is the only route to an aggregate
// view, so its label is a pill whose fill/ring shows only when that provider
// page itself is showing. A specific portfolio or holding inside the provider
// being open does not earn the pill — that row already carries the selection.
export function providerLabelClass(state: "selected" | undefined, compact = false) {
  const base = `-ml-1.5 flex ${compact ? "min-h-0" : "min-h-6"} w-fit max-w-full items-center gap-1 truncate rounded-full px-1.5 py-0.5 text-left text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30`;
  if (state === "selected")
    return `${base} bg-white/[0.12] font-medium text-white ring-1 ring-inset ring-white/20`;
  return `${base} text-zinc-400 hover:text-zinc-200`;
}

export function RowAccent({ color, state }: { color: string; state?: "selected" | "ancestor" }) {
  if (!state) return null;
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full ${state === "ancestor" ? "opacity-35" : ""}`}
      style={{ background: color }}
    />
  );
}

// Tree rows use a bare chevron instead of a boxed icon button so the hierarchy
// reads as one calm list rather than a stack of nested controls.
export function TreeToggle({
  open,
  onToggle,
  label,
  className = "",
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={label}
      className={`grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-500 transition-colors hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${className}`}
    >
      <ChevronDown
        className={`h-3 w-3 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        strokeWidth={2.25}
      />
    </button>
  );
}
