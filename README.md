<p align="center">
  <img src="public/brand/mark-512.png" alt="Olantis app icon" width="112" height="112">
</p>

<h1 align="center">Olantis</h1>

<p align="center">Your portfolios, beautifully simple.</p>

Olantis is a portfolio dashboard built with Next.js and backed by Neon Postgres. The Electron desktop app in this repository opens the same deployed application at `https://olantis.vercel.app`, so desktop and web share the same routes, sign-in, demo experience, API, and user data. Its frameless desktop window has an integrated draggable toolbar, page navigation controls, window buttons, and the Olantis app icon.

## Requirements

- Node.js 24+
- npm
- A local `.env.local` for running the Next.js app (see the project setup notes in `AGENTS.md`)

## Run the web app

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Run the Electron app locally

```bash
npm run electron:dev
```

This starts the local Next.js server on port 3000, waits for it to become ready, then opens it in Electron. Close the Electron window to stop the development server. The desktop app uses the same `.env.local` and backend as the web app; local WorkOS redirect URLs should point to `http://localhost:3000/callback`.

Try the full unauthenticated flow with **Try demo**. To test WorkOS sign-in, configure valid local WorkOS and database environment variables first. Electron keeps its own persistent session, separate from your regular browser.

Sign-in runs inside the desktop window. WorkOS, AuthKit, and the identity providers AuthKit hands off to (Google, Microsoft, Apple, GitHub) are trusted in-app navigations in `electron/url-policy.cjs`, so the one-time sign-in cookie never has to cross into a browser that does not share the desktop session. Any other link opens in your default browser.

For a no-interaction local launch check, run `npm run electron:smoke`. It starts the same local Next.js server, opens the Electron window, checks that the Olantis landing page rendered, and exits with a pass/fail code.

### Measure startup

```bash
npm run bench:startup -- --url https://olantis.vercel.app --runs 8 --json .bench/startup.json
```

Each run launches the real app and reads the `OLANTIS-TRACE` marks `electron/main.cjs` emits, so the table covers process bootstrap, app ready, the title-bar window, and the embedded page (TTFB, DOM ready, first paint, the moment the splash is replaced, load) — all in milliseconds from the `electron.exe` spawn. `--fresh-profile` measures a first launch on a new machine, `--exe release/win-unpacked/Olantis.exe` measures the packaged app.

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

Installers are written to `release/` (Windows NSIS, macOS DMG/ZIP, Linux AppImage/DEB). The installed app opens the production Olantis site by default. Set `OLANTIS_ELECTRON_URL` only when launching Electron manually to point it at another deployment.

## Publish desktop installers

A push to `master` that touches the desktop shell (`electron/**`, the brand icons, the packaging config in `package.json`, or the electron scripts) runs the GitHub Actions workflow in `.github/workflows/electron-release.yml`. It builds Windows, macOS, and Linux installers and publishes them in a uniquely tagged GitHub Release. Web-only changes skip the workflow entirely, since the installed app already loads the deployed site; run the workflow manually from the Actions tab when you want a fresh installer anyway. The release app points to the same production web deployment, so web updates are reflected in desktop without shipping another installer.

The installed app never downloads or installs an update on its own. The sidebar's refresh control reads recent published GitHub releases, lists what changed with timestamps, and offers the matching installer only when the desktop shell itself changed since the installed build.

## Tracing (opt-in)

Olantis can export OpenTelemetry traces over OTLP/HTTP JSON to
[pulse-trace](https://pulse-trace.matthewtlharvey.workers.dev). Tracing is off by
default: with `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` unset, `src/instrumentation.ts`
returns before loading any OpenTelemetry package and the Electron main process
emits nothing.

| Variable | Example / default | Notes |
| --- | --- | --- |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `https://pulse-trace.matthewtlharvey.workers.dev/v1/traces` | Setting it enables server-side tracing. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/json` | Required; pulse-trace rejects protobuf/gRPC with `415`. |
| `OTEL_EXPORTER_OTLP_HEADERS` | `Authorization=Bearer ptk_…` | **Secret** ingest key. Server/Vercel env only; never `NEXT_PUBLIC_*` or committed. |
| `OTEL_SERVICE_NAME` | `olantis` | Node service name (`olantis-desktop` is the Electron default). |
| `OTEL_RESOURCE_ATTRIBUTES` | `deployment.environment=production,service.version=0.1.0` | Only `service.*` and `deployment.environment*` keys are kept. |
| `OTEL_EXPORTER_OTLP_COMPRESSION` | `gzip` | Optional; `none` by default. |
| `OTEL_TRACES_SAMPLER` / `OTEL_TRACES_SAMPLER_ARG` | `parentbased_traceidratio` / `1.0` | Standard OTel sampler env. |
| `OTEL_BSP_*` | e.g. `OTEL_BSP_MAX_EXPORT_BATCH_SIZE=512`, `OTEL_BSP_SCHEDULE_DELAY=5000` | Batch processor queue, batch size, delay and timeout. |
| `OTEL_SDK_DISABLED` | `true` | Hard off switch even when the endpoint is set. |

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
npm test
npm run lint
npm run typecheck
npm run build
```

## Pull requests

Work lands through PRs against `master`; CI in `.github/workflows/ci.yml` must be green before merging. Start from `.github/pull_request_template.md`.

UI changes ship with screenshots in the PR body — before/after for a changed screen, after-only for something new, captured at 1440×900 (plus 390×844 when small screens change) with the demo workspace loaded. It is the fastest way for a reviewer to see the change actually renders. Screenshots are attached to the PR and hosted by GitHub (`gh pr edit --attach`, or drag them into the body); they are never committed, and `docs/screenshots/` only holds curated references linked from a document.
