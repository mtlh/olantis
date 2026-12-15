"use client";

import dynamic from "next/dynamic";
import { useAfterFirstPaint } from "@/components/dashboard/useAfterFirstPaint";

// The deployment watcher (lucide icons, the /api/version poller and the
// desktop-changes bridge) is idle work: nothing on screen needs it, and the
// first poll is a minute out anyway. Loading its chunk eagerly put ~27KB of
// raw JS into every route's initial script list, landing page included, where
// it competed with the hero for parse time. Gate the mount on first paint and
// split the chunk (ssr: false), so the banner still appears the moment an
// update is spotted — it just never sits in the critical bundle.
const DeploymentUpdateBanner = dynamic(
  () => import("@/components/DeploymentUpdateBanner").then((module) => module.DeploymentUpdateBanner),
  { ssr: false },
);

export function DeferredDeploymentBanner({
  deploymentId,
  commitSha,
}: {
  deploymentId: string | null;
  commitSha: string | null;
}) {
  const ready = useAfterFirstPaint();
  if (!ready) return null;
  return <DeploymentUpdateBanner deploymentId={deploymentId} commitSha={commitSha} />;
}
