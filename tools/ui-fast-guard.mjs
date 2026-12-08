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

const FORBIDDEN_ROUNDED_TOKEN_RE = /^rounded(?:-(?:[trblse]{1,2}))?(?:-(?:xs|sm|md|lg|xl|2xl|3xl|full|\[[^\]]+\]))?$/;
const ROUNDED_CORNER_EXCEPTIONS = new Set([
  'src/presentation/ui/TooltipBubble.tsx',
  'src/presentation/ui/hud/Minimap.tsx',
  'src/presentation/ui/GoogleButton.tsx',
  'src/presentation/ui/PillButton.tsx',
  'src/presentation/layouts/game-stage/MovePad.tsx',
  'src/presentation/views/overlays/world-map/WorldMapModal.tsx',
  'src/presentation/views/admin/charts.tsx',
]);
const VIEWPORT_PREFIX_SEGMENT_RE = /^(?:(?:max-)?(?:sm|md|lg|xl|2xl)|(?:min|max)-\[[^\]]+\])$/;
const normalizeUtility = (utility) => utility.replace(/^!|!$/g, '');
const SPECIAL_COLOR_TOKEN_RE = /^(?:text|bg|border|from|to|via|ring|outline)-special(?:\/\d+)?$/;
const isSpecialColorAllowedPath = (relPath) => /(?:^|\/)(?:RarityTag|rarity[^/]*)\.tsx?$/i.test(relPath);
const ARBITRARY_HEX_TOKEN_RE = /^(?:text|bg|border|from|to|via|ring|outline|fill|stroke|divide|accent|caret|decoration|placeholder|shadow)-\[[^\]]*#[0-9a-fA-F]{3,8}[^\]]*\](?:\/\d+)?$/;
const ARBITRARY_HEX_EXCEPTIONS = new Set([
  'src/presentation/ui/GoogleButton.tsx',
]);
const NOTE_BLOCK_RE = /<Note\b[\s\S]*?<\/Note>/g;
const ACTION_BUTTON_NAMES = new Set(['Button', 'ConfirmButton', 'LinkButton', 'PillButton']);
const TRANSPARENT_WRAPPER_NAMES = new Set(['Tip', 'LockTip', 'Fragment']);
const FULL_ATTR_HINT_RE = /\bfull\b/;

/** 여는 JSX 태그 자신의 속성 목록에서 full={false}가 아닌 full prop 존재 여부를 판정한다 */
function hasFullProp(openTag) {
  let depth = 0;
  let quote = null;
  let ownAttrs = '';
  for (let i = 0; i < openTag.length; i++) {
    const ch = openTag[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0) ownAttrs += ch;
  }
  const m = /(?:^|\s)full(?=$|[\s/>=])/.exec(ownAttrs);
  if (!m) return false;
  return !/(?:^|\s)full\s*=\s*\{\s*false\s*\}/.test(openTag);
}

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
  let prevNonWs = '';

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
    if (ch === '/' && canStartRegex(lastNonWs, prevNonWs)) {
      mode = 'regex';
      inCharClass = false;
      out += ch;
      i++;
      continue;
    }

    out += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\r') recordNonWs(ch);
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

function splitVariantSegments(token) {
  const variants = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === '[') depth++;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ':' && depth === 0) {
      variants.push(token.slice(start, i));
      start = i + 1;
    }
  }
  return { variants, utility: token.slice(start) };
}

/** 주석이 제거된 코드에서 문자열 리터럴·템플릿 조각과 시작 오프셋을 추출한다 */
function extractStringChunks(clean) {
  const chunks = [];
  const n = clean.length;
  let i = 0;
  let mode = 'code'; // 'code' | 'sq' | 'dq' | 'tpl' | 'regex'
  let inCharClass = false;
  let lastNonWs = '';
  let prevNonWs = '';
  let chunkStart = -1;
  let buf = '';
  const tplBraceStack = [];

  const canStartRegex = (ch, prev) =>
    ch === '' || '([{:;,=!?&|+-*%^~'.includes(ch) || (ch === '>' && prev === '=') || ch === '\n';

  const recordNonWs = (ch) => {
    prevNonWs = lastNonWs;
    lastNonWs = ch;
  };

  const flush = () => {
    if (chunkStart >= 0 && buf.length > 0) chunks.push({ text: buf, index: chunkStart });
    chunkStart = -1;
    buf = '';
  };

  while (i < n) {
    const ch = clean[i];
    const next = i + 1 < n ? clean[i + 1] : '';

    if (mode === 'sq' || mode === 'dq') {
      const quote = mode === 'sq' ? "'" : '"';
      if (ch === '\\' && i + 1 < n) {
        buf += ch + next;
        i += 2;
        continue;
      }
      if (ch === quote || ch === '\n') {
        flush();
        mode = 'code';
        recordNonWs(quote);
        i++;
        continue;
      }
      buf += ch;
      i++;
      continue;
    }

    if (mode === 'tpl') {
      if (ch === '\\' && i + 1 < n) {
        buf += ch + next;
        i += 2;
        continue;
      }
      if (ch === '$' && next === '{') {
        flush();
        tplBraceStack.push(0);
        mode = 'code';
        recordNonWs('{');
        i += 2;
        continue;
      }
      if (ch === '`') {
        flush();
        mode = 'code';
        recordNonWs('`');
        i++;
        continue;
      }
      buf += ch;
      i++;
      continue;
    }

    if (mode === 'regex') {
      if (ch === '\\' && i + 1 < n) {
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

    if (ch === "'") {
      mode = 'sq';
      chunkStart = i + 1;
      buf = '';
      i++;
      continue;
    }
    if (ch === '"') {
      mode = 'dq';
      chunkStart = i + 1;
      buf = '';
      i++;
      continue;
    }
    if (ch === '`') {
      mode = 'tpl';
      chunkStart = i + 1;
      buf = '';
      i++;
      continue;
    }
    if (ch === '/' && canStartRegex(lastNonWs, prevNonWs)) {
      mode = 'regex';
      inCharClass = false;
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
          chunkStart = i + 1;
          buf = '';
          i++;
          continue;
        }
        tplBraceStack[tplBraceStack.length - 1]--;
      }
    }

    if (ch !== ' ' && ch !== '\t' && ch !== '\r') recordNonWs(ch);
    i++;
  }
  return chunks;
}

/** 여는 JSX 태그 끝(`>`) 위치를 찾는다. 문자열과 `{...}` 중첩 안의 `>`는 건너뛴다 */
function findJsxTagEnd(src, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '>' && depth === 0) return i;
  }
  return -1;
}

/** 짝이 되는 닫는 JSX 태그(`</tagName>`)의 시작 위치를 중첩 깊이를 추적해 찾는다 */
function findMatchingJsxClose(src, bodyStart, tagName) {
  const openRe = new RegExp(`<${tagName}(?=[\\s/>])`, 'g');
  const closeRe = new RegExp(`</${tagName}\\s*>`, 'g');
  let depth = 1;
  let pos = bodyStart;
  while (pos < src.length) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(src);
    const nextClose = closeRe.exec(src);
    if (!nextClose) return -1;
    if (nextOpen && nextOpen.index < nextClose.index) {
      const end = findJsxTagEnd(src, nextOpen.index);
      if (end < 0) return -1;
      if (src[end - 1] !== '/') depth++;
      pos = end + 1;
    } else {
      depth--;
      if (depth === 0) return nextClose.index;
      pos = nextClose.index + nextClose[0].length;
    }
  }
  return -1;
}

function getHorizontalWrapperKind(tagName, openTag) {
  if (tagName === 'ButtonRow') return 'button-row';
  const clsMatch = /\bclassName\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([\s\S]*?)\})/.exec(openTag);
  if (!clsMatch) return null;
  const rawBody = clsMatch[1] ?? clsMatch[2] ?? '';
  const pieces = rawBody ? [rawBody] : extractStringChunks(clsMatch[3] ?? '').map(c => c.text);
  const tokens = pieces.flatMap(p => p.split(/\s+/)).filter(Boolean);
  const unprefixed = tokens.filter(t => splitVariantSegments(t).variants.length === 0);
  const hasFlex = unprefixed.some(t => t === 'flex' || t === 'inline-flex');
  const hasFlexCol = unprefixed.some(t => t === 'flex-col' || t === 'flex-col-reverse');
  const hasGrid = unprefixed.some(t => t === 'grid' || t === 'inline-grid');
  const hasGridCols1 = unprefixed.some(t => t === 'grid-cols-1');
  if ((hasFlex && !hasFlexCol) || (hasGrid && !hasGridCols1)) return 'row';
  return null;
}

/** 식 문자열에서 최상위 삼항(? ... : ...) 경계를 찾는다. 옵셔널 체이닝(?.)·널 병합(??)·JSX 태그 내부는 건너뛴다 */
function findTopLevelTernary(expr) {
  let depth = 0;
  let quote = null;
  let qIdx = -1;
  let ternaryDepth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '<') {
      if (expr.startsWith('<>', i)) { depth++; i += 1; continue; }
      if (expr.startsWith('</>', i)) { depth = Math.max(0, depth - 1); i += 2; continue; }
      const m = /^<([A-Za-z][\w.]*)/.exec(expr.slice(i));
      if (m) {
        const tagEnd = findJsxTagEnd(expr, i);
        if (tagEnd >= 0) {
          if (expr[tagEnd - 1] !== '/') {
            const closeIdx = findMatchingJsxClose(expr, tagEnd + 1, m[1]);
            if (closeIdx >= 0) {
              const closeEnd = expr.indexOf('>', closeIdx);
              if (closeEnd >= 0) { i = closeEnd; continue; }
            }
          }
          i = tagEnd;
          continue;
        }
      }
    }
    if (ch === '{' || ch === '(' || ch === '[') { depth++; continue; }
    if (ch === '}' || ch === ')' || ch === ']') { depth = Math.max(0, depth - 1); continue; }
    if (depth !== 0) continue;

    if (ch === '?') {
      const prev = i > 0 ? expr[i - 1] : '';
      const next = i + 1 < expr.length ? expr[i + 1] : '';
      if (next === '.' || next === '?' || prev === '?') continue;
      if (qIdx < 0) qIdx = i;
      ternaryDepth++;
    } else if (ch === ':' && qIdx >= 0) {
      ternaryDepth--;
      if (ternaryDepth === 0) return { qIdx, cIdx: i };
    }
  }
  return null;
}

/** 다중 슬롯의 브랜치 조합을 병합한다 */
function combineFastSlotBranches(slots) {
  const active = slots.filter(branches => branches.some(b => b.length > 0));
  if (active.length === 0) return [[]];
  let acc = [[]];
  for (const branches of active) {
    const next = [];
    for (const a of acc) {
      for (const b of branches) {
        if (next.length < 32) next.push([...a, ...b]);
      }
    }
    acc = next;
  }
  return acc;
}

/** 중괄호 JSX 식 내부에서 상호 배타적 브랜치별 버튼 목록을 재귀 수집한다 */
function collectExprButtonBranches(expr, baseOffset) {
  let trimmedStart = 0;
  let trimmedEnd = expr.length;
  while (trimmedStart < trimmedEnd && /\s/.test(expr[trimmedStart])) trimmedStart++;
  while (trimmedEnd > trimmedStart && /\s/.test(expr[trimmedEnd - 1])) trimmedEnd--;
  const slice = expr.slice(trimmedStart, trimmedEnd);
  const offset = baseOffset + trimmedStart;
  if (!slice) return [[]];
  if (slice[0] === '(' && slice[slice.length - 1] === ')') {
    let d = 0;
    let wrapsAll = true;
    for (let i = 0; i < slice.length - 1; i++) {
      if (slice[i] === '(') d++;
      else if (slice[i] === ')') { d--; if (d === 0) { wrapsAll = false; break; } }
    }
    if (wrapsAll) return collectExprButtonBranches(slice.slice(1, -1), offset + 1);
  }
  const ternary = findTopLevelTernary(slice);
  if (ternary) {
    const trueBranches = collectExprButtonBranches(slice.slice(ternary.qIdx + 1, ternary.cIdx), offset + ternary.qIdx + 1);
    const falseBranches = collectExprButtonBranches(slice.slice(ternary.cIdx + 1), offset + ternary.cIdx + 1);
    return [...trueBranches, ...falseBranches];
  }
  return combineFastSlotBranches(collectDirectButtonSlots(slice, offset));
}

/** 래퍼 직계 본문에서 동시 렌더링 가능한 액션 버튼 슬롯과 full 버튼 위치를 수집한다 */
function collectDirectButtonSlots(body, baseOffset) {
  const slots = [];
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '<') {
      if (body.startsWith('</>', i)) {
        i += 3;
        continue;
      }
      if (body[i + 1] === '/') break;
      if (body[i + 1] === '>') {
        i += 2;
        continue;
      }
      const m = /^<([A-Za-z][\w.]*)/.exec(body.slice(i));
      if (!m) { i++; continue; }
      const name = m[1];
      const tagEnd = findJsxTagEnd(body, i);
      if (tagEnd < 0) break;
      const openTag = body.slice(i, tagEnd + 1);
      const selfClosing = body[tagEnd - 1] === '/';
      let closeEnd = tagEnd + 1;
      let inner = '';
      if (!selfClosing) {
        const closeIdx = findMatchingJsxClose(body, tagEnd + 1, name);
        if (closeIdx >= 0) {
          inner = body.slice(tagEnd + 1, closeIdx);
          closeEnd = body.indexOf('>', closeIdx) + 1;
        }
      }
      if (ACTION_BUTTON_NAMES.has(name)) {
        slots.push([[{ full: hasFullProp(openTag), offset: baseOffset + i, name }]]);
      } else if (TRANSPARENT_WRAPPER_NAMES.has(name) && inner) {
        slots.push(...collectDirectButtonSlots(inner, baseOffset + tagEnd + 1));
      }
      i = closeEnd;
      continue;
    }
    if (ch === '{') {
      let depth = 1;
      let quote = null;
      let j = i + 1;
      for (; j < body.length && depth > 0; j++) {
        const c = body[j];
        if (quote) {
          if (c === '\\') { j++; continue; }
          if (c === quote) quote = null;
          continue;
        }
        if (c === '"' || c === "'" || c === '`') quote = c;
        else if (c === '{') depth++;
        else if (c === '}') depth--;
      }
      const exprStart = i + 1;
      const exprEnd = j - 1;
      const branches = collectExprButtonBranches(body.slice(exprStart, exprEnd), baseOffset + exprStart);
      if (branches.some(b => b.length > 0)) slots.push(branches);
      i = j;
      continue;
    }
    i++;
  }
  return slots;
}

function findMultiButtonFullViolations(clean, relPath, rawLines) {
  if (!relPath.endsWith('.tsx') || !FULL_ATTR_HINT_RE.test(clean)) return [];
  const violations = [];
  const seenLines = new Set();
  const tagRe = /<([A-Za-z][\w.]*)(?=[\s/>])/g;
  for (const m of clean.matchAll(tagRe)) {
    const tagName = m[1];
    const start = m.index ?? 0;
    const tagEnd = findJsxTagEnd(clean, start);
    if (tagEnd < 0 || clean[tagEnd - 1] === '/') continue;
    const openTag = clean.slice(start, tagEnd + 1);
    const kind = getHorizontalWrapperKind(tagName, openTag);
    if (!kind) continue;
    const closeIdx = findMatchingJsxClose(clean, tagEnd + 1, tagName);
    if (closeIdx < 0) continue;
    const body = clean.slice(tagEnd + 1, closeIdx);
    if (!FULL_ATTR_HINT_RE.test(body)) continue;
    const slots = collectDirectButtonSlots(body, tagEnd + 1);
    const maxPerSlot = slots.map(branches => Math.max(0, ...branches.map(b => b.length)));
    const totalMax = maxPerSlot.reduce((a, b) => a + b, 0);
    for (let s = 0; s < slots.length; s++) {
      for (const branch of slots[s]) {
        const fullBtn = branch.find(b => b.full);
        if (!fullBtn) continue;
        const maxConcurrent = branch.length + (totalMax - maxPerSlot[s]);
        if (kind === 'button-row' || maxConcurrent >= 2) {
          const lineNo = lineNumberAt(clean, fullBtn.offset);
          if (!seenLines.has(lineNo)) {
            seenLines.add(lineNo);
            violations.push({
              file: relPath,
              line: lineNo,
              rule: 'multi-button-full',
              snippet: (rawLines[lineNo - 1] ?? '').trim(),
              fix: '다중 버튼 행과 ButtonRow 안에서는 full 속성을 제거하고 균형 배치를 사용하세요.',
            });
          }
        }
      }
    }
  }
  return violations;
}

export function inspectSource(relPath, raw) {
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

  // 4. 스프라이트 컴포넌트 직접 비정수 CSS 리사이즈 및 디자인 시스템 6종 영구 가드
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

    const stringChunks = extractStringChunks(clean);
    const allowRounded = ROUNDED_CORNER_EXCEPTIONS.has(relPath);
    const allowSpecial = isSpecialColorAllowedPath(relPath);
    const allowHex = ARBITRARY_HEX_EXCEPTIONS.has(relPath);

    for (const chunk of stringChunks) {
      const lineNo = lineNumberAt(clean, chunk.index);
      const snippet = (rawLines[lineNo - 1] ?? '').trim();
      for (const tok of chunk.text.split(/\s+/)) {
        if (!tok) continue;
        const { variants, utility } = splitVariantSegments(tok);
        const normalizedUtility = normalizeUtility(utility);

        // 5. 둥근 모서리(rounded-*) 금지 (허용 예외 제외)
        if (!allowRounded && FORBIDDEN_ROUNDED_TOKEN_RE.test(normalizedUtility)) {
          violations.push({
            file: relPath,
            line: lineNo,
            rule: 'rounded-corner',
            snippet,
            fix: '둥근 모서리(rounded-*) 대신 노치·베벨 공용 컴포넌트(Frame, Inset, Badge 등)를 사용하세요.',
          });
        }

        // 6. Tailwind 기본 뷰포트 프리픽스(sm/md/lg/xl/2xl·임의 min/max-[...]) 금지
        if (utility.length > 0 && variants.some(v => VIEWPORT_PREFIX_SEGMENT_RE.test(v))) {
          violations.push({
            file: relPath,
            line: lineNo,
            rule: 'viewport-prefix',
            snippet,
            fix: 'sm/md/lg/xl/2xl·min/max-[...] 뷰포트 프리픽스 대신 mobile: 변형과 @min-[...] 컨테이너 쿼리를 사용하세요.',
          });
        }

        // 8. 특수 등급 초록(text/bg/border-special) 오용 금지
        if (!allowSpecial && SPECIAL_COLOR_TOKEN_RE.test(normalizedUtility)) {
          violations.push({
            file: relPath,
            line: lineNo,
            rule: 'special-color-misuse',
            snippet,
            fix: '특수 등급 초록(-special)은 등급 표기 공용 모듈에서만 쓰고, 상태·긍정 표시는 gold 또는 accent를 사용하세요.',
          });
        }

        // 10b. 임의 16진 색상 Tailwind 클래스 금지 (허용 예외 제외)
        if (!allowHex && ARBITRARY_HEX_TOKEN_RE.test(normalizedUtility)) {
          violations.push({
            file: relPath,
            line: lineNo,
            rule: 'arbitrary-hex-class',
            snippet,
            fix: '임의 16진 색상 클래스([#...]) 대신 시맨틱 색상 토큰을 사용하세요.',
          });
        }
      }
    }

    // 7. 다중 버튼 행 및 ButtonRow 내 <Button full> 금지
    violations.push(...findMultiButtonFullViolations(clean, relPath, rawLines));

    // 9. 비동기 로딩 <Note>.*불러오는 중 폴백 금지
    if (relPath.endsWith('.tsx')) {
      for (const m of clean.matchAll(NOTE_BLOCK_RE)) {
        if (/불러오는 중/.test(m[0])) {
          const lineNo = lineNumberAt(clean, m.index ?? 0);
          violations.push({
            file: relPath,
            line: lineNo,
            rule: 'note-loading-fallback',
            snippet: (rawLines[lineNo - 1] ?? '').trim(),
            fix: '비동기 로딩 안내는 <Note> 텍스트 대신 Skeleton 컴포넌트를 사용하세요.',
          });
        }
      }
    }

    // 10a. 원시 유니코드 새로고침 기호('↻') 금지
    for (let i = 0; i < cleanLines.length; i++) {
      if (cleanLines[i].includes('↻')) {
        violations.push({
          file: relPath,
          line: i + 1,
          rule: 'raw-refresh-glyph',
          snippet: rawLines[i].trim(),
          fix: '원시 기호 ↻ 대신 PixelIcon glyph="refresh"를 사용하세요.',
        });
      }
    }
  }

  return violations;
}

function inspectFile(relPath) {
  const full = resolve(ROOT, relPath);
  if (!existsSync(full) || !statSync(full).isFile()) return [];
  return inspectSource(relPath, readFileSync(full, 'utf8'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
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
}
