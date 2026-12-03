// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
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
    expect(classifyPath('src/presentation/ui/uiGuard.test.ts', policy)).toBe('red');
    expect(classifyPath('tools/sprite-draft/spriteRules.test.ts', policy)).toBe('red');
    expect(classifyPath('src/game/rules/integrity.ts', policy)).toBe('red');
    expect(classifyPath('api/account.ts', policy)).toBe('red');
    expect(classifyPath('src/features/account/login.ts', policy)).toBe('red');
    expect(classifyPath('api/tsconfig.json', policy)).toBe('red');
    expect(classifyPath('src/platform/adapters/auth.ts', policy)).toBe('red');
    expect(classifyPath('tools/ci/prPolicyCheck.test.ts', policy)).toBe('red');
  });

  it('classifies green paths including display/sound features and normal views', () => {
    expect(classifyPath('src/presentation/views/game/Hud.tsx', policy)).toBe('green');
    expect(classifyPath('src/presentation/ui/Button.tsx', policy)).toBe('green');
    expect(classifyPath('src/features/display/theme.ts', policy)).toBe('green');
    expect(classifyPath('src/features/sound/sfx.ts', policy)).toBe('green');
    expect(classifyPath('tools/sprite-draft/fish.ts', policy)).toBe('green');
  });

  it('classifies yellow paths and fails safe to yellow for unknown root/new paths', () => {
    expect(classifyPath('src/game/rules/catch.ts', policy)).toBe('yellow');
    expect(classifyPath('src/features/bounty/model.ts', policy)).toBe('yellow');
    expect(classifyPath('api/action.ts', policy)).toBe('yellow');
    expect(classifyPath('README.md', policy)).toBe('yellow');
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
        fileStatuses: [{ status: 'M', path: 'src/presentation/ui/uiGuard.test.ts' }],
      }),
      policy,
    );
    expect(guardResult.ok).toBe(false);
    expect(guardResult.errors.some((e: string) => e.includes('uiGuard.test.ts'))).toBe(true);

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
