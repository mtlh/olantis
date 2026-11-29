import Link from "next/link";
import { Logo } from "@/components/Logo";
import "./shell.css";

/**
 * Any URL that is not a route. It renders inside the root layout, which ships
 * no stylesheet of its own, so this page imports the shell entry: the base
 * tokens plus the classes it and the layout use.
 */
export default function NotFound() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center gap-7 px-6 text-center"
    >
      <Logo size={32} />
      <div>
        <p className="text-[11px] uppercase tracking-[0.13em] text-zinc-500">404</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white">
          This page could not be found.
        </h1>
      </div>
      <Link
        href="/"
        className="rounded-full border border-white/15 px-5 py-2.5 text-[13px] text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
      >
        Back to Olantis
      </Link>
    </main>
  );
}
