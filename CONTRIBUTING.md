# Contributing to pixel-fishing

Thank you for your interest in `pixel-fishing`. This document is the single source of truth for contribution workflow, branching, commit conventions, PR templates, and local verification.

## Invite / Allowlist-Only External Contributions

This repository is public for transparency and learning, but external pull requests are currently **allowlist-only** and limited to **pre-approved small issues**.

- Unsolicited external pull requests from authors not listed in `.github/pr-policy.json` are automatically rejected by CI and closed without review.
- Before starting work, contact the maintainer and confirm issue scope.

## Allowed Scope & PR Size Limits

Declarative policy lives in `.github/pr-policy.json` and is enforced by CI (`pr-policy`):

- **Target branch**: Always open pull requests against `dev`. External PRs targeting `main` are blocked. Internal PRs to `main` may only originate from `dev` or `hotfix/*`.
- **Green zone (default allowed for external PRs)**:
  - `src/presentation/views/**` (excluding `admin/**` and `devtools/**`)
  - `src/presentation/ui/**`
  - `src/presentation/layouts/**`
  - `src/game/rendering/**`
  - `src/features/display/**`
  - `src/features/sound/**`
  - `public/audio/**`
  - `tools/sprite-draft/**`
  - `tools/sprite-editor/**`
- **Yellow zone (requires maintainer `allow-yellow` label for external PRs)**:
  - `src/game/rules/**`, `src/game/content/**`, `src/game/runtime/**`, `src/game/world/**`, `src/features/**`, `src/platform/**`, `src/core/**`, `src/shared/**`, `api/*.ts`, `tools/balance/**`, `tools/load/**`, `tools/layout-check/**`, `docs/specs/**`, and any unclassified path (including `README.md`).
- **Red zone (maintainer-only; blocked on external PRs, flagged `[RISK:RED]` on internal PRs)**:
  - Auth/account/consents, game integrity/pacing/actionSchema/debug rules, `api/_data/**`, `api/_db/**`, `api/_server/**`, `api/admin.ts`, `api/cron/**`, `api/widget/**`, admin/devtools UI, `k8s/**`, `supabase/migrations/**`, `.github/**`, `.githooks/**`, `.gitmessage`, root governance policies (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `AI_POLICY.md`, `SECURITY.md`), `docs/principles/**`, `docs/workflows/**`, `.agents/**`, `.claude/**`, `.codex/**`, Docker/build/lint/package configs, release/version files, and all guard test files (`guardTestFiles`).
- **PR size cap (external PRs)**:
  - Maximum **15 changed files** and **600 changed lines** (additions + deletions). Larger changes require the maintainer `allow-large-pr` label.

## Branching & Isolated Worktree Rules

- Never commit or push directly to `dev` or `main`. Always work on a dedicated branch and merge via GitHub PR.
- Prefer an isolated `git worktree` branched from `origin/dev` so active work stays separated from the main checkout.
- Branch naming (`<type>/<short-slug>`):
  - Allowed types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`, `revert`.
  - Maintainer-only release & emergency branches: `chore/release-vX.Y.Z` (from `origin/dev`) and `hotfix/<slug>` (from `origin/main`).

## Commit Message Convention

Commit subjects and bodies are checked locally by `.githooks/commit-msg` and in CI by `tools/ci/governance-check.mjs`:

- **Subject format**:
  ```text
  <type>(<scope>): <summary>
  ```
  - Optional `!` before `:` for breaking changes (e.g., `refactor(api)!: ...`).
  - Allowed `type`: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`, `revert`.
  - `scope`: lowercase domain name matching `[a-z0-9-]+` (avoid cryptic abbreviations); optional when a change spans the entire repository.
  - Allowed non-conventional exceptions: `Merge ...`, `Revert "..."`, and `vX.Y.Z` for release merges into `main`.
- **Public-safe body rules**:
  - Describe changed code and responsibilities concisely.
  - Never include secrets, tokens, private keys, raw DB credentials, local machine paths, internal issue tracker keys, hidden thresholds, or exploit reproduction details (see [SECURITY.md](./SECURITY.md)).
- **AI assistance trailer**:
  - When AI assistance was used, you may add `Assisted-by: <Tool or Model>` as a commit trailer in addition to (or alongside) the PR disclosure checkbox (see [AI_POLICY.md](./AI_POLICY.md)).
- **Commit template**:
  - `.gitmessage` provides inline reminders and is configured automatically by `pnpm run setup:hooks`.

## Pull Request Templates

Select the template matching your change via GitHub's URL query parameter (`?template=<name>.md`):

| Change Type | Template Path | URL Query |
| --- | --- | --- |
| Default / General | `.github/PULL_REQUEST_TEMPLATE.md` | (default) |
| Feature, Content, UI | `.github/PULL_REQUEST_TEMPLATE/feature.md` | `?template=feature.md` |
| Bugfix & Hotfix | `.github/PULL_REQUEST_TEMPLATE/bugfix.md` | `?template=bugfix.md` |
| Refactoring & Performance | `.github/PULL_REQUEST_TEMPLATE/refactor.md` | `?template=refactor.md` |
| Release Chore | `.github/PULL_REQUEST_TEMPLATE/release.md` | `?template=release.md` |
| Docs, Governance, Build/CI | `.github/PULL_REQUEST_TEMPLATE/docs-chore.md` | `?template=docs-chore.md` |

CI (`pr-policy`) validates that every PR targeting `dev` (excluding internal `main -> dev` syncs and bot PRs) contains non-empty Summary and Local Verification sections, at least one checked `[x]` box in AI Assistance Disclosure, and all items checked in Public Boundary Check.

## Testing Strategy (Logic TDD & 6-Axis Regression)

- **Logic TDD**: For game rules, state transitions, validation, storage, and API logic, write a failing test first (RED), implement the minimal fix/feature (GREEN), then add edge-case regression tests. Bug fixes always begin with a reproduction test.
- **6 Regression Axes**:
  1. **Unit & domain logic**: `pnpm test`
  2. **Static & type safety**: `pnpm run lint`, `npx tsc -b`, `npx tsc -b api/tsconfig.json`
  3. **Architecture, stateless & UI guards**: enforced inside `pnpm test` (do not weaken or add exceptions to guard allowlists)
  4. **Bundle parity**: `pnpm run build && pnpm run build:server` (plus `pnpm run build:admin && pnpm run build:admin:server` when admin code changes)
  5. **Layout & visual fixture check**: `pnpm run layout:check:fixture` (when UI/layout changes)
  6. **PostgreSQL integration**: `pnpm run test:db` (requires Docker, when DB/query logic changes)

## Local Hooks & Verification Checklist

Enable repository Git hooks and the commit message template once per clone/worktree (also invoked safely during `pnpm install`):

```bash
pnpm install --frozen-lockfile
pnpm run setup:hooks
```

Run verification before opening or updating a pull request:

```bash
pnpm test
pnpm run lint
npx tsc -b
npx tsc -b api/tsconfig.json
pnpm run build
pnpm run build:server
pnpm run check:governance
```

Before requesting review, confirm:

1. No secrets, tokens, credentials, local paths, internal tracker keys, or sensitive operational details exist in diff or commit messages ([SECURITY.md](./SECURITY.md)).
2. Historical `supabase/migrations/*.sql` files already on `main` are untouched; schema changes use a new numbered migration.
3. Generated release files (`CHANGELOG.md`, `src/game/content/patchnotes.ts`) are untouched outside release/hotfix/version-bump branches.
4. AI assistance status is explicitly disclosed in the PR template ([AI_POLICY.md](./AI_POLICY.md)).
