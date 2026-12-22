"use client";

import { WatchlistPanel } from "@/components/dashboard/lazy";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";
import { PageHeader } from "@/components/shared/PageHeader";

export function WatchlistSection() {
  return (
    <WorkspaceSectionFrame>
      <section className="space-y-4">
        <PageHeader
          title="Watchlist"
          description="Keep an eye on symbols before adding them to a portfolio."
        />
        <WatchlistPanel />
      </section>
    </WorkspaceSectionFrame>
  );
}
