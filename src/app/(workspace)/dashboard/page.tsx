import type { Metadata } from "next";
import { DashboardSection } from "@/components/dashboard/sections/DashboardSection";

export const metadata: Metadata = { title: "Dashboard — Olantis" };

export default function DashboardPage() {
  return <DashboardSection />;
}
