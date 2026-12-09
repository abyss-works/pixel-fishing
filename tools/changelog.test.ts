// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  approvalHash,
  applyRegion,
  checkPatchNotes,
  checkRelease,
  compareVersions,
  extractRegion,
  findLeaks,
  patchNotesView,
  releaseRange,
  renderChangelog,
  renderPatchNotesRegion,
  renderReleaseBody,
  run,
  setApprovedHash,
  supersededIds,
  validate,
} from './changelog.mjs';

const COMMIT = 'abc1234';

function makeEntry(version: string, seq: number, over: Record<string, unknown> = {}) {
  const id = `${version}-${String(seq).padStart(2, '0')}`;
  return {
    id,
    tier: 'public',
    tag: '기능',
    kind: 'feat',
    public: '새 기능이 생겼어요.',
    refs: { commits: [COMMIT] },
    ...over,
  };
}

function makeVersion(
  version: string,
  entries: Array<Record<string, unknown>>,
  over: Record<string, unknown> = {},
) {
  return {
    version,
    date: '2026-01-01',
    summary: '요약이에요.',
    entries,
    ...over,
  };
}

function withApproval(
  v: ReturnType<typeof makeVersion>,
  all: Array<ReturnType<typeof makeVersion>>,
) {
  return { ...v, approvedHash: approvalHash(v, supersededIds(all)) };
}

describe('compareVersions', () => {
  it('compares semver strings numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.22.7', '0.22.7')).toBe(0);
    expect(compareVersions('0.2.0', '0.18.0')).toBeLessThan(0);
    expect(compareVersions('v0.22.7', '0.22.6')).toBeGreaterThan(0);
  });
});

describe('validate (public-only manifest schema)', () => {
  it('accepts valid public manifests', () => {
    const all = [makeVersion('1.0.0', [makeEntry('1.0.0', 1)])];
    expect(validate(all, { lastReleased: null }).errors).toEqual([]);
  });

  it('rejects non-public tiers and private/internal fields', () => {
    const nonPublic = makeEntry('1.0.0', 1, { tier: 'internal' });
    const withPrivateFields = makeEntry('1.0.0', 2, {
      detail: '내부 상세',
      changes: [{ what: 'a', before: 'b', after: 'c' }],
      impact: '영향',
    });
    const r = validate([makeVersion('1.0.0', [nonPublic, withPrivateFields])], {
      lastReleased: null,
    });
    const joined = r.errors.join('\n');
    expect(joined).toContain('tier');
    expect(joined).toContain('detail');
    expect(joined).toContain('changes');
    expect(joined).toContain('impact');
  });

  it('enforces tag order 기능 -> UI -> 밸런스 -> 수정 -> 기타', () => {
    const outOfOrder = makeVersion('1.0.0', [
      makeEntry('1.0.0', 1, { tag: '수정', kind: 'fix' }),
      makeEntry('1.0.0', 2, { tag: '기능', kind: 'feat' }),
    ]);
    const r = validate([outOfOrder], { lastReleased: null });
    expect(r.errors.join('\n')).toContain('태그 순서');
  });

  it('enforces no-digits rule unless digitsReason is supplied', () => {
    const bad = makeVersion('1.0.0', [
      makeEntry('1.0.0', 1, { public: '물고기 3종이 추가됐어요.' }),
    ]);
    const ok = makeVersion('1.0.0', [
      makeEntry('1.0.0', 1, {
        public: '새 그래픽 v2가 적용됐어요.',
        digitsReason: '버전 명칭',
      }),
    ]);
    expect(validate([bad], { lastReleased: null }).errors.join('\n')).toContain('숫자');
    expect(validate([ok], { lastReleased: null }).errors).toEqual([]);
  });

  it('validates supersedes boundaries and approval hashes', () => {
    const v1 = makeVersion('1.0.0', [makeEntry('1.0.0', 1)]);
    const v2 = makeVersion('1.1.0', [
      makeEntry('1.1.0', 1, { supersedes: '1.0.0-01', public: '바뀐 기능이에요.' }),
    ]);
    const all = [v1, v2];
    expect(validate(all, { lastReleased: null, releasedVersions: ['0.9.0'] }).errors).toEqual([]);

    const acrossRelease = validate(all, { lastReleased: '1.0.0', releasedVersions: ['1.0.0'] });
    expect(acrossRelease.errors.join('\n')).toContain('이미 릴리즈된 버전');

    const badHash = { ...v1, approvedHash: 'sha256:' + '0'.repeat(64) };
    expect(validate([badHash], { lastReleased: null }).errors.join('\n')).toContain('승인 필요');
  });
});

describe('findLeaks (dynamically assembled boundary patterns)', () => {
  it('flags internal tracker keys, host paths, credentials, entry ids, and internal detail leaks', () => {
    const sampleLines = [
      ['fixes ', 'P', 'F', '-1234 in release'].join(''),
      ['see ', 'file', ':///', 'tmp/note.txt'].join(''),
      ['path ', '/', 'home/', 'tester/work'].join(''),
      ['path ', 'C:', '\\', 'Users', '\\', 'tester', '\\', 'work'].join(''),
      ['token ', 'ghp', '_abcdefghij123456'].join(''),
      '항목 0.22.7-01 노출',
      '이전 10, 이후 20으로 변경',
      'FIRST_CATCH_SPOT_CAPS 상한',
      'SELECT ... FOR UPDATE 잠금',
      '가중치 W_rem 보정',
      'supabase/migrations/0001_init.sql 반영',
    ].join('\n');

    const leaks = findLeaks('test-output', sampleLines);
    expect(leaks.length).toBeGreaterThanOrEqual(11);
    const joined = leaks.join('\n');
    expect(joined).toContain('internal-diff');
    expect(joined).toContain('internal-symbol');
    expect(joined).toContain('sql-lock');
    expect(joined).toContain('migration-path');
  });

  it('passes clean player-facing markdown without internal-diff false positives', () => {
    const clean =
      '## [0.22.7] - 2026-12-09\n\n### 기능\n\n- 새로운 이벤트 결과 확인이 생겼어요.\n- 이전 화면보다 이후 안내가 더 보기 편해졌어요.\n';
    expect(findLeaks('test-output', clean)).toEqual([]);
  });
});

describe('rendering & CLI workflow', () => {
  it('renders patchnotes region, release notes, and public changelog cleanly', () => {
    const v1 = makeVersion('0.2.0', [
      makeEntry('0.2.0', 1, { compact: '새 기능', important: true }),
    ]);
    const view = patchNotesView([v1]);
    expect(view).toHaveLength(1);
    expect(view[0].notes[0]).toEqual({
      tag: '기능',
      text: '새 기능이 생겼어요.',
      compact: '새 기능',
      important: true,
    });

    const region = renderPatchNotesRegion(view);
    const tpl = [
      'export const HEADER = 1;',
      '// changelog-generated:begin',
      '// old',
      '// changelog-generated:end',
      '',
    ].join('\n');
    const updated = applyRegion(tpl, region);
    expect(updated).not.toBeNull();
    expect(extractRegion(updated!)).toBe(region);
    expect(checkPatchNotes([v1], updated!)).toEqual([]);

    const releaseBody = renderReleaseBody([v1], ['0.2.0']);
    expect(releaseBody).toContain('## [0.2.0] - 2026-01-01');
    expect(releaseBody).toContain('- 새 기능이 생겼어요.');

    const fullChangelog = renderChangelog([v1]);
    expect(fullChangelog).toContain('# 변경 기록');
    expect(fullChangelog).toContain('[0.2.0]: https://github.com/abyss-works/pixel-fishing/releases/tag/v0.2.0');
  });

  it('runs approve, gen (without overwriting CHANGELOG.md), --check, and release end-to-end', async () => {
    const root = mkdtempSync(join(tmpdir(), 'pf-changelog-test-'));
    try {
      mkdirSync(join(root, 'changelog'), { recursive: true });
      mkdirSync(join(root, 'src', 'game', 'content'), { recursive: true });

      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'pixel-fishing', version: '0.2.0' }, null, 2),
        'utf8',
      );
      writeFileSync(join(root, 'src', 'version.ts'), "export const APP_VERSION = '0.2.0';\n", 'utf8');
      writeFileSync(
        join(root, 'CHANGELOG.md'),
        '# Historical Changelog\n\n## [0.2.0] - 2026-02-01\n\nPreserved content.\n',
        'utf8',
      );
      writeFileSync(
        join(root, 'src', 'game', 'content', 'patchnotes.ts'),
        [
          'export interface PatchNote { version: string; date: string; summary?: string; notes: unknown[]; }',
          '// changelog-generated:begin',
          'export const PATCH_NOTES: PatchNote[] = [];',
          '// changelog-generated:end',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        join(root, 'changelog', '0.2.0.mjs'),
        [
          'export default {',
          "  version: '0.2.0',",
          "  date: '2026-02-01',",
          "  summary: '새 기능이 추가됐어요.',",
          '  entries: [',
          '    {',
          "      id: '0.2.0-01',",
          "      tier: 'public',",
          "      tag: '기능',",
          "      kind: 'feat',",
          "      public: '새로운 낚시터가 열렸어요.',",
          "      refs: { commits: ['abc1234'] },",
          '    },',
          '  ],',
          '};',
          '',
        ].join('\n'),
        'utf8',
      );

      const gitStub = { tagVersions: ['0.1.0'] };
      const runCmd = async (argv: string[]) => {
        let out = '';
        let err = '';
        const code = await run(argv, {
          root,
          git: gitStub,
          stdout: (s: string) => {
            out += s;
          },
          stderr: (s: string) => {
            err += s;
          },
        });
        return { code, out, err };
      };

      const approveRes = await runCmd(['approve', '0.2.0']);
      expect(approveRes.code).toBe(0);
      expect(approveRes.out).toContain('0.2.0: sha256:');

      const genRes = await runCmd(['gen']);
      expect(genRes.code).toBe(0);
      // Historical CHANGELOG.md must remain untouched unless --changelog is explicitly passed
      expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).toBe(
        '# Historical Changelog\n\n## [0.2.0] - 2026-02-01\n\nPreserved content.\n',
      );

      // Drift between disk CHANGELOG.md and renderChangelog(included) must fail --check
      const driftRes = await runCmd(['--check']);
      expect(driftRes.code).toBe(1);
      expect(driftRes.err).toContain('공개 체인지로그 생성 결과와 다릅니다');

      // Explicit --changelog option writes strict public CHANGELOG.md
      const genChangelogRes = await runCmd(['gen', '--changelog']);
      expect(genChangelogRes.code).toBe(0);
      const generatedChangelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
      expect(generatedChangelog).toContain('## [0.2.0] - 2026-02-01');

      const checkRes = await runCmd(['--check', '--release', 'v0.2.0']);
      expect(checkRes.code).toBe(0);
      expect(checkRes.out).toContain('체인지로그 검사 통과');

      // Disk CHANGELOG.md with manual drift or leak must fail --check
      writeFileSync(
        join(root, 'CHANGELOG.md'),
        ['# Historical Changelog', '## [0.1.0] - 2026-01-01', `leak ${['P', 'F', '-999'].join('')}`].join(
          '\n',
        ),
        'utf8',
      );
      const badDiskRes = await runCmd(['--check']);
      expect(badDiskRes.code).toBe(1);
      expect(badDiskRes.err).toContain('공개 체인지로그 생성 결과와 다릅니다');
      expect(badDiskRes.err).toContain('tracker-key');

      // Restore valid disk CHANGELOG.md
      writeFileSync(join(root, 'CHANGELOG.md'), generatedChangelog, 'utf8');

      const relRes = await runCmd(['release', 'v0.2.0']);
      expect(relRes.code).toBe(0);
      expect(relRes.out).toContain('새로운 낚시터가 열렸어요.');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('setApprovedHash inserts or replaces approvedHash and checkRelease verifies range', () => {
    const src = "export default {\n  version: '1.0.0',\n  date: '2026-01-01',\n  summary: '요약',\n  entries: [],\n};\n";
    const hash = 'sha256:' + 'a'.repeat(64);
    const inserted = setApprovedHash(src, hash);
    expect(inserted).toContain(`approvedHash: '${hash}',`);
    const replaced = setApprovedHash(inserted, 'sha256:' + 'b'.repeat(64));
    expect(replaced).toContain(`approvedHash: 'sha256:${'b'.repeat(64)}',`);

    const v1 = makeVersion('0.2.0', [makeEntry('0.2.0', 1)]);
    const approvedV1 = withApproval(v1, [v1]);
    expect(releaseRange([approvedV1], 'v0.2.0', ['0.1.0']).map((v) => v.version)).toEqual(['0.2.0']);
    expect(checkRelease([approvedV1], 'v0.2.0', ['0.1.0'])).toEqual([]);
  });
});
