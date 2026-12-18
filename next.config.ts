import type { NextConfig } from "next";

/**
 * Applied to every response. None of these directives needs a nonce or changes
 * how the app renders, so they cannot break a route:
 *
 * - frame-ancestors/X-Frame-Options stop the app being framed (clickjacking).
 * - nosniff stops browsers guessing a JSON/text response into script.
 * - Referrer-Policy keeps session-bearing URLs (e.g. /callback?code=…) from
 *   leaking to third-party origins through the Referer header.
 * - Permissions-Policy denies device capabilities the app never asks for.
 * - HSTS pins HTTPS for the deployment (ignored on plain-http local dev).
 *
 * A script-src policy is deliberately absent: Next.js streams its own inline
 * bootstrap scripts, so a real script CSP needs per-request nonces and belongs
 * in the app rather than a blanket header. The directives above still close the
 * clickjacking/plugin/base-tag classes of attack.
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
];

const nextConfig: NextConfig = {
  // The framework banner is free fingerprinting information.
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts", "@base-ui/react"],
  },
  async headers() {
    // Only endpoints whose data is safe to serve 30s stale are listed here.
    // /api/settings, /api/goals and /api/watchlist are deliberately excluded:
    // the client refetches them immediately after a mutation, and a browser
    // cache would hand back the pre-mutation response.
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
      {
        source: "/api/snapshots",
        headers: [
          { key: "Cache-Control", value: "private, max-age=30, stale-while-revalidate=300" },
        ],
      },
      {
        source: "/api/fx",
        headers: [
          { key: "Cache-Control", value: "private, max-age=30, stale-while-revalidate=300" },
        ],
      },
    ];
  },
};

export default nextConfig;
