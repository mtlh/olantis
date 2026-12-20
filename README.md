<p align="center">
  <img src="public/brand/mark-512.png" alt="Olantis app icon" width="112" height="112">
</p>

<h1 align="center">Olantis</h1>

<p align="center"><strong>Your portfolios, beautifully simple.</strong></p>

<p align="center">
  <a href="https://olantis.vercel.app">Live app</a> ·
  <a href="https://olantis.vercel.app/api/demo">Try the demo</a> ·
  <a href="https://github.com/mtlh/olantis/releases">Desktop releases</a>
</p>

Olantis is a personal finance portfolio dashboard for your ISA, pension, and shares. Track every account in one place, valued daily at closing prices — one valuation, every account, on the same day. We read prices and record values; we never hold your money or your broker login.

The same deployed application runs on the web at [olantis.vercel.app](https://olantis.vercel.app) and in the Electron desktop app in this repository, so both share the same routes, sign-in, demo experience, API, and user data.

## Features

- **Accounts, providers, portfolios, holdings** — model your real setup (ISA, SIPP, GIA…) as accounts with providers and portfolios, and record holdings and trades against them.
- **Daily valuations** — prices refresh from Yahoo Finance on a daily 06:00 UTC Vercel Cron, with historical backfill so performance charts have a continuous series.
- **Performance vs benchmarks** — compare your history against market benchmarks, with trade markers on the chart.
- **Watchlist & search** — keep symbols you are considering alongside what you own.
- **Goals** — savings targets with progress toward a value and date.
- **Retirement projection** — project retirement income using versioned UK tax-year rules (State Pension, income tax bands, ISA and pension allowances, CGT), labelled by the tax year whose rules apply.
- **Custom dashboards** — save your own pages from widgets: overview, value chart, allocation, accounts, top holdings, goal progress, retirement income, price freshness, recent trades, and insights.
- **Demo workspace** — explore populated sample data with no sign-up via **Try demo**.
- **Web + desktop** — sign in with WorkOS AuthKit on the web, or in the Electron window (Google, Microsoft, Apple, GitHub). Desktop installers are published to [GitHub Releases](https://github.com/mtlh/olantis/releases); the app never updates itself silently — when the desktop shell changes, the in-app refresh control offers the matching installer.

## Tech stack

| Area        | Choices                                                     |
| ----------- | ----------------------------------------------------------- |
| App         | Next.js 16 (Turbopack) + React 19, TypeScript               |
| UI          | Tailwind CSS 4, shadcn + Base UI, Recharts, Lucide icons    |
| Data        | Neon Postgres (serverless) via Drizzle ORM                  |
| Auth        | WorkOS AuthKit                                              |
| Market data | Yahoo Finance (`yahoo-finance2`), daily Vercel Cron refresh |
| Desktop     | Electron (Windows NSIS, macOS DMG/ZIP, Linux AppImage/DEB)  |
| Hosting     | Vercel                                                      |

## Run the web app

Requirements: Node.js 24+ and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). To try the full unauthenticated flow without configuring anything, use **Try demo**; the demo workspace is seeded on demand. To test real sign-in locally, copy in a valid `.env.local` first (see below).

### Environment

Local variables live in `.env.local` (never commit real values):

| Variable                                                 | Purpose                                                                                   |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `WORKOS_CLIENT_ID`, `WORKOS_API_KEY`                     | WorkOS AuthKit credentials                                                                |
| `WORKOS_REDIRECT_URI`, `NEXT_PUBLIC_WORKOS_REDIRECT_URI` | `http://localhost:3000/callback` locally; `https://olantis.vercel.app/callback` on Vercel |
| `WORKOS_COOKIE_PASSWORD`                                 | 32+ character random secret for the session cookie                                        |
| `CRON_SECRET`                                            | Guards `/api/cron/refresh`                                                                |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED`                  | Neon pooled and direct Postgres URLs                                                      |
| `NEON_BRANCH`                                            | Neon branch name (e.g. `production`)                                                      |

## Run the Electron app locally

```bash
npm run electron:dev
```

This starts the local Next.js server on port 3000 (or reuses a server already listening there), waits for it to become ready, then opens it in a frameless Electron window with an integrated draggable toolbar, page navigation controls, and window buttons. Close the window to stop a development server this command started; an existing server is left alone. The desktop app uses the same `.env.local` and backend as the web app, with an isolated development profile under `.dev/electron-profile` (so it never collides with an installed Olantis window's single-instance lock) and its own persistent session.

Sign-in runs inside the desktop window: WorkOS, AuthKit, and the identity providers AuthKit hands off to (Google, Microsoft, Apple, GitHub) are trusted in-app navigations in `electron/url-policy.cjs`, so the one-time sign-in cookie never has to cross into a browser that does not share the desktop session. Any other link opens in your default browser.

For a no-interaction local launch check:

```bash
npm run electron:smoke
```

It starts the same local server, opens the Electron window, checks the Olantis landing page rendered, and exits with a pass/fail code.

### Agent and dev harness

Shortcuts for iterating on the web and desktop apps without hand-rolling servers, sign-ins, browser profiles, or screenshots:

```bash
npm run dev:setup      # new worktree: hardlink node_modules/electron node_modules from a matching checkout + copy .env.local
npm run electron:demo  # start/reuse :3000 and open Electron already signed into the demo workspace
npm run dev:clean      # remove .dev/ (profiles, cached demo session)

# Launch Electron with the demo workspace and expose Chrome DevTools Protocol on 9222
npm run electron:dev -- --demo --cdp

# Drive the web app headlessly (installed Chrome/Edge; actions run in the order given)
npm run dev:browser -- --demo --wait-for "[data-search-ready]" \
  --fill "input[aria-label='Search portfolios and holdings']" VWRP \
  --wait-for "[aria-label='Clear account search']" \
  --screenshot .screenshots/search.png

# Or drive an already-running Electron window over CDP
npm run dev:browser -- --cdp 9222 --eval "location.href" --screenshot .screenshots/electron.png
```

- `electron:dev` probes the lightweight `/api/version` route instead of `/`, so launching Electron never compiles the landing page it does not need. It also terminates the whole Next.js process tree it started when the window closes, leaving no orphaned server holding RAM. `--fresh-profile` wipes the dev profile; `--low-memory` disables GPU compositing (software rendering keeps the same pixels and cuts the Electron GPU process's memory, measured ~64 MB less private memory); `--cdp [port]` enables the DevTools protocol (also `--remote-debugging-port <port>`), only when unpackaged. `electron:demo` and `electron:smoke` use `--low-memory`.
- `electron:demo` / `electron:dev --demo` calls `GET /api/demo?warm=1` once and caches the signed demo cookie in `.dev/demo-session.json`, then injects it into the isolated Electron profile before the first navigation. It never goes through WorkOS, and packaged builds ignore the env vars behind it.
- `dev:browser` speaks the Chrome DevTools Protocol directly over Node's built-in WebSocket. It picks the system Chrome/Edge (override with `OLANTIS_BROWSER_PATH`), keeps one reusable `.dev/browser-profile` with a bounded cache, reuses the cached demo cookie, and kills the browser tree on exit. Actions: `--wait-for`, `--wait-text`, `--click`, `--fill <selector> <value>`, `--eval`, `--screenshot`, `--sleep`; options: `--size 1440x900`, `--full-page`, `--target <substring>` (for Electron's shell vs app page), `--timeout`, `--fresh-profile`.
- `dev:setup` hardlinks dependency files from a sibling worktree whose lockfile matches (`package-lock.json` / `electron/package-lock.json`), so each worktree has real file paths inside it (Turbopack rejects a junctioned `node_modules` pointing outside the project) without duplicating the files on disk. Falls back to `npm ci` when no matching sibling exists (`--no-install` to skip, `--source <dir>` to pick a checkout).

### Measure startup

```bash
npm run bench:startup -- --url https://olantis.vercel.app --runs 8 --json .bench/startup.json
```

Each run launches the real app and reads the `OLANTIS-TRACE` marks `electron/main.cjs` emits — process bootstrap, app ready, title-bar window, and the embedded page (TTFB, DOM ready, first paint, splash replaced, load), all in milliseconds from the `electron.exe` spawn. `--fresh-profile` measures a first launch on a new machine; `--exe release/win-unpacked/Olantis.exe` measures the packaged app.

To prove a change helps, measure the old and new main process in one session so machine drift lands on both:

```bash
git show HEAD:electron/main.cjs > electron/main.baseline.cjs
npm run bench:startup -- --runs 12 --app electron/main.baseline.cjs --compare electron/main.cjs
```

The run interleaves the two entries and prints a per-milestone delta. Delete the copied baseline afterwards.

## Build desktop installers

```bash
npm run electron:pack  # unpacked app for a quick local packaging check
npm run electron:dist  # installer for the current operating system
```

Installers are written to `release/` (Windows NSIS, macOS DMG/ZIP, Linux AppImage/DEB). The installed app opens the production Olantis site by default; set `OLANTIS_ELECTRON_URL` only when launching Electron manually to point it at another deployment.

## Publish desktop installers

A push to `master` that touches the desktop shell (`electron/**`, the brand icons, the packaging config in `package.json`, or the electron scripts) runs `.github/workflows/electron-release.yml`, which builds Windows, macOS, and Linux installers and publishes them in a uniquely tagged GitHub Release. Web-only changes skip the workflow entirely, since the installed app already loads the deployed site; run the workflow manually from the Actions tab when you want a fresh installer anyway.

## Tracing (opt-in)

Olantis can export OpenTelemetry traces over OTLP/HTTP JSON to
[pulse-trace](https://pulse-trace.matthewtlharvey.workers.dev). Tracing is off by
default: with `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` unset, `src/instrumentation.ts`
returns before loading any OpenTelemetry package and the Electron main process
emits nothing.

| Variable                                          | Example / default                                                         | Notes                                                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`              | `https://pulse-trace.matthewtlharvey.workers.dev/v1/traces`               | Setting it enables server-side tracing.                                                                                                                             |
| `OTEL_EXPORTER_OTLP_PROTOCOL`                     | `http/json`                                                               | Required; pulse-trace rejects protobuf/gRPC with `415`.                                                                                                             |
| `OTEL_EXPORTER_OTLP_HEADERS`                      | `Authorization=Bearer ptk_…`                                              | **Secret** ingest key. Server/Vercel env only; never `NEXT_PUBLIC_*` or committed.                                                                                  |
| `OTEL_SERVICE_NAME`                               | `olantis`                                                                 | Node service name (`olantis-desktop` is the Electron default).                                                                                                      |
| `OTEL_RESOURCE_ATTRIBUTES`                        | `deployment.environment=development,service.version=0.1.0`                | Only `service.*` and `deployment.environment*` keys are kept. `service.version` defaults to `0.1.0` and gets a `+<7-char commit sha>` suffix on Vercel (see below). |
| `OTEL_EXPORTER_OTLP_COMPRESSION`                  | `gzip`                                                                    | Optional; `none` by default.                                                                                                                                        |
| `OTEL_TRACES_SAMPLER` / `OTEL_TRACES_SAMPLER_ARG` | `parentbased_traceidratio` / `1.0`                                        | Standard OTel sampler env.                                                                                                                                          |
| `OTEL_BSP_*`                                      | e.g. `OTEL_BSP_MAX_EXPORT_BATCH_SIZE=128`, `OTEL_BSP_SCHEDULE_DELAY=5000` | Batch processor queue, batch size, delay and timeout. Keep export batches at 128 or lower for Workers Free.                                                         |
| `OTEL_SDK_DISABLED`                               | `true`                                                                    | Hard off switch even when the endpoint is set.                                                                                                                      |

Optional logo/profile probe misses (403/404, aborted parallel logo losers and
probe timeouts) are filtered from exported trace errors, and traces are not
exported until their root span settles (with a 60-second fallback for genuinely
rootless spans).

`service.version` is deployment-aware automatically so traces can be attributed
to the deployment that produced them:

1. The base version is the `service.version` value from
   `OTEL_RESOURCE_ATTRIBUTES`, or the package version (`0.1.0`) when omitted.
2. On Vercel, when `VERCEL_GIT_COMMIT_SHA` is a valid 7-40 character hex SHA,
   its lowercase first 7 characters are appended as build metadata, e.g.
   `0.1.0+41fee56` or `1.2.3+41fee56`. Existing build metadata is extended with
   `.` (`2.0.0+local.7` becomes `2.0.0+local.7.41fee56`).
3. If there is no valid commit SHA but `VERCEL_DEPLOYMENT_ID` matches a safe
   `dpl_<alphanumeric>` id, the fallback suffix is `dpl-<id>` (e.g.
   `0.1.0+dpl-AbC12345`). Any other or invalid value is ignored.
4. With no Vercel deployment metadata (local dev, tests, Electron) the base
   version is kept unchanged.

Only the deployment commit SHA / validated deployment id is read from the
environment; every `OTEL_RESOURCE_ATTRIBUTES` entry outside the allowlist is
still dropped.

Traces cover Next.js server spans (routes, renders, `fetch` calls to Yahoo
Finance, Neon and WorkOS), manual Yahoo Finance operation spans, and Electron
main-process startup/IPC/GitHub release-feed spans. API routes flush spans after
the response with `after()` so Vercel serverless functions do not freeze with a
buffered batch. The exporter only sends allowlisted attributes, strips URL
credentials/query strings/fragments, drops span events and status messages, and
never instruments browser code. Add these variables to the Vercel project
(Production/Preview) or local `.env.local`; never commit real keys.

## Checks

```bash
npm run check   # lint (warnings fail) + typecheck + format check + tests
npm run format  # rewrite with Prettier
npm run build
```

## Contributing

Work lands through PRs against `master`; CI in `.github/workflows/ci.yml` must be green before merging. Start from `.github/pull_request_template.md`. UI changes ship with screenshots in the PR body — before/after for a changed screen, after-only for something new, at 1440×900 (plus 390×844 when small screens change) with the demo workspace loaded. Screenshots are attached to the PR and hosted by GitHub (`gh pr edit --attach`, or drag them into the body); they are never committed, and `docs/screenshots/` only holds curated references linked from a document.
