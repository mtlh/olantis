# Pulse audits

Olantis is gated by [Pulse](https://github.com/mtlh/pulse-audit)
(`@mtlh/pulse-audit`, pinned to **0.4.0** in `package.json` scripts and in
`.github/workflows/pulse-*.yml`). The committed `.pulse.json` is the canonical
config: budgets, production URLs and audit concurrency live there and nowhere
else, and it is never rewritten. It sets `"concurrency": 1` (Pulse's default is
`2`) so page targets are audited sequentially in one Chrome session, and gives
`dashboard-signed-in` wider LCP/FCP tolerance than the global budgets for the
reason documented in [CI timing determinism](#ci-timing-determinism). CI
derives `.pulse-web.json` from it, inheriting those settings, dropping the probe
action and rewriting every web target to the local preview origin
(`PULSE_BASE_URL`), so audit logs, reports and baseline keys describe the local
stack; `--base-url` keeps the fetch origin aligned. Baseline artifacts recorded
with the old canonical production URLs are localized on download.

## What runs

| Action                     | Kind  | Measures                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landing`                  | page  | Lighthouse on `/` (canonical URL `https://olantis.vercel.app/`)                                                                                                                                                                                                                                                                                                                           |
| `dashboard-signed-in`      | page  | Lighthouse on `/dashboard` with the demo-session cookie, guarded by `expect { finalPath: /dashboard, notFinalPath: /login, status: 200 }` so a sign-in redirect can never audit the login page and pass                                                                                                                                                                                   |
| `dashboard-sidebar-search` | ui    | Desktop Chrome: wait for the hydrated sidebar search input (`[data-search-ready]`, set by the sidebar's ref callback at hydration — the SSR input exists earlier but typing into it is lost to the controlled-value reset), fill it with `VWRP`, wait for the clear-search button (`sidebarReady` / `searchFilled` / `searchApplied`, plus `navigation` and whole-interaction `duration`) |
| `olantis-electron`         | probe | Launches the real Electron shell (`electron/`) at `${PULSE_BASE_URL}` with `OLANTIS_STARTUP_TRACE=1` and budgets the `OLANTIS-TRACE` milestones (`windowVisible`, `viewLoading`, `domReady`, `revealed`, `loadComplete`, `loadingToReveal`) — the same marks `bench:startup` reads                                                                                                        |

Reports land in `.pulse/` (`report.html`, `report.json`). Nothing in `.pulse/`
is committed: the CI baseline is the **`pulse-baseline` workflow artifact**
recorded from `master`, and local runs create `.pulse/baseline.json` on
demand (covered by `.gitignore`). CI audits the web targets with a generated
`.pulse-web.json` (also gitignored) that removes the probe action and rewrites
the web target URLs to the local preview origin while keeping every budget
unchanged.

## Environment

Nothing secret is committed. Pulse resolves these at run time:

| Variable                                        | What it is                                                                                                                                                                                                                                                      | Required for                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `PULSE_BASE_URL`                                | Origin the local production preview serves, e.g. `http://127.0.0.1:4173`. CI also uses it to localize the derived `.pulse-web.json` targets and downloaded baseline keys, and the Electron probe loads it (`OLANTIS_ELECTRON_URL` is `${PULSE_BASE_URL}`).      | `olantis-electron`, local preview workflows       |
| `PULSE_OLANTIS_DEMO_VALUE`                      | Value (not the `name=`) of the signed `olantis_demo` cookie. A bare `olantis_demo=1` is rejected; the cookie must be minted by `GET /api/demo`, which signs it and seeds its own isolated demo tenant.                                                          | `dashboard-signed-in`, `dashboard-sidebar-search` |
| `PULSE_ELECTRON_BINARY`                         | Path to the Electron binary (`electron/node_modules/electron/dist/electron.exe` on Windows)                                                                                                                                                                     | `olantis-electron`                                |
| `PULSE_OLANTIS_ELECTRON_DIR`                    | Path to the `electron/` directory used as the probe working directory                                                                                                                                                                                           | `olantis-electron`                                |
| `DATABASE_URL`                                  | Postgres connection string for the demo tenant seed and workspace bootstrap. CI uses a literal local URL pointing at the ephemeral `postgres:17` service container (`postgresql://postgres:postgres@127.0.0.1:5432/olantis`); no repository secret is required. | local preview / CI audits                         |
| `DB_DRIVER`                                     | Set to `pg` to use the `pg` wire-protocol adapter (`src/lib/db/local-pg.ts`) for the local Postgres container instead of the Neon HTTP driver. CI sets it; production/Neon leaves it unset.                                                                     | local preview / CI audits                         |
| `DEMO_COOKIE_SECRET` / `WORKOS_COOKIE_PASSWORD` | Signing key for the demo cookie (falls back to `WORKOS_COOKIE_PASSWORD`, both >=16/32 chars). The CI preview uses placeholder values because it never contacts WorkOS; locally `.env.local` supplies the real ones.                                             | local preview / CI audits                         |

Mint a demo cookie locally from the running preview (the value is printed
nowhere; it goes straight into the environment for the current shell):

```powershell
# with `npm run start -- --hostname 127.0.0.1 --port 4173` already running:
$headers = curl.exe -s -i "http://127.0.0.1:4173/api/demo?warm=1"
$env:PULSE_OLANTIS_DEMO_VALUE = (($headers -split "`n" | Where-Object { $_ -match 'olantis_demo=([^;]+)' } | Select-Object -First 1) -replace '.*olantis_demo=', '').Trim()
$env:PULSE_BASE_URL = "http://127.0.0.1:4173"
$env:PULSE_ELECTRON_BINARY = "$PWD\electron\node_modules\electron\dist\electron.exe"
$env:PULSE_OLANTIS_ELECTRON_DIR = "$PWD\electron"
```

CI does the equivalent mint inside the workflow (`node scripts/pulse-demo-cookie.mjs`
starts the local production preview, calls `/api/demo?warm=1`, masks the cookie
and writes it to `$GITHUB_ENV`, then stops that preview before the audit's own
`--start` preview). CI starts an ephemeral `postgres:17` service container on
`127.0.0.1:5432`, creates the schema with `node scripts/pulse-db-setup.mjs`
(which applies the committed `scripts/pulse-schema.sql` generated by
`drizzle-kit export`), and sets `DB_DRIVER=pg` so `getDb()` uses the `pg`
adapter instead of the Neon HTTP driver. There is no database secret, so fork
PRs run the same full audit instead of failing the intended-page guard. The
WorkOS proxy requires placeholder `WORKOS_CLIENT_ID`, `WORKOS_REDIRECT_URI`,
`NEXT_PUBLIC_WORKOS_REDIRECT_URI` and `WORKOS_COOKIE_PASSWORD` values, which
are committed in the workflows because they never leave the local preview.
`npm --prefix electron ci` is required locally before the probe can launch the
shell.

## Commands

```bash
npm run pulse:doctor     # node, Chrome, config, baseline, URL reachability
# Production smoke check (as-is, absolute budgets only; PULSE_BASE_URL only
# points the Electron probe at the same production origin):
PULSE_BASE_URL=https://olantis.vercel.app npm run pulse
# Local web-only audit of a production build (no Electron probe):
npm run build
PULSE_BASE_URL=http://127.0.0.1:4173 node scripts/pulse-web-config.mjs
PULSE_BASE_URL=http://127.0.0.1:4173 npx --yes @mtlh/pulse-audit@0.4.0 audit \
  -c .pulse-web.json --base-url "$PULSE_BASE_URL" \
  --start "npm run start -- --hostname 127.0.0.1 --port 4173" \
  --wait-for "$PULSE_BASE_URL/"
```

`npm run pulse:baseline` audits the committed `.pulse.json` as-is and writes
`.pulse/baseline.json` locally (gitignored). It is a developer convenience,
never a committed source of truth: CI baselines come only from the
`pulse-baseline` workflow artifact.

## CI

### CI timing determinism

On the shared 2-vCPU `ubuntu-latest` runners, `/dashboard` LCP/FCP is bimodal
on identical builds: ~0.80–0.85 s (fast) vs ~1.26–1.30 s (slow, with extra
300 ms+ long tasks in the Next/React runtime chunk under simulated mobile CPU
throttling). `/` stays near ~910 ms with a ~10 ms spread. The slow mode is
runner CPU contention, not an application regression; whichever mode the
baseline capture and the PR audit each land in can flip the PR gate by ~+59%,
even with sequential page audits (`concurrency: 1`) and a full Lighthouse
warm-up.

Two settings keep the gate deterministic across that runner-noise band:

- `"concurrency": 1` removes self-inflicted contention between the `/` and
  `/dashboard` Lighthouse lanes (Pulse's README recommends this on small CI
  runners).
- `dashboard-signed-in` overrides the global `lcp` / `fcp` budgets with
  `"max": "1.4s"` / `"1.5s"` and `"regression": 70`. Both modes pass, while a
  real regression past ~1.3–1.4 s still fails. `/` keeps the strict global
  budgets (`lcp` max `1.3s`, `fcp` max `1.4s`, `regression: 20`) because its
  measurements are tight.

Re-run `pulse-baseline` on `master` after changing either setting so the stored
baseline is captured under the same config as PR gates.

### Baseline (`.github/workflows/pulse-baseline.yml`)

Runs on pushes to `master` and `workflow_dispatch`. It is the **only baseline
writer**: downloads the previous successful `master` baseline first and
localizes any legacy canonical-URL keys to the local preview origin (so the
report and step summary track the benchmark delta across merges), builds
`master`'s production bundle, serves it locally against the ephemeral
`postgres:17` service container with `--start` / `--wait-for`, seeds the demo
tenant from the local `/api/demo?warm=1`, audits the local web targets from the
derived `.pulse-web.json` with `--base-url` + `--update-baseline --fail-on none`,
and uploads `.pulse/baseline.json` as the `pulse-baseline` artifact (90-day
retention). It inherits `concurrency: 1` and budget overrides from
`.pulse-web.json`; re-run this workflow on `master` after any config change so
the baseline is recorded under the same conditions as the PR gate. It is a capture, never a gate. An
audit that cannot run exits 2 and uploads nothing, leaving the previous
artifact in place.

The bootstrap ordering matters: a PR cannot download an artifact `master` has
not produced yet. Land this workflow first, run it once on `master` (push or
Actions → Pulse baseline → Run workflow) so `pulse-baseline` exists, then land
the PR workflow.

### PR gate (`.github/workflows/pulse-pr.yml`)

Runs on `pull_request` with `contents: read` and `actions: read`. It downloads
the latest successful `pulse-baseline` run from `master` (failing fast before
install/build if none exists), localizes legacy canonical baseline keys to the
local preview origin, starts the ephemeral Postgres service container, builds
the PR's production bundle, serves it locally, seeds the demo tenant, and
audits the local web targets from the derived `.pulse-web.json` (including
`concurrency: 1` and the dashboard budget overrides) with:

```
--base-url "$PULSE_BASE_URL" --require-baseline \
--start "npm run start -- --hostname 127.0.0.1 --port 4173" \
--wait-for "$PULSE_BASE_URL/" --summary "$GITHUB_STEP_SUMMARY" --github-output
```

There is no `--update-baseline` and no `--no-fail`: regressions and new
accessibility debt fail the check, and `--require-baseline` exits 2 before
Chrome starts when a target is missing or incomparable. `report.html` uploads
with `if: always()`. A PR that adds a new target to `.pulse.json` fails with
`--require-baseline` until the baseline workflow is re-run on `master` after
merge.

### Electron manual check (`.github/workflows/pulse-electron.yml`)

The Electron probe needs an interactive desktop, so it is not part of the
ubuntu web baseline/gate. Actions → Pulse (Electron, manual) → Run workflow
builds the current `master` (or dispatched ref) on `windows-latest`, builds the
Electron binary from the checkout, serves the production web build locally and
audits the probe action from a derived `.pulse-electron.json` (the canonical
`.pulse.json` with only the probe action kept) with `--base-url` and
`--start`/`--wait-for`. The web pages/UI action are gated by the ubuntu
baseline/PR workflows; the Windows runner only checks the probe, and it has no
baseline artifact, so it gates absolute budgets only. It never updates or
compares against the CI baseline.

CI does not audit deployed production: `pulse-baseline.yml` and `pulse-pr.yml`
both compare local production builds on the full local stack (ephemeral
Postgres + local preview + local target URLs) in the same environment. If you
need an ad-hoc production smoke check, run the committed `.pulse.json` as-is
without `--base-url` and gate absolute budgets only. Do not compare it against
the CI baseline artifact: production is a different environment and is not the
PR gate.
