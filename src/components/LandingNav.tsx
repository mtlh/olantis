"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { DemoButton } from "@/components/DemoButton";

const NAV_LINKS = [
  { label: "Statement", href: "#statement" },
  { label: "Principles", href: "#principles" },
  { label: "Live demo", href: "/api/demo" },
];

// The Electron preload bridge is static for the life of the page, so the store
// never notifies — the same pattern as useDesktopChanges. The server render
// (no bridge) shows the nav; inside Electron the snapshot flips true on
// hydration and the header unmounts, leaving the shell's own title bar as the
// only chrome.
const subscribe = () => () => {};

function getDesktopSnapshot() {
  return Boolean((window as Window & { olantisDesktop?: unknown }).olantisDesktop);
}

function getServerSnapshot() {
  return false;
}

/** Landing header for the web build. Hidden inside the Electron shell. */
export function LandingNav() {
  const desktop = useSyncExternalStore(subscribe, getDesktopSnapshot, getServerSnapshot);
  if (desktop) return null;

  return (
    <header className="border-b border-white/[0.14]">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-6">
        <Link href="/" className="transition-opacity hover:opacity-80">
          <Logo size={24} />
          <span className="sr-only">— home</span>
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="text-sm text-zinc-400 transition-colors hover:text-white"
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-5">
          <a
            href="/login"
            className="hidden text-sm text-zinc-300 transition-colors hover:text-white sm:inline"
          >
            Sign in
          </a>
          <DemoButton
            label="Explore demo"
            className="h-9 rounded-md bg-[#f4f4f0] px-4 text-[13px] font-medium text-black transition-colors hover:bg-white"
          />
        </div>
      </div>
    </header>
  );
}
