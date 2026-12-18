"use client";

import { useState } from "react";
import { ChevronRight, Database, Palette, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useSettings, useWorkspaceBootstrap } from "@/lib/store";
import {
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelRowButton,
  PanelSection,
  PanelTop,
} from "@/components/shell/panel-ui";

const CATEGORIES = [
  {
    id: "preferences",
    label: "Preferences",
    keywords: "currency date format chart range trade markers custom dashboards",
    targetId: "settings-preferences",
    icon: SlidersHorizontal,
  },
  {
    id: "colour",
    label: "Colour & icons",
    keywords: "colour color palette icons accounts providers portfolios",
    targetId: "settings-colour",
    icon: Palette,
  },
  {
    id: "data",
    label: "Data & privacy",
    keywords: "csv import export json data privacy delete",
    targetId: "settings-data",
    icon: Database,
  },
] as const;

type CategoryId = (typeof CATEGORIES)[number]["id"];

function isCategoryId(value: string | null): value is CategoryId {
  return CATEGORIES.some((category) => category.id === value);
}

export function SettingsSidebarPanel({
  onJump,
  query,
  onClearQuery,
  rail = false,
}: {
  onJump: (targetId: string) => void;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  rail?: boolean;
}) {
  const searchParams = useSearchParams();
  const { settings } = useSettings();
  const boot = useWorkspaceBootstrap();
  const [picked, setPicked] = useState<CategoryId | null>(null);
  const param = searchParams.get("section");
  const active: CategoryId = picked ?? (isCategoryId(param) ? param : "preferences");
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? CATEGORIES.filter((category) =>
        `${category.label} ${category.keywords}`.toLowerCase().includes(needle),
      )
    : CATEGORIES;

  const summaryFor = (id: CategoryId) => {
    switch (id) {
      case "preferences":
        return `${settings.currency} · ${settings.defaultRange} default`;
      case "colour":
        return `${boot?.accounts.length ?? 0} accounts · ${boot?.portfolios.length ?? 0} portfolios`;
      case "data":
        return "Import · export";
      default:
        return "";
    }
  };

  const select = (category: (typeof CATEGORIES)[number]) => {
    setPicked(category.id);
    if (window.location.pathname === "/settings") {
      window.history.replaceState(window.history.state, "", `/settings?section=${category.id}`);
    }
    onJump(category.targetId);
  };

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        {CATEGORIES.map((category) => {
          const Icon = category.icon;
          return (
            <PanelRailButton
              key={category.id}
              title={`${category.label} — jump to section`}
              active={active === category.id}
              onClick={() => select(category)}
            >
              <Icon className="h-4 w-4" />
            </PanelRailButton>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <PanelTop title="Settings" meta="Jump to" />

      <PanelSection first label="Categories" meta={`${filtered.length} of ${CATEGORIES.length}`}>
        {filtered.length === 0 ? (
          <PanelEmpty
            title={`No settings match “${query.trim()}”`}
            description="Try currency, palette, import or export."
            action={
              <Button variant="ghost" size="sm" onClick={onClearQuery}>
                Clear search
              </Button>
            }
          />
        ) : (
          filtered.map((category) => {
            const Icon = category.icon;
            const selected = active === category.id;
            return (
              <PanelRowButton
                key={category.id}
                selected={selected}
                aria-current={selected ? "true" : undefined}
                onClick={() => select(category)}
                className="py-2"
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${selected ? "text-zinc-200" : "text-zinc-500"}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate text-xs font-medium ${selected ? "text-white" : "text-zinc-200"}`}
                  >
                    {category.label}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-zinc-500">
                    {summaryFor(category.id)}
                  </span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-600" aria-hidden="true" />
              </PanelRowButton>
            );
          })
        )}
      </PanelSection>

      <PanelNote>
        Choose a category to jump to that section on the page. Every control stays on the page.
      </PanelNote>
    </div>
  );
}
