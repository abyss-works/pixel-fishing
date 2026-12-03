# AGENTS.md

Public agent and contributor guide for `abyss-works/pixel-fishing`.

## Project Overview

`pixel-fishing` is a browser-based pixel-art fishing game built with React 19, TypeScript, Vite, Tailwind CSS, Express 5, PostgreSQL (Drizzle ORM), and Valkey/Redis.

- Frontend app: `src/` (game client + admin bundle via `src/admin.tsx`)
- Backend HTTP & realtime server: `api/`
- Database migrations: `supabase/migrations/`
- Deployment manifests: `k8s/`
- Developer tools & scripts: `tools/`

## Verification Commands

Run these locally before opening a pull request:

```bash
pnpm test
pnpm run lint
npx tsc -b
npx tsc -b api/tsconfig.json
pnpm run build
pnpm run build:server
```

Additional checks:

- `pnpm run build:admin && pnpm run build:admin:server` (admin client & server bundles)
- `pnpm run test:db` (PostgreSQL integration tests; requires Docker)

## Architecture & Layering

Dependencies flow strictly in one direction:

```text
src/presentation -> src/features -> src/game | src/platform | src/core | src/shared
```

- `src/presentation/`: views, layouts, and reusable UI primitives (`src/presentation/ui/`). Do not import server internals or bypass feature hooks.
- `src/features/`: feature models, state hooks, and client services.
- `src/game/`: pure game rules, content definitions, world logic, pixel rendering, and runtime loop.
- `src/platform/`: gateway contracts, HTTP/realtime adapters, and storage adapters.
- `api/`: Express server handlers, data access (`api/_data/`), auth (`api/_auth/`), and server wiring (`api/_server/`).

Boundary rules are enforced by automated guard tests (`src/platform/api/boundary.test.ts`, `api/_data/boundary.test.ts`).

## Stateless Server Invariant

The production backend runs across multiple replicas. Never introduce new module-level mutable `Map`/`Set`/`let` caches or in-memory `createRateLimiter` instances in `api/`. Use PostgreSQL or Redis/Valkey for shared state. Enforced by `api/_server/statelessGuard.test.ts`.

## UI Guard Rules

All screens under `src/presentation/views/` and `src/presentation/layouts/` must compose shared primitives from `src/presentation/ui/` (`src/presentation/ui/uiGuard.test.ts`):

- Do not use raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<label>`, `<table>`, or `<h1>`-`<h6>` directly in screens.
- Do not call `window.alert`, `window.confirm`, or `window.prompt`; use the shared dialog system.
- Do not add direct `overflow-auto`/`overflow-scroll` styles in screens; use shared scroll containers.
- Do not add new exceptions to guard test allowlists.

## Directory Boundaries (PR Policy)

Declarative policy lives in `.github/pr-policy.json` and is enforced by CI:

- **Green** (default external contributor scope):
  `src/presentation/views/**` (excluding `admin/**` and `devtools/**`), `src/presentation/ui/**`, `src/presentation/layouts/**`, `src/game/rendering/**`, `src/features/display/**`, `src/features/sound/**`, `public/audio/**`, `tools/sprite-draft/**`, `tools/sprite-editor/**`
- **Yellow** (requires maintainer `allow-yellow` label for external PRs):
  `src/game/rules/**`, `src/game/content/**`, `src/game/runtime/**`, `src/game/world/**`, `src/features/**`, `src/platform/**`, `src/core/**`, `src/shared/**`, `api/*.ts`, `tools/balance/**`, `tools/load/**`, `tools/layout-check/**`, and any unclassified path
- **Red** (maintainer-only; blocked on external PRs, flagged `[RISK:RED]` on internal PRs):
  Auth/account/consents, game integrity/pacing/actionSchema/debug rules, `api/_data/**`, `api/_db/**`, `api/_server/**`, `api/admin.ts`, `api/cron/**`, `api/widget/**`, admin/devtools UI, `k8s/**`, `supabase/migrations/**`, `.github/**`, `.githooks/**`, Docker/build/lint/package configs, release/version files, and all guard test files

## Branch, Git, and Public Safety Rules

- Target branch for all feature and bugfix PRs is `dev`. PRs to `main` may only originate from `dev` or `hotfix/*`.
- Never commit or push directly to `dev` or `main`. Use a feature branch and GitHub PR.
- Never modify, delete, or rename historical `supabase/migrations/*.sql` files that exist on `main`; always add a new numbered migration file.
- Never manually edit generated release files (`CHANGELOG.md`, `src/game/content/patchnotes.ts`) outside release or hotfix branches.
- This is a public repository: never commit secrets, API tokens, private keys, raw database credentials, local home-directory paths, or internal notes.
- Follow `CONTRIBUTING.md`, `AI_POLICY.md`, and `SECURITY.md`.
