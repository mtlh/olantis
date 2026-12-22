"use client";

import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronRight, FolderOpen } from "lucide-react";
import { EntityIcon } from "@/components/EntityIcon";

export type RailTipRow = { label: string; value: string; icon?: ReactNode };
// A collapsed rail row only shows an icon, so the card lists what the portfolio
// actually holds instead of just an aggregate count. Rows that can navigate get
// an `onSelect` and render as buttons.
export type RailTipHolding = {
  id: string;
  label: string;
  value: string;
  /** The fund/company name, shown under the ticker like the sidebar row. */
  meta?: string;
  icon?: ReactNode;
  onSelect?: () => void;
};
// The owning account is one click away from the same card, so the rail does not
// need an account icon of its own.
export type RailTipAccount = {
  name: string;
  color?: string;
  icon?: string | null;
  onSelect: () => void;
};

// Scroll or resize dismisses an open rail tooltip. useSyncExternalStore owns
// the window-listener lifecycle (attach while the card is open, detach on close
// or unmount) without adding an effect to this module.
function subscribeViewportChange(listener: () => void) {
  window.addEventListener("scroll", listener, true);
  window.addEventListener("resize", listener);
  return () => {
    window.removeEventListener("scroll", listener, true);
    window.removeEventListener("resize", listener);
  };
}

function readConstantSnapshot() {
  return 0;
}

// Icon-only rows need their detail somewhere. A portal keeps the card clear of
// the sidebar's scroll container, which would otherwise clip it. The same card
// also serves full-width rows in the expanded tree, anchoring to the row.
export function RailTip({
  title,
  subtitle,
  icon,
  accentColor,
  rows,
  holdings,
  account,
  anchorClassName = "mx-auto block w-fit",
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  accentColor?: string;
  rows?: RailTipRow[];
  holdings?: RailTipHolding[];
  account?: RailTipAccount;
  anchorClassName?: string;
  children: ReactNode;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  // Row icons are optional; when any row has one every row reserves the slot so
  // the values keep a single right edge.
  const rowsWithIcons = rows?.some((row) => row.icon != null) ?? false;

  const show = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = 252;
    const gap = 10;
    const left =
      rect.right + gap + width > window.innerWidth - 8
        ? Math.max(8, rect.left - width - gap)
        : rect.right + gap;
    // Estimate the card height so it can be centred on the icon without a
    // transform (transformed fixed layers rasterise badly in some Chromium
    // screenshots and hurt text sharpness).
    const estimatedHeight =
      50 +
      (rows?.length ? 10 + rows.length * 24 : 0) +
      (holdings?.length ? 34 + holdings.length * 32 : 0) +
      (account ? 34 : 0);
    const top = Math.max(
      8,
      Math.min(
        window.innerHeight - estimatedHeight - 8,
        Math.max(8, rect.top + rect.height / 2 - estimatedHeight / 2),
      ),
    );
    setCoords({ top, left });
  }, [account, holdings, rows]);

  const cancelHide = useCallback(() => {
    if (hideTimerRef.current === null) return;
    window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = null;
  }, []);

  const hide = useCallback(() => {
    cancelHide();
    setCoords(null);
  }, [cancelHide]);

  // The card holds links now, so leaving the icon has to leave time to cross the
  // gap into the portal. Entering the card cancels the pending close.
  const scheduleHide = useCallback(() => {
    cancelHide();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setCoords(null);
    }, 160);
  }, [cancelHide]);

  const reveal = useCallback(() => {
    cancelHide();
    show();
  }, [cancelHide, show]);

  const active = coords !== null;
  const subscribe = useCallback(
    (_listener: () => void) => {
      if (!active) return () => {};
      const unsubscribe = subscribeViewportChange(hide);
      return () => {
        unsubscribe();
        cancelHide();
      };
    },
    [active, cancelHide, hide],
  );
  useSyncExternalStore(subscribe, readConstantSnapshot, readConstantSnapshot);

  return (
    <span
      ref={anchorRef}
      className={anchorClassName}
      onMouseEnter={reveal}
      onMouseLeave={scheduleHide}
      onFocusCapture={reveal}
      onBlurCapture={scheduleHide}
    >
      {children}
      {coords &&
        createPortal(
          <div
            role="dialog"
            aria-label={`${title} details`}
            style={{ position: "fixed", top: coords.top, left: coords.left, width: 252 }}
            className="z-[100] rounded-2xl border border-white/10 bg-zinc-950/95 p-2.5 text-left shadow-[0_24px_64px_-16px_rgba(0,0,0,0.9)] backdrop-blur-xl"
            onMouseEnter={cancelHide}
            onMouseLeave={scheduleHide}
            onFocusCapture={cancelHide}
            onBlurCapture={scheduleHide}
          >
            <span
              aria-hidden
              className="absolute left-[-5px] top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 border-b border-l border-white/10 bg-zinc-950"
            />
            <div className="flex items-center gap-2.5 px-1 pb-0.5">
              {icon && (
                <span
                  aria-hidden
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-white/[0.08] bg-white/[0.05]"
                >
                  {icon}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">{title}</p>
                {subtitle && (
                  <p className="mt-0.5 truncate text-[10px] text-zinc-400">{subtitle}</p>
                )}
              </div>
              {accentColor && (
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 shrink-0 rounded-full ring-2 ring-white/[0.08]"
                  style={{ background: accentColor }}
                />
              )}
            </div>
            {rows && rows.length > 0 && (
              <div className="mt-2 space-y-px border-t border-white/[0.06] pt-1.5">
                {rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center gap-2 rounded-md px-1 py-1 text-[11px]"
                  >
                    {rowsWithIcons && (
                      <span
                        aria-hidden
                        className="grid h-3.5 w-3.5 shrink-0 place-items-center text-zinc-500"
                      >
                        {row.icon}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-[10px] text-zinc-400">
                      {row.label}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-zinc-200">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {holdings && holdings.length > 0 && (
              <div className="mt-2 border-t border-white/[0.06] pt-1.5">
                <div className="flex items-center justify-between gap-2 px-1 pb-0.5">
                  <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                    Holdings
                  </span>
                  <span className="text-[9px] tabular-nums text-zinc-500">{holdings.length}</span>
                </div>
                <div className="space-y-px">
                  {holdings.map((holding) =>
                    holding.onSelect ? (
                      <button
                        key={holding.id}
                        type="button"
                        onClick={holding.onSelect}
                        aria-label={`Open ${holding.label}`}
                        className="group/holding flex w-full items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                      >
                        {holding.icon && (
                          <span className="grid h-5 w-5 shrink-0 place-items-center">
                            {holding.icon}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-medium text-zinc-200 group-hover/holding:text-white">
                            {holding.label}
                          </span>
                          {holding.meta && (
                            <span className="block truncate text-[9px] text-zinc-500">
                              {holding.meta}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-[10px] tabular-nums text-zinc-300">
                          {holding.value}
                        </span>
                        <ChevronRight
                          className="h-3 w-3 shrink-0 text-zinc-600 transition-colors group-hover/holding:text-zinc-300"
                          aria-hidden
                        />
                      </button>
                    ) : (
                      <div
                        key={holding.id}
                        className="flex items-center gap-2 rounded-md px-1 py-1"
                      >
                        {holding.icon && (
                          <span className="grid h-5 w-5 shrink-0 place-items-center">
                            {holding.icon}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-medium text-zinc-300">
                            {holding.label}
                          </span>
                          {holding.meta && (
                            <span className="block truncate text-[9px] text-zinc-500">
                              {holding.meta}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-[10px] tabular-nums text-zinc-300">
                          {holding.value}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              </div>
            )}
            {account && (
              <div className="mt-2 border-t border-white/[0.06] pt-1.5">
                <button
                  type="button"
                  onClick={account.onSelect}
                  aria-label={`Open account ${account.name}`}
                  className="group/account flex w-full items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                >
                  <span
                    aria-hidden
                    className="grid h-3.5 w-3.5 shrink-0 place-items-center text-zinc-500"
                  >
                    {account.icon ? (
                      <EntityIcon icon={account.icon} size={14} color={account.color} />
                    ) : (
                      <FolderOpen
                        className="h-3.5 w-3.5"
                        style={account.color ? { color: account.color } : undefined}
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-zinc-400">Account</span>
                  <span className="min-w-0 truncate text-[11px] font-medium text-zinc-200 group-hover/account:text-white">
                    {account.name}
                  </span>
                  <ChevronRight
                    className="h-3 w-3 shrink-0 text-zinc-600 transition-colors group-hover/account:text-zinc-300"
                    aria-hidden
                  />
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

export function RailButton({
  icon,
  label,
  subtitle,
  rows,
  holdings,
  account,
  active,
  onClick,
  href,
  color,
  level = 0,
}: {
  icon: ReactNode;
  label: string;
  subtitle?: string;
  rows?: RailTipRow[];
  holdings?: RailTipHolding[];
  account?: RailTipAccount;
  active?: boolean;
  onClick?: () => void;
  href?: string;
  color?: string;
  level?: number;
}) {
  const sizeClass = level === 0 ? "h-9 w-9" : level === 1 ? "h-8 w-8" : "h-7 w-7";
  const className = `grid shrink-0 place-items-center rounded-lg border border-transparent text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${sizeClass} ${active ? "bg-white/[0.09] text-white ring-1 ring-inset ring-white/10" : ""}`;
  const style = { color: color ?? undefined };

  return (
    <RailTip
      title={label}
      subtitle={subtitle}
      icon={icon}
      accentColor={color}
      rows={rows}
      holdings={holdings}
      account={account}
    >
      {href ? (
        <Link
          href={href}
          prefetch={false}
          onClick={onClick}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={className}
          style={style}
        >
          {icon}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-pressed={active}
          className={className}
          style={style}
        >
          {icon}
        </button>
      )}
    </RailTip>
  );
}
