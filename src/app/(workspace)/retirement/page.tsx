import type { Metadata } from "next";
import { RetirementSection } from "@/components/dashboard/sections/RetirementSection";

export const metadata: Metadata = { title: "Retirement — Olantis" };

export default function RetirementPage() {
  return <RetirementSection />;
}
