#!/usr/bin/env node
// 로컬 HTML 시안(.local/mockups/)의 금지 문자, 이모지, dotted 오용, 내부 컴포넌트명, raw 슬러그를 정적 검사한다.
// 사용법: node tools/check-html-mockup.mjs [<시안.html> ...]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(join(fileURLToPath(new URL('.', import.meta.url)), '..'));
const DEFAULT_MOCKUP_DIR = join(ROOT, '.local', 'mockups');
const IS_WIN = process.platform === 'win32';
const IMPECCABLE_BIN = join(
  ROOT,
  '.agents',
  'skills',
  'impeccable',
  'scripts',
  IS_WIN ? 'impeccable.cmd' : 'impeccable',
);

const FORBIDDEN_CHARS = /[·—–]/g;
const EMOJI_OR_SYMBOL = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2460-\u24FF\u2190-\u21FF]/gu;
const TOOLTIP_SELECTOR_RE = /(tip|tooltip|help|hint|legend)/i;
const RAW_CATALOG_SLUG_RE = /\b[a-z]{2,}(?:-[a-z0-9]+){2,}\b/g;

const DOMAIN_FORBIDDEN = [
  { id: 'domain-pct-p', label: '%p 표기', re: /%p/g },
  { id: 'domain-global', label: '내부 용어(전역)', re: /전역/g },
  { id: 'domain-indep-mul', label: '내부 용어(독립 곱)', re: /독립 곱/g },
  { id: 'domain-completed', label: '구 용어(완결)', re: /완결/g },
  { id: 'domain-weight', label: '내부 용어(가중치)', re: /가중치/g },
  { id: 'domain-index', label: '내부 용어(지수)', re: /지수/g },
  { id: 'domain-iso-date', label: '하이픈 날짜 표기', re: /\b20\d\d-\d\d-\d\d\b/g },
];

const DEV_IDENTIFIERS = [
  { id: 'dev-tsx', label: '소스 확장자(.tsx)', re: /\.tsx\b/g },
  { id: 'dev-modal-card', label: '컴포넌트명(ModalCard)', re: /\bModalCard\b/g },
  { id: 'dev-toast-layer', label: '컴포넌트명(FloatingToastLayer)', re: /\bFloatingToastLayer\b/g },
  { id: 'dev-stage-layout', label: '컴포넌트명(GameStageLayout)', re: /\bGameStageLayout\b/g },
];

function blankPreserveLines(src, re) {
  return src.replace(re, (match) => match.replace(/[^\n]/g, ' '));
}

function blankMatchingElements(src, openRe) {
  let out = '';
  let cursor = 0;
  let match;
  openRe.lastIndex = 0;
  while ((match = openRe.exec(src)) !== null) {
    if (match.index < cursor) continue;
    out += src.slice(cursor, match.index);
    const tagName = match[1];
    const openEnd = match.index + match[0].length;
    if (/\/\s*>$/.test(match[0])) {
      out += match[0].replace(/[^\n]/g, ' ');
      cursor = openEnd;
      continue;
    }
    const tagScanRe = new RegExp(`<(/?)(${tagName})(?=[\\s>/])[^>]*>`, 'gi');
    tagScanRe.lastIndex = openEnd;
    let depth = 1;
    let endIdx = openEnd;
    let sub;
    while ((sub = tagScanRe.exec(src)) !== null) {
      const closing = sub[1] === '/';
      const selfClose = !closing && /\/\s*>$/.test(sub[0]);
      if (closing) depth -= 1;
      else if (!selfClose) depth += 1;
      if (depth === 0) {
        endIdx = sub.index + sub[0].length;
        break;
      }
    }
    out += src.slice(match.index, endIdx).replace(/[^\n]/g, ' ');
    cursor = endIdx;
    openRe.lastIndex = cursor;
  }
  out += src.slice(cursor);
  return out;
}

function blankDefectSampleElements(src) {
  const openRe =
    /<([a-zA-Z][\w-]*)(?=\s)([^>]*\sdata-defect-sample(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?(?=[\s>/])[^>]*)>/gi;
  return blankMatchingElements(src, openRe);
}

function blankBeforeSampleElements(src) {
  const openRe =
    /<([a-zA-Z][\w-]*)(?=\s)([^>]*\bclass\s*=\s*(?:"[^"]*\bis-before\b[^"]*"|'[^']*\bis-before\b[^']*')[^>]*)>/gi;
  return blankMatchingElements(src, openRe);
}

const SUB11_FONT_SIZE_RE = /font-size\s*:\s*(?:0?\.\d+|[1-9](?:\.\d+)?|10(?:\.\d+)?)px\b/gi;
const BEFORE_OR_DEFECT_SELECTOR_RE = /\.is-before\b|data-defect-sample/i;

function checkSlopSub11Px(src, zone12Active, relPath, violations) {
  const noComments = blankPreserveLines(src, /<!--[\s\S]*?-->/g);
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let styleMatch;
  while ((styleMatch = styleRe.exec(noComments)) !== null) {
    const css = blankPreserveLines(styleMatch[1], /\/\*[\s\S]*?\*\//g);
    const baseOffset = styleMatch.index + styleMatch[0].indexOf(styleMatch[1]);
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let ruleMatch;
    while ((ruleMatch = ruleRe.exec(css)) !== null) {
      const selector = ruleMatch[1].trim();
      if (BEFORE_OR_DEFECT_SELECTOR_RE.test(selector)) continue;
      const body = ruleMatch[2];
      const bodyOffset = baseOffset + ruleMatch.index + ruleMatch[0].indexOf('{') + 1;
      SUB11_FONT_SIZE_RE.lastIndex = 0;
      let fontMatch;
      while ((fontMatch = SUB11_FONT_SIZE_RE.exec(body)) !== null) {
        const line = lineOf(noComments, bodyOffset + fontMatch.index);
        violations.push(
          `${relPath}:${line}: [slop-sub-11px] 11px 미만 미세 글자 크기('${fontMatch[0]}') 사용 금지`,
        );
      }
    }
  }

  const inlineStyleTagRe = /<([a-zA-Z][\w-]*)([^>]*\bstyle\s*=\s*(["'])([^"']*)\3[^>]*)>/gi;
  let tagMatch;
  while ((tagMatch = inlineStyleTagRe.exec(zone12Active)) !== null) {
    const styleVal = tagMatch[4];
    SUB11_FONT_SIZE_RE.lastIndex = 0;
    const fontMatch = SUB11_FONT_SIZE_RE.exec(styleVal);
    if (fontMatch) {
      const line = lineOf(src, tagMatch.index);
      violations.push(
        `${relPath}:${line}: [slop-sub-11px] 인라인 스타일에 11px 미만 미세 글자 크기('${fontMatch[0]}') 사용 금지`,
      );
    }
  }
}

function checkSlopNoteDump(zone12Active, src, relPath, violations) {
  const noteTagRe =
    /<([a-zA-Z][\w-]*)(?=\s)(?=[^>]*?(?:\bdata-role\s*=\s*(?:"note"|'note'|note(?=[\s>/]))|\bclass\s*=\s*(?:"[^"]*\bpf-note\b[^"]*"|'[^']*\bpf-note\b[^']*')))[^>]*>/gi;
  const hits = [];
  let m;
  while ((m = noteTagRe.exec(zone12Active)) !== null) {
    hits.push(m.index);
  }
  if (hits.length > 2) {
    const line = lineOf(src, hits[2]);
    violations.push(
      `${relPath}:${line}: [slop-note-dump] 2구역 본문에 Note 상자 ${hits.length}개 과다 사용(최대 2개 허용, 시각 우선 원칙 위반)`,
    );
  }
}

function lineOf(src, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (src.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function checkDottedMisuse(src, relPath, violations) {
  const noComments = blankPreserveLines(src, /<!--[\s\S]*?-->/g);

  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let styleMatch;
  while ((styleMatch = styleRe.exec(noComments)) !== null) {
    const css = blankPreserveLines(styleMatch[1], /\/\*[\s\S]*?\*\//g);
    const baseOffset = styleMatch.index + styleMatch[0].indexOf(styleMatch[1]);
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let ruleMatch;
    while ((ruleMatch = ruleRe.exec(css)) !== null) {
      const selector = ruleMatch[1].trim();
      const body = ruleMatch[2];
      if (!/\bdotted\b/i.test(body)) continue;
      if (TOOLTIP_SELECTOR_RE.test(selector)) continue;
      const line = lineOf(noComments, baseOffset + ruleMatch.index);
      violations.push(
        `${relPath}:${line}: [dotted-misuse] 툴팁 외 셀렉터(${selector})에 dotted 스타일 사용`,
      );
    }
  }

  const tagRe = /<([a-zA-Z][\w-]*)([^>]*\bstyle\s*=\s*(["'])[^"']*\bdotted\b[^"']*\3[^>]*)>/gi;
  let tagMatch;
  while ((tagMatch = tagRe.exec(noComments)) !== null) {
    const attrs = tagMatch[2];
    if (TOOLTIP_SELECTOR_RE.test(attrs)) continue;
    const line = lineOf(noComments, tagMatch.index);
    violations.push(
      `${relPath}:${line}: [dotted-misuse] 툴팁 외 요소(<${tagMatch[1]}>) 인라인 스타일에 dotted 사용`,
    );
  }
}

function runOptionalImpeccable(absPath, relPath, violations) {
  if (!existsSync(IMPECCABLE_BIN)) return;
  const opts = { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  let stdout = '';
  try {
    if (IS_WIN) {
      if (/[&|<>^%!"\r\n]/.test(IMPECCABLE_BIN) || /[&|<>^%!"\r\n]/.test(absPath)) {
        throw new Error('실행 경로에 허용되지 않은 문자가 포함되어 있음');
      }
      const comspec = process.env.ComSpec || 'cmd.exe';
      const cmdLine = `"${IMPECCABLE_BIN}" detect --json "${absPath}"`;
      stdout = execFileSync(comspec, ['/d', '/s', '/c', `"${cmdLine}"`], {
        ...opts,
        windowsVerbatimArguments: true,
      });
    } else {
      stdout = execFileSync(IMPECCABLE_BIN, ['detect', '--json', absPath], opts);
    }
  } catch (err) {
    if (err.status === 2 && typeof err.stdout === 'string' && err.stdout.trim()) {
      stdout = err.stdout;
    } else {
      const detail = String(err.stderr || err.message || '')
        .trim()
        .split(/\r?\n/)[0];
      violations.push(
        `${relPath}:0: [impeccable-error] detect 실행 실패(exit ${err.status ?? '?'}): ${detail}`,
      );
      return;
    }
  }

  let findings;
  try {
    findings = JSON.parse(stdout.trim() || '[]');
  } catch {
    violations.push(`${relPath}:0: [impeccable-parse] JSON 출력 해석 실패`);
    return;
  }

  const list = Array.isArray(findings) ? findings : (findings.findings ?? []);
  for (const f of list) {
    const line = f.line ?? 0;
    const kind = f.advisory ? 'impeccable-advisory' : 'impeccable-antipattern';
    const rule = f.rule ?? f.id ?? 'unknown';
    const msg = f.message ?? f.description ?? '';
    violations.push(`${relPath}:${line}: [${kind}:${rule}] ${msg}`);
  }
}

export function auditHtmlSource(src, relPath) {
  const violations = [];

  const noHtmlComments = blankPreserveLines(src, /<!--[\s\S]*?-->/g);
  for (const m of noHtmlComments.matchAll(FORBIDDEN_CHARS)) {
    const line = lineOf(src, m.index);
    violations.push(`${relPath}:${line}: [forbidden-char] 금지 문자 '${m[0]}' 사용`);
  }

  checkDottedMisuse(src, relPath, violations);

  const noStyle = blankPreserveLines(noHtmlComments, /<style\b[^>]*>[\s\S]*?<\/style>/gi);
  for (const m of noStyle.matchAll(EMOJI_OR_SYMBOL)) {
    const line = lineOf(src, m.index);
    violations.push(
      `${relPath}:${line}: [emoji-symbol] 이모지·비픽셀 기호 '${m[0]}' 사용(12x12 픽셀 SVG 필수)`,
    );
  }

  const zone12NoScriptDetails = blankPreserveLines(
    blankPreserveLines(noStyle, /<script\b[^>]*>[\s\S]*?<\/script>/gi),
    /<details\b[^>]*>[\s\S]*?<\/details>/gi,
  );
  const zone12Active = blankBeforeSampleElements(blankDefectSampleElements(zone12NoScriptDetails));
  checkSlopSub11Px(src, zone12Active, relPath, violations);
  checkSlopNoteDump(zone12Active, src, relPath, violations);
  const zone12 = blankPreserveLines(zone12NoScriptDetails, /<[^>]+>/g);

  for (const rule of [...DOMAIN_FORBIDDEN, ...DEV_IDENTIFIERS]) {
    for (const m of zone12.matchAll(rule.re)) {
      const line = lineOf(src, m.index);
      violations.push(
        `${relPath}:${line}: [${rule.id}] 1·2구역 가시 텍스트에 ${rule.label} '${m[0]}' 노출`,
      );
    }
  }

  const zone12SlugText = blankPreserveLines(
    blankDefectSampleElements(zone12NoScriptDetails),
    /<[^>]+>/g,
  );
  for (const m of zone12SlugText.matchAll(RAW_CATALOG_SLUG_RE)) {
    const line = lineOf(src, m.index);
    violations.push(
      `${relPath}:${line}: [raw-catalog-slug] 1·2구역 가시 텍스트에 raw 영문 카탈로그 슬러그 '${m[0]}' 노출`,
    );
  }

  return violations;
}

export function auditFile(target) {
  const absPath = resolve(target);
  const relPath = relative(ROOT, absPath) || target;
  if (!existsSync(absPath)) {
    return [`${relPath}:0: [file-missing] 파일이 존재하지 않음`];
  }
  const src = readFileSync(absPath, 'utf8');
  const violations = auditHtmlSource(src, relPath);
  runOptionalImpeccable(absPath, relPath, violations);
  return violations;
}

function collectDefaultTargets() {
  if (!existsSync(DEFAULT_MOCKUP_DIR)) return [];
  return readdirSync(DEFAULT_MOCKUP_DIR)
    .filter((name) => name.toLowerCase().endsWith('.html'))
    .sort()
    .map((name) => join(DEFAULT_MOCKUP_DIR, name));
}

function main() {
  const explicitTargets = process.argv.slice(2);
  const targets = explicitTargets.length > 0 ? explicitTargets : collectDefaultTargets();

  if (targets.length === 0) {
    console.log('검사할 로컬 HTML 시안이 없습니다 (.local/mockups).');
    process.exit(0);
  }

  let totalViolations = 0;
  for (const target of targets) {
    const violations = auditFile(target);
    if (violations.length === 0) {
      console.log(`통과  ${target} (위반 0건)`);
    } else {
      totalViolations += violations.length;
      for (const v of violations) console.log(v);
    }
  }

  console.log(`HTML 시안 검사 결과: 파일 ${targets.length}개, 위반 ${totalViolations}건`);
  process.exit(totalViolations > 0 ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
