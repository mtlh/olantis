import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DEMO_COOKIE, demoUserId } from "@/lib/auth";
import { verifyDemoSessionToken } from "@/lib/demo-session";
import { loadWorkspaceBootstrap } from "@/lib/bootstrap";
import {
  FULL_WORKSPACE_BOOTSTRAP_NEEDS,
  WORKSPACE_PATHNAME_HEADER,
  bootstrapNeedsForSection,
  workspaceRouteForPathname,
} from "@/lib/workspace-data";
import { logServerError } from "@/lib/api-error";
import { WorkspaceDataProvider } from "@/lib/store";
import { WorkspaceShell } from "@/components/dashboard/WorkspaceShell";
import { ToastProvider } from "@/components/ui/toast";

export async function AuthenticatedDashboardLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const demoSession = verifyDemoSessionToken(jar.get(DEMO_COOKIE)?.value);
  const isDemo = demoSession !== null;
  let user: { id: string; email?: string; firstName?: string | null } | null = null;

  if (demoSession)
    user = { id: demoUserId(demoSession), email: "demo@olantis.local", firstName: "Demo" };
  // Without a WorkOS session cookie there is no user to resolve, so skip the
  // AuthKit import entirely and fall through to the /login redirect below.
  else if (jar.get("wos-session")) {
    try {
      const { withAuth } = await import("@workos-inc/authkit-nextjs");
      const auth = await withAuth({ ensureSignedIn: false });
      user = auth.user ?? null;
    } catch (error: unknown) {
      // Auth failures are logged as a bounded summary and treated as
      // unauthenticated; the normal /login redirect handles recovery.
      logServerError("workspace:auth", error);
    }
  }

  if (!user) redirect("/login");

  const requestHeaders = await headers();
  const route = workspaceRouteForPathname(requestHeaders.get(WORKSPACE_PATHNAME_HEADER));
  const needs = route ? bootstrapNeedsForSection(route.section) : FULL_WORKSPACE_BOOTSTRAP_NEEDS;

  // Resolve the workspace before returning the page. Keep this await free of
  // any route-level loading.tsx/Suspense boundary above it: streaming the
  // skeleton put the real dashboard in a hidden React template that only
  // swapped in after the hydration scripts ran; Lighthouse's simulated mobile
  // LCP waited for that swap (~1.25s-3.2s) even though the data arrived in
  // ~200ms. Awaiting it here ships the real SummaryHeader value in the first
  // HTML, so FCP and LCP paint before the client chunks execute.
  const bootstrap = await loadWorkspaceBootstrap(user.id, needs).catch(() => null);
  return (
    <ToastProvider>
      <WorkspaceDataProvider value={bootstrap}>
        <WorkspaceShell isDemo={isDemo}>{children}</WorkspaceShell>
      </WorkspaceDataProvider>
    </ToastProvider>
  );
}
