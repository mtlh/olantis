# Plan: contextual sidebars — one dock, a specialist panel per tab

Status: **implemented 16 Dec 2026** · Branch `feat/contextual-side-menu` · Scope: workspace navigation shell + the six contextual panels.

Visual companion: [`contextual-sidebar-board.html`](contextual-sidebar-board.html) (before/after, six panel mockups, architecture diagram).

## Implementation status (16 Dec 2026)

| Area                                 | Status                               | Finished in this pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Space registry + dock**            | ✅ Done                              | `src/lib/spaces.ts` is the single list of spaces (id, route match, label, description, nav label, search placeholder/label, icon). `Sidebar.tsx` resolves the active space from the pathname and renders the dock from the registry in expanded and rail form. `/dashboards/*` resolves to the Dashboard space and lights the Dashboard dock tab. The dock's active highlight is a sliding pill driven by `transform` (300ms), plus `prefers-reduced-motion` falls back to instant.                                                                                                                                            |
| **Unified search slot + tab motion** | ✅ Done (follow-up 16 Dec 2026)      | Search is now one persistent header above the scrolling panel body for every space — same position, width and height on all tabs (and in the mobile drawer), scoped placeholder/label per space, with each space's query remembered in `Sidebar.tsx` for the session. Switching tabs leaves the search input mounted and in place; only the body `<nav>` remounts with the shorter `space-panel-enter` (200ms opacity + 4px rise) while the dock pill slides across. Each panel filters its own content: portfolios (existing tree), series + benchmarks, watchlist symbols, goals, retirement jump rows, settings categories. |
| **Dashboard panel**                  | ✅ Done                              | Portfolio tree, search, edit mode, create menu, drag-reorder, rail tree, direct holdings and custom dashboards are unchanged in behaviour. Parity first: same markup and dialogs, only gated on the active space. The existing portfolio search moved into the fixed header.                                                                                                                                                                                                                                                                                                                                                   |
| **Performance panel**                | ✅ Done                              | Series scope (Total + each portfolio series with on/off switch + Show all) and benchmark picker. Shared state lives in `Dashboard.tsx`; `PerformanceChart` dropped its benchmark `<Select>` and toggleable legend (now a read-only key).                                                                                                                                                                                                                                                                                                                                                                                       |
| **Watchlist panel**                  | ✅ Done                              | Flat "All symbols" list with filter, add-symbol search (Find → results → add), visibility switches, loading/empty/error states and rail icons. `src/lib/watchlist-store.ts` shares the list, hidden ids and add/remove actions with `WatchlistPanel`; the page dropped its add form, per-card switches and toggleable legend. Prices and history stay on the page.                                                                                                                                                                                                                                                             |
| **Goals panel**                      | ✅ Done                              | Active/Achieved grouping, progress rings, target date, click-to-focus (`/goals?goal=…`), rail icons, and an inline "New goal" form. `src/lib/goals-store.ts` shares the goal list; `src/lib/goal-focus.ts` drives focus in both panel and page. The chart narrows to the pinned goal and the hero follows it; legend chips can pin/unpin too.                                                                                                                                                                                                                                                                                  |
| **Retirement panel**                 | ✅ Done · profiles added 17 Dec 2026 | Named plan profiles (Base plan plus what-if variants) with live outcome per row (`Retire at 67 · £X/mo`), active check, and duplicate/rename/delete actions. Selecting a profile swaps the inputs, page and dashboard widget; plans autosave per profile through `/api/retirement`. Five jump rows/input groups (Timeline, Contributions, Assumptions, State Pension, Target income) stay live and searchable. The list and active profile are controlled in `Dashboard.tsx` via `useRetirementPlan`.                                                                                                                          |
| **Settings panel**                   | ✅ Done                              | Category jump list (Preferences, Colour & icons, Data & privacy) with live summaries, scoped "Find a setting…" filter, rail icons and URL section state (`/settings?section=…`). Jumping opens the Colour `<details>` and focuses the first control in the target section.                                                                                                                                                                                                                                                                                                                                                     |
| **Panel swap animation**             | ✅ Done                              | On a tab switch only the panel `<nav>` remounts with `key={space}` and the `space-panel-enter` animation (`src/app/base.css`: 200ms opacity + 4px rise, compositor-only); the fixed search header and the dock stay mounted outside it, and the dock's active pill slides between tab icons. Scroll resets to the top as part of the remount. The global `prefers-reduced-motion` rule collapses the animation to an instant swap.                                                                                                                                                                                             |
| **Rail mode**                        | ✅ Done                              | Non-portfolio spaces render compact rail items: Performance series dots + benchmark cycle, Watchlist logos toggling visibility, Goals target icons, Retirement input jumps, Settings category jumps.                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Explicitly deferred (not in this pass):**

- Watchlist groups (needs storage/API); v1 is the flat list described in the plan.
- Promoting Dashboards to its own seventh space and the dock-overflow policy (Settings → utility row or `More`). Custom dashboards stay in the Dashboard panel.
- Per-space scroll memory and per-panel lazy chunks. The panel nav remounts on a tab switch (which drives the clean entrance and resets scroll to the top), and the panel components ship inside the existing lazy Sidebar chunk. Splitting them into separate chunks is a follow-up if the panel bundle grows.
- A global command palette (`⌘K`); search is scoped per panel.

## 1. The idea

Today one sidebar — the portfolio tree — sits beside every tab. It is exactly right on `/dashboard`, but it is the wrong shape for Performance, Watchlist, Goals, Retirement and Settings. As Olantis grows from a portfolio dashboard into a general personal-finance workspace, each top-level tab (call it a **space**) should bring **its own sidebar panel**, while the bottom dock stays put:

> **The dock is the constant. The panel above it is the active space's workspace.**

The dock keeps continuity and answers "where am I?". The panel gives depth and answers "what can I do here, with this tab's own things?". Switching from Goals to Watchlist changes the panel from goals to symbols; the dock icons, refresh control and sign out never move.

Design test for anything in a panel:

- Helps on **this tab only** → put it in that tab's panel (goal list, series scope, settings categories).
- Needed on **every tab** → it belongs in shell chrome (dock, refresh/update, sign out, width/collapse).
- Useful on this tab **and** on the canvas → pick one owner. The panel owns scope, navigation and creation; the canvas owns analysis, editing and detail. Never render two copies of the same control.

## 2. Why the current shape does not scale

- **Irrelevant work on every tab.** The account → provider → portfolio → holding tree, its search, edit mode and create menu follow the user into Goals, Watchlist, Retirement and Settings. On a 1440px screen the default 360px sidebar is a quarter of the width, spent on objects that tab is not about.
- **The sidebar is portfolio-shaped, so every new tab edits it.** `src/components/Sidebar.tsx` is 1,829 lines and owns resizing, collapsing, the mobile drawer, search, the whole tree, reorder drag-and-drop, custom dashboards, create/rename/delete dialogs, the dock and the update/refresh control. `Dashboard.tsx` (1,575 lines) infers `section` from the pathname and conditionally renders everything. Adding a tab currently means touching both files.
- **The dock is turning into an app launcher.** Six spaces fit today. Budgets, Transactions, Documents or Tax will not fit as more icons in the same row, and each needs a generic "register a space + panel" path.
- **Each tab already has its own nouns.** Performance has series and benchmarks; Watchlist has symbols (and, later, groups); Goals has goals; Retirement has plan inputs (and, later, scenarios); Settings has categories; Dashboards has saved layouts. The sidebar should speak them.
- **One small correctness gap today.** `/dashboards/*` matches no dock tab because the tool row compares `pathname.split("/")[0]` to the six tab names. A registry with explicit `match` rules fixes this by construction.

## 3. Principles

1. **Dock is stable; panel is contextual.** The dock never reorders, never scrolls away and never loses the active-tab indicator. Only the region above the dock swaps.
2. **One panel, one job.** The active space owns the panel's header, optional search, one primary action and body. If a panel needs a second primary action, the design is not finished.
3. **Single owner per control.** Moving a control into the panel removes its duplicate from the canvas (for example the benchmark dropdown and series legend toggles on Performance). "Two doors to the same switch" is the failure mode to avoid.
4. **Speak the tab's nouns.** Section labels and row structure come from the tab: Portfolios, Scope & Benchmark, Symbols, Goals, Plan inputs, Settings categories.
5. **Selection is addressable; scratch state is local.** Durable selection goes in the URL (`?goal=…`, `?portfolio=…`, performance scope). Back/forward then walk tabs and selections naturally. Transient search text, panel scroll and open disclosures are per-space scratch state held while the app is open. Table-of-contents jumps rewrite the current entry (`replace`), they do not stack history.
6. **The rail is not a dead end.** Collapsed (68px), the sidebar still shows the dock plus a short icon stack for the active space's key items (the space declares those `railItems`; tooltips reuse the existing `RailTip`). Expand is one click away.
7. **Register, do not edit.** A space is one registry entry plus one lazily loaded panel component. New spaces never add branches to the shell.
8. **Parity first.** The Dashboard panel ships pixel-for-pixel identical before anything else moves. The refactor must not cost data, actions or speed.

## 4. Anatomy: what stays, what swaps

```text
┌──────────────────────────────────────────────────────────┐
│  FRAME (stable): width 280–560 / default 360, 68 rail    │
│  resize handle · collapse/expand · scroll region         │
│  mobile: drawer + focus trap                             │
│ ┌──────────────────────────────────────────────────────┐ │
│ │ CONTEXT HEADER      title · meta · primary action    │ │  ← swaps with the tab
│ │ SEARCH (optional)   e.g. "Search goals…"             │ │  ← swaps with the tab
│ ├──────────────────────────────────────────────────────┤ │
│ │ PANEL BODY                                           │ │  ← swaps with the tab
│ │   the tab's own nouns: list / tree / scope / jumps   │ │
│ │   own loading, empty and error states                │ │
│ └──────────────────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────────────────┐ │
│ │ DOCK (stable)   ▦  ↗  ◉  ◎  ◉  ⚙   │  ⟳  →         │ │  ← never swaps
│ └──────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
```

| Layer         | Contents                                                                                                                                                                          | Lifetime                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Frame + dock  | Width, collapse, resize, mobile drawer, scroll container, 6 space tabs with active pill + tooltips, refresh/update control (pending dot, changelog popover), sign out / exit demo | Mounted once for the workspace session                             |
| Context panel | Title, meta line, primary action, optional scoped search, body, rail items, panel-level empty/loading/error                                                                       | Swapped when the active space changes; each panel is its own chunk |

Shared visual grammar for every panel (lifted from `Sidebar.tsx`, not reinvented): 10px uppercase tracked section labels, 12px rows, `SELECTED_ROW_CLASS` / `ROW_HOVER_CLASS`, the coloured accent tick for selection, hairline separators `border-white/[0.06]`, palette dots for chart series/entities. Small reusable primitives (`PanelHeader`, `PanelSearch`, `PanelSection`, `PanelRow`, `PanelEmpty`, `PanelSkeleton`) keep six panels from becoming six dialects.

## 5. Panel catalogue: six tabs, six panels

| Space (route)                                                       | Header + primary action                                                                      | Panel body — the tab's nouns                                                                                                                                                                                                                                                                                                                                                  | State / data impact                                                                                                                                                                                                                       |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dashboard** (`/dashboard`, `/dashboards/*`)                       | `Portfolios` · relative "Updated … ago" · edit toggle · `+` menu (Account, Portfolio, Stock) | Account → provider → portfolio → holdings tree, Direct, Unassigned, custom Dashboards section. Today's content, moved not redesigned.                                                                                                                                                                                                                                         | None. Keeps `useDashboardSelection`. Dock tab matches `/dashboards/*` too.                                                                                                                                                                |
| **Performance** (`/performance`)                                    | `Performance` · optional "Save view" later                                                   | **Scope:** Total portfolio (always on) + accounts/portfolios as chart series with colour dot, value/period change and visibility toggle. **Benchmark:** None / S&P 500 / FTSE All-World / FTSE 100 (UK) — compact icon dropdown.                                                                                                                                              | No DB change. Lift series visibility + benchmark into shared state; remove duplicate legend toggles + benchmark select from `PerformanceChart`. Page keeps range, zoom and chart.                                                         |
| **Watchlist** (`/watchlist`)                                        | `Watchlist` · `+` add symbol                                                                 | Symbols with monogram, ticker/name, price and period change; a dot / eye control for "on chart"; groups as section headers (`Semiconductors 3`, `Dividend income 2`). Row selects/focuses the symbol card.                                                                                                                                                                    | Phase 1: flat list under `All symbols`, existing `/api/watchlist` + quotes. Adding symbols and visibility toggles move here from the page. Groups need schema — later.                                                                    |
| **Goals** (`/goals`)                                                | `Goals` · `+` New goal                                                                       | Active goals sorted by target date: progress ring + % bar, current of target, target date; Achieved group below. Selecting a row focuses that goal's chart and hero metric.                                                                                                                                                                                                   | No DB change. `?goal=<id>`; `?goal=new` opens the page's goal editor. Goal editing stays on the page.                                                                                                                                     |
| **Retirement** (`/retirement`)                                      | `Retirement` · `+` New plan                                                                  | **Plans:** named what-if profiles with projected income + retirement age per row, active check, and duplicate/rename/delete actions. Selecting one swaps the inputs, page and widget. **Plan inputs:** five editable groups with live values — Timeline `35 → 67 → 90`, Contributions `£600/mo`, Assumptions `5% / 2.5% / 4%`, State Pension `On`, Target income `£2,500/mo`. | Plan profiles in `retirement_plans` (migration 0010 copies existing rows to the active Base plan). API `/api/retirement` supports save/create/duplicate/rename/activate/delete; bootstrap ships all profiles with the active one flagged. |
| **Settings** (`/settings`)                                          | `Settings` · optional scoped search "Find a setting…"                                        | Categories with a value summary: Preferences, Colour & icons, Data & privacy; behaviour/settings search filters categories. Selecting a category jumps to that section on the page.                                                                                                                                                                                           | No DB change. Anchor ids per section; active category in URL (`?section=…`), no scroll-spy effect needed in v1.                                                                                                                           |
| **Dashboards** (`/dashboards`, `/dashboards/[id]`) — _future space_ | `Dashboards` · `+` New dashboard                                                             | Saved dashboards with colour dot + widget count; edit/delete in edit mode; templates later.                                                                                                                                                                                                                                                                                   | Promote out of the Dashboard panel when the dock can take a 7th space. `showCustomDashboards` setting then moves with it or retires.                                                                                                      |

### Notes per panel

- **Dashboard — unchanged on purpose.** Keep search placeholder "Search portfolios & holdings…", the edit toggle, reorder drag-and-drop, rail tips and dialogs. This panel proves the frame is a faithful extraction. `aria-label` stays "Portfolios and holdings" so existing automation and screen-reader expectations survive.
- **Performance — the panel owns scope, the page owns the view.** One state source: `Dashboard.tsx` already owns `range` and `benchmark`; lift `hiddenSeries` beside them (or use a tiny external store like `sidebar-layout.ts`). The page drops the benchmark `<Select>` and makes the legend read-only; the sidebar controls both. Period `%` values on rows can use the existing `periodSummary` computation.
- **Watchlist — stop doing the same job twice.** Today the page has an add-symbol search, per-card visibility switches and a chart legend that toggles the same IDs. New layout: panel = list + groups + add symbol + visibility; page = metric strip, symbol cards, chart + range/zoom. Remove the page's add form, per-card switches and legend toggles once the panel covers them. v1 stays flat; groups land when watchlist groups exist.
- **Goals — list is navigation, page is editor.** The page already shows all goals in one chart and computes focus from the most urgent open goal. Selecting in the panel pins focus to that goal (`?goal=house`); "New goal" / edit still uses the existing inline editor on the page (`?goal=new` opens it). Achieved goals collapse under an `ACHIEVED` heading instead of vanishing.
- **Retirement — profiles with a contents rail.** The panel lists named plans ("Base plan", "Retire at 64", "Save £200 more") like profiles: click a row to swap the active plan across the sidebar, page header and dashboard widget. Edit the live inputs inline; each plan keeps its own saved inputs. Duplicate copies a plan and makes the copy active; rename and delete are row actions (the last plan cannot be deleted).
- **Settings — navigate, do not duplicate.** Categories act like a settings table of contents with a summary; the page keeps every control. If search grows, it filters categories first; matching settings are revealed inside the page on selection.
- **Dashboards — decide later.** Today the custom dashboard list lives at the bottom of the Dashboard panel and is controlled by `showCustomDashboards`. The registry makes promoting it to its own space trivial; do it only when adding the 7th dock tab or when custom dashboards become a primary destination.

### Future spaces (same recipe, no shell edits)

| Future space | Its panel would hold                                                |
| ------------ | ------------------------------------------------------------------- |
| Budgets      | Month picker, budget categories with spend progress, `+` New budget |
| Transactions | Saved filters, accounts, categories, `+` Add transaction            |
| Documents    | Folders, tags, statements by year                                   |
| Tax          | Tax years, wrappers/accounts, allowance summaries                   |

## 6. Interaction and state rules

- **Tab switch.** Clicking a dock tab is a normal `<Link>` navigation (history entry, browser Back returns to the previous tab). `SidebarFrame` resolves the new space and swaps the panel chunk; the dock stays mounted, so its focus, hover and scroll never jump. Prefetch on hover/focus of a dock tab; show a `PanelSkeleton` with the same row height while a chunk lands.
- **Remembered per space (session only).** Panel scroll position, search text and disclosure state live in a `Map<SpaceId, …>` in the frame, so Goals → Watchlist → Goals feels like returning to where you were. Reload clears scratch state.
- **Durable in the URL.** Selected goal, performance scope/benchmark, watchlist visibility, retirement section and settings category belong in query params so deep links, refresh and Back all work. Keep `/dashboard`'s existing `portfolio / provider / account / holding` contract untouched. Write selection with the existing History API pattern in `useDashboardSelection.ts` (avoids RSC round trips; picks up App Router updates reliably). Do **not** reuse `useDashboardSelection` itself: it deliberately clears on non-dashboard paths.
- **One owner for shared controls.** Where a panel control changes the canvas (Performance scope/benchmark, Watchlist visibility, Goals focus, Retirement field jump), there is one state value, passed to both or held in a tiny external store. No `useEffect` copying props into state — the lint contract forbids new syncing effects anyway.
- **Scoped search.** Placeholder and accessible label change per space ("Search portfolios & holdings…", "Filter symbols…", "Search goals…", "Find a setting…"). Performance may have no search at all; search is a slot, not a requirement. A global command palette (`⌘K`) across spaces is a separate future feature.
- **Rail.** Collapsed rail = expand button + active space's top `railItems` (portfolio icons, goals, categories, series) + dock. Each rail icon opens the same target as its expanded row; tooltip cards reuse `RailTip`.
- **Mobile.** The sidebar is already a drawer below `xl`; keep the same frame, panel and pinned dock inside the drawer. Opening the drawer on Goals shows the Goals panel and the dock, not the portfolio tree. Navigation closes the drawer as it does today.
- **Accessibility.** The panel `<nav>` label changes with the space ("Portfolios and holdings", "Performance scope", "Goals", "Settings sections"). Active dock icon has `aria-current="page"` and a persistent active pill; active panel row has `aria-current` or `aria-pressed` as appropriate. Focus stays on the clicked dock control after the panel swaps.
- **Empty, loading, error states belong to the panel.** "No goals yet → New goal", "No symbols yet → Add symbol", "No dashboards yet → Build a dashboard". A panel with nothing to show never falls back to the portfolio tree. Loading skeletons mirror row height; errors offer a retry and never block the canvas.

## 7. Architecture

### Today

```text
Dashboard.tsx (shell + all sections + portfolio selection + dialogs)
  ├─ Sidebar.tsx (frame + resize/collapse + mobile drawer + search + tree + dashboards + dialogs + dock + update control)
  └─ section switch: SettingsView | WatchlistPanel | GoalPanel | RetirementPanel | PerformanceChart | CustomDashboard…
```

### Target flow

```mermaid
flowchart TB
  R["Route or dock click<br/>/goals?goal=house · /performance?benchmark=VWRL.L"] --> Reg["SPACES registry<br/>match(pathname) · label · icon · panel loader"]
  Reg --> Shell["Workspace shell<br/>Sidebar + canvas + workspace data"]
  Shell --> Frame["SidebarFrame<br/>width · collapse · resize · mobile drawer · scroll memory"]
  Shell --> Canvas["Main canvas<br/>GoalPanel · PerformanceChart · SettingsView · …"]
  Frame --> Dock["SpaceDock — stable<br/>6 spaces · refresh/update · sign out"]
  Frame --> Panel["Active panel — lazy chunk<br/>PortfolioPanel · GoalsPanel · PerformancePanel · …"]
  Panel <-->|"selection via URL / shared view state"| View["Per-space view state<br/>URL params + small external store where a control is shared"]
  Canvas <--> View
  Store["Workspace data<br/>bootstrap + store hooks (accounts, portfolios, goals, watchlist, plan, settings)"] --> Panel
  Store --> Canvas
```

```mermaid
sequenceDiagram
  actor User
  participant Dock as SpaceDock
  participant Frame as SidebarFrame
  participant Panel as GoalsPanel
  participant Canvas as GoalPanel page
  User->>Dock: click Goals
  Dock->>Frame: route /goals
  Frame->>Frame: resolve space + lazy panel chunk (dock stays mounted)
  Frame->>Panel: render goals list, "New goal"
  User->>Panel: select "House deposit"
  Panel->>Panel: write /goals?goal=house (History API)
  Panel-->>Canvas: focus chart + hero on that goal
  Note over Dock,Frame: Dock never unmounts; Goals scroll/search kept per space for the session
```

### Target file layout

| File                                          | Responsibility                                                                                                                                                                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/spaces.ts` (new)                     | Client-safe registry: `id`, `href`, `label`, `description`, `icon`, `match(pathname)`, `loadPanel`. Dashboard `match` covers `/dashboard` and `/dashboards/*`.                                                                                                              |
| `src/components/shell/SpaceDock.tsx` (new)    | Dock in expanded + rail forms: space links with active pill/tooltips, refresh/update control (pending dot, update details, desktop changelog), sign out / exit demo. Lifted from `SidebarToolRow`; must satisfy the assertions in `tests/electron-shell.test.cjs`.          |
| `src/components/shell/SidebarFrame.tsx` (new) | Width clamp/resize/collapse, mobile trigger + drawer focus trap, per-space scroll memory, header/search slot, panel error boundary + lazy suspend fallback, docks panel slot. Lifted from `Sidebar.tsx`.                                                                    |
| `src/components/shell/panels/*` (new)         | `PortfolioPanel`, `PerformancePanel`, `WatchlistPanel`, `GoalsPanel`, `RetirementPanel`, `SettingsPanel`, and later `DashboardsPanel`. Each default-imported through `next/dynamic`, `ssr: false` like today.                                                               |
| `src/components/shell/panel-ui.tsx` (new)     | `PanelHeader`, `PanelSearch`, `PanelSection`, `PanelRow`, `PanelEmpty`, `PanelSkeleton`, `StatPrefix`/`Trail` slots. Keeps spacing, type scale and selected-row treatments identical across panels.                                                                         |
| `src/components/Sidebar.tsx`                  | Retired as a monolith; any temporary wrapper re-exports the frame so `Dashboard.tsx` changes incrementally.                                                                                                                                                                 |
| `src/components/Dashboard.tsx`                | Keeps data hooks, selection, dialogs and canvas rendering; replaces 35-prop `<Sidebar …>` with `<WorkspaceSidebar space={space} …>` plus one portfolio-actions object until those dialogs move beside the Portfolio panel.                                                  |
| Panels' source views                          | `PerformanceChart` loses its benchmark select + toggle legend; `WatchlistPanel` loses add form/visibility switches/legend toggles; `GoalPanel` reads `?goal` focus; `RetirementPanel` gets section ids + focus targets; `Settings.tsx` gets section ids + `?section` focus. |

Implementation notes:

- **Data access stays as-is.** Panels are client components under `src/components/**`: they read `@/lib/store`, `useWorkspaceBootstrap`, and call `/api/*`; never DB/Drizzle/Yahoo imports. No new server endpoints are needed for phases 1–3.
- **Keep the perf gates.** Today the sidebar is a `next/dynamic` chunk mounted after `idleReady`, behind a same-width placeholder. After extraction, each panel chunk is still lazy; only `PortfolioPanel` mounts at idle on `/dashboard`; other panels load on navigation/prefetch. Update `tests/perf-guards.test.mts` to the new file names and keep its behavior (split chunk, no SSR stream, width placeholder).
- **Keep automation hooks.** `data-search-ready` on the portfolio search input, mobile trigger `aria-label="Open menu"` controlling `id="mobile-navigation"`, dialog focus rules. If any Pulse flow searches on a non-dashboard tab, it must follow that tab's scoped search instead.
- **Layout stability.** The frame owns one fixed-height scroll region; swapping panels never changes sidebar width or the canvas position. A skeleton fills the panel with representative rows, not a spinner.
- **No `useEffect` for sync.** URL ⇄ state stays derived, using the History API/external-store pattern already proven in `useDashboardSelection.ts`. Scroll memory is written in scroll event handlers/refs, not an effect loop.

## 8. Rollout

| Phase                    | Ships                                                                                                                                                                                                        | Why this order                                                                                                                   | Proof                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **1 · Extract + parity** | `SidebarFrame`, `SpaceDock`, `spaces.ts`, `panel-ui`, `PortfolioPanel`; Dashboard's dock tab matches `/dashboards/*`; tests re-pointed. No visible change.                                                   | Proves the frame preserves tree behavior, mobile focus trap, resize, update control and bundle guards before new UI rides on it. | Before/after screenshots identical at 1440×900 and 390×844; `npm run check`; `npm run build`.        |
| **2 · Easy wins**        | `GoalsPanel` + `SettingsPanel`: goal list + focus/new (`?goal`), category jump list + scoped filter (`?section`); page-side duplicates removed.                                                              | Both use existing data with no schema work and immediately demonstrate specialised panels.                                       | Screenshots per tab; deep-link + Back/Forward check; focus-visible/keyboard pass.                    |
| **3 · Scope panels**     | `PerformancePanel` (series + benchmark, single owner) and `WatchlistPanel` (symbols + add + visibility, flat list). Page controls simplified.                                                                | These are the tabs where the old tree was most irrelevant and where duplicate controls must be consolidated carefully.           | 1440×900 + 390×844; verify zoom, chart animation, snapshot loading and sidebar resize don't regress. |
| **4 · Depth**            | `RetirementPanel`: base plan + input jumps with live values. Follow-up: scenarios (schema + model).                                                                                                          | The calculator works without scenarios; the panel gives it navigation first.                                                     | Screenshots; jumping/focusing each field group; mobile drawer.                                       |
| **5 · Generalise**       | Promote `DashboardsPanel` to a space and solve dock capacity (e.g. Settings moves beside refresh/sign-out, or a `More` popover); document the add-a-space recipe; future Budgets/Transactions/Documents/Tax. | Only needed when a 7th primary space or the first non-portfolio workspace arrives.                                               | Registry tests (match rules, dock overflow) + first new-space PR using the recipe.                   |

`npm run check` (lint + typecheck + tests) and the UI screenshot rules from `AGENTS.md` apply to every phase. UI phases need before/after captures; phase 1 is the parity proof.

## 9. Risks and trade-offs

- **Disorientation when the panel changes under you.** Mitigated by the immovable dock with a persistent active pill, a consistent header position, and one-click return to Dashboard. No animated sliding of the dock; a quick crossfade/skeleton swap of the panel only.
- **"Where did my portfolio tree go?"** The Dashboard tab is the portfolio home. From other panels, items that reference a portfolio only scope that tab's analysis (e.g. Performance series) — they do not silently navigate away. A canvas-level link/back affordance can offer "Open in Dashboard" where useful; not required in v1.
- **Dock capacity.** Six spaces fit now, especially with a 68px rail. A 7th icon crowds the expanded dock at 360px; decide the overflow policy before adding a space (Settings to utilities or a `More` popover), not during that PR.
- **Duplicated controls drifting.** Enforce the single-owner rule per panel; when scope moves to the panel, delete the page copy in the same PR.
- **Chunk latency on first tab visit.** Prefetch panel chunks on dock hover/focus and keep panels small (each panel is a list, not a second page). Loading skeletons copy row heights.
- **Tooling assumptions.** `tests/electron-shell.test.cjs` and `tests/perf-guards.test.mts` read `Sidebar.tsx` / `Dashboard.tsx` as text; they must move with the code. The refresh/update control is the desktop app's only changelog entry, so it must live unchanged in `SpaceDock`.
- **Future data features are deliberately out of the UI refactor.** Watchlist groups and retirement scenarios need schema/API/model work; shipping the panel with existing flat data keeps this branch a navigation change, not a data migration.

## 10. Decisions and open questions

Recommended unless you object:

1. **Dock stays the only always-visible navigation.** No duplicated tab links inside panel bodies.
2. **Settings stays a tab for now.** When a 7th primary space arrives, move Settings to the utility cluster (or behind `More`) before adding another workspace tab.
3. **Dashboards stay inside the Dashboard panel for this rollout.** Promote to its own space when the dock policy is settled or custom dashboards become a primary destination.
4. **Search is per-panel in v1.** No global command palette yet.
5. **No schema changes in the first four phases.** Watchlist groups, retirement scenarios and dashboards-as-a-space are follow-ups.

Open questions worth settling before phase 3/4:

- Should the Dashboard tab be renamed **Investments** or **Portfolio** once Dashboards is a separate space, to avoid "Dashboard" vs "Dashboards" confusion?
- For Performance, do you prefer the panel to own **series + benchmark** (recommended: removes duplicates, makes the panel genuinely useful) or only jump links to the chart's existing controls?
- Do you want **Watchlist groups** and **Retirement scenarios** prioritised next, given both need new persistence? They would make those two panels considerably stronger.
- When the dock overflows, is **Settings moving to the utility row** acceptable, or would you rather have a `More` popover that keeps every space in the dock group?

## 11. Recipe: adding a new space later

1. Pick its route and one-sentence job; name its nouns (e.g. Budgets → months, categories, envelopes).
2. Add a `SPACES` entry: `href`, `label`, `icon`, `description`, `match`, lazy `loadPanel`. Add it to the dock or the overflow list.
3. Build `src/components/shell/panels/<Name>Panel.tsx` from the panel primitives: header + **one** primary action + optional scoped search + body + loading/empty/error + `railItems`. Use the space's nouns; do not import portfolio tree state.
4. Put durable selection in URL params; derive state, keep scratch in the panel/frame. If a control also drives the canvas, hold one shared value; remove the duplicate.
5. Add it to the main canvas section switch in `Dashboard.tsx` (or its replacement), add registry/URL tests, run `npm run check`, capture screenshots.

## 12. Implementation record (16 Dec 2026)

### Shipped files

| File                                                      | What it does                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/spaces.ts`                                       | Space registry + `spaceForPath()` (Dashboard owns `/dashboard` and `/dashboards/*`). Drives the dock and panel dispatch.                                                                                                                                                                                                                                                                |
| `src/components/Sidebar.tsx`                              | Kept as the shell frame + dock (`SidebarToolRow`) + Portfolio panel + panel dispatcher. It already owns the resize/collapse/mobile-drawer/search/dialog effects, so keeping them here avoided moving legacy effects into new files (the lint guardrail forbids growing `LEGACY_EFFECT_FILES`). `renderActivePanel()` switches on the registry id and passes shared state to each panel. |
| `src/components/shell/panel-ui.tsx`                       | Shared panel primitives: `PanelTop`, `PanelSearch`, `PanelSection`, `PanelRowButton`, `PanelRailButton`, `PanelSwitch`, `PanelRadio`, `PanelEmpty`, `PanelSkeleton`, `PanelNote`.                                                                                                                                                                                                       |
| `src/components/shell/panels/PerformanceSidebarPanel.tsx` | Scope switches, benchmark icon dropdown, Show all, rail dots + benchmark cycle.                                                                                                                                                                                                                                                                                                         |
| `src/components/shell/panels/WatchlistSidebarPanel.tsx`   | Filter, add-symbol form, visibility switches, empty/loading/error, rail logos.                                                                                                                                                                                                                                                                                                          |
| `src/components/shell/panels/GoalsSidebarPanel.tsx`       | Active/Achieved rows, progress rings, focus toggle, New goal form, rail targets.                                                                                                                                                                                                                                                                                                        |
| `src/components/shell/panels/RetirementSidebarPanel.tsx`  | Plan profile list (switch/duplicate/rename/delete/create) + five editable input groups + rail jumps.                                                                                                                                                                                                                                                                                    |
| `src/components/shell/panels/SettingsSidebarPanel.tsx`    | Filter + category jump list + URL section state + rail jumps.                                                                                                                                                                                                                                                                                                                           |
| `src/lib/performance.ts`                                  | Shared benchmark options + `PerformanceSeries` type (keeps Recharts out of the panel).                                                                                                                                                                                                                                                                                                  |
| `src/lib/goals-store.ts`, `src/lib/goal-focus.ts`         | Goal list shared between page and panel; pinned-goal URL store.                                                                                                                                                                                                                                                                                                                         |
| `src/lib/watchlist-store.ts`                              | Watchlist items, hidden ids, add/remove/load actions shared between page and panel.                                                                                                                                                                                                                                                                                                     |
| `src/app/base.css`                                        | `@keyframes space-panel-in` + `.space-panel-enter` (220ms, opacity + translate only).                                                                                                                                                                                                                                                                                                   |

### One source of truth per shared control

| Control                                   | Owner                                                                                                                                                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Performance series visibility + benchmark | `Dashboard.tsx` state; passed to `PerformanceChart` and the Performance panel. Legend on the page is read-only.                                                                                            |
| Watchlist items, visibility, add/remove   | `src/lib/watchlist-store.ts` (`useSyncExternalStore`); page keeps quotes/chart ranges locally.                                                                                                             |
| Goals list                                | `src/lib/goals-store.ts`; page publishes bootstrap loads, saves and deletes.                                                                                                                               |
| Pinned goal                               | URL `?goal=` via `src/lib/goal-focus.ts`; both panel and page subscribe.                                                                                                                                   |
| Retirement plan profiles                  | `useRetirementPlan` in `Dashboard.tsx`, seeded from `boot.retirementPlans`; active plan flags and debounced saves/actions go through `/api/retirement`; sidebar, page and widget share the active profile. |
| Settings section                          | URL `?section=` + local panel picked state; page just owns anchor ids.                                                                                                                                     |

### Verification

- `npm run check` (lint, typecheck, 244 tests) and `npm run build` (Next 16.5.1 / Turbopack) pass.
- Browser pass against the demo workspace at 1440×900 and 390×844: all six panels render, tab swap runs `space-panel-in` (220ms), no console/page errors. Exercised:
  - Performance benchmark → FTSE 100 updates the page metric; hiding the first series updates its switch + dims the page legend.
  - Watchlist add AAPL → 5 cards + panel row; toggle off → card dims; remove from page → panel row disappears.
  - Goals add via panel → URL pins new goal, page shows it; delete on page → panel row and URL clear.
  - Retirement growth 5 → 6 updates panel Assumptions immediately; back to 5 saves (`Saved`); jump to Target income focuses `#retirement-target`.
  - Settings filter "palette" → 1 category; Colour & icons opens the `<details>` + updates URL; Data & privacy updates URL + active row.
  - Rail collapse → width 68 with category rail buttons; expand → 360.
  - `/dashboards` → nav is "Portfolios and holdings" and the Dashboard dock tab is `aria-current="page"`.
  - Mobile drawer at 390×844: Goals panel + dock render in the drawer; Retirement jump closes the drawer and focuses `#retirement-target`.
- The visual board (`contextual-sidebar-board.html`) remains the design reference; the shipped header uses the app's compact uppercase 10px label + action row rather than the board's mixed-case title.
- **Follow-up verification (unified search + motion):** with a production-style SPA session across all six tabs, the search input's bounding box stayed identical at `(12, 20, 301×36)`, the same DOM node persisted (`data-persist-check` survived every switch), it sat outside the animated `<nav>`, and the dock pill moved `0 → 32 → 64 → 96 → 128 → 160px`. Typing filtered each panel correctly (portfolio tree, series/benchmarks, symbols, goals, plan inputs, settings categories); per-space text survived switching away and back; empty states cleared via the panel buttons. Rail collapse/expand preserved the pill's vertical position and query memory; the mobile drawer shows the same search row at 390×844.

## 13. Follow-up: single-owner cleanup (17 Dec 2026)

After the contextual panels shipped, the remaining canvas copies of each tab's list were removed so each screen has one list and one owner:

- **Watchlist:** the page's "Symbols" card grid and chart legend are gone. The Watchlist panel is now the full list: colour dot, symbol, live price, range change, visibility switch and remove action (live quotes/chart stats are shared through `src/lib/watchlist-store.ts`), plus the add-symbol search. The page keeps the metric band and performance chart (range/refresh/expand).
- **Goals:** the page's "Goal targets" list, inline add/edit form and chart legend are gone. Add, edit, remove and focus live in the Goals panel (inline form + pencil/bin row actions); the page keeps the focused metric band and progress chart, driven by the panel's `?goal=…` focus.
- **Performance:** the page's legend row and "By series" table are gone. Period change per series now sits on the Performance panel rows (computed with the same range base as the chart); the page keeps the metric band and change chart.
- **Loading fallbacks:** `PerformanceFallback`, `WatchlistFallback` and `GoalsFallback` mirror the trimmed canvases.
- **Retirement and Settings:** already contents-rail panels (plan input jumps and category jumps), so their pages keep the controls and were left unchanged.
- **Verification:** `npm run check` and `npm run build` pass; browser pass confirmed watchlist range sync/toggle, goals add/edit/delete/focus, performance series toggle/benchmark/range, and clean desktop + mobile captures of all changed screens.
