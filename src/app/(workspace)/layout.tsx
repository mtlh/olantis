import type { ReactNode } from "react";
import { AuthenticatedDashboardLayout } from "@/components/AuthenticatedDashboardLayout";
import "@/app/globals.css";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <AuthenticatedDashboardLayout>{children}</AuthenticatedDashboardLayout>;
}
