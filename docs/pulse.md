# Pulse audits

Olantis is gated by [Pulse](https://github.com/mtlh/pulse-audit)
(`@mtlh/pulse-audit`, pinned to 0.3.0 in `package.json` scripts and in
`.github/workflows/pulse.yml`). The config is `.pulse.json`; budgets live
there and nowhere else.

## What runs

| Action | Kind | Measures |
| --- | --- | --- |
| `landing` | page | Lighthouse on `https://olantis.vercel.app/` |
| `dashboard-signed-in` | page | Lighthouse on `/dashboard` with the demo-session cookie, guarded by `expect { finalPath: /dashboard, notFinalPath: /login, status: 200 }` so a sign-in redirect can never audit the login page and pass |
| `dashboard-sidebar-search` | ui | Desktop Chrome: wait for the hydrated sidebar search input (`[data-search-ready]`, set by the sidebar's ref callback at hydration — the SSR input exists earlier but typing into it is lost to the controlled-value reset), fill it with `VWRP`, wait for the clear-search button (`sidebarReady` / `searchFilled` / `searchApplied`, plus `navigation` and whole-interaction `duration`) |
| `olantis-electron` | probe | Launches the real Electron shell (`electron/`) with `OLANTIS_STARTUP_TRACE=1` and budgets the `OLANTIS-TRACE` milestones (`windowVisible`, `viewLoading`, `domReady`, `revealed`, `loadComplete`, `loadingToReveal`) — the same marks `bench:startup` reads |

Reports land in `.pulse/` (`report.html`, `report.json`). Only
`.pulse/baseline.json` is committed; the reports are CI artifacts and are
gitignored.

## Environment

Nothing secret is committed. Pulse resolves these at run time:

| Variable | What it is | Required for |
| --- | --- | --- |
| `PULSE_OLANTIS_DEMO_VALUE` | Value (not the `name=`) of the signed `olantis_demo` cookie. A bare `olantis_demo=1` is rejected by the deployed app; the cookie must be minted by `GET /api/demo`, which signs it and seeds its own isolated demo tenant. | `dashboard-signed-in`, `dashboard-sidebar-search` |
| `PULSE_ELECTRON_BINARY` | Path to the Electron binary (`electron/node_modules/electron/dist/electron.exe` on Windows) | `olantis-electron` |
| `PULSE_OLANTIS_ELECTRON_DIR` | Path to the `electron/` directory used as the probe working directory | `olantis-electron` |

Mint a demo cookie locally (the value is printed nowhere; it goes straight
into the environment for the current shell):

```powershell
$headers = curl.exe -s -i "https://olantis.vercel.app/api/demo?warm=1"
$env:PULSE_OLANTIS_DEMO_VALUE = (($headers -split "`n" | Where-Object { $_ -match 'olantis_demo=([^;]+)' } | Select-Object -First 1) -replace '.*olantis_demo=', '').Trim()
$env:PULSE_ELECTRON_BINARY = "$PWD\electron\node_modules\electron\dist\electron.exe"
$env:PULSE_OLANTIS_ELECTRON_DIR = "$PWD\electron"
```

CI does the equivalent mint inside the workflow (masked, via `$GITHUB_ENV`),
so **no repository secrets or variables are needed** for the Pulse workflow.
`npm --prefix electron ci` is required locally before the probe can launch
the shell.

## Commands

```bash
npm run pulse:doctor     # node, Chrome, config, baseline, URL reachability
npm run pulse            # audit against the committed baseline
npm run pulse:baseline   # audit and re-seed .pulse/baseline.json (commit the result)
```

## CI

`.github/workflows/pulse.yml`:

- **PRs and pushes to `master`** first wait for the commit's Vercel
  deployment to report success (the audited production alias flips to a new
  deployment on every merge, and auditing through that flip measured the old
  deployment in the warm-up and the new cold one in the measured runs —
  dashboard LCP/FCP spiking ~44% over budget), then run `pulse doctor` and
  `pulse audit --summary $GITHUB_STEP_SUMMARY --github-output` on the
  landing page, the signed-in dashboard and the UI search action, compared
  against the committed `.pulse/baseline.json`, with the HTML report
  uploaded as an artifact. A failed audit is retried once after a 60s settle
  (a real regression fails both attempts). The electron probe action is
  excluded from this job (via a generated `.pulse-ci.json` copy): the ubuntu
  runners are headless, and Electron milestones taken against a virtual
  framebuffer do not mean what they mean on a real desktop.
- **Manually** (Actions → Pulse → Run workflow, `electron=true`) the full
  config — probe included — runs on a `windows-latest` runner, which has an
  interactive desktop. Tick `update_baseline` to also seed and download a
  fresh `baseline.json`; commit it after checking the numbers.

Because the 0.3.0 pin must exist on npm for `npx` to resolve it, a staged
(not-yet-approved) npm publish makes the doctor step fail with a 404 until
the release is approved and the workflow re-run. That failure is intended:
it is better to fail loudly than to gate on a floating tool version.
