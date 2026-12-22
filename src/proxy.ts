import { authkitProxy } from "@workos-inc/authkit-nextjs";
import { NextRequest, type NextFetchEvent } from "next/server";
import { WORKSPACE_PATHNAME_HEADER } from "@/lib/workspace-data";

const authkit = authkitProxy();

/**
 * Forward the request pathname to the app through an internal request header.
 * The (workspace) layout uses it to skip snapshot/mover work on sections that
 * never render history. The header is overwritten here (so a client cannot
 * spoof it) and AuthKit's proxy preserves non-AuthKit request headers when it
 * builds its upstream NextResponse.
 */
export default function proxy(request: NextRequest, event: NextFetchEvent) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(WORKSPACE_PATHNAME_HEADER, request.nextUrl.pathname);
  const withPathname = new NextRequest(request, { headers: requestHeaders });
  return authkit(withPathname, event);
}

// Icon routes are static assets: keeping them out of the auth proxy means the
// browser tab icon never depends on WorkOS being configured or reachable.
export const config = {
  matcher: [
    "/",
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|api/cron|api/brand-icon).*)",
  ],
};
