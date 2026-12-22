"use client";

import dynamic from "next/dynamic";

// Dialog/Select/Dropdown (+ Base UI) and the portfolio move dialog stay out
// of the critical bundle. The account tree renders synchronously; these
// chunks load on the client and render null until opened, so first paint
// never waits for them.
export const Dialog = dynamic(
  () => import("@/components/ui/dialog").then((module) => ({ default: module.Dialog })),
  { ssr: false },
);
export const DialogContent = dynamic(
  () => import("@/components/ui/dialog").then((module) => ({ default: module.DialogContent })),
  { ssr: false },
);
export const DialogHeader = dynamic(
  () => import("@/components/ui/dialog").then((module) => ({ default: module.DialogHeader })),
  { ssr: false },
);
export const DialogTitle = dynamic(
  () => import("@/components/ui/dialog").then((module) => ({ default: module.DialogTitle })),
  { ssr: false },
);
export const Select = dynamic(
  () => import("@/components/ui/select").then((module) => ({ default: module.Select })),
  { ssr: false },
);
export const SelectContent = dynamic(
  () => import("@/components/ui/select").then((module) => ({ default: module.SelectContent })),
  { ssr: false },
);
export const SelectItem = dynamic(
  () => import("@/components/ui/select").then((module) => ({ default: module.SelectItem })),
  { ssr: false },
);
export const SelectTrigger = dynamic(
  () => import("@/components/ui/select").then((module) => ({ default: module.SelectTrigger })),
  { ssr: false },
);
export const DropdownMenu = dynamic(
  () =>
    import("@/components/ui/dropdown-menu").then((module) => ({ default: module.DropdownMenu })),
  { ssr: false },
);
export const DropdownMenuTrigger = dynamic(
  () =>
    import("@/components/ui/dropdown-menu").then((module) => ({
      default: module.DropdownMenuTrigger,
    })),
  { ssr: false },
);
export const DropdownMenuContent = dynamic(
  () =>
    import("@/components/ui/dropdown-menu").then((module) => ({
      default: module.DropdownMenuContent,
    })),
  { ssr: false },
);
export const DropdownMenuItem = dynamic(
  () =>
    import("@/components/ui/dropdown-menu").then((module) => ({
      default: module.DropdownMenuItem,
    })),
  { ssr: false },
);
export const DropdownMenuSeparator = dynamic(
  () =>
    import("@/components/ui/dropdown-menu").then((module) => ({
      default: module.DropdownMenuSeparator,
    })),
  { ssr: false },
);
// The recent-changes popover is only reachable by opening the control, so its
// Base UI chunk loads on demand like the menus above.
export const Popover = dynamic(
  () => import("@/components/ui/popover").then((module) => ({ default: module.Popover })),
  { ssr: false },
);
export const PopoverTrigger = dynamic(
  () => import("@/components/ui/popover").then((module) => ({ default: module.PopoverTrigger })),
  { ssr: false },
);
export const PopoverContent = dynamic(
  () => import("@/components/ui/popover").then((module) => ({ default: module.PopoverContent })),
  { ssr: false },
);
export const EditPortfolioDialog = dynamic(
  () =>
    import("@/components/dashboard/EditPortfolioDialog").then((module) => ({
      default: module.EditPortfolioDialog,
    })),
  { ssr: false },
);
