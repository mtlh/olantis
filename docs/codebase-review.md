# Olantis codebase review — structure & streamlining

_Repo snapshot: `96e0aaf` (master), 22 Dec 2026._

> **Implementation status:** every prioritised item below has been implemented and merged — see [Implementation status](#implementation-status) at the end.

## Size & activity

| Area             | Files |  Lines |
| ---------------- | ----: | -----: |
| `src/components` |    96 | 26,100 |
| `src/lib`        |    56 | 13,095 |
| `tests`          |    41 |  8,287 |
| `src/app`        |    44 |  4,865 |
| `electron`       |    18 |  2,882 |
| `scripts`        |    27 |  2,736 |

- 22 API route files exposing 35 handlers; 9 DB tables; 27 `dynamic()` imports in `Dashboard.tsx`.
- ~617 commits since 2026-09-01, concentrated in `Sidebar.tsx` (95), `Dashboard.tsx` (92), `StockDetail.tsx` (37), `api/demo/route.ts` (34), `store.ts` (34), `Settings.tsx` (29), `bootstrap.ts` (29), `electron/main.cjs` (28), `api/cron/refresh` (27).

## 1. System context

```
 Web browser ───────▶ ┌──────────────────────────────┐ ──▶ WorkOS AuthKit
 Electron shell ────▶ │ Vercel · Next.js 16 App Router│     (login / callback)
 (loads prod URL)     │ proxy.ts = authkitProxy()     │
                      └──────────────┬───────────────┘
                                     │
              ┌──────────────────────┼────────────────────────┐
              ▼                      ▼                        ▼
   loadWorkspaceBootstrap       /api/* routes          /api/cron/refresh
   (RSC, every workspace page)  (35 handlers)          (06:00 UTC daily)
              │                      │                        │
              └──────────────────────┴────────────────────────┘
                                     ▼
                      Neon Postgres via Drizzle (HTTP)
                                     ▲
                               Yahoo Finance (cached)
```

- Same deployed Next app serves web and Electron; Electron is a thin shell (`electron/main.cjs` + preloads, URL policy, window state, release feed, telemetry).
- Auth is per-request `getUserId()`: signed demo cookie first (`demo:<sessionId>` tenant), otherwise WorkOS `withAuth()`.
- Only `api/version` and `api/cron` (secret-guarded) skip the auth proxy.

## 2. Workspace render & data flow (current)

```
GET /dashboard | /goals | /watchlist | /performance | /retirement | /settings | /dashboards
  └─ proxy.ts (authkitProxy)
     └─ (workspace)/layout.tsx → AuthenticatedDashboardLayout (server)
          ├─ resolve user (demo cookie │ WorkOS │ redirect /login)
          ├─ loadWorkspaceBootstrap(userId)
          │    one db.batch() of 10 queries + fx, then server-side:
          │    • all total snapshots + ALL holding snapshots (windowed)
          │    • moverChanges (1M/3M/1Y/MAX) + flow-adjusted total returns
          │    • demo tenants: repair/rebuild history inline or in after()
          └─ <ToastProvider><WorkspaceDataProvider><Dashboard isDemo/></...>
               └─ Dashboard.tsx (client, 2,705 lines)
                    ├─ section derived from usePathname()
                    ├─ 30+ hooks/state/dialogs, 27 dynamic imports + skeletons
                    ├─ <Sidebar/> (3,307 lines) + section view
                    └─ after paint: /api/snapshots, /api/snapshots/backfill,
                       visibility refetch, snapshot POST debounce, etc.
```

Important quirk: **every `(workspace)/*/page.tsx` returns `null`** (only `metadata`). All rendering happens in the layout's `<Dashboard>`, which switches on `usePathname()`. That means:

- Next cannot code-split per route on the server; `Dashboard.tsx` dynamically imports 27 views and hand-writes ~900 lines of loading skeletons.
- Route matching lives in two places: `Dashboard.tsx` pathname branching and `src/lib/spaces.ts`.

## 3. Domain model

```
accounts 1──* providers 1──* portfolios 1──* holdings
   │             │               │               │
   └─────────────┴───────────────┴── direct holdings (portfolioId null)
                                                   │
   transactions *── holdings / portfolios (ledger) │
   snapshots (userId,date)   portfolio_snapshots   holding_snapshots (origin: recorded|backfilled)
   fx_rates   benchmark_daily   quote_daily
   user_settings   retirement_plans   watchlist_items   goals   dashboards (widgets jsonb)
```

## 4. Streamlining opportunities (prioritized)

### P0 — Unify the client data layer

`src/lib/store.ts` (1,159 lines) has 5 independent collection hooks (`useAccounts`, `useProviders`, `usePortfolios`, `useHoldings`, `useSettings`) plus `useSnapshots`, `useTransactions`, `useDashboards`. Every call site owns its own `useState` copy seeded from bootstrap, so cross-view sync needs four separate broadcast overlays:

- `applyWorkspaceOrder` (sort order)
- `applyWorkspacePatch` (name/color/icon)
- `settingsOverlay`
- `goals-store.ts` and `watchlist-store.ts` (more ad-hoc external stores)

Plus duplicate refetch paths after mutations and legacy `useEffect`s. Replace with **one normalized external store** (already the repo's preferred `useSyncExternalStore` pattern) holding accounts/providers/portfolios/holdings/settings/goals/etc.; hooks become selectors; mutations update the store once optimistically and reconcile. This is the highest-leverage change and removes a whole class of stale-view bugs.

### P0 — Split the god components and make routes real

- `Dashboard.tsx` (2,705 lines): extract `DashboardDialogs`, all `*Fallback` skeletons (or a `skeletons.tsx` module), section view switch, and per-section containers. It takes 30+ hooks and 40+ props to `Sidebar`.
- `Sidebar.tsx` (3,307 lines, 6 `useEffect`s): split into rail/dock, account tree, contextual panels wiring, mobile drawer, inline dialogs/forms.
- Render each section from its own `page.tsx` (inside a shared shell layout) instead of returning `null` and branching on `usePathname()` — restores route-level bundles, server components and removes duplicate route matching.
- `Settings.tsx` (1,244 lines) similarly split by category.

### P1 — API route conventions

22 route files repeat: `getUserId()` → `if (!userId) return …` → parse body → hand validation → `Response.json({error})`. Some routes use `serverError()` (`api-error.ts`), others (accounts/providers/portfolios) don't. Introduce:

- `withUser(handler)` wrapper (401/empty defaults, optional rate limit, `withTelemetryFlush`),
- shared `apiFetch` client helper (currently duplicated `api()` in store.ts and `postRetirement` etc.),
- consistent error/status shapes and validation helpers (`validation.ts` already exists).
  This shrinks most routes substantially and prevents ownership/error-handling drift.

### P1 — Slim the bootstrap

`loadWorkspaceBootstrap` reads the user's **entire** `snapshots` and `holding_snapshots` history and computes `moverChanges` + returns on every workspace route — even `/settings` or `/watchlist`. `workspaceDataNeeds()` only gates follow-up client fetches. Also demo-repair logic is embedded in the generic bootstrap path. Recommend:

- route-scoped bootstrap (or at least skip snapshots/movers for sections that don't use them),
- precompute/cached summary table or SQL aggregation for movers instead of shipping raw rows,
- move demo repair into a dedicated `demo` service.

### P1 — De-duplicate twin UI & helpers

- `GoalPanel` vs `GoalsSidebarPanel`: duplicated `sortGoals`, date formatting, goal math (`goal-focus`, shared store exist but helpers duplicated).
- `WatchlistPanel` vs `WatchlistSidebarPanel`, `RetirementPanel` vs `RetirementSidebarPanel`/`RetirementIncomeBreakdown`, `Account/Provider/Portfolio/IndividualDashboard` share layout patterns.
- Extract shared formatting/stat helpers into `src/lib/` and a small shared presentational layer.

### P2 — Hygiene

- Unused: `src/components/ui/separator.tsx`, `src/components/ui/textarea.tsx`; `@deprecated` props in `MetricStrip.tsx`, `AllocationCard.tsx`.
- `package.json`: `shadcn`, `tw-animate-css` (not imported; `base.css` reimplements needed bits), `sharp` (icon script only), `pg` (CI/local adapter only), `dotenv` (scripts) belong in `devDependencies` or can go. 7 `@opentelemetry/*` runtime deps feed the 1,062-line opt-in `telemetry.ts`; consider isolating it.
- 3 `eslint-disable` in `store.ts` and `as unknown as` tuple casts in `bootstrap.ts` / `api/holdings` / `api/demo` hide type drift; `AuthenticatedDashboardLayout` matches a WorkOS error by string and shows a dev "Restart dev server" card — cleanup.
- **Docs drift**: `AGENTS.md` is stale — Next version (16.4.6 vs ^16.5.1), WorkOS (4.6.3 vs ^4.6.4), says "No middleware file" (now `src/proxy.ts`), route list omits `/goals`, `/performance`, `/retirement`, `/settings`, `/watchlist`. README is current. Update `AGENTS.md`.

### P2 — Tests

41 files / 8,287 lines, mostly pure lib + Electron logic; no React or API-route tests. `ownership.ts` (security-critical), `quote-cache`, `sidebar-layout`, stores/hooks, `telemetry-route`, `utils` have no direct tests. `package.json` `test` lists 41 files literally — switch to Node's `--test` auto-discovery (or a glob) so new tests can't be missed, and add route integration tests using the existing `local-pg` adapter.

## 5. Target shape

```
(workspace)/layout.tsx        server: auth + scoped bootstrap + shell
  └─ pages/<section>/page.tsx server-rendered section content, own data needs
  └─ WorkspaceStore (client)  one normalized cache · selectors · optimistic mutations
  └─ Sidebar/ split           rail · tree · contextual panels · mobile drawer
  └─ API: withUser → service/validation → Drizzle
```

## Strengths to preserve

Ownership-scoped queries (`lib/ownership.ts`), generic server error masking (`lib/api-error.ts`), signed per-session demo isolation, security headers, lazy OpenTelemetry, the disciplined ESLint contract, and the existing pure-logic tests + Electron tests.

## Implementation status

All items from this review shipped as small, independently verified PRs against `master` on 22 Dec 2026:

| PR   | Change                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #284 | Added this review; refreshed `AGENTS.md` drift (versions, routes, `src/proxy.ts`).                                                                                                                                                              |
| #287 | Test runner auto-discovers `tests/**/*.test.*`; added `utils`, `sidebar-layout`, quote-cache entry tests.                                                                                                                                       |
| #285 | Removed unused `ui/separator.tsx` + `ui/textarea.tsx` and deprecated props; dropped `tw-animate-css`; moved `shadcn`/`dotenv` to devDependencies (`sharp` kept runtime: imported by `lib/logo-image.ts`).                                       |
| #286 | Deduped goal/retirement/watchlist helpers into `lib/goals.ts`, `lib/watchlist-ui.ts`, shared format helpers + tests.                                                                                                                            |
| #288 | `withUser` route wrapper (`lib/api-route.ts` / `lib/api-response.ts`), consistent `serverError` masking, shared `apiFetch`/`apiJson` client (`lib/api-client.ts`), tests.                                                                       |
| #289 | Unified per-provider workspace store (`workspace-store.ts` / `workspace-store-core.ts`), removed order/patch/settings overlays and `goals-store.ts`, SSR-safe `useState` store instance, tests.                                                 |
| #290 | Real workspace route pages under a persistent `WorkspaceShell`; `Dashboard.tsx` (2.7k lines) split into shell, state hook, fallbacks, lazy imports, dialogs and section views.                                                                  |
| #291 | `Sidebar.tsx` 3,304 → 588 lines: rail, tree, panels, dialogs, mobile split into `components/sidebar/*`; pure tree helpers + tests; legacy effects reduced.                                                                                      |
| #292 | Route-scoped SQL-windowed bootstrap (section needs matrix via overwritten proxy pathname header), extracted `lib/demo-bootstrap.ts`, removed auth error-string match/dev card, honest bootstrap typing, tests.                                  |
| #293 | `useWorkspaceState` split into four workspace hooks; all `as unknown as` casts in `src` removed; store.ts `eslint-disable`s removed via `useEffectEvent`; ownership predicate security tests with `drizzle.mock`; `yahoo-parse` guards + tests. |

Test suite grew from 41 files / 350 tests to 417 tests, all pure-logic + ownership/parse coverage; `npm run check` + `npm run build` green on every PR.

**Deliberately left / follow-ups:**

- `pg` stays in `dependencies`: `lib/db/index.ts` statically imports the `DB_DRIVER=pg` adapter (`lib/local-pg.ts`) used by Pulse CI.
- `@opentelemetry/*` deps and `lib/telemetry.ts` remain opt-in/lazy; isolating the exporter into a subfolder is optional tidy-up, no runtime cost when tracing is unset.
- `electron/main.cjs` remains a single ~990-line main process file (lower priority than the web hot spots).
- No DB-backed route integration tests yet (the `local-pg` adapter is the hook if wanted).
- Pulse's mobile dashboard LCP bimodality (~0.82s vs ~1.27s on identical builds) came from `src/app/(workspace)/loading.tsx` wrapping `AuthenticatedDashboardLayout` in a route-level Suspense boundary, which streamed the dashboard in a hidden React template that swapped in only after hydration scripts ran; the loading file was removed so the layout awaits bootstrap and emits the real dashboard HTML directly. Re-run the `pulse-baseline` workflow on `master` after merge so the baseline reflects the direct-render behavior.
