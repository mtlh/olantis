"use client";

import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, RefreshCw } from "lucide-react";
import { SPACES, spaceForPath, type SpaceDefinition } from "@/lib/spaces";
import { useDesktopChanges, hasChangesToShow } from "@/components/useDesktopChanges";
import { DesktopChangesPanel } from "@/components/DesktopChangesPanel";
import { DeploymentUpdateDetails } from "@/components/DeploymentUpdateBanner";
import { useDeploymentUpdateAnchor } from "@/components/useDeploymentUpdate";
import { Button, buttonVariants } from "@/components/ui/button";
import { RailTip, type RailTipRow } from "@/components/sidebar/Rail";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/sidebar/dynamic-ui";
import { TOOL_BUTTON_CLASS, TOOL_ICON_CLASS } from "@/components/sidebar/sidebar-styles";

export function SidebarToolRow({
  onSelect,
  onClose,
  lastRefreshLabel,
  isDemo,
  rail = false,
}: {
  onSelect: (id: string | null) => void;
  onClose: () => void;
  lastRefreshLabel: string | null;
  isDemo?: boolean;
  rail?: boolean;
}) {
  const pathname = usePathname();
  const activeSpace = spaceForPath(pathname);
  const activeSpaceIndex = Math.max(
    0,
    SPACES.findIndex((space) => space.id === activeSpace.id),
  );
  const changes = useDesktopChanges();
  // Claiming the update here anchors its panel to this row's refresh
  // control (and stands the root-layout banner down on this page).
  const deployment = useDeploymentUpdateAnchor();
  const pendingUpdate = deployment.update;
  const pendingId = pendingUpdate?.target.deploymentId ?? null;
  const goDashboard = () => {
    onSelect(null);
    onClose();
  };
  const navLink = (
    href: string,
    label: string,
    active: boolean,
    icon: ReactNode,
    detail: string,
  ) => {
    const link = (
      <Link
        href={href}
        prefetch={false}
        onClick={onClose}
        className={buttonVariants({
          variant: "ghost",
          size: "icon-sm",
          className: active
            ? "text-white hover:bg-transparent hover:text-white dark:hover:bg-transparent"
            : TOOL_BUTTON_CLASS,
        })}
        aria-label={label}
        title={rail ? undefined : label}
        aria-current={active ? "page" : undefined}
      >
        {icon}
      </Link>
    );
    return rail ? (
      <RailTip title={label} subtitle={detail}>
        {link}
      </RailTip>
    ) : (
      link
    );
  };
  const withTip = (title: string, subtitle: string, node: ReactNode, rows?: RailTipRow[]) =>
    rail ? (
      <RailTip title={title} subtitle={subtitle} rows={rows}>
        {node}
      </RailTip>
    ) : (
      node
    );

  const spaceIcon = (space: SpaceDefinition) => {
    const Icon = space.icon;
    return <Icon className={TOOL_ICON_CLASS} />;
  };
  const renderSpaceLink = (space: SpaceDefinition) =>
    navLink(
      space.href,
      space.label,
      activeSpace.id === space.id,
      spaceIcon(space),
      space.description,
    );
  const dashboardSpace = SPACES[0];
  const dashboardButton =
    activeSpace.id === "dashboard"
      ? withTip(
          "Dashboard",
          "Portfolio overview",
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-white hover:bg-transparent hover:text-white dark:hover:bg-transparent"
            onClick={goDashboard}
            aria-label="Dashboard"
            aria-current="page"
            title={rail ? undefined : "Dashboard"}
          >
            {spaceIcon(dashboardSpace)}
          </Button>,
        )
      : renderSpaceLink(dashboardSpace);

  const [changesOpen, setChangesOpen] = useState(false);
  // The deployment the user closed the auto-opened update panel for, without
  // snoozing it: the refresh control keeps its pending dot and reopens it.
  const [closedUpdateId, setClosedUpdateId] = useState<string | null>(null);
  const updateAutoOpen = pendingUpdate !== null && closedUpdateId !== pendingId;
  const changesPopoverOpen = changesOpen || updateAutoOpen;
  // On the web there is no recent-changes feed to read, so the control only
  // earns its place when an update is actually pending for it to reload to.
  const showChangesButton = changes.desktop || pendingUpdate !== null;

  const checkChanges = async () => {
    const payload = await changes.check();
    // Nothing published means nothing to open: the icon spins, then rests. A
    // failed read still opens the panel so its Try again action is reachable.
    setChangesOpen(payload === null || hasChangesToShow(payload) || pendingUpdate !== null);
  };

  const changesLabel =
    pendingUpdate !== null
      ? pendingUpdate.desktopUpdate
        ? "Desktop app update available"
        : "New version available"
      : changes.busy
        ? "Checking recent changes…"
        : changes.state === "error"
          ? "Recent changes — check failed"
          : "Recent changes";
  const changesTipTitle = changesLabel;
  const changesTipSubtitle =
    pendingUpdate !== null
      ? pendingUpdate.desktopUpdate
        ? "Download the installer or reload the web content"
        : "Reload to use the latest version"
      : changes.busy
        ? "Reading GitHub releases"
        : changes.state === "error"
          ? "Open to try again"
          : changes.releases.length > 0
            ? "Latest releases with timestamps"
            : "GitHub release notes";

  // The refresh control. In the desktop shell it is a manual read of recent
  // releases (checked before opening, and it never downloads, installs or
  // restarts). A pending deployment update — on web too, where the control
  // otherwise does not render — lights it amber with a dot and auto-opens its
  // panel above the control. When both are present they render as ONE layout
  // (update notes, then the releases feed inside the same panel, actions
  // last), not as two stacked sections.
  const changesButton = showChangesButton ? (
    <Popover
      open={changesPopoverOpen}
      onOpenChange={(open, details) => {
        if (details.reason === "trigger-press") {
          if (open) {
            if (pendingUpdate !== null) {
              setChangesOpen(true);
              return;
            }
            // No pending update: the button checks before opening, so a feed
            // with nothing new leaves the popover closed and only the icon's
            // spin as feedback. Hold it shut while the shell reads the feed.
            details.cancel();
            void checkChanges();
          } else {
            setChangesOpen(false);
            if (pendingId !== null) setClosedUpdateId(pendingId);
          }
          return;
        }
        if (!open) {
          setChangesOpen(false);
          if (pendingId !== null) setClosedUpdateId(pendingId);
        } else {
          setChangesOpen(open);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={`${pendingUpdate !== null ? "relative text-amber-300 hover:text-amber-200" : `relative ${TOOL_BUTTON_CLASS}`}`}
            aria-label={changesLabel}
            title={rail ? undefined : changesLabel}
          />
        }
      >
        <RefreshCw
          className={`${TOOL_ICON_CLASS} ${changes.busy && pendingUpdate === null ? "animate-spin" : ""}`}
        />
        {pendingUpdate !== null && (
          <span
            aria-hidden
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-300"
          />
        )}
      </PopoverTrigger>
      <PopoverContent
        side={rail ? "right" : "top"}
        align="end"
        aria-label={pendingUpdate !== null ? changesLabel : "Recent changes"}
      >
        {pendingUpdate !== null ? (
          <DeploymentUpdateDetails
            update={pendingUpdate}
            onReload={deployment.reload}
            onDismiss={() => {
              deployment.dismiss();
              setChangesOpen(false);
              if (pendingId !== null) setClosedUpdateId(pendingId);
            }}
          >
            {changes.desktop ? (
              <DesktopChangesPanel
                embedded
                hideUpdateOffer={pendingUpdate.desktopUpdate !== null}
                state={changes.state}
                releases={changes.releases}
                checkedAt={changes.checkedAt}
                currentVersion={changes.currentVersion}
                update={changes.update}
                onRetry={() => {
                  void checkChanges();
                }}
              />
            ) : undefined}
          </DeploymentUpdateDetails>
        ) : changes.desktop ? (
          <DesktopChangesPanel
            state={changes.state}
            releases={changes.releases}
            checkedAt={changes.checkedAt}
            currentVersion={changes.currentVersion}
            update={changes.update}
            onRetry={() => {
              void checkChanges();
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  ) : null;

  const signOutLink = (
    <a
      href={isDemo ? "/api/demo?clear=1" : "/logout"}
      className={buttonVariants({
        variant: "ghost",
        size: "icon-sm",
        className: isDemo ? "text-red-300 hover:text-red-200" : TOOL_BUTTON_CLASS,
      })}
      aria-label={isDemo ? "Exit demo" : "Sign out"}
      title={rail ? undefined : isDemo ? "Exit demo" : "Sign out"}
    >
      <LogOut className={TOOL_ICON_CLASS} />
    </a>
  );

  if (rail) {
    return (
      <div className="border-t p-2" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
        <div className="flex flex-col items-center gap-1">
          <div className="relative flex flex-col items-center gap-1">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-0 h-7 w-7 rounded-lg bg-white/[0.10] ring-1 ring-inset ring-white/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `translate3d(-50%, ${activeSpaceIndex * 32}px, 0)` }}
            />
            {SPACES.map((space) => (
              <Fragment key={space.id}>
                {space.id === "dashboard" ? dashboardButton : renderSpaceLink(space)}
              </Fragment>
            ))}
          </div>
          <div className="my-1 h-px w-6 bg-white/10" />
          {showChangesButton &&
            withTip(changesTipTitle, changesTipSubtitle, changesButton, [
              {
                label: "Tickers updated",
                value: lastRefreshLabel ?? "Not yet",
                icon: <RefreshCw className="h-3 w-3" />,
              },
            ])}
          {withTip(
            isDemo ? "Exit demo" : "Sign out",
            isDemo ? "Return to the landing page" : "End your session",
            signOutLink,
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="border-t p-2" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
      <div className="flex items-center gap-1">
        <div className="relative flex items-center gap-1">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-7 w-7 rounded-lg bg-white/[0.10] ring-1 ring-inset ring-white/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: `translate3d(${activeSpaceIndex * 32}px, 0, 0)` }}
          />
          {SPACES.map((space) => (
            <Fragment key={space.id}>
              {space.id === "dashboard" ? dashboardButton : renderSpaceLink(space)}
            </Fragment>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {changesButton}
          {signOutLink}
        </div>
      </div>
    </div>
  );
}
