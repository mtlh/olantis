import type { Metadata } from "next";
import { PerformanceSection } from "@/components/dashboard/sections/PerformanceSection";

export const metadata: Metadata = { title: "Performance — Olantis" };

export default function PerformancePage() {
  return <PerformanceSection />;
}
