// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkCommitMessage,
  checkCommitSubject,
  resolveRangeFromEnv,
  scanDiff,
  scanLines,
} from './governance-check.mjs';
import { setupHooks } from '../setup-hooks.mjs';

const SETUP_HOOKS_SCRIPT = resolve(import.meta.dirname, '../setup-hooks.mjs');
const GOVERNANCE_SCRIPT = resolve(import.meta.dirname, './governance-check.mjs');

describe('governance-check: boundary rules', () => {
  it('detects all 9 public boundary violations using dynamically assembled fixtures', () => {
    const samples: Array<[string, string]> = [
      ['file-uri', ['see ', 'file', ':///', 'tmp/example.txt'].join('')],
      ['unix-home-path', ['path=', '/', 'home/', 'alice/work'].join('')],
      ['unix-home-path', ['path=', '/', 'home/', 'alice.kim/work'].join('')],
      ['macos-users-path', ['path=', '/', 'Users/', 'bob/work'].join('')],
      ['macos-users-path', ['path=', '/', 'Users/', 'bob.lee/work'].join('')],
      ['windows-users-path', ['path=', 'C:', '\\', 'Users', '\\', 'charlie', '\\', 'repo'].join('')],
      ['windows-users-path', ['path=', 'C:', '/', 'Users', '/', 'charlie', '/', 'repo'].join('')],
      [
        'windows-users-path',
        ['path="', 'C:', '\\\\', 'Users', '\\\\', 'charlie.dev', '\\\\', 'repo"'].join(''),
      ],
      ['private-key', ['-----', 'BEGIN ', 'RSA ', 'PRIVATE KEY', '-----'].join('')],
      ['github-classic-token', ['token=', 'ghp', '_1234567890abcdef'].join('')],
      ['github-fine-token', ['token=', 'github_pat', '_1234567890_abcdef'].join('')],
      ['postgres-credentials', ['postgres', 'ql://produser:s3cr3t@db.prod.internal:5432/app'].join('')],
      ['internal-tracker-key', ['fixes ', 'P', 'F', '-1042 in handler'].join('')],
      ['internal-tracker-key', ['tracks ', 'P', 'F', '-EPIC-19 milestone'].join('')],
    ];

    for (const [expectedRule, line] of samples) {
      const violations = scanLines([line], 'test-input');
      expect(violations.some((v) => v.rule === expectedRule)).toBe(true);
    }
  });

  it('respects postgres-credentials allowlisted placeholders and local hosts', () => {
    const allowedLines = [
      ['postgres', 'ql://${DB_USER}:${DB_PASS}@db.prod.internal/app'].join(''),
      ['postgres', 'ql://dev:pass@localhost:5432/app'].join(''),
      ['postgres', '://dev:pass@127.0.0.1:5432/app'].join(''),
      ['postgres', 'ql://dev:pass@db.example.test/app'].join(''),
      ['postgres', 'ql://dev:pass@example.com/app'].join(''),
      ['postgres', 'ql://dev:test-only-password@remote.host/app'].join(''),
      'css class pf-12 and prefix XPF-999 should not match',
    ];

    const violations = scanLines(allowedLines, 'allowed-input');
    expect(violations).toEqual([]);
  });

  it('scans only added lines in unified git diffs and attributes filenames', () => {
    const leakedPath = ['C:', '\\', 'Users', '\\', 'dev', '\\', 'secret.txt'].join('');
    const removedKey = ['P', 'F', '-555'].join('');
    const diff = [
      'diff --git a/src/demo.ts b/src/demo.ts',
      '--- a/src/demo.ts',
      '+++ b/src/demo.ts',
      '@@ -1,2 +1,2 @@',
      `-// removed ${removedKey}`,
      `+const note = "${leakedPath}";`,
      ' unchanged line',
    ].join('\n');

    const violations = scanDiff(diff);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      location: 'src/demo.ts',
      rule: 'windows-users-path',
    });
  });
});

describe('governance-check: commit subject & message validation', () => {
  it('accepts valid conventional commits, merge, revert, and release version subjects', () => {
    const validSubjects = [
      'feat(governance): 루트 정책 역할 재분배',
      'fix(api-auth): guard missing session cookie',
      'refactor: simplify parser',
      'perf(rendering)!: batch sprite draws',
      'test(ci): cover commit subject validation',
      'docs(readme): add policy links',
      'chore(deps): bump vitest',
      'ci(k8s): update staging tag',
      'build(vite): enable source map option',
      'revert(fishing): restore previous timing',
      'merge: v0.22.0을 dev에 동기화',
      'merge(away): 방치 정산 통합',
      'Merge pull request #123 from abyss-works/feat/sample',
      'Revert "feat(ui): add experimental banner"',
      'v0.22.7',
    ];

    for (const subject of validSubjects) {
      expect(checkCommitSubject(subject)).toEqual({ ok: true });
    }
  });

  it('rejects invalid commit subjects', () => {
    const invalidSubjects = [
      '',
      '   ',
      'update readme',
      'feature(ui): invalid type name',
      'feat(UpperScope): uppercase scope not allowed',
      'feat(scope_underscore): underscore scope not allowed',
      'feat(ui):missing space after colon',
      'feat(ui): ',
      'merge: ',
      'merge(away): ',
      'merge(BadScope): uppercase scope not allowed',
      'v0.22',
      'v0.22.7-extra',
    ];

    for (const subject of invalidSubjects) {
      const result = checkCommitSubject(subject);
      expect(result.ok).toBe(false);
    }
  });

  it('ignores git comments and scissor sections only when stripComments is enabled', () => {
    const badKey = ['P', 'F', '-777'].join('');
    const okMsg = [
      'feat(governance): add local hook checks',
      '',
      '- Add shared boundary scanner',
      'Assisted-by: Test Assistant',
      '# Comment with ignored text',
      '# ------------------------ >8 ------------------------',
      `# ${badKey} inside scissor diff is ignored`,
    ].join('\n');

    expect(checkCommitMessage(okMsg, { stripComments: true }).ok).toBe(true);

    const leakedMsg = [
      'fix(ci): update script',
      '',
      `- Related to ${badKey}`,
    ].join('\n');

    const result = checkCommitMessage(leakedMsg);
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.rule === 'internal-tracker-key')).toBe(true);
  });

  it('blocks hash-prefixed commit lines and invalid subjects when stripComments is false (default)', () => {
    const badKey = ['P', 'F', '-888'].join('');
    const badToken = ['ghp', '_abcdef1234567890'].join('');
    const hashBodyMsg = [
      'fix(ci): update check',
      '',
      `# leaked ${badKey}`,
      `# token ${badToken}`,
    ].join('\n');

    const defaultResult = checkCommitMessage(hashBodyMsg);
    expect(defaultResult.ok).toBe(false);
    expect(defaultResult.violations.some((v) => v.rule === 'internal-tracker-key')).toBe(true);
    expect(defaultResult.violations.some((v) => v.rule === 'github-classic-token')).toBe(true);

    const explicitFalseResult = checkCommitMessage('# not a valid subject\nfeat(ci): second line', {
      stripComments: false,
    });
    expect(explicitFalseResult.ok).toBe(false);
    expect(explicitFalseResult.violations.some((v) => v.rule === 'commit-subject')).toBe(true);

    const mergeWithLeak = checkCommitMessage(`Custom merge title\n\n# leaked ${badKey}`, {
      stripComments: false,
      skipSubjectCheck: true,
    });
    expect(mergeWithLeak.ok).toBe(false);
    expect(mergeWithLeak.violations.some((v) => v.rule === 'commit-subject')).toBe(false);
    expect(mergeWithLeak.violations.some((v) => v.rule === 'internal-tracker-key')).toBe(true);
  });

  it('supports --commit-msg CLI mode', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-gov-msg-'));
    try {
      const validFile = join(dir, 'COMMIT_EDITMSG_OK');
      writeFileSync(validFile, 'docs(governance): update policy guide\n', 'utf8');
      execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--commit-msg', validFile], {
        stdio: 'pipe',
      });

      const invalidFile = join(dir, 'COMMIT_EDITMSG_BAD');
      writeFileSync(invalidFile, 'bad commit title\n', 'utf8');
      expect(() =>
        execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--commit-msg', invalidFile], {
          stdio: 'pipe',
        }),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('setup-hooks: Docker-safe git hook configuration', () => {
  it('exits with code 0 without error in a directory lacking .git (Docker build simulation)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-no-git-'));
    try {
      const result = setupHooks({ cwd: dir });
      expect(result.configured).toBe(false);

      const output = execFileSync(process.execPath, [SETUP_HOOKS_SCRIPT], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(output).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips cleanly when .git exists but .githooks is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-no-hooks-'));
    try {
      writeFileSync(join(dir, '.git'), 'gitdir: ../fake\n', 'utf8');
      const result = setupHooks({ cwd: dir });
      expect(result.configured).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('configures core.hooksPath and commit.template inside a real git repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-real-git-'));
    try {
      execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
      mkdirSync(join(dir, '.githooks'), { recursive: true });
      writeFileSync(join(dir, '.gitmessage'), '# template\n', 'utf8');

      execFileSync(process.execPath, [SETUP_HOOKS_SCRIPT], {
        cwd: dir,
        stdio: 'pipe',
      });

      const hooksPath = execFileSync('git', ['config', '--local', '--get', 'core.hooksPath'], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();
      const template = execFileSync('git', ['config', '--local', '--get', 'commit.template'], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();

      expect(hooksPath).toBe('.githooks');
      expect(template).toBe('.gitmessage');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits cleanly when git binary is unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-missing-git-bin-'));
    try {
      mkdirSync(join(dir, '.git'), { recursive: true });
      mkdirSync(join(dir, '.githooks'), { recursive: true });

      const result = setupHooks({
        cwd: dir,
        runGit: () => {
          const err = new Error('spawnSync git ENOENT') as NodeJS.ErrnoException;
          err.code = 'ENOENT';
          throw err;
        },
      });
      expect(result.configured).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('governance-check: range and env resolution', () => {
  it('resolves git log/diff ranges from CI environment variables', () => {
    expect(
      resolveRangeFromEnv({
        EVENT_NAME: 'pull_request',
        PR_BASE_SHA: 'aaa111',
        PR_HEAD_SHA: 'bbb222',
      }),
    ).toEqual({
      logRange: 'aaa111..bbb222',
      diffRange: 'aaa111...bbb222',
    });

    expect(
      resolveRangeFromEnv({
        EVENT_NAME: 'push',
        BEFORE_SHA: 'ccc333',
        GITHUB_SHA: 'ddd444',
      }),
    ).toEqual({
      logRange: 'ccc333..ddd444',
      diffRange: 'ccc333..ddd444',
    });

    expect(
      resolveRangeFromEnv({
        EVENT_NAME: 'push',
        BEFORE_SHA: '0000000000000000000000000000000000000000',
        GITHUB_SHA: 'ddd444',
      }),
    ).toEqual({
      logRange: 'ddd444~1..ddd444',
      diffRange: 'ddd444~1..ddd444',
    });

    expect(resolveRangeFromEnv({})).toBeNull();
  });

  it('validates commit range end-to-end with --range CLI mode', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-gov-range-'));
    try {
      execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@example.test'], { cwd: dir, stdio: 'ignore' });

      writeFileSync(join(dir, 'base.txt'), 'hello\n', 'utf8');
      execFileSync('git', ['add', 'base.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'chore(init): seed repo'], { cwd: dir, stdio: 'ignore' });
      const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      writeFileSync(join(dir, 'clean.txt'), 'safe content\n', 'utf8');
      execFileSync('git', ['add', 'clean.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat(core): add safe file'], { cwd: dir, stdio: 'ignore' });
      const goodHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--range', baseSha, goodHead], {
        cwd: dir,
        stdio: 'pipe',
      });

      const leaked = ['see ', 'P', 'F', '-999'].join('');
      writeFileSync(join(dir, 'leaked.txt'), `${leaked}\n`, 'utf8');
      execFileSync('git', ['add', 'leaked.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'fix(core): add note'], { cwd: dir, stdio: 'ignore' });
      const badHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      expect(() =>
        execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--range', goodHead, badHead], {
          cwd: dir,
          stdio: 'pipe',
        }),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exempts 2-parent merge commit subjects in --range while still scanning merge and hash-prefixed bodies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-gov-merge-range-'));
    try {
      execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@example.test'], { cwd: dir, stdio: 'ignore' });

      writeFileSync(join(dir, 'base.txt'), 'base\n', 'utf8');
      execFileSync('git', ['add', 'base.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'chore(init): seed repo'], { cwd: dir, stdio: 'ignore' });
      const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      execFileSync('git', ['checkout', '-b', 'side-clean'], { cwd: dir, stdio: 'ignore' });
      writeFileSync(join(dir, 'side.txt'), 'side\n', 'utf8');
      execFileSync('git', ['add', 'side.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat(core): add side file'], { cwd: dir, stdio: 'ignore' });

      execFileSync('git', ['checkout', '-'], { cwd: dir, stdio: 'ignore' });
      writeFileSync(join(dir, 'main.txt'), 'main\n', 'utf8');
      execFileSync('git', ['add', 'main.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat(core): add main file'], { cwd: dir, stdio: 'ignore' });

      execFileSync(
        'git',
        ['merge', '--no-ff', 'side-clean', '-m', 'Custom 2-parent merge commit title'],
        { cwd: dir, stdio: 'ignore' },
      );
      const cleanMergeSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--range', baseSha, cleanMergeSha], {
        cwd: dir,
        stdio: 'pipe',
      });

      // 2-parent merge commit with boundary violation in body must still be rejected
      execFileSync('git', ['checkout', '-b', 'side-leak'], { cwd: dir, stdio: 'ignore' });
      writeFileSync(join(dir, 'side2.txt'), 'side2\n', 'utf8');
      execFileSync('git', ['add', 'side2.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat(core): add side2'], { cwd: dir, stdio: 'ignore' });

      execFileSync('git', ['checkout', '-'], { cwd: dir, stdio: 'ignore' });
      writeFileSync(join(dir, 'main2.txt'), 'main2\n', 'utf8');
      execFileSync('git', ['add', 'main2.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat(core): add main2'], { cwd: dir, stdio: 'ignore' });

      const leakedKey = ['P', 'F', '-1234'].join('');
      execFileSync(
        'git',
        ['merge', '--no-ff', 'side-leak', '-m', `Custom merge\n\nIncludes ${leakedKey}`],
        { cwd: dir, stdio: 'ignore' },
      );
      const leakMergeSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      expect(() =>
        execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--range', cleanMergeSha, leakMergeSha], {
          cwd: dir,
          stdio: 'pipe',
        }),
      ).toThrow();

      // Regular commit with `#`-prefixed line containing leaked token must be rejected in --range
      const leakedToken = ['ghp', '_1234567890abcdef'].join('');
      writeFileSync(join(dir, 'hash-body.txt'), 'ok\n', 'utf8');
      execFileSync('git', ['add', 'hash-body.txt'], { cwd: dir, stdio: 'ignore' });
      execFileSync(
        'git',
        [
          'commit',
          '--cleanup=verbatim',
          '-m',
          `fix(core): keep note\n\n# token=${leakedToken}`,
        ],
        { cwd: dir, stdio: 'ignore' },
      );
      const hashBodySha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

      expect(() =>
        execFileSync(process.execPath, [GOVERNANCE_SCRIPT, '--range', leakMergeSha, hashBodySha], {
          cwd: dir,
          stdio: 'pipe',
        }),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('governance-check: private paths, public doc content, and commit keyword blockers', () => {
  it('blocks adding or modifying forbidden private file paths while allowing deletion diffs', () => {
    const forbiddenPaths = [
      'docs/specs/admin-dashboard.md',
      'docs/specs/devtools.md',
      'docs/specs/cold-archive.md',
      'docs/specs/realtime.md',
      'docs/specs/balance-metrics.md',
      'docs/specs/night-fish.md',
      'docs/specs/desktop-widget.md',
      'docs/specs/world-lore.md',
      'docs/specs/region-design.md',
      'docs/specs/rarity-design.md',
      'docs/specs/region-1-2-seasia-spec.md',
      'docs/specs/region-1-4-madagascar.md',
      'docs/specs/region-1-5-south-atlantic.md',
      'docs/specs/region-1-6-north-atlantic.md',
      '.agents/skills/investigate-adversarial/SKILL.md',
      '.claude/agent-memory/owner-server/MEMORY.md',
    ];

    for (const filePath of forbiddenPaths) {
      const addDiff = [
        `diff --git a/${filePath} b/${filePath}`,
        'new file mode 100644',
        '--- /dev/null',
        `+++ b/${filePath}`,
        '@@ -0,0 +1 @@',
        '+content',
      ].join('\n');
      const addViolations = scanDiff(addDiff);
      expect(addViolations.length, `expected add block for ${filePath}`).toBeGreaterThan(0);

      const deleteDiff = [
        `diff --git a/${filePath} b/${filePath}`,
        'deleted file mode 100644',
        `--- a/${filePath}`,
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-removed secret content',
      ].join('\n');
      expect(scanDiff(deleteDiff), `expected delete allowed for ${filePath}`).toEqual([]);
    }
  });

  it('blocks forbidden public content patterns in docs/** and CHANGELOG.md added lines only', () => {
    const forbiddenDocSamples = [
      '어종 천장 보정',
      '조우 천장 도달',
      '네임드 천장 상태',
      '첫 경험 보장 캐치',
      'FIRST_CATCH_SPOT_CAPS 상수',
      '초기하 분포로 계산',
      'W_rem 비율',
      '화면 비노출 등급',
      '서버는 위치를 검증하지 않는다',
      '클라 주장으로 처리',
      'pos-redPos 분산',
      'stddev_samp 집계',
      '압력 누수 감소',
      '압력 세탁 방지',
    ];

    for (const sample of forbiddenDocSamples) {
      const docDiff = [
        'diff --git a/docs/specs/game.md b/docs/specs/game.md',
        '--- a/docs/specs/game.md',
        '+++ b/docs/specs/game.md',
        '@@ -1 +1,2 @@',
        ' existing',
        `+${sample}`,
      ].join('\n');
      expect(scanDiff(docDiff).length, `expected docs/** block for: ${sample}`).toBeGreaterThan(0);

      const changelogDiff = [
        'diff --git a/CHANGELOG.md b/CHANGELOG.md',
        '--- a/CHANGELOG.md',
        '+++ b/CHANGELOG.md',
        '@@ -1 +1,2 @@',
        ' existing',
        `+- ${sample}`,
      ].join('\n');
      expect(
        scanDiff(changelogDiff).length,
        `expected CHANGELOG.md block for: ${sample}`,
      ).toBeGreaterThan(0);

      const removalDiff = [
        'diff --git a/docs/specs/game.md b/docs/specs/game.md',
        '--- a/docs/specs/game.md',
        '+++ b/docs/specs/game.md',
        '@@ -1,2 +1 @@',
        `-${sample}`,
        ' existing',
      ].join('\n');
      expect(scanDiff(removalDiff), `expected removal allowed for: ${sample}`).toEqual([]);
    }

    // Self-excluded rule/test files must not trigger self-blocking on public doc patterns
    const selfDiff = [
      'diff --git a/tools/ci/governance-check.mjs b/tools/ci/governance-check.mjs',
      '--- a/tools/ci/governance-check.mjs',
      '+++ b/tools/ci/governance-check.mjs',
      '@@ -1 +1,2 @@',
      ' existing',
      '+const sample = "어종 천장 FIRST_CATCH_SPOT_CAPS";',
    ].join('\n');
    expect(scanDiff(selfDiff)).toEqual([]);
  });

  it('still enforces BOUNDARY_RULES on self-excluded governance and changelog tools', () => {
    const leakedToken = ['ghp', '_1234567890abcdef'].join('');
    const govDiff = [
      'diff --git a/tools/ci/governance-check.mjs b/tools/ci/governance-check.mjs',
      '--- a/tools/ci/governance-check.mjs',
      '+++ b/tools/ci/governance-check.mjs',
      '@@ -1 +1,2 @@',
      ' existing',
      `+const leaked = "${leakedToken}";`,
    ].join('\n');
    const govViolations = scanDiff(govDiff);
    expect(govViolations).toEqual([
      {
        location: 'tools/ci/governance-check.mjs',
        rule: 'github-classic-token',
      },
    ]);

    const leakedPath = ['C:', '\\', 'Users', '\\', 'dev', '\\', 'secret.txt'].join('');
    const changelogToolDiff = [
      'diff --git a/tools/changelog.mjs b/tools/changelog.mjs',
      '--- a/tools/changelog.mjs',
      '+++ b/tools/changelog.mjs',
      '@@ -1 +1,2 @@',
      ' existing',
      `+const localPath = "${leakedPath}";`,
    ].join('\n');
    const changelogViolations = scanDiff(changelogToolDiff);
    expect(changelogViolations).toEqual([
      {
        location: 'tools/changelog.mjs',
        rule: 'windows-users-path',
      },
    ]);
  });

  it('blocks forbidden public commit keywords in checkCommitMessage', () => {
    const forbiddenKeywords = [
      '어종 천장',
      '조우 천장',
      '네임드 천장',
      'namedPity',
      '첫 경험 보장',
      '초기하 분포',
      'W_rem',
      'pos-redPos',
      'stddev_samp',
      '압력 누수',
      '압력 세탁',
      '안티치트',
      '허니팟',
      '관리 저장소',
      '클러스터 관리 세션',
    ];

    for (const kw of forbiddenKeywords) {
      const result = checkCommitMessage(`fix(game): update logic\n\n- mentions ${kw}`);
      expect(result.ok, `expected commit block for keyword: ${kw}`).toBe(false);
      expect(result.violations.some((v) => v.rule === 'forbidden-commit-keyword')).toBe(true);
    }

    expect(checkCommitMessage('fix(docs): refine public boundary and cleanup').ok).toBe(true);
  });
});
