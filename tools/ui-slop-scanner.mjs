// 단일 소스 구조적 UI 슬롭 스캐너 (uiGuard.test.ts / ui-fast-guard.mjs 공용)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DEFAULT_BASELINE_PATH = resolve(ROOT, 'tools/ui-slop-baseline.json');

export const UI_SLOP_METRICS = ['sub12Arbitrary', 'text2xs', 'noteUsage'];

const SUB12_ARBITRARY_RE = /\btext-\[(?:(?:0?\.\d+|[1-9](?:\.\d+)?|1[01](?:\.\d+)?)px|(?:0?\.[0-6]\d*|0\.7[0-4]?)(?:rem|em))\]/g;
const TEXT_2XS_RE = /\btext-2xs\b/g;
const NOTE_TAG_RE = /<Note\b/g;
const NOTE_ALLOW_RE = /(?:\/\/|\/\*)\s*ui-note-ok:\s*(?:irreversible|empty|payout)\b/;

/**
 * 주석(//, /* ... *\/)만 공백으로 치환해 줄 번호를 보존한다.
 * 문자열(', ", `), 정규식 리터럴 안의 슬래시는 보존한다.
 */
export function stripCommentsPreserveLines(src) {
  const n = src.length;
  let out = '';
  let i = 0;
  let mode = 'code'; // 'code' | 'sq' | 'dq' | 'tpl' | 'line' | 'block' | 'regex'
  let inCharClass = false;
  let lastNonWs = '';
  let prevNonWs = '';
  const tplBraceStack = [];

  const canStartRegex = (ch, prev) =>
    ch === '' || '([{:;,=!?&|+-*%^~'.includes(ch) || (ch === '>' && prev === '=') || ch === '\n';

  const recordNonWs = (ch) => {
    prevNonWs = lastNonWs;
    lastNonWs = ch;
  };

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';

    if (mode === 'line') {
      if (ch === '\n') {
        mode = 'code';
        out += '\n';
        recordNonWs('\n');
      } else {
        out += ' ';
      }
      i++;
      continue;
    }

    if (mode === 'block') {
      if (ch === '*' && next === '/') {
        mode = 'code';
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    if (mode === 'sq' || mode === 'dq') {
      const quote = mode === 'sq' ? "'" : '"';
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote || ch === '\n') {
        mode = 'code';
        recordNonWs(quote);
      }
      i++;
      continue;
    }

    if (mode === 'tpl') {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '$' && next === '{') {
        out += next;
        tplBraceStack.push(0);
        mode = 'code';
        recordNonWs('{');
        i += 2;
        continue;
      }
      if (ch === '`') {
        mode = 'code';
        recordNonWs('`');
      }
      i++;
      continue;
    }

    if (mode === 'regex') {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '[') inCharClass = true;
      else if (ch === ']') inCharClass = false;
      else if ((ch === '/' && !inCharClass) || ch === '\n') {
        mode = 'code';
        recordNonWs('/');
      }
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      mode = 'line';
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      mode = 'block';
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === "'") {
      mode = 'sq';
      out += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      mode = 'dq';
      out += ch;
      i++;
      continue;
    }
    if (ch === '`') {
      mode = 'tpl';
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && canStartRegex(lastNonWs, prevNonWs)) {
      mode = 'regex';
      inCharClass = false;
      out += ch;
      i++;
      continue;
    }

    if (tplBraceStack.length > 0) {
      if (ch === '{') {
        tplBraceStack[tplBraceStack.length - 1]++;
      } else if (ch === '}') {
        if (tplBraceStack[tplBraceStack.length - 1] === 0) {
          tplBraceStack.pop();
          mode = 'tpl';
          out += ch;
          recordNonWs('}');
          i++;
          continue;
        }
        tplBraceStack[tplBraceStack.length - 1]--;
      }
    }

    out += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\r') recordNonWs(ch);
    i++;
  }
  return out;
}

export function isPresentationTsxPath(relPath) {
  const norm = String(relPath).replaceAll('\\', '/');
  return norm.startsWith('src/presentation/') && /\.(?:ts|tsx)$/.test(norm) && !/\.test\.tsx?$/.test(norm);
}

/**
 * 단일 TSX 소스에서 구조적 UI 슬롭 3개 지표와 발생 줄 번호를 집계한다.
 */
export function scanUiSlop(raw) {
  const clean = stripCommentsPreserveLines(raw);
  const rawLines = raw.split(/\r?\n/);
  const cleanLines = clean.split(/\r?\n/);

  const lines = {
    sub12Arbitrary: [],
    text2xs: [],
    noteUsage: [],
  };

  for (let i = 0; i < cleanLines.length; i++) {
    const cleanLine = cleanLines[i];
    const lineNo = i + 1;

    for (const _m of cleanLine.matchAll(SUB12_ARBITRARY_RE)) {
      lines.sub12Arbitrary.push(lineNo);
    }

    for (const _m of cleanLine.matchAll(TEXT_2XS_RE)) {
      lines.text2xs.push(lineNo);
    }

    const noteMatches = [...cleanLine.matchAll(NOTE_TAG_RE)];
    if (noteMatches.length > 0) {
      const allowed =
        NOTE_ALLOW_RE.test(rawLines[i] ?? '') || NOTE_ALLOW_RE.test(rawLines[i - 1] ?? '');
      if (!allowed) {
        for (let k = 0; k < noteMatches.length; k++) {
          lines.noteUsage.push(lineNo);
        }
      }
    }
  }

  return {
    sub12Arbitrary: lines.sub12Arbitrary.length,
    text2xs: lines.text2xs.length,
    noteUsage: lines.noteUsage.length,
    lines,
  };
}

export function loadUiSlopBaseline(baselinePath = DEFAULT_BASELINE_PATH) {
  if (!existsSync(baselinePath)) return {};
  return JSON.parse(readFileSync(baselinePath, 'utf8'));
}

export function collectPresentationTsxFiles(rootDir = ROOT) {
  const baseDir = resolve(rootDir, 'src/presentation');
  const out = [];
  function walk(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const rel = relative(rootDir, full).replaceAll('\\', '/');
        if (isPresentationTsxPath(rel)) out.push(rel);
      }
    }
  }
  walk(baseDir);
  out.sort();
  return out;
}

export function buildUiSlopBaseline(rootDir = ROOT) {
  const files = collectPresentationTsxFiles(rootDir);
  const baseline = {};
  for (const rel of files) {
    const raw = readFileSync(resolve(rootDir, rel), 'utf8');
    const counts = scanUiSlop(raw);
    if (counts.sub12Arbitrary > 0 || counts.text2xs > 0 || counts.noteUsage > 0) {
      baseline[rel] = {
        sub12Arbitrary: counts.sub12Arbitrary,
        text2xs: counts.text2xs,
        noteUsage: counts.noteUsage,
      };
    }
  }
  return baseline;
}

const METRIC_META = {
  sub12Arbitrary: {
    rule: 'slop-sub12-arbitrary',
    fix: '12px 미만 임의 글자 크기(text-[1-11px], 소형 rem/em) 신규 추가를 금지합니다. 최소 12px(text-xs) 이상을 사용하세요.',
  },
  text2xs: {
    rule: 'slop-text-2xs',
    fix: 'text-2xs 신규 추가를 금지합니다. 최소 12px(text-xs) 이상을 사용하세요.',
  },
  noteUsage: {
    rule: 'slop-note-usage',
    fix: '시각 구조로 전할 수 있는 내용에 <Note>를 쓰지 마세요. 허용 예외(비가역 경고·빈 목록·외부 지급)는 바로 위 줄 또는 같은 줄에 // ui-note-ok: irreversible|empty|payout 또는 {/* ui-note-ok: irreversible|empty|payout */} 주석을 적으세요.',
  },
};

/**
 * 단일 파일의 슬롭 지표를 기준선과 비교해 초과 위반 목록을 반환한다.
 */
export function checkUiSlopExceedances(relPath, raw, baseline) {
  const norm = String(relPath).replaceAll('\\', '/');
  if (!isPresentationTsxPath(norm)) return [];

  const result = scanUiSlop(raw);
  const expected = baseline?.[norm] ?? { sub12Arbitrary: 0, text2xs: 0, noteUsage: 0 };
  const rawLines = raw.split(/\r?\n/);
  const violations = [];

  for (const metric of UI_SLOP_METRICS) {
    const actualCount = result[metric];
    const limit = expected[metric] ?? 0;
    if (actualCount > limit) {
      const metricLines = result.lines[metric];
      const lineNo = metricLines[metricLines.length - 1] ?? 1;
      const meta = METRIC_META[metric];
      violations.push({
        file: norm,
        line: lineNo,
        rule: meta.rule,
        snippet: `${(rawLines[lineNo - 1] ?? '').trim()} (${metric}: ${actualCount} > baseline ${limit})`,
        fix: meta.fix,
      });
    }
  }

  return violations;
}
