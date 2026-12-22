import type { Metadata } from "next";
import { WatchlistSection } from "@/components/dashboard/sections/WatchlistSection";

export const metadata: Metadata = { title: "Watchlist — Olantis" };

export default function WatchlistPage() {
  return <WatchlistSection />;
}
