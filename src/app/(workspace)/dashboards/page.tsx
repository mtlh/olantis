import type { Metadata } from "next";
import { DashboardsSection } from "@/components/dashboard/sections/DashboardsSection";

export const metadata: Metadata = { title: "Dashboards — Olantis" };

export default function DashboardsPage() {
  return <DashboardsSection dashboardId={null} />;
}
