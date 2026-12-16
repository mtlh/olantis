import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Clamp a number into the inclusive [min, max] range. */
export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

/** Comparator for user-ordered rows: sortOrder ascending, missing last. */
export function bySortOrder(
  a: { sortOrder?: number | null },
  b: { sortOrder?: number | null },
) {
  return (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999)
}

/** Copy of the list ordered by `bySortOrder` (input is not mutated). */
export function sortedByOrder<T extends { sortOrder?: number | null }>(items: readonly T[]): T[] {
  return [...items].sort(bySortOrder)
}
