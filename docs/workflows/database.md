# Database Migration Workflow

Zero-downtime PostgreSQL migration rules, immutability policy, security checks, and verification commands for `pixel-fishing`.

## 1. Historical Migration Immutability

- Every migration file under `supabase/migrations/` already merged to `origin/main` is **immutable**.
- Never edit, rename, or delete historical `supabase/migrations/*.sql` files.
- Always create a new numbered migration (`NNNN_<short_slug>.sql`, plus an optional matching `NNNN_<short_slug>.down.sql` for local roundtrip testing).
- Before picking the next 4-digit sequence number, check `origin/dev` and any active local worktrees (`git worktree list`) so concurrent branches do not collide.
- Keep `api/_db/schema.ts` synchronized with the SQL migrations.

## 2. Expand-Contract Zero-Downtime Rules

Production runs multiple stateless replicas with `RollingUpdate` (`maxUnavailable: 0`). Old and new application code run simultaneously during deployments and rollbacks.

1. **Expand (release N)**:
   - Add new tables, nullable columns, columns with safe defaults, or additive indexes (`CREATE INDEX CONCURRENTLY` when locking risk exists on large tables).
   - Keep old columns and read/write paths working so previous pods continue functioning.
2. **Migrate / Backfill (release N -> N+1)**:
   - Backfill existing rows in small bounded batches with idempotent SQL or dedicated scripts.
   - Verify data parity before switching reads/writes to the new structure.
3. **Contract (release N+1 or later)**:
   - Remove deprecated columns, constraints, or tables only after all running pods no longer reference them.
4. **Lock safety**:
   - Avoid long-held `ACCESS EXCLUSIVE` locks during active traffic.
   - Do not run destructive `.down.sql` scripts as a routine production rollback; prefer forward-compatible migrations.

## 3. Row-Level Security (RLS) & Object Ownership

For every new table, view, or function:

- Enable RLS explicitly (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) and define explicit least-privilege policies (or server-only access policies matching existing tables).
- Confirm table/index/sequence ownership and grants match the application database role (`app`) used at runtime (see `k8s/prod/deployment.yaml` init container migration settings).
- Verify ownership and boundary invariants against existing schema guard tests.

## 4. Verification Commands

Run real PostgreSQL integration tests (requires Docker) and static precheck before opening a PR:

```bash
pnpm run test:db
pnpm run release:precheck
npx tsc -b api/tsconfig.json
```

Targeted single-file execution during development:

```bash
pnpm exec vitest run --config vitest.db.config.ts api/<target>.db.test.ts
```

Pre-merge checklist:

- [ ] No historical `origin/main` migration files modified, renamed, or deleted.
- [ ] Migration numbers are strictly ascending and unique (`pnpm run release:precheck`).
- [ ] `api/_db/schema.ts` matches the new SQL DDL.
- [ ] Rolling deployment compatibility (Expand-Contract) verified for old + new pods running side-by-side.
- [ ] RLS enabled and object ownership/grants verified.
- [ ] `pnpm run test:db` passes cleanly including migration roundtrip tests.
