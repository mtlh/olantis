"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SegmentedOption<T extends string | number> = {
  value: T;
  label: string;
  icon?: ReactNode;
};

type SegmentedControlProps<T extends string | number> = {
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  /** Accessible name for the group. */
  ariaLabel?: string;
  size?: "sm" | "md";
  className?: string;
  buttonClassName?: string;
};

/**
 * The pill switch used for chart ranges, allocation modes, settings toggles and
 * other small mutually-exclusive choices. One implementation keeps padding,
 * selected state and `aria-pressed` consistent everywhere.
 */
export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  size = "sm",
  className,
  buttonClassName,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "flex w-fit items-center gap-0.5 rounded-full border border-white/[0.05] bg-white/[0.02] p-0.5",
        className,
      )}
    >
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors",
            // 32/36px minimums keep every option a comfortable pointer and
            // touch target; the previous py-only sizing measured 21-25px tall.
            size === "sm" ? "min-h-8 px-2.5 py-1 text-[11px]" : "min-h-9 px-3 py-1.5 text-xs",
            value === option.value
              ? "bg-white/[0.08] text-white"
              : "text-zinc-400 hover:text-zinc-300",
            buttonClassName,
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}
