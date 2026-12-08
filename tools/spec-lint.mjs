#!/usr/bin/env node
// 명세 문서에 결정 경위와 진행 상태가 섞였는지 검사한다.
// 실행: 저장소 루트에서 `pnpm run lint:spec` 또는 `node tools/spec-lint.mjs`
// error 등급 위반이 있거나 쓰이지 않는 예외가 있으면 종료 코드 1로 끝난다. warn 등급은 출력만 한다.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SPEC = join(ROOT, 'docs', 'specs');
const ALLOW = join(ROOT, 'tools', 'spec-lint-allow.txt');
const ISSUE_KEY_PREFIX = ['P', 'F', '-'].join('');
const ISSUE_KEY_RE = new RegExp(`\\b${ISSUE_KEY_PREFIX}(?:EPIC-)?\\d+\\b`);

/** 월/일 표기 후보. 분수, 비율, 연속 나눗셈 목록, 코드 조각 안의 값은 걸러 낸다. */
function monthDay(text) {
  const plain = text.replace(/`[^`]*`/g, '');
  for (const m of plain.matchAll(/(?<![\w./~×:+-])(\d{1,2})\/(\d{1,2})(?![\w./%:])/g)) {
    const [month, day] = [Number(m[1]), Number(m[2])];
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const before = plain.slice(Math.max(0, m.index - 3), m.index);
    const after = plain.slice(m.index + m[0].length, m.index + m[0].length + 3);
    // "1/4 확률", "~1/10", "(1/5" 같은 분수 표현은 뒤에 확률이나 비율 어휘가 오거나 앞에 비교 기호가 온다
    if (/확률|비율|배|마리|칸|명|개|줄|단계/.test(after) || /[~≈약]\s*$/.test(before)) continue;
    return true;
  }
  return false;
}

// 미결·열린 항목 표시("미확정", "열린 항목", "~대기/필요/전")는 허용하고 발언 인용 어휘만 차단한다.
const RULES = [
  { id: 'date', level: 'error',
    test: t => /20\d\d[-./]\d{1,2}[-./]\d{1,2}|20\d\d년 ?\d{1,2}월|\d{1,2}월 ?\d{1,2}일/.test(t) || monthDay(t) },
  { id: 'user-quote', level: 'error',
    test: t => /사용자(?:가)? ?(?:발언|지시|결정|확정|QA|요청|승인|지적)(?! ?(?:대기|필요|전))|사용자:/.test(t) },
  { id: 'issue-key', level: 'error', test: t => ISSUE_KEY_RE.test(t) },
  { id: 'record-path', level: 'error',
    test: t => /(?<![\w-])(?:history|draft|archive|decisions|incidents|reports)\/|_outbox|_inbox/.test(t) },
  // 구현 진행 상태는 이슈 트래커가 추적하므로 명세에 쓰지 않는다.
  { id: 'progress', level: 'error',
    test: t => /구현 전|구현 중|구현됨|구현 완료|구현 대기|미구현|출시됨|출시 완료|출시 대기|미출시|반영 완료|적용 완료|미적용|✅|\(확정\)|^\s*>\s*확정|확정·|^\s*[-*] \[[ xX]\]/.test(t) },
];

/**
 * 예외 목록 한 줄은 `경로 ;; 규칙 ;; 줄에 들어 있는 문자열 ;; 이유`다.
 * 규칙이 `*`이면 모든 규칙에, 문자열이 `*`이면 파일 전체에 적용한다.
 */
function loadAllow() {
  return readFileSync(ALLOW, 'utf8').split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .map(line => {
      const [path, rule, fragment, reason] = line.split(' ;; ').map(s => s?.trim());
      if (!path || !rule || !fragment || !reason) throw new Error(`예외 목록 형식 오류: ${line}`);
      if (rule !== '*' && !RULES.some(r => r.id === rule)) throw new Error(`예외 목록의 규칙 이름 오류: ${line}`);
      return { path, rule, fragment, reason, used: false };
    });
}

/** 명세 폴더의 Markdown 파일만 모은다. 점으로 시작하는 파일과 폴더(비밀 파일 포함)는 읽지 않는다. */
function specFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name.startsWith('.')) return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return specFiles(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

const allow = loadAllow();
const found = { error: [], warn: [] };
let exempted = 0;

for (const file of specFiles(SPEC)) {
  const path = relative(SPEC, file).split(sep).join('/');
  readFileSync(file, 'utf8').split(/\r?\n/).forEach((text, i) => {
    for (const rule of RULES) {
      if (!rule.test(text)) continue;
      const hit = allow.find(a => a.path === path && (a.rule === '*' || a.rule === rule.id)
        && (a.fragment === '*' || text.includes(a.fragment)));
      if (hit) { hit.used = true; exempted++; continue; }
      found[rule.level].push(`docs/specs/${path}:${i + 1}: [${rule.level} ${rule.id}] ${text.trim()}`);
    }
  });
}

const unused = allow.filter(a => !a.used);
for (const v of [...found.error, ...found.warn]) console.log(v);
for (const a of unused) console.log(`쓰이지 않는 예외: ${a.path} ;; ${a.rule} ;; ${a.fragment}`);
console.log(`위반 ${found.error.length}건, 경고 ${found.warn.length}건, 허용 예외 ${exempted}건, 쓰이지 않는 예외 ${unused.length}건`);
process.exit(found.error.length || unused.length ? 1 : 0);
