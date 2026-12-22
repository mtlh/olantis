<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Olantis — agent rules

Personal finance portfolio dashboard: Next.js 16 (Turbopack) + React 19, Tailwind 4, Drizzle ORM + Neon Postgres, WorkOS AuthKit, Yahoo Finance, Vercel Cron and an Electron shell. `README.md` covers features, environment variables, local web/Electron tooling, packaging and tracing. Authenticated routes live under `src/app/(workspace)/`; schema is `src/lib/db/schema.ts`; demo seed is `src/app/api/demo/route.ts`.

## Lint contract

- `npm run check` = lint + typecheck + format:check + test; run it before saying you are done. `npm run lint` fails on warnings (`--max-warnings=0`); `npm run format` rewrites with Prettier.
- Never add `eslint-disable`, `@ts-ignore`, `@ts-nocheck` or `any`; fix the cause. Stale disables fail, and `@ts-expect-error` needs a >=10-character description.
- No new `useEffect`/`useLayoutEffect`: derive during render, use event handlers, or use `useSyncExternalStore`. `LEGACY_EFFECT_FILES` in `eslint.config.mjs` lists grandfathered files — don't add to it, and remove files as they migrate.
- Client boundary: `src/components/**`, `src/lib/store.ts` and `src/lib/use-chart-animation.ts` must not import `@/lib/db`, `drizzle-orm`, `@neondatabase/serverless` or `yahoo-finance2`. Call `/api/*` or read `useWorkspaceBootstrap()`.
- Imports use `@/`, never `../`. No `console.log` (only `warn`/`error`). No bare `localStorage` — use `window.localStorage` in a client-only hook.
- Await every promise or explicitly `void` it. No non-null `!` or hidden nullable types; `no-unnecessary-condition` is on, so fix redundant conditions honestly.
- `eqeqeq` (except `== null`), `prefer-const`, no implicit coercion (`Boolean(x)`, not `!!x`), no parameter reassignment, no duplicate imports, `??` over `||` for nullable fallbacks, exhaustive switches, no `String(object)`.
- React: no array indexes as keys, no constructed context values, self-closing components, no boolean props written as `={true}`.
- Keep the two TypeScript aliases: `@typescript/native` (TS 7 `tsc`) runs in `npm run typecheck`; `typescript` aliases TS 6 for typescript-eslint. Do not collapse them.

## Git, PRs and deployments

- Repo `mtlh/olantis`, default branch `master` (not `main`). Work lands via focused PRs against `master`; merge with a plain merge commit once `.github/workflows/ci.yml` is green, then delete the branch. Use `.github/pull_request_template.md`.
- Visual PRs need before/after screenshots in the body (1440×900 desktop; add 390×844 when small-screen layout changes; load the demo workspace via `/api/demo`). Capture to `.screenshots/` or temp and attach with `gh pr create --body-file ... --attach <png>`; never commit proof. Pure refactor/DB/CI/docs PRs skip screenshots but must say so. Full workflow: `.agents/skills/ui-proof/SKILL.md`.
- `vercel.json` deploys only `master`; PRs and feature branches create no Vercel previews (deliberate, to protect the shared free-tier quota). Don't re-enable previews without accounting for the quota. Manual `vercel --prod --yes` only to recover a missed production deploy.
- `.env.local` is the local source of truth (never commit). On Vercel, `WORKOS_REDIRECT_URI` and `NEXT_PUBLIC_WORKOS_REDIRECT_URI` must be `https://olantis.vercel.app/callback`; after changing env vars, redeploy and verify `/api/demo` still redirects.
- Fresh worktrees: `npm run dev:setup` hardlinks dependencies (Turbopack rejects junctioned `node_modules`) and copies `.env.local`; `npm run dev:clean` removes `.dev/`. Never commit `.env.local`, `.neon`, `.vercel`, `.dev/` or `.screenshots/`.

## Local dev and verification

- `npm run dev` needs `.env.local`; `npm run check` and `npm run build` are the gates. README documents `electron:demo`, `electron:dev --demo --cdp`, `dev:browser` and packaging.
- `src/proxy.ts` runs `authkitProxy()` on app routes except static assets, `/api/cron` and `/api/brand-icon`; pages resolve auth via `getUserId()` / `withAuth({ensureSignedIn:false})` + `handleAuth`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
