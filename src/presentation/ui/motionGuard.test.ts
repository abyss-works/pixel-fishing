// 효과 길이 가드 - 효과 길이는 전역 스타일 테마의 기준값 토큰(--duration-*)만 쓴다. 토큰 정의 밖의 스타일시트와 표현 코드에
// 길이 리터럴(ms, s)이 새로 생기지 않게 막는다. 무한 반복 주기도 같다. 연출과 홀드가 정하는 길이는 예외다. 예외 목록은 줄이기만 한다(새 예외를 더하지 않는다).
// 자리 가드 - 한 요소의 자리는 한 곳에서만 정한다. 위치를 움직이는 애니메이션(키프레임의 이동, translate 전환)을 쓰는 요소에는 배치 이동 유틸과 정렬용 transform을 함께 두지 않는다.
// 정적 검사의 한계: 클래스 이름을 변수나 조건식으로 조립해 한 곳에 모이지 않는 경우, 서로 다른 규칙이 같은 요소에 겹치는 경우, 인라인 style 속성의 이동은 판정하지 못한다.
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 스타일시트는 테스트 환경에서 raw 글롭이 비어 와서 파일 시스템으로 읽는다
const cssFiles = (readdirSync('src', { recursive: true, encoding: 'utf-8' }) as string[])
  .map(p => p.replace(/\\/g, '/'))
  .filter(p => p.endsWith('.css') && !p.endsWith('fonts.css'))
  .map(path => ({ path, src: readFileSync(`src/${path}`, 'utf-8') }));
const tsSources = import.meta.glob('../../**/*.{ts,tsx}', {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;
const files = [
  ...cssFiles,
  ...Object.entries(tsSources)
    .map(([key, src]) => ({ path: key.replace(/^\.\.\/\.\.\//, ''), src }))
    .filter(f => !/\.test\.tsx?$/.test(f.path)),
];

const LITERAL = /(?<![\w.-])-?\d*\.?\d+m?s\b/;

/** 주석을 지운다. 문자열 안의 URL(://)은 건드리지 않는다 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\w])\/\/.*$/gm, '$1');
}
/** 선언 값에서 토큰 참조를 뺀 뒤 길이 리터럴이 남는지 본다. 임의 값 클래스의 밑줄은 공백으로 읽는다 */
const hasLiteral = (value: string) => LITERAL.test(value.replace(/_/g, ' ').replace(/var\(--[\w-]+\)/g, ''));

/** CSS 선언 하나(여러 줄 값 포함) - 이름과 값 */
const CSS_DECL = /([\w-]+)\s*:\s*([^;{}]*)/g;
const CSS_DURATION_PROP = /^(?:transition|animation)(?:-duration)?$|^--animate-/;
/** 토큰 정의 밖의 사용자 정의 속성도 이름과 무관하게 길이 리터럴을 담을 수 없다 */
const isDurationDecl = (name: string) => CSS_DURATION_PROP.test(name) || (name.startsWith('--') && !name.startsWith('--duration-'));

/** Tailwind 길이 유틸과 임의 값 클래스, 인라인 길이 속성. 토큰 참조 duration-[var(--duration-base)], duration-(--x)는 통과한다 */
const TS_PATTERNS: RegExp[] = [
  /\bduration-(?:\d|\[(?!var\(--duration-))[^\s"'`]*/g,
  /\banimate-\[[^\]\s"'`]*\]/g,
  /\[(?:transition|animation)(?:-duration)?:[^\]\s"'`]*\]/g,
  /\b(?:transition|animation)(?:-duration|Duration)?['"]?\s*:\s*[^;}\n]*/g,
];

/** 허용 예외 - 경로|선언. 이유를 같이 적는다 */
const LOOP = '무한 반복 주기 - 한 번 재생하는 길이가 아니라 연출 주기라 기준값 단계가 없다';
const EXCEPTIONS = new Map<string, string>([
  ['index.css|animation-duration: 0.01ms', '동작 축소 시 애니메이션을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['index.css|transition-duration: 0.01ms', '동작 축소 시 전환을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['presentation/ui/pip/pipMonitor.css|animation-duration: 0.01ms', '동작 축소 시 애니메이션을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['presentation/ui/pip/pipMonitor.css|transition-duration: 0.01ms', '동작 축소 시 전환을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['index.css|--animate-mutated-shimmer: mutated-shimmer 2.4s ease-in-out infinite', LOOP],
  ['index.css|--animate-fx-wisp: fx-wisp 3s ease-in-out infinite, fx-wisp-shift 3s ease-in-out infinite', LOOP],
  ['index.css|--animate-glow-legend: glow-legend 2.4s ease-in-out infinite', LOOP],
  ['index.css|--animate-mark-blink: mark-blink 2.4s ease-in-out infinite', LOOP],
  ['index.css|--animate-mark-sparkle: mark-sparkle 1.2s ease-in-out infinite', LOOP],
  ['index.css|animation: catch-card-sweep-shift 3.2s ease-in-out infinite', LOOP],
  ['presentation/ui/pip/pipMonitor.css|animation: pf-pip-bag-pulse 1.5s ease-in-out infinite', LOOP],
  ['presentation/ui/pip/pipMonitor.css|animation: pf-pip-glow-legend 2.4s ease-in-out infinite', LOOP],
  ['presentation/ui/pip/pipMonitor.css|animation: pf-pip-sweep 3.2s ease-in-out infinite', LOOP],
  ['presentation/ui/pip/pipMonitor.css|animation: pf-pip-mutant-wisp 2.4s ease-in-out infinite', LOOP],
  ['presentation/ui/pip/pipMonitor.css|animation: pf-pip-mutated-shimmer 2.4s ease-in-out infinite', LOOP],
  ['presentation/ui/pip/pipMonitor.css|animation: pf-pip-cover-dot 1.2s ease-in-out infinite', LOOP],
  ]);

const norm = (v: string) => v.replace(/\s+/g, ' ').trim();

/** 소스 한 파일의 위반 목록. 키는 `경로|선언`이다 */
export function durationOffenders(path: string, raw: string): string[] {
  const found: string[] = [];
  const src = stripComments(raw);
  if (path.endsWith('.css')) {
    for (const [, name, value] of src.matchAll(CSS_DECL)) {
      if (isDurationDecl(name) && hasLiteral(value)) found.push(`${path}|${name}: ${norm(value.replace(/!important/g, ''))}`);
    }
    return found;
  }
  for (const re of TS_PATTERNS) {
    for (const [m] of src.matchAll(re)) {
      const isProp = /^(?:transition|animation)/.test(m);
      if (isProp ? hasLiteral(m.slice(m.indexOf(':') + 1)) : !/^duration-\[var/.test(m) && (/^duration-/.test(m) || hasLiteral(m))) found.push(`${path}|${norm(m)}`);
    }
  }
  return [...new Set(found)];
}

/** 스타일시트의 규칙 하나. 감싼 at-규칙 머리글을 함께 가진다 */
interface CssRule { selector: string; body: string; at: string[] }

function cssRules(raw: string): CssRule[] {
  const src = stripComments(raw);
  const rules: CssRule[] = [];
  const stack: { head: string; bodyStart: number }[] = [];
  let headStart = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') { stack.push({ head: src.slice(headStart, i).trim(), bodyStart: i + 1 }); headStart = i + 1; }
    else if (ch === '}') {
      const { head, bodyStart } = stack.pop()!;
      const at = stack.map(e => e.head).filter(h => h.startsWith('@'));
      if ((!head.startsWith('@') || head.startsWith('@theme')) && !at.some(h => h.startsWith('@keyframes'))) rules.push({ selector: head, body: src.slice(bodyStart, i), at });
      headStart = i + 1;
    } else if (ch === ';') headStart = i + 1;
  }
  return rules;
}

const MOVE_IN_KEYFRAME = /(?<![\w-])translate\s*:|(?<![\w-])transform\s*:[^;}]*\b(?:translate\w*|rotate\w*|matrix\w*|perspective)\(/;
/** 제자리 값은 배치 이동이 아니다(전환의 도착 값) */
const REST = /^(?:none|0|0px|0 0|0px 0px)$/;
const classesOf = (selector: string) => [...selector.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
const inStartingStyle = (r: CssRule) => r.at.some(h => h.startsWith('@starting-style'));

/** 위치를 움직이는 애니메이션을 쓰는 클래스 이름. 키프레임의 이동, translate 전환, 그 키프레임을 쓰는 --animate-* 유틸이 대상이다 */
export function movingClasses(cssSources: string[]): Set<string> {
  const moving = new Set<string>();
  const keyframes = new Set<string>();
  for (const css of cssSources) {
    for (const m of stripComments(css).matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
      if (MOVE_IN_KEYFRAME.test(m[2].replace(/\s+/g, ' '))) keyframes.add(m[1]);
    }
  }
  const usesMoving = (value: string) => [...keyframes].some(k => new RegExp(`(?<![\\w-])${k}(?![\\w-])`).test(value));
  for (const r of cssSources.flatMap(cssRules)) {
    if (inStartingStyle(r)) continue;
    for (const [, name, value] of r.body.matchAll(CSS_DECL)) {
      if (name.startsWith('--animate-') && usesMoving(value)) moving.add(`animate-${name.slice('--animate-'.length)}`);
      else if (name === 'animation' && usesMoving(value)) classesOf(r.selector).forEach(c => moving.add(c));
      else if (name === 'transition' && /(?<![\w-])translate(?![\w-])/.test(value)) classesOf(r.selector).forEach(c => moving.add(c));
    }
  }
  return moving;
}

/** 이동하는 클래스를 고르는 CSS 규칙 안에 배치 이동(제자리가 아닌 translate, transform)이 함께 있는 곳 */
export function cssPlacementOffenders(path: string, raw: string, moving: Set<string>): string[] {
  const found: string[] = [];
  for (const r of cssRules(raw)) {
    if (inStartingStyle(r) || !classesOf(r.selector).some(c => moving.has(c))) continue;
    for (const [, name, value] of r.body.matchAll(CSS_DECL)) {
      const v = norm(value);
      if ((name === 'translate' && !REST.test(v)) || (name === 'transform' && v !== 'none')) found.push(`${path}|${norm(r.selector)}: ${name}: ${v}`);
    }
  }
  return found;
}

/** 배치 이동 유틸과 정렬용 transform. 수식어(md:, hover:)와 음수를 포함한다 */
const PLACEMENT_UTIL = /(?<![\w-])(?:[\w-]+:)*-?(?:translate-(?:x|y|z)?-?[\w[(./%-]+|\[(?:translate|transform):[^\]]*\])/;

/** 이동하는 클래스가 붙은 className 식 안에 배치 이동 유틸이 함께 있는 곳 */
export function tsPlacementOffenders(path: string, raw: string, moving: Set<string>): string[] {
  const found: string[] = [];
  const src = stripComments(raw);
  for (const m of src.matchAll(/className=(?:"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\})/g)) {
    const expr = m[0];
    const names: string[] = expr.match(/[\w:[\]()./%-]+/g) ?? [];
    const hit = [...moving].find(c => names.includes(c));
    if (hit && PLACEMENT_UTIL.test(expr.replace(/\bany\b/g, ''))) found.push(`${path}|${hit}: ${norm(expr).slice(0, 80)}`);
  }
  return found;
}

function offenders(): string[] {
  return files.flatMap(f => durationOffenders(f.path, f.src));
}

describe('효과 길이 가드', () => {
  it('효과 길이 리터럴은 토큰 정의 밖에 새로 생기지 않는다', () => {
    expect(offenders().filter(o => !EXCEPTIONS.has(o))).toEqual([]);
  });

  it('예외 목록에 더는 해당하지 않는 항목이 남지 않는다', () => {
    const found = new Set(offenders());
    expect([...EXCEPTIONS.keys()].filter(k => !found.has(k))).toEqual([]);
  });

  it('한 줄 규칙, 여러 줄 값, 다른 이름의 사용자 정의 속성, 무한 반복 줄을 잡는다', () => {
    expect(durationOffenders('a.css', '.a { transition: opacity 0.2s; }')).toHaveLength(1);
    expect(durationOffenders('a.css', '.a {\n  animation:\n    x 3s ease-in-out infinite,\n    y var(--duration-base);\n}')).toHaveLength(1);
    expect(durationOffenders('a.css', ':root { --my-time: 120ms; }')).toHaveLength(1);
    expect(durationOffenders('a.css', ':root { --duration-base: 240ms; --animate-x: x var(--duration-base) ease; }')).toEqual([]);
  });

  it('임의 값 클래스와 인라인 길이를 잡고, 토큰 참조와 주석은 통과시킨다', () => {
    expect(durationOffenders('a.tsx', '<i className="animate-[x_0.2s_ease]" />')).not.toEqual([]);
    expect(durationOffenders('a.tsx', '<i className="[transition:opacity_200ms]" />')).not.toEqual([]);
    expect(durationOffenders('a.tsx', '<i className="[animation-duration:2s]" />')).not.toEqual([]);
    expect(durationOffenders('a.tsx', '<i className="duration-300" />')).not.toEqual([]);
    expect(durationOffenders('a.tsx', "<i style={{ transition: 'opacity 0.3s' }} />")).not.toEqual([]);
    expect(durationOffenders('a.tsx', '<i style={{ animation: `x 2s linear` }} />')).not.toEqual([]);
    expect(durationOffenders('a.tsx', '<i className="duration-[var(--duration-base)] duration-(--x)" />')).toEqual([]);
    expect(durationOffenders('a.tsx', "// transition: opacity 0.3s\n/* duration-300 */\nconst u = 'https://a.b';")).toEqual([]);
  });
});

describe('자리 가드', () => {
  const cssSources = files.filter(f => f.path.endsWith('.css')).map(f => f.src);
  const moving = movingClasses(cssSources);

  it('이동하는 애니메이션을 쓰는 요소에는 배치 이동이 없다(자리는 한 곳에서만 정한다)', () => {
    const css = files.filter(f => f.path.endsWith('.css')).flatMap(f => cssPlacementOffenders(f.path, f.src, moving));
    const ts = files.filter(f => f.path.endsWith('.tsx')).flatMap(f => tsPlacementOffenders(f.path, f.src, moving));
    expect([...css, ...ts]).toEqual([]);
  });

  it('스스로 이동하는 장식과 등장 이동 요소를 이동하는 클래스로 찾는다', () => {
    for (const c of ['animate-fx-wisp', 'animate-fade-in', 'animate-catch-pop', 'pf-pip-wisp', 'catch-card-sweep', 'pf-lore-scroll']) expect(moving.has(c), c).toBe(true);
  });

  it('이동 키프레임, translate 전환, 시작 스타일을 구분한다', () => {
    const css = '@keyframes up { from { translate: 0 9px; } } .a { animation: up 1s; } .b { transition: translate 1s; } .c { animation: fade 1s; }'
      + ' @starting-style { .b { translate: 0 3px; } } @keyframes fade { from { opacity: 0; } }';
    expect([...movingClasses([css])].sort()).toEqual(['a', 'b']);
  });

  it('이동하는 규칙의 제자리 아닌 translate와 transform을 잡는다', () => {
    const mv = new Set(['a', 'b']);
    expect(cssPlacementOffenders('x.css', '.a { translate: -80% 0; }', mv)).toHaveLength(1);
    expect(cssPlacementOffenders('x.css', '.a::after { transform: translateX(3px); }', mv)).toHaveLength(1);
    expect(cssPlacementOffenders('x.css', '.b { translate: 0 0; } @starting-style { .b { translate: 0 3px; } } .z { translate: 5px 0; }', mv)).toEqual([]);
  });

  it('이동하는 클래스가 붙은 요소의 translate 유틸과 정렬용 transform을 잡는다', () => {
    const mv = new Set(['animate-x']);
    expect(tsPlacementOffenders('a.tsx', '<i className="animate-x -translate-y-1/2" />', mv)).toHaveLength(1);
    expect(tsPlacementOffenders('a.tsx', "<i className={cx('animate-x', '[transform:translateX(3px)]')} />", mv)).toHaveLength(1);
    expect(tsPlacementOffenders('a.tsx', '<i className="animate-x md:translate-x-2" />', mv)).toHaveLength(1);
    expect(tsPlacementOffenders('a.tsx', '<i className="animate-x left-1/2 top-0" />', mv)).toEqual([]);
    expect(tsPlacementOffenders('a.tsx', '<i className="-translate-y-1/2" />', mv)).toEqual([]);
  });
});
