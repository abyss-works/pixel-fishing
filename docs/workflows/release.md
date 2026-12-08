# Release Workflow

Standard release, preview verification, production deployment, emergency hotfix, and rollback procedures for `pixel-fishing`.

## 1. Branch Topology & Deployment Window

- `dev`: Integration branch automatically deployed to the preview/staging environment via `stage-tag` CI.
- `main`: Production branch deployed via annotated release tags (`vX.Y.Z`).
- Direct commits or pushes to `dev` or `main` are prohibited; all changes merge through GitHub pull requests from isolated worktrees.
- **Production deployment window**: Do not merge to `main` or deploy to production during weekday daytime hours **KST 09:00-18:00** (Monday-Friday).
  - Preview builds and `chore/release-vX.Y.Z -> dev` PRs may run at any time.
  - Scheduled production releases during weekday KST 09:00-18:00 require explicitly notifying the maintainer that it is weekday daytime hours and receiving an **explicit re-confirmation (repeated explicit instruction)** before merging to `main` or pushing tags.
  - Emergency hotfixes (`hotfix/* -> main`) are exempt from the daytime freeze after verifying zero-lock rolling compatibility.

Check current KST time before production deployment:

```bash
TZ=Asia/Seoul date '+%a %H:%M'
```

## 2. Preview Release (`chore/release-vX.Y.Z -> dev`)

1. Open an isolated release worktree from `origin/dev`:
   ```bash
   node tools/worktree-open.mjs chore/release-vX.Y.Z
   ```
2. Update version references together:
   - `package.json` (`version`)
   - `src/version.ts` (`APP_VERSION`)
   - `k8s/prod/kustomization.yaml` (both `pixel-fishing` and `pixel-fishing-admin` `newTag: vX.Y.Z`)
3. Finalize public changelog manifests (`changelog/<version>.mjs`), approve player-facing copy when public entries exist, and regenerate `src/game/content/patchnotes.ts` (use `node tools/changelog.mjs gen --changelog` on release branches when also regenerating public `CHANGELOG.md`):
   ```bash
   node tools/changelog.mjs approve X.Y.Z
   pnpm run changelog:gen
   # Optional on release branches when regenerating public CHANGELOG.md:
   # node tools/changelog.mjs gen --changelog
   pnpm run changelog:check
   pnpm run release:precheck
   ```
4. Verify version consistency and commit atomically (`chore(release): vX.Y.Z`):
   ```bash
   pnpm exec vitest run src/version.test.ts
   pnpm run check:governance
   ```
5. Push `chore/release-vX.Y.Z` and open a PR targeting `dev` using the release PR template (`?template=release.md`).
6. Wait for PR CI (`gate`), complete cross-review (`node tools/pr-gate.mjs <PR>`), and merge into `dev`.
7. Wait for `dev` `stage-tag` CI to succeed, verify ArgoCD preview sync, and run preview smoke verification:
   ```bash
   pnpm run verify:stage
   ```
8. Complete manual gameplay QA on the preview environment before proceeding to production.

## 3. Production Release (`dev -> main`)

1. Confirm all pre-release gates are green:
   - `pnpm run release:precheck` passes (plus optional live cluster read-only check when `DEPLOY_SSH_HOST` or `KUBECONFIG` is configured).
   - Pending additive DB migrations (if any) are verified and applied before rolling pods require them (`docs/workflows/database.md`).
   - Deployment window rule (KST 09:00-18:00 weekday restriction) is satisfied or explicitly approved.
2. Open a PR from `dev` to `main` titled `vX.Y.Z`.
3. Pass all required PR checks (`gate`, `release-gate`) and local cross-review (`node tools/pr-gate.mjs <PR>`).
4. Before merging to `main` or pushing the release tag, present a **4-item final approval** summary and obtain explicit approval (plus an explicit weekday-daytime re-confirmation if currently KST 09:00-18:00 Mon-Fri):
   1. **Target version & branch**: `dev -> main`, `vX.Y.Z`
   2. **Change scope**: Included commits, key changes, and public/internal release scope
   3. **Risk & rollback plan**: DB migration/lock impact and data-first rollback criteria
   4. **Deployment time**: Current KST time and deployment window compliance
5. After explicit approval, merge into `main` using a **merge commit** whose subject is strictly `vX.Y.Z`:
   ```bash
   gh pr merge <PR> -R abyss-works/pixel-fishing --merge --subject "vX.Y.Z" --body ""
   ```
6. Create and push the annotated tag on `origin/main`:
   ```bash
   git fetch origin main
   git tag -a vX.Y.Z origin/main -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```
7. Publish the GitHub Release using the generated public notes:
   ```bash
   mkdir -p .local
   node tools/changelog.mjs release vX.Y.Z > .local/release-vX.Y.Z.md
   gh release create vX.Y.Z -R abyss-works/pixel-fishing --verify-tag --notes-file .local/release-vX.Y.Z.md
   ```
8. Synchronize `main` back into `dev` via a sync PR (`chore(release): sync main vX.Y.Z into dev`) so both branches share the release merge commit.
9. Perform post-deploy verification:
   - Confirm production CI image build and ArgoCD `Synced`/`Healthy` rollout.
   - Check application logs for zero `5xx` errors and verify a live save roundtrip.

## 4. Emergency Hotfix (`hotfix/* -> main`)

Use only for urgent production defects or data-integrity incidents:

1. Branch directly from `origin/main` in an isolated worktree:
   ```bash
   node tools/worktree-open.mjs hotfix/<slug> --base origin/main
   ```
2. Implement the minimal fix with a failing reproduction test and targeted verification.
3. Bump patch version `<version>` (for example `v0.22.8`, semver `<semver>`) across `package.json`, `src/version.ts`, and `k8s/prod/kustomization.yaml`, add `changelog/<semver>.mjs` (approve and regenerate `src/game/content/patchnotes.ts` if player-facing, using `node tools/changelog.mjs gen --changelog` when regenerating public `CHANGELOG.md`), and run `pnpm run changelog:check` and `pnpm run release:precheck`.
4. Push `hotfix/<slug>` and open a PR directly targeting `main` titled `<version>`.
5. Pass `gate`, `release-gate`, and `node tools/pr-gate.mjs <PR>`, obtain explicit 4-item production release approval, merge with subject `<version>`, push annotated tag `<version>`, and publish the GitHub Release (`mkdir -p .local` before redirecting `node tools/changelog.mjs release <version> > .local/release-<version>.md`).
6. Verify production health (ArgoCD `Synced`/`Healthy`, zero `5xx` pod logs, and DB data integrity; follow data-first rollback on failure), then unlink/remove the `node_modules` symlink/junction before removing the local hotfix worktree and branch:
   ```bash
   unlink .worktrees/<slug>/node_modules
   git worktree remove .worktrees/<slug>
   git branch -d hotfix/<slug>
   ```
7. Immediately after confirming recovery, catch up `dev` via a separate follow-up `main -> dev` sync PR (`chore(release): sync main <version> into dev`) and merge after PR CI (`gate`) passes:
   ```bash
   gh pr create -R abyss-works/pixel-fishing --base dev --head main --title "chore(release): sync main <version> into dev" --body "Sync hotfix <version> from main into dev"
   gh pr checks <sync-PR> -R abyss-works/pixel-fishing --watch
   gh pr merge <sync-PR> -R abyss-works/pixel-fishing --merge
   ```

## 5. Rollback Principle (Data First, Code Second)

1. **Stabilize and recover data first**: Stop ongoing corruption and restore or reconcile persisted database state before changing running code.
2. **Forward-compatible code rollback**: Roll back deployment image tags or revert commits via PR only after confirming backward schema compatibility under Expand-Contract rules (`docs/workflows/database.md`).
3. **Never run destructive `.down.sql` scripts as a default rollback**: Destructive drops risk irreversible player data loss; prefer additive fix-forward migrations.
