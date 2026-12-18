# Plan: Retirement — projected income calculator

Status: **implemented 15 Dec 2026** (updated 17 Dec 2026: named plan profiles, see `contextual-sidebar.md`) (branch `feat/projected-retirement-income`) · Scope: new `/retirement` page + new custom-dashboard widget

> Decisions (15 Dec 2026): build **A (full page) + B (widget)**; name **Retirement** / widget
> **Retirement income**; State Pension **toggle, on by default**, at UK 2026/27 rates via a versioned
> ruleset (see §4 — no tax figures baked into the DB); assumptions **autosave**; target income in v1.
> C is documented only as the rejected alternative.

## 1. What it answers

One question, in one number:

> _"If I keep saving £600/mo, what income will my current portfolio support in retirement — in today's money?"_

Example used throughout the mockups (verified by monthly simulation):

| Input                                   | Value                                                                                                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current age → retire at → plan to       | 35 → 67 → 90                                                                                                                                               |
| Current pot (live workspace total)      | £84,250                                                                                                                                                    |
| Monthly contribution                    | £600                                                                                                                                                       |
| Assumed growth / inflation / withdrawal | 5.0% / 2.5% / 4.0% of pot at 67 per year                                                                                                                   |
| **Pot at 67**                           | **£983k nominal · £446k in today's money**                                                                                                                 |
| **Withdrawal income**                   | **£1,487/mo in today's money** (first month ≈ £3,276 nominal at 67, rising with inflation; at 4%/yr the pot outlasts 90 with ~£248k left in today's money) |
| Scenarios                               | Cautious 3.5% → £682k / £1,031/mo · Optimistic 6.5% → £1,442k / £2,180/mo                                                                                  |
| Gap insight                             | £2,500/mo target needs £1,310/mo → **+£710/mo**                                                                                                            |
| State Pension (toggle, on by default)   | +£1,046/mo today → £2,533/mo total (UK 2026/27 full new rate, §4)                                                                                          |

## 2. Design (chosen: A + B)

Follows the existing Olantis grammar exactly — no new visual language:

- **Page `/retirement`** mirrors Goals: `MetricStrip` hero band (Projected income / Pot at 67 / You have now / Lasts to) →
  chart panel + right-rail assumptions → "What would need to change?" insight rows → honesty footnote.
- **Chart**: Recharts area chart, today → retirement (accumulation) → plan-end age (drawdown), three scenario
  series (cautious dashed / expected solid+fill / optimistic). X-axis is **age**, not date. Y-axis in today's
  money toggleable to nominal. Vertical marker at retirement age. Reuses `ValueTimeChart` patterns/colours
  from `usePalette()`; colour only for data series, per `src/app/base.css` design rule.
- **Assumptions rail**: current age, retire-at age, plan-to age, monthly contribution, growth %, inflation %,
  withdrawal %/yr (default 4%), State Pension toggle + monthly amount, target income/mo (optional, drives the gap insight + widget %).
  Sliders + number inputs in sync (derived state, no `useEffect` syncing — lint contract).
- **Widget `retirement`** (design B): half-width, read-only summary (income/mo, % of target, pot at 67,
  lasts-to), links to `/retirement`. Added to `DASHBOARD_WIDGET_TYPES`/`DASHBOARD_WIDGETS` in
  `src/lib/dashboards.ts` (`defaultSize: "half"`) and rendered in `CustomDashboard.tsx` + creator dialog
  comes free from the catalogue. One per dashboard (existing `seenTypes` rule).
- **Nav**: new icon row in `Sidebar.tsx` tool row (expanded + rail), `Coins`/`Landmark`-style Lucide icon,
  between Goals and Settings. New `DashboardSection` member `"retirement"` in `Dashboard.tsx` +
  `src/app/(workspace)/retirement/page.tsx` (null page, shell renders — same as `/goals`).
- **Empty state**: no plan saved yet → assumptions rail prefilled with defaults (age 35/67/90, £0/mo,
  5%/2.5%, State Pension on at £998/mo) and a "Set up your projection" prompt; no chart until ages valid.
  No portfolio yet → hero metrics show `—` with "Add a portfolio to start from your real pot".
- **Mobile (390px)**: metrics stack 2-col (existing `MetricStrip` behaviour), chart full-width,
  assumptions move below chart as a panel. Screenshot required at 390×844 for the PR.

Rejected **C** (calculator-first split): faster, but breaks the Goals/Performance page grammar, buries
the accumulation→drawdown story, and duplicates what the assumptions rail in A already does live.

## 3. Model (`src/lib/retirement.ts`, pure + unit-tested)

Deterministic monthly simulation, no Monte Carlo in v1:

```
accumulate:  balance[m+1] = balance[m] × (1 + growth/12) + monthlyContribution   (to retire age)
drawdown:    withdraw `withdrawalRate` of the pot at retirement per year (today's money,
             uprated by inflation yearly); the pot may run out before plan-to age
             (lastsToAge) or have some left (potAtPlanAgeToday)
derived:     potAtRetirement (nominal + today's money), withdrawalIncome/mo,
             lastsToAge / leftover at plan-to age, requiredContribution for target income,
             scenario series for the chart (per year, per scenario)
```

Edge cases guarded: retire ≤ current age, plan-to ≤ retire, growth ≤ inflation, £0 pot + £0/mo,
target income unset. Assumptions validated server-side (ranges: ages 18–100, contribution £0–£100k/mo,
growth −5–15%, inflation 0–10%) — never trust the client sliders.

Explicit non-goals for v1: modelling tax on withdrawals/contributions by wrapper (ISA/SIPP/GIA),
salary growth, fees, sequence risk, employer matching, partner/household planning. The projection is
pre-tax aside from State Pension income itself. Footnote says so. Tax-relevant figures still live in
one versioned ruleset (§4) so wrapper-aware modelling becomes a model change, not a migration.

## 4. Persistence

One row per user, mirroring `goals`/`userSettings` precedent:

- New table `retirement_plans` in `src/lib/db/schema.ts`: `user_id` PK, `current_age`, `retire_age`,
  `plan_to_age`, `monthly_contribution`, `growth_rate`, `inflation_rate`, `target_income_monthly`
  (nullable), `include_state_pension` (int 0/1, default 1), `state_pension_monthly` (**nullable
  override** — null means "use the current ruleset amount"), `ruleset_version` (text, e.g.
  `"UK-2026-27"`), `updated_at`. Drizzle migration in `drizzle/` (check existing migration workflow
  before generating).
- `POST /api/retirement` (save, validated like `src/lib/validation.ts` patterns in `/api/goals`) —
  **autosave** on slider/input settle (debounced in event handler, no syncing effect) with a
  "Saved" hint like Settings.
- Read via the workspace bootstrap (`boot.retirementPlan` in `src/lib/bootstrap.ts`/`store.ts`):
  one row by primary key is cheap enough to ride the first payload, unlike the goals list, so the
  page/widget render correctly on first paint with no client fetch (and no syncing effect needed).
  `GET /api/retirement` still exists for direct reads/tests.
- `src/lib/demo-cleanup.ts`: delete the row with the rest of the demo workspace.
- Demo seed (`src/app/api/demo/route.ts`): seed a plan (35/67/90, £600/mo, target £2,500) so demo
  screenshots show the populated state the PR-screenshot rules require.

### UK ruleset — versioned in code, never baked into rows

Tax/benefit figures change every tax year, so they live in **one code module**, not in the DB and
not scattered through components:

`src/lib/retirement-rules.ts` — `RETIREMENT_RULESETS: Record<string, RetirementRuleset>` keyed by
tax year, plus `CURRENT_RULESET_VERSION = "UK-2026-27"`. A plan row stores only the version string
it was created under; the model resolves amounts through the ruleset. Rolling to a new tax year =
add one entry + bump the current pointer. **No migration, no stale £ amounts in stored rows.**
The UI labels the figure ("UK 2026/27 rules") so a pinned older plan is visibly on old rates.

UK-2026-27 snapshot (verified Dec 2026 against DWP/HMRC reporting):

| Figure                                        | 2026/27                                                            |
| --------------------------------------------- | ------------------------------------------------------------------ |
| Full new State Pension                        | £241.30/week = £12,547.60/yr ≈ **£1,046/mo** (£965.20 per 4 weeks) |
| State Pension age (ruleset assumption)        | 67 (rising 66→67 phased by DOB; 68 scheduled 2044–46)              |
| Personal Allowance                            | £12,570 (frozen)                                                   |
| Higher-rate threshold                         | £50,270                                                            |
| ISA allowance                                 | £20,000                                                            |
| Pension annual allowance / money-purchase AA  | £60,000 / £10,000                                                  |
| CGT annual exempt amount / dividend allowance | £3,000 / £500                                                      |

Only the State Pension figures feed the v1 maths (toggle on by default; starts at the ruleset
State Pension age, so retiring earlier shows the private pot bridging the gap). The rest are
recorded now so future wrapper-aware tax modelling (ISA vs SIPP vs GIA treatment per asset)
lands in the ruleset + model, not in a schema change. Caveat shown in UI: full amount needs
35 qualifying NI years (≥10 for any) — the toggle amount is editable per user via the nullable
override column.

## 5. Files touched

| Area                    | Files                                                                                                                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model + ruleset + tests | `src/lib/retirement.ts` (new), `src/lib/retirement-rules.ts` (new, versioned UK rulesets), `tests/` (new retirement tests — check existing test setup)                                                                      |
| DB/API                  | `src/lib/db/schema.ts`, `drizzle/*`, `src/app/api/retirement/route.ts` (new), `src/lib/demo-cleanup.ts`, `src/app/api/demo/route.ts`                                                                                        |
| Store/bootstrap         | `src/lib/store.ts`, `src/lib/bootstrap.ts` (`retirementPlan` field)                                                                                                                                                         |
| Page                    | `src/app/(workspace)/retirement/page.tsx` (new), `src/components/RetirementPanel.tsx` (new, dynamic-imported in `Dashboard.tsx` like `GoalPanel`), `src/components/dashboard/DashboardRetirementCard.tsx` (new widget body) |
| Widget catalogue        | `src/lib/dashboards.ts` (+`"retirement"`), `src/components/dashboard/CustomDashboard.tsx` (render case)                                                                                                                     |
| Nav/shell               | `src/components/Sidebar.tsx` (icon row, both layouts), `src/components/Dashboard.tsx` (`"retirement"` section + fallback skeleton)                                                                                          |
| Shared                  | `src/components/shared/MetricStrip.tsx` (`"retirement"` variant if grid differs from `goals`)                                                                                                                               |

Lint contract applies throughout: no new `useEffect` for derived values, no `any`/non-null assertions,
`@/ ` imports only, every promise awaited/`void`ed, client components never import DB/Drizzle.

## 6. Build order (≈1 PR, screenshots required)

1. `retirement-rules.ts` (UK-2026-27) + `retirement.ts` model + tests (pot, sustainable income, required contribution, scenarios, edge cases, ruleset resolution).
2. DB table + migration + `/api/retirement` + demo seed/cleanup.
3. `RetirementPanel` page (metric band → chart → assumptions rail → insights) + route + nav + skeleton.
4. Widget: catalogue entry + `DashboardRetirementCard` + `CustomDashboard` case.
5. `npm run check` (lint + typecheck + test) → dev screenshots at 1440×900 + 390×844 (demo workspace,
   before/after) → PR against `master` with `--attach` screenshots per repo rules.

## 7. Decisions (15 Dec 2026)

1. **Scope**: A + B both — page is the tool, widget is the reminder.
2. **Name**: "Retirement" (page/nav), "Retirement income" (widget).
3. **State Pension**: toggle, **on by default**, UK 2026/27 full new rate (£241.30/week ≈ £1,046/mo)
   from the versioned ruleset in §4; per-user editable override.
4. **Saving**: autosave on settle, with a "Saved" hint.
5. **Target income**: in v1 (drives the "+£164/mo" insight and widget %). Target is private-pot
   income in today's money, State Pension excluded, so the gap maths stays honest when toggled.
