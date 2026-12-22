import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DEMO_COOKIE, demoUserId } from "@/lib/auth";
import { verifyDemoSessionToken } from "@/lib/demo-session";
import { loadWorkspaceBootstrap } from "@/lib/bootstrap";
import { WorkspaceDataProvider } from "@/lib/store";
import { WorkspaceShell } from "@/components/dashboard/WorkspaceShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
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
      const auth = await withAuth({ ensureSignedIn: false } as Record<string, unknown>);
      user = auth.user ?? null;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      if (!message.includes("isn't covered by the AuthKit")) throw e;
      const requestHeaders = await headers();
      const requestCookies = await cookies();
      const hasSession = requestCookies.getAll().some((cookie) => cookie.name === "wos-session");
      if (hasSession) {
        const path = "/dashboard";
        return (
          <div className="min-h-screen flex items-center justify-center p-6">
            <Card className="glass-card max-w-lg w-full">
              <CardHeader>
                <CardTitle className="text-white">Restart dev server</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-zinc-400">
                  Proxy not covering {path}. Restart <code className="text-white">npm run dev</code>
                  .
                </p>
                <pre className="text-xs mt-3 p-3 rounded-xl bg-black/50 text-zinc-300">
                  hasMiddleware: {String(Boolean(requestHeaders.get("x-workos-middleware")))}
                </pre>
                <a href={path} className={buttonVariants({ className: "mt-4" })}>
                  Retry
                </a>
              </CardContent>
            </Card>
          </div>
        );
      }
    }
  }

  if (!user) redirect("/login");

  // Resolve the workspace before returning the page. Keeping the bootstrap in
  // a Suspense boundary streamed the skeleton in a hidden React template that
  // only swapped in after the hydration scripts ran; Lighthouse's simulated
  // mobile LCP waited for that swap (~3.2s) even though the data arrived in
  // ~200ms. Awaiting it here ships the real SummaryHeader value in the first
  // HTML, so FCP and LCP paint before the client chunks execute.
  const bootstrap = await loadWorkspaceBootstrap(user.id).catch(() => null);
  return (
    <ToastProvider>
      <WorkspaceDataProvider value={bootstrap}>
        <WorkspaceShell isDemo={isDemo}>{children}</WorkspaceShell>
      </WorkspaceDataProvider>
    </ToastProvider>
  );
}
