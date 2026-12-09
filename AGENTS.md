# AGENTS.md

Public agent and contributor entrypoint for `abyss-works/pixel-fishing`.

## Project Overview

`pixel-fishing` is a browser-based pixel-art fishing game built with React 19, TypeScript, Vite, Tailwind CSS, Express 5, PostgreSQL (Drizzle ORM), and Valkey/Redis.

- Frontend app: `src/` (game client + admin bundle via `src/admin.tsx`)
- Backend HTTP & realtime server: `api/`
- Database migrations: `supabase/migrations/`
- Deployment manifests: `k8s/`
- Developer tools & CI scripts: `tools/`

## Core Verification Commands

Run locally before opening or updating a pull request (full checklist in [CONTRIBUTING.md](./CONTRIBUTING.md)):

```bash
pnpm test
pnpm run lint
npx tsc -b
npx tsc -b api/tsconfig.json
pnpm run build
pnpm run build:server
pnpm run check:governance
```

Additional targeted checks:

- `pnpm run setup:hooks` (activate `.githooks` and `.gitmessage`)
- `pnpm run build:admin && pnpm run build:admin:server` (admin bundles)
- `pnpm run layout:check:fixture` (headless layout fixture verification)
- `pnpm run test:db` (PostgreSQL integration tests; requires Docker)

## Core Repository Invariants

1. **4-Layer Unidirectional Architecture**:
   ```text
   src/presentation -> src/features -> src/game | src/platform | src/core | src/shared
   ```
   - `src/presentation/`: views, layouts, and shared UI primitives (`src/presentation/ui/`). Never import server internals or bypass feature hooks.
   - `src/features/`: feature models, state hooks, and client services.
   - `src/game/`: pure game rules, content definitions, world logic, pixel rendering, and runtime loop.
   - `src/platform/`: gateway contracts, HTTP/realtime adapters, and storage adapters.
   - `api/`: Express server handlers, data access (`api/_data/`), auth (`api/_auth/`), and server wiring (`api/_server/`).
   - Enforced by `src/platform/api/boundary.test.ts` and `api/_data/boundary.test.ts`.
2. **Stateless Server Invariant**:
   - Production backend runs across multiple replicas. Never introduce new module-level mutable `Map`/`Set`/`let` caches or in-memory `createRateLimiter` instances in `api/`. Use PostgreSQL or Redis/Valkey for shared state.
   - Enforced by `api/_server/statelessGuard.test.ts`.
3. **UI Guard & Anti-Slop 4-Point Priority Gate**:
   - All screens under `src/presentation/views/` and `src/presentation/layouts/` must compose shared primitives from `src/presentation/ui/` (`src/presentation/ui/uiGuard.test.ts`).
   - Apply the **UI Anti-Slop 4-Point Priority Gate** on every UI design, mockup, and implementation:
     1. **Visual First**: Express results, rankings, lock states, and progress through visual structure (podium, icons, color, layout, disabled surfaces) rather than prose or `<Note>` boxes.
     2. **Readable Typography & Hierarchy**: Ban new `<= 11px` sizes (`text-2xs`, arbitrary `9px`/`10px`/`11px`) and enforce distinct separation **Modal Title > Section Title > Subheading > Body**.
     3. **Information Restraint**: Ban info-dumps; restrict `<Note>` strictly to the 3 allowed exceptions (1-line irreversible warning above confirm, 1-line empty-list next action, 1-line external/admin delivery notice).
     4. **Strict UI Depth Hierarchy**: Child popups complete only their parent's single task and return directly to their parent via top-right `X`; forbid cross-sibling teleport buttons, parent-skipping jump buttons, and redundant bottom close/detail buttons.
   - Do not use raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<label>`, `<table>`, or `<h1>`-`<h6>` directly in screens.
   - Do not call `window.alert`, `window.confirm`, or `window.prompt`; use the shared dialog system.
   - Do not add direct `overflow-auto`/`overflow-scroll` styles in screens; use shared scroll containers.
   - Do not weaken guard tests or add unauthorized allowlist exceptions.
   - Routine feature/UI PRs (`green`/`yellow` and pure UI guard tests such as `uiGuard.test.ts` / `motionGuard.test.ts`) rely on PR CI `gate` plus a single review pass; Tier 2 dual-model review is reserved for high-risk `red` zone changes (auth, DB, k8s, CI/policy, server integrity, `main` releases).
4. **Migration & Generated File Immutability**:
   - Never modify, delete, or rename historical `supabase/migrations/*.sql` files already on `main`; always add a new numbered migration.
   - Never manually edit generated release files (`CHANGELOG.md`, `src/game/content/patchnotes.ts`) outside release, hotfix, or version-bump PRs.

## Rule Precedence (3-Tier Summary)

1. **Tier 1**: Repository mandatory contracts (`CONTRIBUTING.md`, `AI_POLICY.md`, `SECURITY.md`, `AGENTS.md`, `docs/principles/*`, `docs/specs/*`, `.github/*`, `.githooks/*`, guard tests, CI gates)
2. **Tier 2**: Repository workflows & built-in agent definitions (`docs/workflows/*`, `.agents/skills/*`, `.agents/agents/*`)
3. **Tier 3**: Personal agent constitutions & local preferences

Repository contracts always take precedence over personal preferences, and lower tiers may only strengthen safety (full contract in [AI_POLICY.md](./AI_POLICY.md)).

## Document Router (Read by Task Context)

| When you need... | Read |
| --- | --- |
| External allowlist, Green/Yellow/Red zones, PR size caps, branch/worktree rules, commit convention, PR templates, TDD & verification checklist | [CONTRIBUTING.md](./CONTRIBUTING.md) & `.github/pr-policy.json` |
| AI disclosure requirements, asset/lore restrictions, 3-tier agent precedence contract | [AI_POLICY.md](./AI_POLICY.md) |
| Private vulnerability reporting & public boundary prohibitions | [SECURITY.md](./SECURITY.md) |
| Product, architecture, UI, sprite, balance, and lore principles | `docs/principles/*` |
| Feature and domain specifications | `docs/specs/*` |
| Repository development, QA, and release workflows | `docs/workflows/*` |
| Built-in repository agent skills & definitions | `.agents/skills/*`, `.agents/agents/*` |
