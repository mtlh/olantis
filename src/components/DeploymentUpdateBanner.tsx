"use client";

import type { ReactNode } from "react";
import { ArrowDownToLine, ArrowUpRight, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  setCurrentDeployment,
  useDeploymentUpdate,
  useHasDeploymentUpdateAnchor,
  type DeploymentUpdateState,
} from "@/components/useDeploymentUpdate";

/**
 * The update itself, without a home: title, body, changelog and actions.
 * Two homes render it — the bottom-left banner below (routes with no
 * sidebar) and the popover above the sidebar's refresh control, where the
 * pending update is announced on web as well as in the desktop shell.
 *
 * Two shapes share the one panel:
 * - web-only change: the changelog, and Reload as the way to take it.
 * - the desktop shell changed too (the Electron bridge offers an installer):
 *   the full upgrade flow — download the installer — with the web-content
 *   reload demoted to a secondary action, since the installed shell keeps
 *   loading the deployed site either way.
 *
 * Nothing happens on its own: the user reloads (or doesn't), and "Later"
 * snoozes only this deployment. Unsaved dialog state is local to the page,
 * so the web copy carries the warning rather than the watcher guessing.
 *
 * Styling is plain CSS (.update-banner in base.css) plus the shared Button:
 * the root layout renders on routes whose Tailwind entry does not scan this
 * file (landing, not-found), where utility classes would silently vanish.
 */
export function DeploymentUpdateDetails({
  update,
  onReload,
  onDismiss,
  children,
}: {
  update: DeploymentUpdateState;
  onReload: () => void;
  onDismiss: () => void;
  /** Extra changelog content (the sidebar's recent-releases feed) merged into
   * this same layout below the update notes, so the panel reads as one
   * announcement with its actions last — never two stacked sections. */
  children?: ReactNode;
}) {
  const { notes, desktopUpdate } = update;
  const hasDesktopInstaller = desktopUpdate?.downloadUrl != null;

  return (
    <>
      <div className="update-banner__head">
        <p className="update-banner__title">
          {desktopUpdate
            ? desktopUpdate.appVersion
              ? `Olantis ${desktopUpdate.appVersion} is available`
              : "A newer desktop build is available"
            : "New version available"}
        </p>
        <span className="update-banner__tag">{desktopUpdate ? "Desktop app" : "Olantis web"}</span>
      </div>

      <p className="update-banner__body">
        {desktopUpdate
          ? "This release updates the desktop app itself. Download the installer to upgrade the app — or reload now to take the web update straight away."
          : "Olantis has been updated since this page loaded. Reload to use the latest version; unsaved changes in an open dialog will be lost."}
      </p>

      {notes.length > 0 && (
        <>
          <p className="update-banner__notes-title">What&apos;s new</p>
          <ul className="update-banner__notes">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </>
      )}

      {children}

      <div className="update-banner__actions">
        {desktopUpdate && hasDesktopInstaller ? (
          <a
            href={desktopUpdate.downloadUrl ?? undefined}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: "sm" })}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            Download installer
          </a>
        ) : desktopUpdate?.releaseUrl ? (
          <a
            href={desktopUpdate.releaseUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: "sm" })}
          >
            Open release page
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        ) : null}
        <Button variant={desktopUpdate ? "secondary" : "default"} size="sm" onClick={onReload}>
          <RefreshCw className="h-3.5 w-3.5" />
          {desktopUpdate ? "Reload web content" : "Reload"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onDismiss}
          className="text-zinc-400 hover:text-zinc-100"
        >
          Later
        </Button>
      </div>
    </>
  );
}

/**
 * "A new version is ready" for routes with no sidebar refresh control to
 * anchor to (landing, not-found, the closed mobile menu): a bottom-left
 * banner. Dashboard pages claim the announcement for the sidebar control
 * (see useDeploymentUpdateAnchor), so this stands down there rather than
 * showing the same update twice.
 */
export function DeploymentUpdateBanner({
  deploymentId,
  commitSha,
}: {
  deploymentId: string | null;
  commitSha: string | null;
}) {
  // Constant for the life of the page; the watcher reads it from the module.
  setCurrentDeployment({ deploymentId, commitSha });
  const anchored = useHasDeploymentUpdateAnchor();
  const { update, dismiss, reload } = useDeploymentUpdate();

  if (anchored || update === null) return null;

  return (
    <section
      aria-label={update.desktopUpdate ? "Desktop app update available" : "New version available"}
      aria-live="polite"
      className="glass-card update-banner"
    >
      <DeploymentUpdateDetails update={update} onReload={reload} onDismiss={dismiss} />
    </section>
  );
}
