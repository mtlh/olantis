import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { DeferredDeploymentBanner } from "@/components/DeferredDeploymentBanner";
import { deploymentInfo } from "@/lib/deployment";
import "./shell.css";

// Single display font. Geist_Mono was dropped: nothing in src uses it —
// the only reference to --font-geist-mono was the variable declaration
// below, and no font-mono utility appears anywhere — so shipping it only
// added a second blocking font payload for zero rendered glyphs.
// next/font self-hosts the woff2 under /_next/static/media at build time,
// so there is no remote fonts.googleapis.com request and no preconnect to add.
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
  preload: true,
  fallback: ["system-ui", "sans-serif"],
});
export const metadata: Metadata = {
  title: "Olantis — Portfolio Dashboard",
  description:
    "Your portfolios, beautifully simple. Personal finance portfolio dashboard for your ISA, pension and shares.",
  // Icons come from the metadata file conventions (app/favicon.ico, app/icon.png,
  // app/apple-icon.png) so Next serves content-hashed URLs. Hardcoding them here
  // pinned browsers to stale, un-hashed URLs and kept showing the old icon.
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // The deployment that served this page, frozen into the HTML by the server.
  // The client watcher compares it against /api/version and offers a reload
  // when a newer deployment goes live (see components/DeploymentUpdateBanner).
  const deployment = deploymentInfo(process.env);
  return (
    <html lang="en" className={`${geistSans.variable} h-full dark`}>
      <body className="min-h-full antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
        <DeferredDeploymentBanner
          deploymentId={deployment.deploymentId}
          commitSha={deployment.commitSha}
        />
      </body>
    </html>
  );
}
