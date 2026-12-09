// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkPrBody,
  classifyPath,
  evaluatePrPolicy,
  formatStepSummary,
  matchGlob,
  parseNameStatusZ,
  parseNumstatTotal,
} from '../../.github/scripts/pr-policy-check.mjs';

const policy = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../.github/pr-policy.json'), 'utf8'),
);

function makeInput(overrides: Record<string, unknown> = {}) {
  return {
    author: 'wsk0715',
    authorAssociation: 'OWNER',
    isFork: false,
    baseRef: 'dev',
    headRef: 'feat/sample',
    labels: [] as string[],
    fileStatuses: [{ status: 'M', path: 'src/presentation/views/game/Hud.tsx' }],
    totalChangedLines: 20,
    existingMainMigrations: ['supabase/migrations/0001_init.sql', 'supabase/migrations/0052_widget.sql'],
    ...overrides,
  };
}

describe('matchGlob', () => {
  it('matches recursive globs, single-segment globs, and exact filenames', () => {
    expect(matchGlob('src/presentation/views/game/Hud.tsx', 'src/presentation/views/**')).toBe(true);
    expect(matchGlob('src/presentation/views2/Hud.tsx', 'src/presentation/views/**')).toBe(false);
    expect(matchGlob('api/action.ts', 'api/*.ts')).toBe(true);
    expect(matchGlob('api/_server/main.ts', 'api/*.ts')).toBe(false);
    expect(matchGlob('tsconfig.app.json', 'tsconfig*.json')).toBe(true);
    expect(matchGlob('api/tsconfig.json', 'tsconfig*.json')).toBe(false);
    expect(matchGlob('api/tsconfig.json', '**/tsconfig*.json')).toBe(true);
    expect(matchGlob('tsconfig.json', '**/tsconfig*.json')).toBe(true);
    expect(matchGlob('Dockerfile', 'Dockerfile')).toBe(true);
    expect(matchGlob('admin/Dockerfile', 'Dockerfile')).toBe(false);
  });
});

describe('classifyPath', () => {
  it('prioritizes redGlobs and guardTestFiles over greenGlobs and yellowGlobs', () => {
    expect(classifyPath('src/presentation/views/admin/Dashboard.tsx', policy)).toBe('red');
    expect(classifyPath('src/presentation/views/devtools/Panel.tsx', policy)).toBe('red');
    expect(classifyPath('src/presentation/ui/guestLockGuard.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/sprite-draft/spriteRules.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/ui-fast-guard.mjs', policy)).toBe('red');
    expect(classifyPath('tools/ui-slop-scanner.mjs', policy)).toBe('red');
    expect(classifyPath('src/game/rules/integrity.ts', policy)).toBe('red');
    expect(classifyPath('api/account.ts', policy)).toBe('red');
    expect(classifyPath('src/features/account/login.ts', policy)).toBe('red');
    expect(classifyPath('api/tsconfig.json', policy)).toBe('red');
    expect(classifyPath('src/platform/adapters/auth.ts', policy)).toBe('red');
    expect(classifyPath('tools/ci/prPolicyCheck.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/ci/governanceCheck.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/setup-hooks.mjs', policy)).toBe('red');
    expect(classifyPath('tools/spec-lint.mjs', policy)).toBe('red');
    expect(classifyPath('tools/spec-lint-allow.txt', policy)).toBe('red');
    expect(classifyPath('tools/spec-check.mjs', policy)).toBe('red');
    expect(classifyPath('tools/changelog.mjs', policy)).toBe('red');
    expect(classifyPath('tools/changelog.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/standaloneTools.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/check-html-mockup.mjs', policy)).toBe('red');
    expect(classifyPath('tools/worktree-open.mjs', policy)).toBe('red');
    expect(classifyPath('tools/pr-gate.mjs', policy)).toBe('red');
    expect(classifyPath('tools/release-precheck.mjs', policy)).toBe('red');
    expect(classifyPath('changelog/0.22.7.mjs', policy)).toBe('red');
    expect(classifyPath('AGENTS.md', policy)).toBe('red');
    expect(classifyPath('CLAUDE.md', policy)).toBe('red');
    expect(classifyPath('CONTRIBUTING.md', policy)).toBe('red');
    expect(classifyPath('AI_POLICY.md', policy)).toBe('red');
    expect(classifyPath('SECURITY.md', policy)).toBe('red');
    expect(classifyPath('.gitmessage', policy)).toBe('red');
    expect(classifyPath('docs/principles/PRODUCT.md', policy)).toBe('red');
    expect(classifyPath('docs/workflows/release.md', policy)).toBe('red');
    expect(classifyPath('.agents/skills/example/SKILL.md', policy)).toBe('red');
    expect(classifyPath('.claude/settings.json', policy)).toBe('red');
    expect(classifyPath('.codex/config.toml', policy)).toBe('red');
  });

  it('classifies green paths including display/sound features, normal views, and uiGuardTestFiles', () => {
    expect(classifyPath('src/presentation/views/game/Hud.tsx', policy)).toBe('green');
    expect(classifyPath('src/presentation/ui/Button.tsx', policy)).toBe('green');
    expect(classifyPath('src/presentation/ui/uiGuard.test.ts', policy)).toBe('green');
    expect(classifyPath('src/presentation/ui/motionGuard.test.ts', policy)).toBe('green');
    expect(classifyPath('tools/ui-slop-baseline.json', policy)).toBe('green');
    expect(policy.uiGuardTestFiles).toEqual([
      'src/presentation/ui/uiGuard.test.ts',
      'src/presentation/ui/motionGuard.test.ts',
      'tools/ui-slop-baseline.json',
    ]);
    expect(classifyPath('src/features/display/theme.ts', policy)).toBe('green');
    expect(classifyPath('src/features/sound/sfx.ts', policy)).toBe('green');
    expect(classifyPath('tools/sprite-draft/fish.ts', policy)).toBe('green');
  });

  it('classifies yellow paths and fails safe to yellow for unknown root/new paths', () => {
    expect(classifyPath('src/game/rules/catch.ts', policy)).toBe('yellow');
    expect(classifyPath('src/features/bounty/model.ts', policy)).toBe('yellow');
    expect(classifyPath('api/action.ts', policy)).toBe('yellow');
    expect(classifyPath('README.md', policy)).toBe('yellow');
    expect(classifyPath('docs/specs/fishing.md', policy)).toBe('yellow');
    expect(classifyPath('untracked-top-level/newFile.ts', policy)).toBe('yellow');
  });
});

describe('evaluatePrPolicy', () => {
  it('rejects unapproved external contributors', () => {
    const result = evaluatePrPolicy(
      makeInput({
        author: 'random-contributor',
        authorAssociation: 'NONE',
        isFork: true,
      }),
      policy,
    );
    expect(result.ok).toBe(false);
    expect(result.isExternal).toBe(true);
    expect(result.errors).toContain(
      'External pull requests are limited to pre-approved contributors. Please contact the maintainer before submitting a PR.',
    );
  });

  it('allows allowlisted external contributor on green files targeting dev', () => {
    const result = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        baseRef: 'dev',
        fileStatuses: [
          { status: 'M', path: 'src/presentation/views/game/Hud.tsx' },
          { status: 'M', path: 'src/features/sound/sfx.ts' },
        ],
        totalChangedLines: 120,
      }),
      policy,
    );
    expect(result.ok).toBe(true);
    expect(result.isExternal).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('requires allow-yellow label for external PRs touching yellow files', () => {
    const withoutLabel = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        fileStatuses: [{ status: 'M', path: 'src/game/rules/catch.ts' }],
      }),
      policy,
    );
    expect(withoutLabel.ok).toBe(false);
    expect(withoutLabel.errors.some((e: string) => e.includes('allow-yellow'))).toBe(true);

    const withLabel = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        labels: ['allow-yellow'],
        fileStatuses: [{ status: 'M', path: 'src/game/rules/catch.ts' }],
      }),
      policy,
    );
    expect(withLabel.ok).toBe(true);
  });

  it('blocks external PRs touching red files or guard tests even with labels', () => {
    const redResult = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        labels: ['allow-yellow', 'allow-large-pr'],
        fileStatuses: [{ status: 'M', path: 'src/presentation/views/admin/Panel.tsx' }],
      }),
      policy,
    );
    expect(redResult.ok).toBe(false);
    expect(redResult.errors.some((e: string) => e.includes('Red-zone'))).toBe(true);

    const guardResult = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        labels: ['allow-yellow', 'allow-large-pr'],
        fileStatuses: [{ status: 'M', path: 'src/presentation/ui/guestLockGuard.test.ts' }],
      }),
      policy,
    );
    expect(guardResult.ok).toBe(false);
    expect(guardResult.errors.some((e: string) => e.includes('guestLockGuard.test.ts'))).toBe(true);

    const uiGuardExternalResult = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        labels: ['allow-yellow', 'allow-large-pr'],
        fileStatuses: [
          { status: 'M', path: 'src/presentation/ui/uiGuard.test.ts' },
          { status: 'M', path: 'tools/ui-slop-baseline.json' },
        ],
      }),
      policy,
    );
    expect(uiGuardExternalResult.ok).toBe(false);
    expect(uiGuardExternalResult.errors.some((e: string) => e.includes('uiGuard.test.ts'))).toBe(true);
    expect(uiGuardExternalResult.errors.some((e: string) => e.includes('tools/ui-slop-baseline.json'))).toBe(true);

    const uiGuardInternalResult = evaluatePrPolicy(
      makeInput({
        fileStatuses: [
          { status: 'M', path: 'src/presentation/ui/uiGuard.test.ts' },
          { status: 'M', path: 'src/presentation/ui/motionGuard.test.ts' },
          { status: 'M', path: 'tools/ui-slop-baseline.json' },
        ],
      }),
      policy,
    );
    expect(uiGuardInternalResult.ok).toBe(true);
    expect(uiGuardInternalResult.warnings).toEqual([]);
    expect(uiGuardInternalResult.zones.red).toEqual([]);
    expect(uiGuardInternalResult.zones.green).toEqual([
      'src/presentation/ui/uiGuard.test.ts',
      'src/presentation/ui/motionGuard.test.ts',
      'tools/ui-slop-baseline.json',
    ]);

    const renameBypassResult = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        fileStatuses: [
          {
            status: 'R100',
            previousPath: 'api/admin.ts',
            path: 'src/presentation/views/game/Moved.ts',
          },
        ],
      }),
      policy,
    );
    expect(renameBypassResult.ok).toBe(false);
    expect(renameBypassResult.errors.some((e: string) => e.includes('api/admin.ts'))).toBe(true);
  });

  it('blocks external PRs targeting main', () => {
    const result = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        baseRef: 'main',
      }),
      policy,
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("External pull requests must target the 'dev' branch.");
  });

  it('enforces external file and changed line caps unless allow-large-pr label is present', () => {
    const manyFiles = Array.from({ length: 16 }, (_, idx) => ({
      status: 'M',
      path: `src/presentation/views/game/View${idx}.tsx`,
    }));

    const tooManyFiles = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        fileStatuses: manyFiles,
        totalChangedLines: 50,
      }),
      policy,
    );
    expect(tooManyFiles.ok).toBe(false);
    expect(tooManyFiles.errors.some((e: string) => e.includes('allow-large-pr'))).toBe(true);

    const tooManyLines = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        totalChangedLines: 601,
      }),
      policy,
    );
    expect(tooManyLines.ok).toBe(false);
    expect(tooManyLines.errors.some((e: string) => e.includes('allow-large-pr'))).toBe(true);

    const withLabel = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        labels: ['allow-large-pr'],
        fileStatuses: manyFiles,
        totalChangedLines: 900,
      }),
      policy,
    );
    expect(withLabel.ok).toBe(true);
  });

  it('restricts internal PRs targeting main to dev or hotfix/* branches', () => {
    const fromFeat = evaluatePrPolicy(
      makeInput({
        baseRef: 'main',
        headRef: 'feat/some-feature',
      }),
      policy,
    );
    expect(fromFeat.ok).toBe(false);
    expect(fromFeat.errors).toContain(
      "Pull requests to 'main' must originate from 'dev' or a 'hotfix/*' branch.",
    );

    const fromDev = evaluatePrPolicy(
      makeInput({
        baseRef: 'main',
        headRef: 'dev',
      }),
      policy,
    );
    expect(fromDev.ok).toBe(true);

    const fromHotfix = evaluatePrPolicy(
      makeInput({
        baseRef: 'main',
        headRef: 'hotfix/urgent-fix',
      }),
      policy,
    );
    expect(fromHotfix.ok).toBe(true);
  });

  it('emits [RISK:RED] warning and summary table for internal PRs touching red or guard files', () => {
    const input = makeInput({
      fileStatuses: [
        { status: 'M', path: 'api/_server/statelessGuard.test.ts' },
        { status: 'M', path: '.github/workflows/ci.yml' },
      ],
    });
    const result = evaluatePrPolicy(input, policy);
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w: string) => w.includes('[RISK:RED]'))).toBe(true);

    const summary = formatStepSummary(input, result);
    expect(summary).toContain('[RISK:RED]');
    expect(summary).toContain('| `api/_server/statelessGuard.test.ts` | Guard Test (Red) |');
    expect(summary).toContain('| `.github/workflows/ci.yml` | Red Zone |');

    const changelogGuardInput = makeInput({
      fileStatuses: [
        { status: 'M', path: 'tools/changelog.test.ts' },
        { status: 'M', path: 'tools/standaloneTools.test.ts' },
      ],
    });
    const changelogGuardResult = evaluatePrPolicy(changelogGuardInput, policy);
    expect(changelogGuardResult.ok).toBe(true);
    const changelogGuardSummary = formatStepSummary(changelogGuardInput, changelogGuardResult);
    expect(changelogGuardSummary).toContain('| `tools/changelog.test.ts` | Guard Test (Red) |');
    expect(changelogGuardSummary).toContain(
      '| `tools/standaloneTools.test.ts` | Guard Test (Red) |',
    );
  });

  it('blocks modifying, deleting, or renaming historical main migrations while allowing new additions', () => {
    const modified = evaluatePrPolicy(
      makeInput({
        fileStatuses: [{ status: 'M', path: 'supabase/migrations/0001_init.sql' }],
      }),
      policy,
    );
    expect(modified.ok).toBe(false);
    expect(modified.errors.some((e: string) => e.includes('Historical migration'))).toBe(true);

    const deleted = evaluatePrPolicy(
      makeInput({
        fileStatuses: [{ status: 'D', path: 'supabase/migrations/0052_widget.sql' }],
      }),
      policy,
    );
    expect(deleted.ok).toBe(false);

    const renamed = evaluatePrPolicy(
      makeInput({
        fileStatuses: [
          {
            status: 'R100',
            previousPath: 'supabase/migrations/0052_widget.sql',
            path: 'supabase/migrations/0053_widget.sql',
          },
        ],
      }),
      policy,
    );
    expect(renamed.ok).toBe(false);
    expect(renamed.errors.some((e: string) => e.includes('renamed'))).toBe(true);

    const added = evaluatePrPolicy(
      makeInput({
        fileStatuses: [{ status: 'A', path: 'supabase/migrations/0053_new_table.sql' }],
      }),
      policy,
    );
    expect(added.ok).toBe(true);
  });

  it('blocks manual edits to generated files outside release/hotfix/dev branches', () => {
    const onFeat = evaluatePrPolicy(
      makeInput({
        headRef: 'feat/my-branch',
        fileStatuses: [{ status: 'M', path: 'src/game/content/patchnotes.ts' }],
      }),
      policy,
    );
    expect(onFeat.ok).toBe(false);
    expect(onFeat.errors.some((e: string) => e.includes('Generated file'))).toBe(true);

    const onChangelogFeat = evaluatePrPolicy(
      makeInput({
        headRef: 'fix/bug',
        fileStatuses: [{ status: 'M', path: 'CHANGELOG.md' }],
      }),
      policy,
    );
    expect(onChangelogFeat.ok).toBe(false);

    for (const allowedBranch of ['dev', 'chore/release-0.23.0', 'release/0.23.0', 'hotfix/v0.22.5']) {
      const okResult = evaluatePrPolicy(
        makeInput({
          headRef: allowedBranch,
          fileStatuses: [
            { status: 'M', path: 'CHANGELOG.md' },
            { status: 'M', path: 'src/game/content/patchnotes.ts' },
          ],
        }),
        policy,
      );
      expect(okResult.ok).toBe(true);
    }

    const internalMainToDevSync = evaluatePrPolicy(
      makeInput({
        baseRef: 'dev',
        headRef: 'main',
        fileStatuses: [
          { status: 'M', path: 'CHANGELOG.md' },
          { status: 'M', path: 'src/game/content/patchnotes.ts' },
        ],
      }),
      policy,
    );
    expect(internalMainToDevSync.ok).toBe(true);

    const externalMainToDev = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        baseRef: 'dev',
        headRef: 'main',
        fileStatuses: [{ status: 'M', path: 'CHANGELOG.md' }],
      }),
      policy,
    );
    expect(externalMainToDev.ok).toBe(false);
    expect(externalMainToDev.errors.some((e: string) => e.includes('Generated file'))).toBe(true);

    const internalVersionBumpPr = evaluatePrPolicy(
      makeInput({
        baseRef: 'dev',
        headRef: 'fix/urgent-patch',
        fileStatuses: [
          { status: 'M', path: 'package.json' },
          { status: 'M', path: 'src/version.ts' },
          { status: 'M', path: 'CHANGELOG.md' },
          { status: 'M', path: 'src/game/content/patchnotes.ts' },
        ],
      }),
      policy,
    );
    expect(internalVersionBumpPr.ok).toBe(true);

    const internalPartialBump = evaluatePrPolicy(
      makeInput({
        baseRef: 'dev',
        headRef: 'fix/partial-bump',
        fileStatuses: [
          { status: 'M', path: 'package.json' },
          { status: 'M', path: 'CHANGELOG.md' },
        ],
      }),
      policy,
    );
    expect(internalPartialBump.ok).toBe(false);
    expect(internalPartialBump.errors.some((e: string) => e.includes('Generated file'))).toBe(true);

    const externalVersionBump = evaluatePrPolicy(
      makeInput({
        author: 'wsk0715',
        authorAssociation: 'NONE',
        isFork: true,
        baseRef: 'dev',
        headRef: 'fix/external-bump',
        fileStatuses: [
          { status: 'M', path: 'package.json' },
          { status: 'M', path: 'src/version.ts' },
          { status: 'M', path: 'CHANGELOG.md' },
        ],
      }),
      policy,
    );
    expect(externalVersionBump.ok).toBe(false);
    expect(externalVersionBump.errors.some((e: string) => e.includes('Generated file'))).toBe(true);
  });

  it('escapes backticks, pipes, and newlines in step summary Markdown', () => {
    const input = makeInput({
      headRef: 'feat/evil`branch|name\n## injected',
      fileStatuses: [{ status: 'M', path: '.github/weird`file|name\nline.yml' }],
    });
    const result = evaluatePrPolicy(input, policy);
    const summary = formatStepSummary(input, result);
    expect(summary).not.toContain('\n## injected');
    expect(summary).toContain('``feat/evil`branch\\|name ## injected``');
    expect(summary).toContain('| ``.github/weird`file\\|name line.yml`` | Red Zone |');
  });
});

describe('git diff parsers', () => {
  it('parses NUL-delimited name-status including renames', () => {
    const raw = 'M\0src/a.ts\0A\0supabase/migrations/0053_add.sql\0R100\0old.ts\0new.ts\0';
    expect(parseNameStatusZ(raw)).toEqual([
      { status: 'M', path: 'src/a.ts' },
      { status: 'A', path: 'supabase/migrations/0053_add.sql' },
      { status: 'R100', previousPath: 'old.ts', path: 'new.ts' },
    ]);
  });

  it('sums numstat lines and treats binary dashes as zero', () => {
    const raw = '12\t4\tsrc/a.ts\n-\t-\tpublic/audio/bgm.ogg\n3\t1\tsrc/b.ts\n';
    expect(parseNumstatTotal(raw)).toBe(20);
  });
});

const VALID_PR_BODY = [
  '## 변경 요약 / Summary',
  '',
  '- Add governance verification script and templates.',
  '',
  '## 검증 실행 결과 / Local Verification',
  '',
  '- [x] `pnpm test`',
  '- [ ] `pnpm run test:db` (N/A)',
  '',
  '## AI 도구 사용 고지 / AI Assistance Disclosure',
  '',
  '- [ ] AI 도구를 사용하지 않았습니다.',
  '- [x] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다.',
  '  - 사용 도구/모델 (Tool/Model): Example Model',
  '',
  '## 공개 경계 점검 / Public Boundary Check',
  '',
  '- [x] 비밀값·로컬 경로·비공개 메모가 포함되지 않았습니다.',
  '- [x] 기존 마이그레이션 파일을 수정하지 않았습니다.',
].join('\n');

describe('checkPrBody', () => {
  it('passes when all required sections and checkboxes are properly completed', () => {
    const result = checkPrBody(VALID_PR_BODY, {
      baseRef: 'dev',
      headRef: 'feat/oss-governance',
      isExternal: false,
      author: 'wsk0715',
    });
    expect(result).toEqual({ ok: true, skipped: false, errors: [] });
  });

  it('skips PR body checks for main target, internal main->dev sync, and bot authors', () => {
    expect(
      checkPrBody('', { baseRef: 'main', headRef: 'dev', isExternal: false, author: 'wsk0715' }),
    ).toEqual({ ok: true, skipped: true, errors: [] });

    expect(
      checkPrBody('', { baseRef: 'dev', headRef: 'main', isExternal: false, author: 'wsk0715' }),
    ).toEqual({ ok: true, skipped: true, errors: [] });

    expect(
      checkPrBody('', {
        baseRef: 'dev',
        headRef: 'chore/deps',
        isExternal: false,
        author: 'dependabot[bot]',
      }),
    ).toEqual({ ok: true, skipped: true, errors: [] });

    expect(
      checkPrBody('', {
        baseRef: 'dev',
        headRef: 'chore/sync',
        isExternal: false,
        author: 'github-actions',
      }),
    ).toEqual({ ok: true, skipped: true, errors: [] });

    const externalMainToDev = checkPrBody('', {
      baseRef: 'dev',
      headRef: 'main',
      isExternal: true,
      author: 'wsk0715',
    });
    expect(externalMainToDev.ok).toBe(false);
    expect(externalMainToDev.skipped).toBe(false);
  });

  it('fails when required sections are missing or checkboxes are unchecked', () => {
    const emptyRes = checkPrBody('', {
      baseRef: 'dev',
      headRef: 'feat/test',
      isExternal: false,
      author: 'wsk0715',
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.errors.length).toBeGreaterThanOrEqual(4);

    const missingAiCheck = VALID_PR_BODY.replace(
      '- [x] AI 도구를 사용했으며',
      '- [ ] AI 도구를 사용했으며',
    );
    const aiRes = checkPrBody(missingAiCheck, {
      baseRef: 'dev',
      headRef: 'feat/test',
      isExternal: false,
      author: 'wsk0715',
    });
    expect(aiRes.ok).toBe(false);
    expect(aiRes.errors.some((e: string) => e.includes('AI'))).toBe(true);

    const uncheckedBoundary = VALID_PR_BODY.replace(
      '- [x] 기존 마이그레이션 파일을 수정하지 않았습니다.',
      '- [ ] 기존 마이그레이션 파일을 수정하지 않았습니다.',
    );
    const boundaryRes = checkPrBody(uncheckedBoundary, {
      baseRef: 'dev',
      headRef: 'feat/test',
      isExternal: false,
      author: 'wsk0715',
    });
    expect(boundaryRes.ok).toBe(false);
    expect(boundaryRes.errors.some((e: string) => e.includes('Public Boundary'))).toBe(true);
  });

  it('ignores ## headings inside multiline HTML comments before splitting sections', () => {
    const commentedOutSections = [
      '<!--',
      '## 변경 요약 / Summary',
      '- Fake summary inside comment',
      '## 검증 실행 결과 / Local Verification',
      '- [x] `pnpm test`',
      '## AI 도구 사용 고지 / AI Assistance Disclosure',
      '- [x] Fake AI check inside comment',
      '## 공개 경계 점검 / Public Boundary Check',
      '- [x] Fake boundary check inside comment',
      '-->',
      '',
      '## 변경 요약 / Summary',
      '',
      '- Real summary',
    ].join('\n');

    const commentedResult = checkPrBody(commentedOutSections, {
      baseRef: 'dev',
      headRef: 'feat/comment-test',
      isExternal: false,
      author: 'wsk0715',
    });
    expect(commentedResult.ok).toBe(false);
    expect(commentedResult.errors.some((e: string) => e.includes('AI'))).toBe(true);
    expect(commentedResult.errors.some((e: string) => e.includes('Public Boundary'))).toBe(true);

    const bodyWithCommentedHeadingInsideSection = [
      '## 변경 요약 / Summary',
      '<!--',
      '## Ignored Fake Heading',
      '-->',
      '- Real summary after comment',
      '',
      '## 검증 실행 결과 / Local Verification',
      '- [x] `pnpm test`',
      '',
      '## AI 도구 사용 고지 / AI Assistance Disclosure',
      '- [x] AI 도구를 사용하지 않았습니다.',
      '',
      '## 공개 경계 점검 / Public Boundary Check',
      '- [x] 비밀값·로컬 경로·비공개 메모가 포함되지 않았습니다.',
    ].join('\n');

    const validResult = checkPrBody(bodyWithCommentedHeadingInsideSection, {
      baseRef: 'dev',
      headRef: 'feat/comment-test',
      isExternal: false,
      author: 'wsk0715',
    });
    expect(validResult).toEqual({ ok: true, skipped: false, errors: [] });
  });

  it('integrates PR body validation into evaluatePrPolicy when prBody is provided', () => {
    const bad = evaluatePrPolicy(makeInput({ prBody: '## 변경 요약 / Summary\n\nonly summary' }), policy);
    expect(bad.ok).toBe(false);
    expect(bad.errors.some((e: string) => e.includes('AI'))).toBe(true);

    const good = evaluatePrPolicy(makeInput({ prBody: VALID_PR_BODY }), policy);
    expect(good.ok).toBe(true);
  });

  it('validates all 6 repository PR templates contain the 4 required sections and pass when checked', () => {
    const templatePaths = [
      '../../.github/PULL_REQUEST_TEMPLATE.md',
      '../../.github/PULL_REQUEST_TEMPLATE/feature.md',
      '../../.github/PULL_REQUEST_TEMPLATE/bugfix.md',
      '../../.github/PULL_REQUEST_TEMPLATE/refactor.md',
      '../../.github/PULL_REQUEST_TEMPLATE/release.md',
      '../../.github/PULL_REQUEST_TEMPLATE/docs-chore.md',
    ];

    for (const relPath of templatePaths) {
      const raw = readFileSync(resolve(import.meta.dirname, relPath), 'utf8');
      expect(raw).toContain('## 변경 요약 / Summary');
      expect(raw).toContain('## 검증 실행 결과 / Local Verification');
      expect(raw).toContain('## AI 도구 사용 고지 / AI Assistance Disclosure');
      expect(raw).toContain('## 공개 경계 점검 / Public Boundary Check');

      // Simulate contributor ticking checkboxes
      const filled = raw.replaceAll('- [ ]', '- [x]');
      const res = checkPrBody(filled, {
        baseRef: 'dev',
        headRef: 'feat/test-template',
        isExternal: false,
        author: 'wsk0715',
      });
      expect(res).toEqual({ ok: true, skipped: false, errors: [] });
    }
  });
});
