// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditFile, auditHtmlSource } from './check-html-mockup.mjs';
import {
  buildDebiasedPrompt,
  classifyPrRisk,
  mapRelevantSpecs,
  REVIEW_OUTPUT_JSON_SCHEMA,
} from './pr-gate.mjs';
import {
  checkProdKustomizationAndSentry,
  checkVersionParity,
  runReleasePrecheck,
} from './release-precheck.mjs';
import { inspectSource } from './ui-fast-guard.mjs';
import { buildCommands, parseArgs as parseWorktreeArgs } from './worktree-open.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const WORKTREE_SCRIPT = resolve(import.meta.dirname, './worktree-open.mjs');

function makeTempReleaseWorkspace(overrides: {
  pkgVersion?: string;
  tsVersion?: string;
  k8sTag?: string;
  deploymentYaml?: string;
  changelogBody?: string;
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pf-precheck-test-'));
  mkdirSync(join(dir, 'src', 'game', 'content'), { recursive: true });
  mkdirSync(join(dir, 'changelog'), { recursive: true });
  mkdirSync(join(dir, 'k8s', 'prod'), { recursive: true });
  mkdirSync(join(dir, 'supabase', 'migrations'), { recursive: true });

  const pkgVer = overrides.pkgVersion ?? '0.1.0';
  const tsVer = overrides.tsVersion ?? pkgVer;

  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'pixel-fishing', version: pkgVer }, null, 2),
    'utf8',
  );
  writeFileSync(join(dir, 'src', 'version.ts'), `export const APP_VERSION = '${tsVer}';\n`, 'utf8');
  writeFileSync(
    join(dir, 'CHANGELOG.md'),
    [
      '# 변경 기록',
      '',
      '이 파일은 공개 체인지로그 매니페스트에서 생성된다. 형식은 Keep a Changelog를 따른다.',
      '',
      `## [${pkgVer}] - 2026-01-01`,
      '',
      '### 기능',
      '',
      '- 초기 기능이 생겼어요.',
      '',
      `[${pkgVer}]: https://github.com/abyss-works/pixel-fishing/releases/tag/v${pkgVer}`,
      '',
    ].join('\n'),
    'utf8',
  );
  writeFileSync(
    join(dir, 'changelog', '0.1.0.mjs'),
    overrides.changelogBody ??
      [
        'export default {',
        "  version: '0.1.0',",
        "  date: '2026-01-01',",
        "  summary: '초기 버전이에요.',",
        '  entries: [',
        '    {',
        "      id: '0.1.0-01',",
        "      tier: 'public',",
        "      tag: '기능',",
        "      kind: 'feat',",
        "      public: '초기 기능이 생겼어요.',",
        "      refs: { commits: ['abc1234'] },",
        '    },',
        '  ],',
        '};',
        '',
      ].join('\n'),
    'utf8',
  );
  writeFileSync(
    join(dir, 'src', 'game', 'content', 'patchnotes.ts'),
    [
      'export interface PatchNote { version: string; date: string; summary?: string; notes: unknown[]; }',
      '// changelog-generated:begin',
      '// 이 영역은 생성 도구가 쓴다. 직접 고치지 않는다.',
      'export const PATCH_NOTES: PatchNote[] = [',
      '  {',
      "    version: '0.1.0',",
      "    date: '2026-01-01',",
      "    summary: '초기 버전이에요.',",
      '    notes: [',
      "      { tag: '기능', text: '초기 기능이 생겼어요.' },",
      '    ],',
      '  },',
      '];',
      '// changelog-generated:end',
      '',
    ].join('\n'),
    'utf8',
  );
  const k8sTag = overrides.k8sTag ?? `v${pkgVer}`;
  writeFileSync(
    join(dir, 'k8s', 'prod', 'kustomization.yaml'),
    [
      'images:',
      '  - name: ghcr.io/abyss-works/pixel-fishing',
      `    newTag: ${k8sTag}`,
      '  - name: ghcr.io/abyss-works/pixel-fishing-admin',
      `    newTag: ${k8sTag}`,
      '',
    ].join('\n'),
    'utf8',
  );

  const defaultWorkload = [
    'envFrom:',
    '  - secretRef:',
    '      name: pixel-fishing',
    '',
  ].join('\n');
  writeFileSync(
    join(dir, 'k8s', 'prod', 'deployment.yaml'),
    overrides.deploymentYaml ?? defaultWorkload,
    'utf8',
  );
  writeFileSync(join(dir, 'k8s', 'prod', 'realtime.yaml'), defaultWorkload, 'utf8');
  writeFileSync(join(dir, 'k8s', 'prod', 'admin.yaml'), defaultWorkload, 'utf8');
  writeFileSync(join(dir, 'supabase', 'migrations', '0001_init.sql'), 'select 1;\n', 'utf8');

  return dir;
}

describe('release-precheck.mjs', () => {
  it('passes --static-only on a valid workspace', async () => {
    const dir = makeTempReleaseWorkspace();
    try {
      let stdout = '';
      let stderr = '';
      const code = await runReleasePrecheck(
        { staticOnly: true },
        {
          rootDir: dir,
          git: null,
          out: (s: string) => {
            stdout += s;
          },
          err: (s: string) => {
            stderr += s;
          },
        },
      );
      expect(code).toBe(0);
      expect(stderr).toBe('');
      expect(stdout).toContain('릴리즈 사전 점검 통과.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects SSH option injection in DEPLOY_SSH_HOST without invoking ssh', async () => {
    const dir = makeTempReleaseWorkspace();
    try {
      let sshCalled = false;
      let stderr = '';
      const code = await runReleasePrecheck(
        { staticOnly: false },
        {
          rootDir: dir,
          git: null,
          env: {
            DEPLOY_SSH_HOST: '-oProxyCommand=id',
            DEPLOY_K8S_NAMESPACE: 'prod-ns',
            DEPLOY_K8S_SECRET: 'app-secret',
          },
          execFn: () => {
            sshCalled = true;
            return '';
          },
          out: () => {},
          err: (s: string) => {
            stderr += s;
          },
        },
      );
      expect(code).toBe(1);
      expect(sshCalled).toBe(false);
      expect(stderr).toContain('DEPLOY_SSH_HOST');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('passes -- delimiter before ssh host when DEPLOY_SSH_HOST is valid', async () => {
    const dir = makeTempReleaseWorkspace();
    try {
      let capturedArgs: string[] = [];
      const code = await runReleasePrecheck(
        { staticOnly: false },
        {
          rootDir: dir,
          git: null,
          env: {
            DEPLOY_SSH_HOST: 'deploy@prod-host.internal',
            DEPLOY_K8S_NAMESPACE: 'prod-ns',
            DEPLOY_K8S_SECRET: 'app-secret',
          },
          execFn: (_cmd: string, args: string[]) => {
            capturedArgs = args;
            return 'SENTRY_DSN\nBETTER_AUTH_SECRET\n';
          },
          out: () => {},
          err: () => {},
        },
      );
      expect(code).toBe(0);
      expect(capturedArgs).toContain('--');
      expect(capturedArgs.indexOf('--')).toBeLessThan(
        capturedArgs.indexOf('deploy@prod-host.internal'),
      );
      expect(capturedArgs.join(' ')).toContain('-n prod-ns get secret app-secret');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('requires DEPLOY_K8S_NAMESPACE and DEPLOY_K8S_SECRET for remote checks', async () => {
    const dir = makeTempReleaseWorkspace();
    try {
      let stderr = '';
      const code = await runReleasePrecheck(
        { staticOnly: false },
        {
          rootDir: dir,
          git: null,
          env: { DEPLOY_SSH_HOST: 'deploy@prod-host.internal' },
          execFn: () => '',
          out: () => {},
          err: (s: string) => {
            stderr += s;
          },
        },
      );
      expect(code).toBe(1);
      expect(stderr).toContain('DEPLOY_K8S_NAMESPACE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails on version mismatch, placeholder SENTRY_DSN, and broken changelog syntax', async () => {
    const dir = makeTempReleaseWorkspace({
      pkgVersion: '0.1.0',
      tsVersion: '0.1.1',
      deploymentYaml: [
        'env:',
        '  - name: SENTRY_DSN',
        '    value: "https://your_key@example.com/123"',
        '',
      ].join('\n'),
      changelogBody: 'export default { broken syntax ;;;',
    });
    try {
      const ver = checkVersionParity(dir);
      expect(ver.errors.join('\n')).toContain('버전 불일치');

      const k8s = checkProdKustomizationAndSentry(dir);
      expect(k8s.errors.join('\n')).toContain('SENTRY_DSN');

      let stderr = '';
      const code = await runReleasePrecheck(
        { staticOnly: true },
        {
          rootDir: dir,
          git: null,
          out: () => {},
          err: (s: string) => {
            stderr += s;
          },
        },
      );
      expect(code).toBe(1);
      expect(stderr).toContain('체인지로그를 읽지 못했습니다');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when k8s/prod newTag differs from package.json version even without --release', () => {
    const dir = makeTempReleaseWorkspace({
      pkgVersion: '0.1.0',
      k8sTag: 'v0.0.9',
    });
    try {
      const k8s = checkProdKustomizationAndSentry(dir);
      expect(k8s.errors.join('\n')).toContain('package.json 버전(v0.1.0)과 이미지 태그(v0.0.9)가 다릅니다');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('worktree-open.mjs', () => {
  it('rejects unsafe base refs, leading dashes, and dot path segments', () => {
    const invalidInputs = [
      ['feat/demo', '--base=--upload-pack=id'],
      ['feat/demo', '--base', '--upload-pack=id'],
      ['feat/demo', '--base='],
      ['feat/demo', '--base', 'origin/-bad'],
      ['feat/demo', '--base=origin/-bad'],
      ['-bad-branch/demo'],
      ['feat/-bad'],
      ['feat/.'],
      ['feat/..'],
      ['feat/demo', '.'],
      ['feat/demo', '..'],
      ['feat/demo', '-bad-slug'],
    ];

    for (const argv of invalidInputs) {
      expect(() => parseWorktreeArgs(argv)).toThrow();
    }
  });

  it('accepts valid feat/demo --dry-run and adds -- safety separators to git commands', () => {
    const parsed = parseWorktreeArgs(['feat/demo', '--dry-run']);
    expect(parsed).toMatchObject({
      help: false,
      branch: 'feat/demo',
      slug: 'demo',
      base: 'origin/dev',
      dryRun: true,
    });

    const cmds = buildCommands(parsed, REPO_ROOT);
    expect(cmds.fetchArgs).toEqual(['fetch', 'origin', '--', 'dev']);
    expect(cmds.worktreeArgs).toEqual([
      'worktree',
      'add',
      '-b',
      'feat/demo',
      '--',
      '.worktrees/demo',
      'origin/dev',
    ]);

    const cliOut = execFileSync(process.execPath, [WORKTREE_SCRIPT, 'feat/demo', '--dry-run'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(cliOut).toContain('.worktrees/demo');
    expect(cliOut).toContain('git worktree add -b feat/demo -- .worktrees/demo origin/dev');
  });
});

describe('pr-gate.mjs', () => {
  it('maps changelog/<ver>.mjs to release and patchnotes workflow docs', () => {
    const mapped = mapRelevantSpecs(['changelog/0.22.7.mjs'], { rootDir: REPO_ROOT });
    expect(mapped).toContain('docs/workflows/release.md');
    expect(mapped).toContain('docs/workflows/patchnotes.md');
  });

  it('classifies Red, Yellow, and Green paths accurately', () => {
    const redRes = classifyPrRisk({
      baseRef: 'dev',
      files: [
        'tools/release-precheck.mjs',
        'tools/changelog.mjs',
        'changelog/0.22.7.mjs',
        'tools/standaloneTools.test.ts',
        'tools/ui-fast-guard.mjs',
        'tools/ui-slop-scanner.mjs',
      ],
      additions: 10,
      deletions: 2,
    });
    expect(redRes.tier).toBe(2);
    expect(redRes.zoneCounts.red).toBe(6);

    const yellowRes = classifyPrRisk({
      baseRef: 'dev',
      files: ['src/game/rules/logic.ts'],
      additions: 10,
      deletions: 2,
    });
    expect(yellowRes.tier).toBe(1);
    expect(yellowRes.zoneCounts.yellow).toBe(1);

    const greenRes = classifyPrRisk({
      baseRef: 'dev',
      files: ['src/presentation/ui/Button.tsx'],
      additions: 10,
      deletions: 5,
    });
    expect(greenRes.tier).toBe(0);
    expect(greenRes.zoneCounts.green).toBe(1);
  });

  it('keeps uiGuardTestFiles (including ui-slop-baseline.json) in Tier 1 and loads DESIGN.md/UI-UX.md with ui-slop review axis', () => {
    const uiGuardRes = classifyPrRisk({
      baseRef: 'dev',
      files: [
        'src/presentation/ui/uiGuard.test.ts',
        'src/presentation/ui/motionGuard.test.ts',
        'tools/ui-slop-baseline.json',
      ],
      additions: 20,
      deletions: 5,
    });
    expect(uiGuardRes.tier).toBe(1);
    expect(uiGuardRes.reviewCount).toBe(1);
    expect(uiGuardRes.humanApprovalRequired).toBe(false);
    expect(uiGuardRes.zoneCounts.red).toBe(0);
    expect(uiGuardRes.zoneCounts.green).toBe(3);

    const mapped = mapRelevantSpecs(['src/presentation/views/game/Hud.tsx'], { rootDir: REPO_ROOT });
    expect(mapped).toContain('docs/principles/DESIGN.md');
    expect(mapped).toContain('docs/principles/UI-UX.md');
    expect(mapped).toContain('docs/specs/ui-system.md');

    const schema = JSON.parse(REVIEW_OUTPUT_JSON_SCHEMA);
    expect(schema.properties.findings.items.properties.category.enum).toContain('ui-slop');

    const prompt = buildDebiasedPrompt({
      files: ['src/presentation/views/game/Hud.tsx'],
      diffText: '+<Note>설명</Note>',
    });
    expect(prompt).toContain('ui-slop');
    expect(prompt).toContain('(f) UI anti-slop');
    expect(prompt).toContain('internal issue keys');
    expect(prompt).toContain('private repository names');
  });
});

describe('ui-fast-guard.mjs: structural UI slop ratchet', () => {
  const testFile = 'src/presentation/views/demo/SampleModal.tsx';

  it('passes at baseline, blocks new text-2xs/text-[10px]/<Note>, and allows // ui-note-ok: irreversible', () => {
    const baseline = {
      [testFile]: { sub12Arbitrary: 0, text2xs: 1, noteUsage: 0 },
    };

    const atBaseline = inspectSource(
      testFile,
      'export const A = () => <div className="text-2xs">기존</div>;',
      { slopBaseline: baseline },
    );
    expect(atBaseline.filter((v) => v.rule.startsWith('slop-'))).toEqual([]);

    const extraText2xs = inspectSource(
      testFile,
      'export const A = () => <div className="text-2xs"><span className="text-2xs">신규</span></div>;',
      { slopBaseline: baseline },
    );
    expect(extraText2xs.some((v) => v.rule === 'slop-text-2xs')).toBe(true);

    const sub12 = inspectSource(
      testFile,
      'export const A = () => <span className="text-[10px]">초소형</span>;',
      { slopBaseline: {} },
    );
    expect(sub12.some((v) => v.rule === 'slop-sub12-arbitrary')).toBe(true);

    const sub12SmallAndDecimal = inspectSource(
      testFile,
      'export const A = () => <span className="text-[8px] text-[10.5px] text-[11.5px]">미세</span>;',
      { slopBaseline: {} },
    );
    expect(sub12SmallAndDecimal.some((v) => v.rule === 'slop-sub12-arbitrary')).toBe(true);

    const templateLiteralSlop = inspectSource(
      testFile,
      [
        'export const A = ({ foo, ok }: { foo: string; ok: boolean }) => (',
        '  <div className={`text-2xs ${foo}`}>',
        '    <span className={`text-[10px] ${ok ? `text-2xs` : ""}`} />',
        '  </div>',
        ');',
      ].join('\n'),
      { slopBaseline: {} },
    );
    expect(templateLiteralSlop.some((v) => v.rule === 'slop-text-2xs')).toBe(true);
    expect(templateLiteralSlop.some((v) => v.rule === 'slop-sub12-arbitrary')).toBe(true);

    const unexemptNote = inspectSource(
      testFile,
      'export const A = () => <Note>장황한 설명문</Note>;',
      { slopBaseline: {} },
    );
    expect(unexemptNote.some((v) => v.rule === 'slop-note-usage')).toBe(true);

    const exemptNote = inspectSource(
      testFile,
      [
        'export const A = () => (',
        '  // ui-note-ok: irreversible',
        '  <Note>되돌릴 수 없어요.</Note>',
        ');',
      ].join('\n'),
      { slopBaseline: {} },
    );
    expect(exemptNote.filter((v) => v.rule.startsWith('slop-'))).toEqual([]);
  });

  it('scans .ts files under src/presentation/ and detects sub-12px rem/em arbitrary tokens', () => {
    const tsFile = 'src/presentation/ui/hud/demoTokens.ts';
    const tsSlop = inspectSource(
      tsFile,
      "export const BAD = 'text-2xs text-[0.625rem] text-[0.7em]';",
      { slopBaseline: {} },
    );
    expect(tsSlop.some((v) => v.rule === 'slop-text-2xs')).toBe(true);
    expect(tsSlop.some((v) => v.rule === 'slop-sub12-arbitrary')).toBe(true);

    const okRemEm = inspectSource(
      tsFile,
      "export const OK = 'text-[0.75rem] text-[0.8em] text-[12px]';",
      { slopBaseline: {} },
    );
    expect(okRemEm.filter((v) => v.rule.startsWith('slop-'))).toEqual([]);
  });
});

describe('check-html-mockup.mjs', () => {
  it('passes clean HTML and blocks forbidden punctuation and emoji', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pf-mockup-test-'));
    try {
      const cleanPath = join(dir, 'clean.html');
      const dirtyPath = join(dir, 'dirty.html');

      writeFileSync(
        cleanPath,
        [
          '<!doctype html>',
          '<html lang="ko"><head><title>시안</title></head>',
          '<body><main><h1>보상 목록</h1><p>우편함에서 수령할 수 있어요.</p></main></body></html>',
        ].join('\n'),
        'utf8',
      );

      writeFileSync(
        dirtyPath,
        [
          '<!doctype html>',
          '<html lang="ko"><head><title>시안</title></head>',
          '<body><main><p>금지 가운뎃점·및 대시—그리고 이모지 🎣 테스트</p></main></body></html>',
        ].join('\n'),
        'utf8',
      );

      expect(auditFile(cleanPath)).toEqual([]);

      const violations = auditFile(dirtyPath);
      const joined = violations.join('\n');
      expect(joined).toContain('[forbidden-char]');
      expect(joined).toContain("'·'");
      expect(joined).toContain("'—'");
      expect(joined).toContain('[emoji-symbol]');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects [slop-sub-11px] (decimal + inline style) and [slop-note-dump] while ignoring .is-before, data-defect-sample, and <details>', () => {
    const sloppyHtml = [
      '<!doctype html>',
      '<html lang="ko"><head><style>',
      '.tiny { font-size: 10px; }',
      '.decimal-tiny { font-size: 10.5px; }',
      '.subpixel-tiny { font-size: 0.5px; }',
      '.ok { font-size: 12px; }',
      '</style></head><body><main>',
      '<span style="font-size: 10px">인라인 초소형</span>',
      '<div class="pf-note">안내 1</div>',
      '<p data-role="note">안내 2</p>',
      '<div class="pf-note">안내 3</div>',
      '</main></body></html>',
    ].join('\n');

    const violations = auditHtmlSource(sloppyHtml, 'sloppy.html');
    const joined = violations.join('\n');
    expect(violations.filter((v) => v.includes('[slop-sub-11px]'))).toHaveLength(4);
    expect(joined).toContain('font-size: 10px');
    expect(joined).toContain('font-size: 10.5px');
    expect(joined).toContain('font-size: 0.5px');
    expect(joined).toContain('인라인 스타일');
    expect(joined).toContain('[slop-note-dump]');

    const cleanHtml = [
      '<!doctype html>',
      '<html lang="ko"><head><style>',
      '.ok { font-size: 12px; }',
      '.is-before .legacy { font-size: 9px; }',
      '[data-defect-sample] .legacy { font-size: 10.5px; }',
      '</style></head><body><main>',
      '<div class="pf-note">안내 1</div>',
      '<p data-role="note">안내 2</p>',
      '<section class="preview is-before"><span style="font-size: 9px">이전</span><div class="pf-note">이전 결함 1</div><div class="pf-note">이전 결함 2</div></section>',
      '<div data-defect-sample><span style="font-size: 10px">결함</span><p data-role="note">결함 예시</p></div>',
      '<details><span style="font-size: 9px">메모</span><div class="pf-note">자체 점검 메모</div></details>',
      '</main></body></html>',
    ].join('\n');

    expect(auditHtmlSource(cleanHtml, 'clean.html')).toEqual([]);
  });
});
