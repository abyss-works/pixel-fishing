# Contributing to pixel-fishing

Thank you for your interest in `pixel-fishing`.

## Invite / Allowlist-Only External Contributions

This repository is public for transparency and learning, but external pull requests are currently **allowlist-only** and limited to **pre-approved small issues**.

- Unsolicited external pull requests from authors not on the maintainer allowlist (`.github/pr-policy.json`) are automatically rejected by CI and will be closed without review.
- Before starting work, contact the maintainer and get explicit confirmation on an issue scope.

## Allowed Scope & PR Size Limits

For pre-approved external contributors:

- **Target branch**: Always open pull requests against `dev`. External PRs targeting `main` are blocked.
- **Green zone (default allowed)**:
  - `src/presentation/views/**` (excluding `admin/**` and `devtools/**`)
  - `src/presentation/ui/**`
  - `src/presentation/layouts/**`
  - `src/game/rendering/**`
  - `src/features/display/**`
  - `src/features/sound/**`
  - `public/audio/**`
  - `tools/sprite-draft/**`
  - `tools/sprite-editor/**`
- **Yellow zone (label required)**:
  - Core game rules/content/runtime/world, general features, platform/core/shared modules, top-level API handlers, and unlisted paths require the maintainer `allow-yellow` label.
- **Red zone (maintainer-only)**:
  - Auth, account, game integrity/pacing/schema rules, server/DB internals, admin/devtools, Kubernetes manifests, DB migrations, CI/hooks, build/package configs, release files, and guard test files cannot be modified in external PRs.
- **PR size cap**:
  - Maximum **15 changed files** and **600 changed lines** (additions + deletions). Larger changes require the maintainer `allow-large-pr` label.

## Local Verification Checklist

Before pushing your branch and opening a PR, run:

```bash
pnpm install --frozen-lockfile
pnpm test
pnpm run lint
npx tsc -b
npx tsc -b api/tsconfig.json
pnpm run build
pnpm run build:server
```

Also verify:

1. No secrets, tokens, private keys, raw database credentials, or local machine paths are included in code or commit messages.
2. Existing database migrations on `main` are untouched.
3. Generated release files (`CHANGELOG.md`, `src/game/content/patchnotes.ts`) are untouched.
4. Any AI assistance is disclosed according to [AI_POLICY.md](./AI_POLICY.md).
5. Security issues are never filed publicly; follow [SECURITY.md](./SECURITY.md).
