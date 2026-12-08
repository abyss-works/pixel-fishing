# Testing Workflow

Standard testing workflow and quality gates for `pixel-fishing`.

## 1. Logic-Layer TDD

Write a failing test first (`RED`), implement the minimal change to pass (`GREEN`), and expand edge-case regression tests before committing. Bug fixes always start with a failing reproduction test.

Logic layers subject to TDD:

- Game rules, content invariants, and world calculations (`src/game/`)
- Feature models and services (`src/features/*/model`, `src/features/*/service`)
- Platform contracts and adapters (`src/platform/`)
- HTTP APIs, realtime handlers, and data access (`api/`)
- Developer and CI verification tools (`tools/`)

Behavior-sensitive frontend rules (state transitions, input guards, accessibility role/name contracts) should be extracted into feature models (`src/features/*/model`) and unit-tested rather than coupled to DOM rendering.

## 2. Vitest Project Split (`node` / `dom` / `db`)

Tests are separated by runtime environment in `vite.config.ts` and `vitest.db.config.ts`:

| Project | Config | Environment | Scope |
| --- | --- | --- | --- |
| `node` | `vite.config.ts` | `node` (`threads`) | Pure logic, rules, models, services, adapters, static guards, server modules, tools (`**/*.test.ts` excluding DOM exceptions and DB tests) |
| `dom` | `vite.config.ts` | `happy-dom` (`vmThreads`) | React component interaction and browser-global tests (`**/*.test.tsx` and explicit `DOM_ONLY_TS_TESTS`) |
| `db` | `vitest.db.config.ts` | PostgreSQL (Testcontainers) | Real PostgreSQL schema, migration roundtrip, RLS, transaction, and API integration tests (`**/*.db.test.ts`) |

Do not place pure logic `.test.ts` files that have no browser-global dependency into `DOM_ONLY_TS_TESTS`.

## 3. Prohibited Test Anti-Patterns

- **No presentation jsdom CSS assertions**: Do not assert Tailwind/CSS class names (`toHaveClass`, `.className`), layout heights/colors, pixel rendering, or full UI copy strings via jsdom rendering. Use static source guards (`src/presentation/ui/uiGuard.test.ts`, `guestLockGuard.test.ts`, `motionGuard.test.ts`) for structural UI invariants.
- **No large DB action snapshots**: Do not add new broad `toMatchSnapshot()` assertions on full action responses in `api/*.db.test.ts`. Explicitly assert persisted rows, version increments, and emitted event kinds. Replace legacy large snapshots with explicit assertions when touching those actions.
- **No brittle balance or copy hardcoding**: Assert domain invariants, specification bounds, and message kinds rather than pinning arbitrary numeric values or full prose strings.

## 4. 6-Axis Regression Tests (No Common Feature Flags)

Releases ship without a global feature-flag toggle. Every change to game rules, feature models/services, or server APIs must cover all applicable regression axes:

1. **Happy path**: Expected state transitions, return values, and persisted mutations.
2. **Boundary & expiry conditions**: Threshold edges (0, min, max, exact equality), clock/day boundaries, expiration windows (e.g., `410` expired responses), and empty collections.
3. **Error recovery & retries**: Network failures, malformed inputs, partial failures, rollback guarantees, and idempotent retry behavior.
4. **Authorization & guest denial**: Unauthenticated requests (`401`), guest/insufficient-privilege denials (`403`), and cross-account isolation.
5. **Concurrency & optimistic locking**: Parallel mutations, version conflicts (`409 version-conflict`), row-level locking (`FOR UPDATE`), and duplicate-submission idempotency.
6. **Production-scale worst-case performance**: Realistic upper-bound inputs (full bag capacity, maximum accumulated idle duration, large batch/user counts) verifying execution time and event-loop lag budgets. Do not substitute toy-sized fixtures (such as 10-30 minute windows or 5-10 item arrays) for worst-case load tests.

## 5. Verification Commands & Audit Checklist

Run targeted tests while iterating, and run full verification before opening or updating a pull request:

```bash
pnpm test
pnpm run lint
npx tsc -b
npx tsc -b api/tsconfig.json
pnpm run guard:ui
pnpm run layout:check:fixture
pnpm run test:db
pnpm run check:governance
```

Pre-review audit checklist:

- [ ] Failing test observed (`RED`) before logic implementation (`GREEN`).
- [ ] Every new `.test.ts` without DOM globals runs under the `node` project.
- [ ] Zero new jsdom CSS class assertions or broad DB action `toMatchSnapshot()` additions.
- [ ] All 6 regression axes covered for changed logic/API paths, including worst-case scale inputs where loops, settlement, batches, or queries changed.
- [ ] Architecture, stateless server, and UI guard tests remain intact without unauthorized allowlist weakening.
