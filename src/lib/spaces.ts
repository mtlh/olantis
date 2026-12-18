import {
  Eye,
  LayoutDashboard,
  PiggyBank,
  Settings,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

/**
 * The top-level tabs ("spaces") of the workspace. The dock is rendered from
 * this list and each space gets its own contextual sidebar panel. Adding a
 * space starts here: route match, label, icon and copy live in one entry.
 */
export const SPACE_IDS = [
  "dashboard",
  "performance",
  "watchlist",
  "goals",
  "retirement",
  "settings",
] as const;
export type SpaceId = (typeof SPACE_IDS)[number];

export type SpaceDefinition = {
  id: SpaceId;
  href: string;
  label: string;
  /** Short tooltip line shown by the dock. */
  description: string;
  /** Accessible name for the contextual panel's <nav>. */
  navLabel: string;
  /** Scoped search placeholder shown in the fixed top search slot. */
  searchPlaceholder: string;
  /** Accessible name for the search input. */
  searchLabel: string;
  icon: LucideIcon;
  /** Path prefixes owned by this space. */
  match: (pathname: string) => boolean;
};

function ownsSegment(pathname: string, segment: string) {
  return pathname === segment || pathname.startsWith(`${segment}/`);
}

const DASHBOARD_SPACE: SpaceDefinition = {
  id: "dashboard",
  href: "/dashboard",
  label: "Dashboard",
  description: "Portfolio overview",
  navLabel: "Portfolios and holdings",
  searchPlaceholder: "Search portfolios & holdings…",
  searchLabel: "Search portfolios and holdings",
  icon: LayoutDashboard,
  // Custom dashboards are saved views of the portfolio workspace, so they
  // belong to the Dashboard tab rather than an unowned route.
  match: (pathname) => ownsSegment(pathname, "/dashboard") || ownsSegment(pathname, "/dashboards"),
};

export const SPACES: readonly SpaceDefinition[] = [
  DASHBOARD_SPACE,
  {
    id: "performance",
    href: "/performance",
    label: "Performance",
    description: "Growth over time",
    navLabel: "Performance scope",
    searchPlaceholder: "Search series & benchmarks…",
    searchLabel: "Search series and benchmarks",
    icon: TrendingUp,
    match: (pathname) => ownsSegment(pathname, "/performance"),
  },
  {
    id: "watchlist",
    href: "/watchlist",
    label: "Watchlist",
    description: "Markets you follow",
    navLabel: "Watchlist symbols",
    searchPlaceholder: "Filter symbols…",
    searchLabel: "Filter watchlist symbols",
    icon: Eye,
    match: (pathname) => ownsSegment(pathname, "/watchlist"),
  },
  {
    id: "goals",
    href: "/goals",
    label: "Goals",
    description: "Savings targets",
    navLabel: "Goals",
    searchPlaceholder: "Search goals…",
    searchLabel: "Search goals",
    icon: Target,
    match: (pathname) => ownsSegment(pathname, "/goals"),
  },
  {
    id: "retirement",
    href: "/retirement",
    label: "Retirement",
    description: "Projected retirement income",
    navLabel: "Retirement plans and inputs",
    searchPlaceholder: "Search plans & inputs…",
    searchLabel: "Search plans and inputs",
    icon: PiggyBank,
    match: (pathname) => ownsSegment(pathname, "/retirement"),
  },
  {
    id: "settings",
    href: "/settings",
    label: "Settings",
    description: "Preferences",
    navLabel: "Settings categories",
    searchPlaceholder: "Find a setting…",
    searchLabel: "Find a setting",
    icon: Settings,
    match: (pathname) => ownsSegment(pathname, "/settings"),
  },
];

export function spaceForPath(pathname: string): SpaceDefinition {
  return SPACES.find((space) => space.match(pathname)) ?? DASHBOARD_SPACE;
}
