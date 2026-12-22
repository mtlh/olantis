import type { Metadata } from "next";
import { DashboardsSection } from "@/components/dashboard/sections/DashboardsSection";

export const metadata: Metadata = { title: "Dashboard — Olantis" };

export default async function CustomDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DashboardsSection dashboardId={id} />;
}
