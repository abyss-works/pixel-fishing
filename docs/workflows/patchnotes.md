# Patch Notes & Public Changelog Workflow

Standards and tooling for maintaining public release manifests under `changelog/` and generating in-game patch notes (`src/game/content/patchnotes.ts`).

## 1. Public Manifest Schema (`changelog/<version>.mjs`)

Each version has one ESM module (`changelog/<X.Y.Z>.mjs`) exporting a default object containing **public-safe entries only**:

```js
export default {
  version: '0.22.7',
  date: '2026-12-09',
  summary: '추첨 이벤트를 직접 뽑아 확인하고, 종료 결과 알림이 생겼어요.',
  approvedHash: 'sha256:...',
  entries: [
    {
      id: '0.22.7-01',
      tier: 'public',
      tag: '기능',
      kind: 'feat',
      important: true,
      compact: '이벤트 결과 직접 뽑기 추가',
      public: '플레이어가 체감하는 변경 내용을 안내의 목소리로 적어요.',
      refs: { commits: ['c0a69253'] },
    },
  ],
};
```

### Version Fields

| Field | Required | Rules |
| --- | --- | --- |
| `version` | Yes | Semver `X.Y.Z` matching the filename `<X.Y.Z>.mjs`. |
| `date` | Yes | `YYYY-MM-DD` (KST date of version bump/release). |
| `summary` | When live public entries > 0 | Concise single-line system-level summary in 해요체 without digits. |
| `approvedHash` | Before production release | `sha256:<64 hex>` written only by `node tools/changelog.mjs approve`. |
| `entries` | Yes | Array of public entries (may be `[]` for versions without player-facing changes). |

### Entry Fields

| Field | Required | Rules |
| --- | --- | --- |
| `id` | Yes | `<version>-<NN>` (two-digit sequence, immutable once assigned). |
| `tier` | Yes | Strictly `'public'`. Non-public tiers and internal fields (`detail`, `changes`, `impact`, `admin`, private refs) are disallowed in public manifests. |
| `tag` | Yes | One of `기능`, `UI`, `밸런스`, `수정`, `기타`. |
| `kind` | Yes | One of `feat`, `fix`, `balance`, `ui`, `security`, `perf`, `deps`, `refactor`, `ops`, `tooling`, `test`. |
| `public` | Yes | Player-facing description in `docs/principles/LORE.md` 안내의 목소리 (해요체). |
| `compact` | No | Short noun-phrase summary for compact What's New cards (same no-digits rule). |
| `important` | No | Boolean (`true` highlights top cards in What's New). |
| `digitsReason` | Only when digits appear | Explicit justification when a digit is unavoidable in `public` or `compact` (e.g., proper noun/version label). |
| `supersedes` | No | Prior unreleased entry `id` replaced by this entry (never across an already-tagged release boundary). |
| `refs` | Yes | `{ commits: ['<7-40 hex sha>', ...] }` referencing public commits only. |

## 2. Tag Ordering

Entries within a version must follow this exact tag order (entries with the same tag grouped together):

```text
기능 -> UI -> 밸런스 -> 수정 -> 기타
```

## 3. Player-Facing Copy Rules (`docs/principles/LORE.md`)

- **Voice**: Use 안내의 목소리 (해요체). Keep each entry focused on a single player-visible change (1 sentence by default, at most 2 sentences).
- **No numbers**: Omit probabilities, multipliers, prices, item counts, tier numbers, and before/after numeric values from `summary`, `public`, and `compact` (unless justified in `digitsReason`).
- **Balance phrasing**: State direction only when clearly favorable to players (e.g., lowered cost or relaxed condition); use neutral wording (`조정했어요`) for mixed or stricter adjustments.
- **No spoilers or hidden systems**: Never expose hidden pity/protection mechanics, internal identifiers, or named/night fish spoilers.
- **No unchanged statements**: Only describe what was added, changed, or fixed.

## 4. Approval & Generation Commands

1. Validate all manifests, tag ordering, no-digits rules, public boundary leak filters, and generated patch-notes sync:
   ```bash
   pnpm run changelog:check
   ```
2. Approve public copy after review (updates `approvedHash` in each target manifest):
   ```bash
   node tools/changelog.mjs approve 0.22.7
   ```
3. Regenerate the managed region in `src/game/content/patchnotes.ts` (`pnpm run changelog:gen` updates `src/game/content/patchnotes.ts` while preserving existing historical `CHANGELOG.md`; on release branches where public `CHANGELOG.md` should also be regenerated, run `node tools/changelog.mjs gen --changelog`):
   ```bash
   pnpm run changelog:gen
   # On release branches when also regenerating public CHANGELOG.md:
   node tools/changelog.mjs gen --changelog
   ```
4. Print public GitHub Release notes to stdout for a release version:
   ```bash
   node tools/changelog.mjs release v0.22.7
   ```

`pnpm run changelog:check` validates both the generated region in `src/game/content/patchnotes.ts` and the on-disk `CHANGELOG.md` (verifying the current `package.json` version header `## [<version>]` exists and zero public boundary leaks appear). Never hand-edit inside the `// changelog-generated:begin` .. `// changelog-generated:end` region of `src/game/content/patchnotes.ts`.
