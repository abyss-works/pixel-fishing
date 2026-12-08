#!/usr/bin/env node
// 커밋 전 초고속 UI 정적 가드 (<1초, 무의존성 Node ESM)
// 사용: node tools/ui-fast-guard.mjs [--files <경로...>]
//   --files  검사할 파일 경로 목록(생략 시 src/presentation/** 및 src/features/** 전수 스캔)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SCAN_DIRS = ['src/presentation', 'src/features'];

const LEGACY_BADGE_RE = /\b(?:HatBadge|OutfitBadge|CostumeBadge|BoatSkinBadge|ItemBadge)\b/;
const LEGACY_BADGE_IMPORT_OR_JSX_RE = /(?:^\s*import\b[^;\n]*(?:HatBadge|OutfitBadge|CostumeBadge|BoatSkinBadge|ItemBadge)|<(?:HatBadge|OutfitBadge|CostumeBadge|BoatSkinBadge|ItemBadge)\b)/;
const BANNED_PUNCT_RE = /[·—–]/;
const CATALOG_RAW_ID_FALLBACK_RE = /(?:\?\.(?:name|shortName)\s*(?:\?\?|\|\|)\s*(?:id|zid|zone|spot|trimmed|[a-z][A-Za-z0-9]*(?:Id|_id)|[A-Za-z_$][\w$.]*\.(?:id|zone|spot|parent|fish_id|reward_id|hat_id|item_id|zone_id|spot_id|[a-z][A-Za-z0-9]*(?:Id|_id)))\b(?![\w.(]))/;
const CATALOG_DICT_FALLBACK_RE = /\b[A-Z][A-Z0-9_]*_(?:NAMES|LABELS)\s*\[\s*([A-Za-z_$][\w$.]*)(?:\s+as\s+[A-Za-z_$][\w$.]*)?\s*\]\s*(?:\?\?|\|\|)\s*(?:\1|id|zid|zone|spot|trimmed|[a-z][A-Za-z0-9]*(?:Id|_id)|[A-Za-z_$][\w$.]*\.(?:id|zone|spot|parent|fish_id|reward_id|hat_id|item_id|zone_id|spot_id|[a-z][A-Za-z0-9]*(?:Id|_id)))\b(?![\w.(])/;
const SPRITE_TAG_RE = /<(?:ItemSprite|FishSprite|BoatSprite|GearSprite|PersonSprite)\b[^>]*>/g;
const FORBIDDEN_SPRITE_RESIZE_RE = /(?:^|[\s'"`:])(?:size-(?:\d+(?:\.\d+)?|\[[^\]]+\]|px|full|min|max|fit|auto)|(?:w|h)-\[[^\]]+\]|(?:w|h)-(?:\d+(?:\.\d+)?|px))(?=$|[\s'"`])/;

function isExcludedPath(relPath) {
  const norm = relPath.replaceAll('\\', '/');
  if (!/\.(?:ts|tsx)$/.test(norm)) return true;
  if (/\.test\.tsx?$/.test(norm)) return true;
  if (!norm.startsWith('src/presentation/') && !norm.startsWith('src/features/')) return true;
  return false;
}

function isDevtoolsPath(relPath) {
  const norm = relPath.replaceAll('\\', '/');
  return norm.startsWith('src/presentation/views/devtools/') || norm.startsWith('src/features/devtools/');
}

function collectFiles(dir, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (entry.isFile()) {
      const rel = relative(ROOT, full).replaceAll('\\', '/');
      if (!isExcludedPath(rel)) out.push(rel);
    }
  }
}

function parseArgs(argv) {
  const idx = argv.indexOf('--files');
  if (idx === -1) return null;
  const files = [];
  for (let i = idx + 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) break;
    if (arg.includes(',')) {
      for (const part of arg.split(',')) {
        if (part.trim()) files.push(part.trim());
      }
    } else if (arg.trim()) {
      files.push(arg.trim());
    }
  }
  return files;
}

/**
 * 주석(//, /* ... *\/)만 공백으로 치환해 줄 번호를 보존한다.
 * 문자열(', ", `), 정규식 리터럴 안의 슬래시는 보존한다.
 */
function stripCommentsPreserveLines(src) {
  const n = src.length;
  let out = '';
  let i = 0;
  let mode = 'code'; // 'code' | 'sq' | 'dq' | 'tpl' | 'line' | 'block' | 'regex'
  let inCharClass = false;
  let lastNonWs = '';

  const canStartRegex = (ch) =>
    ch === '' || '([{:;,=!?&|+-*%^~<>'.includes(ch) || ch === '\n';

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';

    if (mode === 'line') {
      if (ch === '\n') {
        mode = 'code';
        out += '\n';
        lastNonWs = '\n';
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
        lastNonWs = quote;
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
      if (ch === '`') {
        mode = 'code';
        lastNonWs = '`';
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
        lastNonWs = '/';
      }
      i++;
      continue;
    }

    // code mode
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
    if (ch === '/' && canStartRegex(lastNonWs)) {
      mode = 'regex';
      inCharClass = false;
      out += ch;
      i++;
      continue;
    }

    out += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\r') lastNonWs = ch;
    i++;
  }
  return out;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

function inspectFile(relPath) {
  const full = resolve(ROOT, relPath);
  if (!existsSync(full) || !statSync(full).isFile()) return [];
  const raw = readFileSync(full, 'utf8');
  const clean = stripCommentsPreserveLines(raw);
  const rawLines = raw.split(/\r?\n/);
  const cleanLines = clean.split(/\r?\n/);
  const violations = [];
  const devtools = isDevtoolsPath(relPath);

  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i];
    const lineNo = i + 1;

    // 1. 레거시 보상 배지 5종 import / JSX
    if (LEGACY_BADGE_RE.test(line) && LEGACY_BADGE_IMPORT_OR_JSX_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: 'legacy-badge',
        snippet: rawLines[i].trim(),
        fix: '레거시 *Badge 대신 공용 RewardChip / RewardChipList를 사용하세요.',
      });
    }

    // 2. 가시 문자열 내 금지 구두점([·—–])
    if (BANNED_PUNCT_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: 'banned-punct',
        snippet: rawLines[i].trim(),
        fix: '가시 문자열에서 가운뎃점·줄표([·—–])를 제거하고 일반 쉼표·괄호·공백을 사용하세요.',
      });
    }

    // 3. 카탈로그 raw ID 폴백 (devtools 제외, 명시 허용 주석 제외)
    if (!devtools && (CATALOG_RAW_ID_FALLBACK_RE.test(line) || CATALOG_DICT_FALLBACK_RE.test(line))) {
      const allow = /catalog-raw-id-ok/.test(rawLines[i] ?? '') || /catalog-raw-id-ok/.test(rawLines[i - 1] ?? '');
      if (!allow) {
        violations.push({
          file: relPath,
          line: lineNo,
          rule: 'catalog-raw-id-fallback',
          snippet: rawLines[i].trim(),
          fix: 'raw ID 폴백 대신 catalogLabels의 *OrFallback 헬퍼를 사용하세요.',
        });
      }
    }
  }

  // 4. 스프라이트 컴포넌트 직접 비정수 CSS 리사이즈 (여러 줄 JSX 태그 포함)
  if (relPath.startsWith('src/presentation/')) {
    for (const m of clean.matchAll(SPRITE_TAG_RE)) {
      const tag = m[0];
      const clsMatch = /\bclassName\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/.exec(tag);
      if (!clsMatch) continue;
      const clsBody = clsMatch[1] ?? clsMatch[2] ?? clsMatch[3] ?? '';
      if (FORBIDDEN_SPRITE_RESIZE_RE.test(clsBody)) {
        const lineNo = lineNumberAt(clean, m.index ?? 0);
        violations.push({
          file: relPath,
          line: lineNo,
          rule: 'sprite-css-resize',
          snippet: tag.replace(/\s+/g, ' ').slice(0, 120),
          fix: '스프라이트 직접 size-* / w-[...] / h-[...] 대신 SpriteSlot과 정수 preset을 사용하세요.',
        });
      }
    }
  }

  return violations;
}

const started = performance.now();
const cliFiles = parseArgs(process.argv.slice(2));
const targetFiles = [];
if (cliFiles !== null) {
  for (const f of cliFiles) {
    const rel = relative(ROOT, resolve(ROOT, f)).replaceAll('\\', '/');
    if (!isExcludedPath(rel)) targetFiles.push(rel);
  }
} else {
  for (const dir of SCAN_DIRS) collectFiles(resolve(ROOT, dir), targetFiles);
}
targetFiles.sort();

const allViolations = targetFiles.flatMap(inspectFile);
const elapsedMs = Math.round(performance.now() - started);

if (allViolations.length > 0) {
  console.error(`[ui-fast-guard] 위반 ${allViolations.length}건 (${targetFiles.length}개 파일 검사, ${elapsedMs}ms)`);
  for (const v of allViolations) {
    console.error(`- ${v.file}:${v.line} [${v.rule}] ${v.snippet}`);
    console.error(`  수정 안내: ${v.fix}`);
  }
  process.exit(1);
}

console.log(`[ui-fast-guard] 통과 (위반 0건, ${targetFiles.length}개 파일 검사, ${elapsedMs}ms)`);
