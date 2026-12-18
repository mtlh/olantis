import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_COOKIE, demoUserId } from "@/lib/auth";
import { verifyDemoSessionToken } from "@/lib/demo-session";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { DemoButton } from "@/components/DemoButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/Logo";
import { LandingNav } from "@/components/LandingNav";
import "./landing.css";

/** The demo statement's curve across the year. Flat stroke, no fill. */
const CHART =
  "M0 92 C26 88 44 94 68 82 C92 70 110 78 136 66 C162 54 180 60 206 48 C232 36 250 40 276 28 C298 18 314 10 332 5";

const ACCOUNTS = [
  { name: "ISA", holding: "Global Tracker", value: "£42,800", delta: "+8.1%" },
  { name: "SIPP", holding: "S&P 500", value: "£18,200", delta: "+9.4%" },
  { name: "GIA", holding: "All-World", value: "£7,400", delta: "+3.2%" },
];

const PRINCIPLES = [
  {
    title: "One valuation, every account",
    copy: "ISA, pension and shares at the same closing prices, on the same day.",
  },
  {
    title: "Dashboards that stay put",
    copy: "Save the views you check. Find them unchanged next month.",
  },
  {
    title: "Your data stays yours",
    copy: "We read prices and record values. We never hold your money or your broker login.",
  },
];

export default async function Home() {
  const jar = await cookies();
  const demoSession = verifyDemoSessionToken(jar.get(DEMO_COOKIE)?.value);
  let user: { id: string; email?: string; firstName?: string | null } | null = null;
  if (demoSession)
    user = { id: demoUserId(demoSession), email: "demo@olantis.local", firstName: "Demo" };
  // No WorkOS session cookie means no signed-in user to resolve: skip the
  // AuthKit import (and its cold-start cost on the public landing path) and
  // render the anonymous page straight away. The redirect check below still
  // fires for the cookie-bearing requests that take the withAuth path.
  else if (jar.get("wos-session")) {
    try {
      const { withAuth } = await import("@workos-inc/authkit-nextjs");
      const auth = await withAuth({ ensureSignedIn: false });
      user = auth.user ?? null;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg.includes("isn't covered by the AuthKit")) throw e;
      const h = await headers();
      const c = await cookies();
      const hasSession = c.getAll().some((x) => x.name === "wos-session");
      if (hasSession) {
        return (
          <div className="min-h-screen flex items-center justify-center p-6">
            <Card className="glass-card max-w-lg w-full">
              <CardHeader>
                <CardTitle className="text-white">Restart dev server</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-zinc-400">
                  Proxy not covering /. Restart <code className="text-white">npm run dev</code>.
                </p>
                <pre className="text-xs mt-3 p-3 rounded-xl bg-black/50 text-zinc-300">
                  hasMiddleware: {String(Boolean(h.get("x-workos-middleware")))}
                </pre>
                <Link href="/" className={buttonVariants({ className: "mt-4" })}>
                  Retry
                </Link>
              </CardContent>
            </Card>
          </div>
        );
      }
    }
  }
  if (user) redirect("/dashboard");

  return (
    <div className="min-h-screen overflow-x-clip bg-[#0b0b0c] text-[#f4f4f0]">
      <LandingNav />

      <main id="main-content" className="mx-auto w-full max-w-6xl px-6">
        <section className="pt-14 lg:pt-20">
          <h1 className="rise text-[48px] leading-[0.98] font-semibold tracking-[-0.035em] text-[#f4f4f0] sm:text-[72px] lg:text-[88px]">
            Every account.
            <br />
            <span className="text-zinc-400">One statement.</span>
          </h1>

          <div
            className="rise mt-10 flex flex-wrap items-center gap-3"
            style={{ animationDelay: "80ms" }}
          >
            <DemoButton
              label="Explore the demo"
              className="h-11 rounded-md bg-[#f4f4f0] px-5 text-sm font-medium text-black transition-colors hover:bg-white"
            />
            <a
              href="/login"
              className="inline-flex h-11 items-center rounded-md border border-white/25 px-5 text-sm text-zinc-100 transition-colors hover:border-white/60 hover:text-white"
            >
              Sign in
            </a>
          </div>

          <p
            className="rise mt-4 max-w-[44ch] text-[15px] leading-relaxed text-zinc-300"
            style={{ animationDelay: "140ms" }}
          >
            Your ISA, pension and shares, valued daily at closing prices.
          </p>

          <section
            id="statement"
            aria-label="Demo statement"
            className="rise mt-14 w-full overflow-hidden rounded-lg border border-white/[0.12] bg-[#111113]"
            style={{ animationDelay: "200ms" }}
          >
            <div className="flex items-center justify-between border-b border-white/[0.12] px-6 py-3.5">
              <p className="text-[11px] font-medium tracking-[0.16em] text-zinc-300 uppercase">
                Demo statement
              </p>
              <p className="hidden text-[11px] tracking-[0.16em] text-zinc-400 uppercase sm:block">
                Sample data
              </p>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-6 py-5">
              <div>
                <p className="text-xs text-zinc-400">Total value, all accounts</p>
                <p className="mt-1 text-4xl font-semibold tracking-tight text-[#f4f4f0] tabular-nums">
                  £68,400
                </p>
              </div>
              <p className="text-lg font-medium text-emerald-400 tabular-nums">+£4,820 · +7.6%</p>
            </div>

            <div className="px-6 pb-1" aria-hidden>
              <svg viewBox="0 0 332 100" className="h-[88px] w-full" preserveAspectRatio="none">
                <path
                  d={CHART}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="2"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <div className="flex justify-between pb-3 text-[11px] text-zinc-400 tabular-nums">
                <span>Dec 2025</span>
                <span>Dec 2026</span>
              </div>
            </div>

            <table className="w-full border-t border-white/[0.12] text-sm">
              <caption className="sr-only">
                Demo accounts: ISA, SIPP and GIA with values and 12-month change
              </caption>
              <thead>
                <tr className="text-left text-[11px] tracking-[0.14em] text-zinc-400 uppercase">
                  <th scope="col" className="px-6 py-3 font-medium">
                    Account
                  </th>
                  <th scope="col" className="hidden py-3 font-medium sm:table-cell">
                    Holding
                  </th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">
                    Value
                  </th>
                  <th scope="col" className="px-6 py-3 pr-6 text-right font-medium">
                    12 months
                  </th>
                </tr>
              </thead>
              <tbody>
                {ACCOUNTS.map((a) => (
                  <tr key={a.name} className="border-t border-white/[0.09]">
                    <th scope="row" className="px-6 py-4 text-left font-medium text-[#f4f4f0]">
                      {a.name}
                    </th>
                    <td className="hidden py-4 text-zinc-300 sm:table-cell">{a.holding}</td>
                    <td className="px-6 py-4 text-right text-[#f4f4f0] tabular-nums">{a.value}</td>
                    <td className="px-6 py-4 pr-6 text-right text-emerald-400 tabular-nums">
                      {a.delta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </section>

        <section id="principles" className="mt-24 border-t border-white/[0.14] lg:mt-32">
          {PRINCIPLES.map((p, i) => (
            <div
              key={p.title}
              className="grid gap-2 border-b border-white/[0.12] py-8 md:grid-cols-12 md:gap-6"
            >
              <p className="text-sm text-zinc-400 tabular-nums md:col-span-2">
                {String(i + 1).padStart(2, "0")}
              </p>
              <h2 className="text-lg font-medium tracking-tight text-[#f4f4f0] md:col-span-4">
                {p.title}
              </h2>
              <p className="max-w-[54ch] text-sm leading-relaxed text-zinc-300 md:col-span-6">
                {p.copy}
              </p>
            </div>
          ))}
        </section>
      </main>

      <footer className="mt-24 border-t border-white/[0.14]">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-7">
          <Logo size={20} />
          <div className="flex items-center gap-6 text-sm">
            <a href="/api/demo" className="text-zinc-400 transition-colors hover:text-white">
              Live demo
            </a>
            <a href="/login" className="text-zinc-400 transition-colors hover:text-white">
              Sign in
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
