#!/usr/bin/env node
// 공개 체인지로그 매니페스트(changelog/<버전>.mjs)를 검사하고 게임 패치노트 생성 영역과
// GitHub 릴리즈용 공개 마크다운 노트를 만든다.
//
// 사용법:
//   node tools/changelog.mjs --check [--release vX.Y.Z]
//   node tools/changelog.mjs gen [--changelog]
//   node tools/changelog.mjs approve <버전>...
//   node tools/changelog.mjs release vX.Y.Z
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TAGS = ['기능', 'UI', '밸런스', '수정', '기타'];
export const TIERS = ['public'];
export const KINDS = [
  'feat',
  'fix',
  'balance',
  'ui',
  'security',
  'perf',
  'deps',
  'refactor',
  'ops',
  'tooling',
  'test',
];

const RELEASE_URL = 'https://github.com/abyss-works/pixel-fishing/releases/tag';
const NO_VERSION_ENTRY_LINE = '- 이 버전에 기록된 변경이 없다.';
const NO_RELEASE_ENTRY_LINE = '이 릴리즈에 기록된 변경이 없다.';
const HEADER = [
  '# 변경 기록',
  '',
  '이 파일은 공개 체인지로그 매니페스트에서 생성된다. 형식은 Keep a Changelog를 따른다.',
].join('\n');
const REGION_BEGIN = '// changelog-generated:begin';
const REGION_END = '// changelog-generated:end';
const REGION_NOTE = '// 이 영역은 생성 도구가 쓴다. 직접 고치지 않는다.';
const PATCHNOTES_PATH = 'src/game/content/patchnotes.ts';
const CHANGELOG_PATH = 'CHANGELOG.md';
const VERSION_TS_PATH = 'src/version.ts';

const VERSION_KEYS = ['version', 'date', 'summary', 'approvedHash', 'entries', 'fileVersion'];
const ENTRY_KEYS = [
  'id',
  'tier',
  'tag',
  'kind',
  'public',
  'compact',
  'important',
  'digitsReason',
  'refs',
  'supersedes',
];
const REF_KEYS = ['commits'];

// ---------- 버전 ----------

const bare = (v) => String(v).replace(/^v/, '');

export function compareVersions(a, b) {
  const pa = bare(a).split('.').map(Number);
  const pb = bare(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const byVersionDesc = (a, b) => compareVersions(b.version, a.version);

// ---------- 대체와 승인 해시 ----------

export function supersededIds(versions) {
  const map = new Map();
  for (const v of versions) {
    for (const e of v.entries ?? []) {
      if (typeof e.supersedes === 'string') map.set(e.supersedes, e.id);
    }
  }
  return map;
}

function livePublic(v, superseded) {
  return (v.entries ?? []).filter((e) => e.tier === 'public' && !superseded.has(e.id));
}

const isStr = (s) => typeof s === 'string' && s.trim() !== '';
const norm = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();
const isReleased = (version, lastReleased) =>
  lastReleased != null && compareVersions(version, lastReleased) <= 0;

export function approvalHash(v, superseded) {
  const payload = {
    summary: norm(v.summary),
    entries: livePublic(v, superseded).map((e) => ({
      id: e.id,
      tag: e.tag,
      public: norm(e.public),
      ...(isStr(e.compact) ? { compact: norm(e.compact) } : {}),
      ...(e.important === true ? { important: true } : {}),
    })),
    superseded: (v.entries ?? [])
      .filter((e) => e.tier === 'public' && superseded.has(e.id))
      .map((e) => e.id)
      .sort(),
  };
  return 'sha256:' + createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function setApprovedHash(source, hash) {
  const line = /^([ \t]*)approvedHash:.*$/m;
  if (line.test(source)) {
    return source.replace(line, (_, indent) => `${indent}approvedHash: '${hash}',`);
  }
  const anchor = /^([ \t]*)(?:summary|date):.*$/gm;
  let last = null;
  for (const m of source.matchAll(anchor)) {
    if (m[0].trimStart().startsWith('summary:')) {
      last = m;
      break;
    }
    last ??= m;
  }
  if (!last) throw new Error('approvedHash를 넣을 자리를 찾지 못했습니다');
  const at = last.index + last[0].length;
  return `${source.slice(0, at)}\n${last[1]}approvedHash: '${hash}',${source.slice(at)}`;
}

// ---------- 검사 ----------

export function validate(versions, opts = {}) {
  const errors = [];
  const warnings = [];
  const { lastReleased = null, skipApproval = false, releasedVersions = null } = opts;
  const err = (m) => errors.push(m);

  const seenVersions = new Set();
  const byId = new Map();
  for (const v of versions) {
    for (const e of v.entries ?? []) {
      if (e && isStr(e.id) && !byId.has(e.id)) {
        byId.set(e.id, { entry: e, version: v.version });
      }
    }
  }
  const superseded = supersededIds(versions);

  for (const v of versions) {
    const at = `${v.version}`;
    const releaseBoundary = releasedVersions
      ? ([...releasedVersions]
          .filter((t) => compareVersions(t, v.version) < 0)
          .sort(compareVersions)
          .pop() ?? null)
      : lastReleased;

    if (!/^\d+\.\d+\.\d+$/.test(String(v.version))) {
      err(`${at}: version 형식이 틀렸습니다`);
      continue;
    }
    if (seenVersions.has(v.version)) err(`${at}: 버전이 중복됩니다`);
    seenVersions.add(v.version);
    if (v.fileVersion !== undefined && v.fileVersion !== v.version) {
      err(`${at}: 파일 이름(${v.fileVersion})과 version이 다릅니다`);
    }
    for (const k of Object.keys(v)) {
      if (v[k] !== undefined && !VERSION_KEYS.includes(k)) err(`${at}: 알 수 없는 필드 ${k}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.date)) || Number.isNaN(Date.parse(v.date))) {
      err(`${at}: date는 YYYY-MM-DD여야 합니다`);
    }
    if (!Array.isArray(v.entries)) {
      err(`${at}: entries는 배열이어야 합니다`);
      continue;
    }

    const live = livePublic(v, superseded);
    if (live.length > 0 && !isStr(v.summary)) {
      err(`${at}: public 항목이 있으면 summary가 필요합니다`);
    }
    if (isStr(v.summary) && /[0-9]/.test(v.summary)) {
      err(`${at}: summary에 숫자가 있습니다`);
    }
    if (v.summary !== undefined && !isStr(v.summary)) {
      err(`${at}: summary가 비어 있습니다`);
    }

    const seenIds = new Set();
    for (const e of v.entries) {
      const id = isStr(e?.id) ? e.id : `${at}[?]`;
      const bad = (m) => err(`${id}: ${m}`);
      if (e === null || typeof e !== 'object') {
        err(`${at}: entries에 객체가 아닌 값이 있습니다`);
        continue;
      }
      if (!new RegExp(`^${v.version.replace(/\./g, '\\.')}-\\d{2}$`).test(String(e.id))) {
        bad('id는 <버전>-<두 자리 순번>이어야 합니다');
      }
      if (seenIds.has(e.id)) bad('id가 중복됩니다');
      seenIds.add(e.id);

      for (const k of Object.keys(e)) {
        if (e[k] !== undefined && !ENTRY_KEYS.includes(k)) bad(`알 수 없는 필드 ${k}`);
      }
      if (!TIERS.includes(e.tier)) bad(`tier는 ${TIERS.join(', ')} 중 하나여야 합니다`);
      if (!TAGS.includes(e.tag)) bad(`tag는 ${TAGS.join(', ')} 중 하나여야 합니다`);
      if (!KINDS.includes(e.kind)) bad(`kind는 ${KINDS.join(', ')} 중 하나여야 합니다`);
      if (!isStr(e.public)) bad('public 등급에는 public 문안이 필요합니다');

      if (e.compact !== undefined && !isStr(e.compact)) bad('compact가 비어 있습니다');
      if (e.important !== undefined && typeof e.important !== 'boolean') {
        bad('important는 불리언이어야 합니다');
      }

      if (isStr(e.public)) {
        const hasDigit = /[0-9]/.test(e.public) || (isStr(e.compact) && /[0-9]/.test(e.compact));
        if (hasDigit && !isStr(e.digitsReason)) {
          bad(`public 문안에 숫자가 있습니다. 꼭 필요하면 digitsReason을 적습니다 ("${e.public}")`);
        }
        if (!hasDigit && e.digitsReason !== undefined) {
          bad('public 문안에 숫자가 없는데 digitsReason이 있습니다');
        }
      }

      const refs = e.refs;
      if (!refs || typeof refs !== 'object') {
        bad('refs가 필요합니다');
      } else {
        for (const rk of Object.keys(refs)) {
          if (refs[rk] !== undefined && !REF_KEYS.includes(rk)) {
            bad(`refs에 허용되지 않은 필드 ${rk}`);
          }
        }
        if (
          !Array.isArray(refs.commits) ||
          refs.commits.length === 0 ||
          !refs.commits.every((c) => typeof c === 'string' && /^[0-9a-f]{7,40}$/.test(c))
        ) {
          bad('refs.commits에 근거 커밋(7자 이상 16진수)이 하나 이상 필요합니다');
        }
      }

      if (e.supersedes !== undefined) {
        const target = byId.get(e.supersedes);
        if (!target) {
          bad(`supersedes 대상 ${e.supersedes}가 체인지로그에 없습니다`);
        } else if (compareVersions(target.version, v.version) >= 0) {
          bad(`supersedes 대상 ${e.supersedes}는 앞 버전의 항목이어야 합니다`);
        } else if (releaseBoundary != null && compareVersions(target.version, releaseBoundary) <= 0) {
          bad(
            `supersedes 대상 ${e.supersedes}는 이미 릴리즈된 버전(${target.version})의 항목이라 대체할 수 없습니다. 새 항목으로 적습니다 (릴리즈 ${releaseBoundary})`,
          );
        }
      }
    }

    const order = v.entries
      .filter((e) => e?.tier === 'public' && TAGS.includes(e.tag))
      .map((e) => TAGS.indexOf(e.tag));
    if (order.some((n, i) => i > 0 && n < order[i - 1])) {
      err(`${at}: public 항목의 태그 순서는 ${TAGS.join(', ')}이어야 합니다`);
    }

    if (!skipApproval) {
      const current = approvalHash(v, superseded);
      const recorded = isStr(v.approvedHash) ? v.approvedHash : '';
      if (recorded && recorded !== current) {
        err(
          `${at}: 승인 필요. 승인한 뒤 공개 문안이 바뀌었습니다. 확인 후 approve로 해시를 갱신합니다`,
        );
      }
      if (!recorded && live.length > 0 && isReleased(v.version, lastReleased)) {
        err(`${at}: 승인 필요. 릴리즈된 버전인데 승인 해시가 없습니다`);
      }
      if (recorded && !/^sha256:[0-9a-f]{64}$/.test(recorded)) {
        err(`${at}: approvedHash 형식이 틀렸습니다`);
      }
    }
  }

  return { errors, warnings };
}

export function releaseRange(versions, release, tagVersions) {
  const target = bare(release);
  const prev =
    tagVersions
      .filter((t) => compareVersions(t, target) < 0)
      .sort(compareVersions)
      .pop() ?? null;
  return versions
    .filter(
      (v) =>
        compareVersions(v.version, target) <= 0 &&
        (prev === null || compareVersions(v.version, prev) > 0),
    )
    .sort(byVersionDesc);
}

export function checkRelease(versions, release, tagVersions) {
  const target = bare(release);
  if (!versions.some((v) => v.version === target)) {
    return [`${target}: 체인지로그에 없는 버전입니다`];
  }
  const superseded = supersededIds(versions);
  const errors = [];
  for (const v of releaseRange(versions, target, tagVersions)) {
    if (livePublic(v, superseded).length === 0) continue;
    if (v.approvedHash !== approvalHash(v, superseded)) {
      errors.push(`${v.version}: 승인 필요. 승인 해시가 없거나 지금 공개 문안과 다릅니다`);
    }
  }
  return errors;
}

// ---------- 렌더 ----------

export function patchNotesView(versions) {
  const superseded = supersededIds(versions);
  return versions
    .map((v) => ({ v, items: livePublic(v, superseded) }))
    .filter((x) => x.items.length > 0)
    .sort((a, b) => byVersionDesc(a.v, b.v))
    .map(({ v, items }) => ({
      version: v.version,
      date: v.date,
      ...(isStr(v.summary) ? { summary: v.summary } : {}),
      notes: items.map((e) => ({
        tag: e.tag,
        text: e.public,
        ...(isStr(e.compact) ? { compact: e.compact } : {}),
        ...(e.important === true ? { important: true } : {}),
      })),
    }));
}

const tsq = (s) =>
  `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;

export function renderPatchNotesRegion(view) {
  const lines = [REGION_NOTE, 'export const PATCH_NOTES: PatchNote[] = ['];
  for (const n of view) {
    lines.push('  {', `    version: ${tsq(n.version)},`, `    date: ${tsq(n.date)},`);
    if (n.summary) lines.push(`    summary: ${tsq(n.summary)},`);
    lines.push('    notes: [');
    for (const note of n.notes) {
      const parts = [`tag: ${tsq(note.tag)}`, `text: ${tsq(note.text)}`];
      if (isStr(note.compact)) parts.push(`compact: ${tsq(note.compact)}`);
      if (note.important === true) parts.push('important: true');
      lines.push(`      { ${parts.join(', ')} },`);
    }
    lines.push('    ],', '  },');
  }
  lines.push('];');
  return lines.join('\n');
}

function splitRegion(source) {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const b = lines.findIndex((l) => l.trim().startsWith(REGION_BEGIN));
  if (b < 0) return null;
  const e = lines.findIndex((l, i) => i > b && l.trim().startsWith(REGION_END));
  if (e < 0) return null;
  return { eol, lines, b, e };
}

export function extractRegion(source) {
  const s = splitRegion(source);
  return s ? s.lines.slice(s.b + 1, s.e).join('\n') : null;
}

export function applyRegion(source, region) {
  const s = splitRegion(source);
  if (!s) return null;
  return [...s.lines.slice(0, s.b + 1), ...region.split('\n'), ...s.lines.slice(s.e)].join(s.eol);
}

function escapeBareTildes(text) {
  return String(text).replace(/(?<!\\)(?<!~)~(?!~)/g, '\\~');
}

function publicVersionBody(v, superseded) {
  const items = livePublic(v, superseded);
  if (items.length === 0) return `${NO_VERSION_ENTRY_LINE}\n`;
  const sections = [];
  for (const tag of TAGS) {
    const inTag = items.filter((e) => e.tag === tag);
    if (inTag.length === 0) continue;
    const lines = [];
    for (const e of inTag) {
      lines.push(`- ${escapeBareTildes(e.public).replace(/\n/g, '\n  ')}`);
    }
    sections.push([`### ${tag}`, '', ...lines].join('\n'));
  }
  return `${sections.join('\n\n')}\n`;
}

function publicVersionBlock(v, superseded) {
  return `## [${v.version}] - ${v.date}\n\n${publicVersionBody(v, superseded)}`;
}

export function renderChangelog(versions) {
  const superseded = supersededIds(versions);
  const sorted = [...versions].sort(byVersionDesc);
  const blocks = sorted.map((v) => publicVersionBlock(v, superseded));
  const links = sorted.map((v) => `[${v.version}]: ${RELEASE_URL}/v${v.version}`);
  return `${HEADER}\n\n${blocks.join('\n')}\n${links.join('\n')}\n`;
}

const HAS_FINAL_CONSONANT = new Set(['0', '1', '3', '6', '7', '8']);
const withFinal = (text) => HAS_FINAL_CONSONANT.has(text.at(-1));

export function renderReleaseBody(versions, rangeVersions) {
  const superseded = supersededIds(versions);
  const inRange = versions
    .filter((v) => rangeVersions.includes(v.version) && livePublic(v, superseded).length > 0)
    .sort(byVersionDesc);
  if (inRange.length === 0) return `${NO_RELEASE_ENTRY_LINE}\n`;
  const blocks = inRange.map((v) => publicVersionBlock(v, superseded));
  if (inRange.length === 1) return blocks[0];
  const names = inRange.map((v) => v.version);
  const last = names.at(-1);
  const intro =
    names.length === 2
      ? `이 릴리즈는 ${names[0]}${withFinal(names[0]) ? '과' : '와'} ${last}${withFinal(last) ? '을' : '를'} 함께 담습니다.`
      : `이 릴리즈는 ${names.join(', ')}${withFinal(last) ? '을' : '를'} 함께 담습니다.`;
  return `${intro}\n\n${blocks.join('\n')}`;
}

// ---------- 누출 검사 (동적 조립 정규식) ----------

const LEAK_PATTERNS = [
  { label: 'tracker-key', re: new RegExp(['\\b', 'P', 'F', '-(?:EPIC-)?\\d+\\b'].join(''), 'g') },
  { label: 'file-uri', re: new RegExp(['file', ':///'].join(''), 'g') },
  { label: 'unix-home', re: new RegExp(['/', 'home/', '[a-zA-Z0-9._-]+/'].join(''), 'g') },
  { label: 'macos-home', re: new RegExp(['/', 'Users/', '[a-zA-Z0-9._-]+/'].join(''), 'g') },
  {
    label: 'windows-home',
    re: new RegExp(
      ['[A-Za-z]:', '[\\\\/]{1,2}', 'Users', '[\\\\/]{1,2}', '[a-zA-Z0-9._-]+[\\\\/]{1,2}'].join(
        '',
      ),
      'gi',
    ),
  },
  { label: 'private-key', re: new RegExp(['BEGIN ', '[A-Z ]*', 'PRIVATE KEY'].join(''), 'g') },
  { label: 'gh-token', re: new RegExp(['ghp', '_[A-Za-z0-9]{10,}'].join(''), 'g') },
  { label: 'gh-pat', re: new RegExp(['github_pat', '_[A-Za-z0-9_]{10,}'].join(''), 'g') },
  {
    label: 'db-uri',
    re: new RegExp(['postgres', '(?:ql)?://[^:@\\s\'"`]+:[^@\\s\'"`]+@'].join(''), 'g'),
  },
  { label: 'entry-id', re: /(?<![\w.-])\d+\.\d+\.\d+-\d{2,}(?![\w-])/g },
  { label: 'internal-diff', re: /이전 [^,\n]+,\s*이후 /g },
  { label: 'internal-symbol', re: /\b(?:FIRST_CATCH_SPOT_CAPS|W_rem)\b/g },
  { label: 'sql-lock', re: /\bFOR UPDATE\b/g },
  { label: 'migration-path', re: /supabase\/migrations\//g },
];

export function findLeaks(label, text) {
  const errors = [];
  String(text ?? '')
    .split('\n')
    .forEach((line, i) => {
      for (const p of LEAK_PATTERNS) {
        for (const m of line.matchAll(p.re)) {
          errors.push(`${label} ${i + 1}번째 줄: ${p.label} ${m[0]}`);
        }
      }
    });
  return errors;
}

function firstDiff(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i += 1) {
    if (la[i] !== lb[i]) return ` (첫 차이: ${i + 1}번째 줄)`;
  }
  return '';
}

export function checkPatchNotes(versions, patchnotesSource) {
  const errors = [];
  if (patchnotesSource == null) {
    errors.push(`${PATCHNOTES_PATH}를 읽을 수 없습니다`);
    return errors;
  }
  const region = extractRegion(patchnotesSource);
  if (region === null) {
    errors.push(`${PATCHNOTES_PATH}에 생성 영역 표시(${REGION_BEGIN}, ${REGION_END})가 없습니다`);
    return errors;
  }
  const want = renderPatchNotesRegion(patchNotesView(versions));
  if (region !== want) {
    errors.push(
      `${PATCHNOTES_PATH}의 생성 영역이 체인지로그와 다릅니다${firstDiff(region, want)}. pnpm run changelog:gen으로 다시 생성합니다`,
    );
  }
  return errors;
}

export function checkDiskChangelog(changelogSource, included) {
  const errors = [];
  if (changelogSource == null) {
    errors.push(`${CHANGELOG_PATH}를 읽을 수 없습니다`);
    return errors;
  }
  const normalized = changelogSource.replace(/\r\n/g, '\n');
  const want = renderChangelog(included);
  if (normalized !== want) {
    errors.push(
      `${CHANGELOG_PATH}가 공개 체인지로그 생성 결과와 다릅니다${firstDiff(normalized, want)}. node tools/changelog.mjs gen --changelog로 다시 생성합니다`,
    );
  }
  errors.push(...findLeaks(CHANGELOG_PATH, changelogSource));
  return errors;
}

// ---------- Git 태그 읽기 & 로더 ----------

export function createGit(repoDir) {
  const exec = (args) =>
    execFileSync('git', ['-C', repoDir, ...args], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  try {
    exec(['rev-parse', '--git-dir']);
  } catch {
    return null;
  }
  const tagVersions = exec(['tag', '--list', 'v*'])
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^v\d+\.\d+\.\d+$/.test(s))
    .map((s) => s.slice(1))
    .sort(compareVersions);
  return { tagVersions };
}

export async function loadVersions(dir) {
  const names = readdirSync(dir).filter((n) => /^\d+\.\d+\.\d+\.mjs$/.test(n));
  const versions = [];
  for (const name of names) {
    const file = join(dir, name);
    const mod = await import(`${pathToFileURL(file).href}?m=${statSync(file).mtimeMs}`);
    versions.push({ ...mod.default, fileVersion: name.slice(0, -4) });
  }
  return versions.sort(byVersionDesc);
}

function readPackageVersion(root) {
  const pkgFile = join(root, 'package.json');
  if (!existsSync(pkgFile)) throw new Error(`${pkgFile}를 읽을 수 없습니다`);
  const pkgVersion = JSON.parse(readFileSync(pkgFile, 'utf8')).version;
  if (!/^\d+\.\d+\.\d+$/.test(String(pkgVersion))) {
    throw new Error(`${pkgFile}의 version 형식이 틀렸습니다`);
  }
  return pkgVersion;
}

function readVersionTs(root) {
  const file = join(root, VERSION_TS_PATH);
  if (!existsSync(file)) return null;
  const match = /export\s+const\s+APP_VERSION\s*=\s*['"](\d+\.\d+\.\d+)['"]/.exec(
    readFileSync(file, 'utf8'),
  );
  return match ? match[1] : null;
}

// ---------- CLI 실행 ----------

const USAGE = `사용법:
  node tools/changelog.mjs --check [--release vX.Y.Z]
  node tools/changelog.mjs gen [--changelog]
  node tools/changelog.mjs approve <버전>...
  node tools/changelog.mjs release vX.Y.Z
`;

export async function run(argv, ctx) {
  const { root, stdout, stderr } = ctx;
  const git = ctx.git === undefined ? createGit(root) : ctx.git;
  const dir = join(root, 'changelog');
  const args = [...argv];
  const flag = (name) => args.includes(name);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : undefined;
  };
  const fail = (errors, code = 1) => {
    for (const m of errors) stderr(`오류: ${m}\n`);
    return code;
  };
  const usage = (message) => {
    stderr(`${message}\n${USAGE}`);
    return 2;
  };

  const command = flag('--check') ? 'check' : args[0];
  if (!['check', 'gen', 'approve', 'release'].includes(command)) {
    return usage(`알 수 없는 명령입니다: ${command ?? '(없음)'}`);
  }

  if (!existsSync(dir)) return fail([`체인지로그 폴더가 없습니다: ${dir}`]);
  let versions;
  try {
    versions = await loadVersions(dir);
  } catch (e) {
    return fail([`체인지로그를 읽지 못했습니다: ${e.message}`]);
  }

  const tagVersions = git ? git.tagVersions : null;
  const lastReleased =
    tagVersions && tagVersions.length > 0 ? [...tagVersions].sort(compareVersions).pop() : null;
  const releasedVersions =
    tagVersions && tagVersions.length > 0 ? [...tagVersions].sort(compareVersions) : null;

  const versionsUpToRoot = () => {
    const appVersion = readPackageVersion(root);
    return versions.filter((v) => compareVersions(v.version, appVersion) <= 0);
  };

  if (command === 'check') {
    const release = opt('--release');
    if (flag('--release') && !release) return usage('--release에 버전이 필요합니다');

    const base = validate(versions, { lastReleased, releasedVersions });
    const errors = [...base.errors];

    try {
      const pkgVersion = readPackageVersion(root);
      const tsVersion = readVersionTs(root);
      if (tsVersion !== null && tsVersion !== pkgVersion) {
        errors.push(
          `package.json(${pkgVersion})과 ${VERSION_TS_PATH}(${tsVersion}) 버전이 다릅니다`,
        );
      }

      const included = versionsUpToRoot();
      const patchnotesPath = join(root, PATCHNOTES_PATH);
      const patchnotesSrc = existsSync(patchnotesPath)
        ? readFileSync(patchnotesPath, 'utf8')
        : null;
      errors.push(...checkPatchNotes(included, patchnotesSrc));
      errors.push(...findLeaks(PATCHNOTES_PATH, renderPatchNotesRegion(patchNotesView(included))));
      errors.push(...findLeaks('공개 체인지로그', renderChangelog(included)));

      const diskChangelogPath = join(root, CHANGELOG_PATH);
      const diskChangelogSrc = existsSync(diskChangelogPath)
        ? readFileSync(diskChangelogPath, 'utf8')
        : null;
      errors.push(...checkDiskChangelog(diskChangelogSrc, included));
    } catch (e) {
      errors.push(e.message);
    }

    if (release) {
      if (!tagVersions) {
        errors.push('저장소의 태그를 읽을 수 없어 릴리즈 범위를 정할 수 없습니다');
      } else {
        errors.push(...checkRelease(versions, release, tagVersions));
        const range = releaseRange(versions, release, tagVersions).map((v) => v.version);
        errors.push(...findLeaks('릴리즈 본문', renderReleaseBody(versions, range)));
      }
    }

    for (const w of base.warnings) stderr(`경고: ${w}\n`);
    if (errors.length > 0) return fail(errors);
    const entries = versions.reduce((n, v) => n + v.entries.length, 0);
    stdout(`체인지로그 검사 통과: 버전 ${versions.length}개, 공개 항목 ${entries}개\n`);
    return 0;
  }

  if (command === 'gen') {
    const writeChangelog = flag('--changelog');
    const base = validate(versions, { lastReleased, releasedVersions });
    if (base.errors.length > 0) {
      return fail([...base.errors, '체인지로그 검사를 통과하지 못해 생성하지 않았습니다']);
    }

    let included;
    try {
      included = versionsUpToRoot();
    } catch (e) {
      return fail([e.message]);
    }

    const target = join(root, PATCHNOTES_PATH);
    if (!existsSync(target)) return fail([`${target}를 읽을 수 없습니다`]);
    const region = renderPatchNotesRegion(patchNotesView(included));
    const regionLeaks = findLeaks(PATCHNOTES_PATH, region);
    if (regionLeaks.length > 0) {
      return fail([...regionLeaks, '공개 경계 위반이 감지되어 생성하지 않았습니다']);
    }

    const next = applyRegion(readFileSync(target, 'utf8'), region);
    if (next === null) {
      return fail([`${PATCHNOTES_PATH}에 생성 영역 표시(${REGION_BEGIN}, ${REGION_END})가 없습니다`]);
    }
    writeFileSync(target, next, 'utf8');

    if (writeChangelog) {
      const changelog = renderChangelog(included);
      const leaks = findLeaks(CHANGELOG_PATH, changelog);
      if (leaks.length > 0) {
        return fail([...leaks, '공개 경계 위반이 감지되어 CHANGELOG.md를 쓰지 않았습니다']);
      }
      writeFileSync(join(root, CHANGELOG_PATH), changelog, 'utf8');
      stdout(
        `${PATCHNOTES_PATH}와 ${CHANGELOG_PATH}를 썼습니다: 패치노트 버전 ${patchNotesView(included).length}개, 전체 버전 ${included.length}개\n`,
      );
    } else {
      stdout(
        `${PATCHNOTES_PATH}를 썼습니다: 패치노트 버전 ${patchNotesView(included).length}개 (CHANGELOG.md 보존)\n`,
      );
    }
    return 0;
  }

  if (command === 'approve') {
    const targets = args
      .slice(1)
      .filter((a) => !a.startsWith('--'))
      .map(bare);
    if (targets.length === 0) return usage('approve에는 버전이 하나 이상 필요합니다');

    const base = validate(versions, { lastReleased, releasedVersions, skipApproval: true });
    if (base.errors.length > 0) {
      return fail([...base.errors, '체인지로그 검사를 통과하지 못해 승인 해시를 쓰지 않았습니다']);
    }

    const superseded = supersededIds(versions);
    const errors = [];
    for (const t of targets) {
      const v = versions.find((x) => x.version === t);
      if (!v) errors.push(`${t}: 체인지로그에 없는 버전입니다`);
      else if (livePublic(v, superseded).length === 0) {
        errors.push(`${t}: 승인할 public 항목이 없습니다`);
      }
    }
    if (errors.length > 0) return fail(errors);

    for (const t of targets) {
      const file = join(dir, `${t}.mjs`);
      const v = versions.find((x) => x.version === t);
      const hash = approvalHash(v, superseded);
      writeFileSync(file, setApprovedHash(readFileSync(file, 'utf8'), hash), 'utf8');
      stdout(`${t}: ${hash}\n`);
    }
    return 0;
  }

  // release
  const target = args[1] && !args[1].startsWith('--') ? bare(args[1]) : null;
  if (!target) return usage('release에는 버전(vX.Y.Z)이 필요합니다');
  if (!versions.some((v) => v.version === target)) {
    return fail([`${target}: 체인지로그에 없는 버전입니다`]);
  }
  const tags = tagVersions ?? [];
  const range = releaseRange(versions, target, tags).map((v) => v.version);
  const body = renderReleaseBody(versions, range);
  const leaks = findLeaks('릴리즈 본문', body);
  if (leaks.length > 0) return fail(leaks);
  stdout(body);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.on('error', (e) => {
    if (e.code !== 'EPIPE') throw e;
  });
  const root = resolve(join(fileURLToPath(new URL('.', import.meta.url)), '..'));
  const code = await run(process.argv.slice(2), {
    root,
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
  });
  process.exitCode = code;
}
