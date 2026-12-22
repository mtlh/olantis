"use client";

import { PanelLeftClose, Search, X } from "lucide-react";
import type { SpaceDefinition } from "@/lib/spaces";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SidebarMobileHeader({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="px-5 py-5 border-b flex items-center justify-between xl:hidden"
      style={{ borderColor: "rgba(255,255,255,0.06)" }}
    >
      <Logo size={36} />
      <Button
        variant="ghost"
        size="icon"
        className="xl:hidden !size-11"
        aria-label="Close menu"
        onClick={onClose}
      >
        <X className="w-4 h-4" />
      </Button>
    </div>
  );
}

export function SidebarSearchSlot({
  activeSpace,
  query,
  onQueryChange,
  searchInputRef,
  isDesktop,
  onCollapse,
}: {
  activeSpace: SpaceDefinition;
  query: string;
  onQueryChange: (value: string) => void;
  searchInputRef: (el: HTMLInputElement | null) => void;
  isDesktop: boolean;
  onCollapse: () => void;
}) {
  return (
    <div role="search" className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2 xl:pt-5">
      <div className="relative min-w-0 flex-1">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
        <Input
          ref={searchInputRef}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={activeSpace.searchPlaceholder}
          aria-label={activeSpace.searchLabel}
          className="pl-8 h-9 bg-white/[0.04] border-white/10 text-xs"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label={
              activeSpace.id === "dashboard"
                ? "Clear account search"
                : `Clear ${activeSpace.searchLabel.toLowerCase()}`
            }
            className="absolute right-1 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-zinc-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {isDesktop && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onCollapse}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="shrink-0 text-zinc-400 hover:text-white"
        >
          <PanelLeftClose className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
