"use client";

import { createContext, useContext } from "react";
import type { WorkspaceShellValue } from "@/components/dashboard/useWorkspaceState";

const WorkspaceShellContext = createContext<WorkspaceShellValue | null>(null);

export const WorkspaceShellProvider = WorkspaceShellContext.Provider;

export function useWorkspaceShell(): WorkspaceShellValue {
  const value = useContext(WorkspaceShellContext);
  if (!value) throw new Error("useWorkspaceShell must be used within WorkspaceShell");
  return value;
}
