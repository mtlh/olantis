import { deploymentInfo } from "@/lib/deployment";

// Runtime env decides the answer, and the answer must never be cached: a tab
// polling this after a redeploy has to see the new deployment, not the CDN's
// copy of the old one. The payload is env-only (no DB, no upstream), so each
// poll is one cheap function invocation.
export const dynamic = "force-dynamic";

/**
 * The deployment currently serving the site. Public and unauthenticated: the
 * landing page polls it too, and it carries nothing beyond a deployment id,
 * a commit sha and that commit's own changelog lines.
 */
export function GET() {
  return Response.json(deploymentInfo(process.env), {
    headers: { "Cache-Control": "no-store" },
  });
}
