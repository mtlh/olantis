import type { Metadata } from "next";
import { SettingsSection } from "@/components/dashboard/sections/SettingsSection";

export const metadata: Metadata = { title: "Settings — Olantis" };

export default function SettingsPage() {
  return <SettingsSection />;
}
