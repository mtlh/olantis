import type { Metadata } from "next";
import { GoalsSection } from "@/components/dashboard/sections/GoalsSection";

export const metadata: Metadata = { title: "Goals — Olantis" };

export default function GoalsPage() {
  return <GoalsSection />;
}
