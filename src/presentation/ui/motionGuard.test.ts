// 효과 길이 가드 - 효과 길이는 전역 스타일 테마의 기준값 토큰(--duration-*)만 쓴다. 토큰 정의 밖의 스타일시트와 표현 코드에
// 길이 리터럴(ms, s)이 새로 생기지 않게 막는다. 무한 반복 주기도 같다. 연출과 홀드가 정하는 길이는 예외다. 예외 목록은 줄이기만 한다(새 예외를 더하지 않는다).
// 키프레임 가드 - 키프레임은 불투명도와 크기만 움직이고 위치는 건드리지 않는다. 등장 이동은 시작 스타일의 translate 전환이 맡는다.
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

/** 키프레임 가드 예외 - 키프레임 이름. 무한 반복 이동이라 한 번 재생하는 전환으로 낼 수 없다 */
const KEYFRAME_EXCEPTIONS = new Map<string, string>([
  ['fx-wisp-shift', '무한 반복 상승 - 전환으로 낼 수 없다'],
  ['catch-card-sweep-shift', '무한 반복 빛줄기 이동 - 전환으로 낼 수 없다'],
  ['pf-pip-mutant-wisp', '무한 반복 상승 - 전환으로 낼 수 없다'],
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

/** 키프레임 본문의 위치 이동 위반. translate 속성과 transform 이동 함수는 예외 이름 밖의 키프레임에서 쓰지 못한다 */
export function keyframeOffenders(path: string, raw: string): string[] {
  const found: string[] = [];
  const src = stripComments(raw);
  for (const m of src.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
    const [, name, bodyText] = m;
    if (KEYFRAME_EXCEPTIONS.has(name)) continue;
    const body = bodyText.replace(/\s+/g, ' ');
    if (/(?<![\w-])translate\s*:/.test(body)) found.push(`${path}|${name}: translate 속성`);
    if (/(?<![\w-])transform\s*:[^;}]*\b(?:translate\w*|rotate\w*|matrix\w*|perspective)\(/.test(body)) found.push(`${path}|${name}: transform에 이동 함수`);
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

describe('키프레임 가드', () => {
  it('키프레임은 위치를 움직이지 않는다(예외는 이름 단위)', () => {
    expect(files.filter(f => f.path.endsWith('.css')).flatMap(f => keyframeOffenders(f.path, f.src))).toEqual([]);
  });

  it('예외 목록에 더는 해당하는 키프레임이 없는 이름이 남지 않는다', () => {
    const names = new Set(files.filter(f => f.path.endsWith('.css')).flatMap(f => [...stripComments(f.src).matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1])));
    expect([...KEYFRAME_EXCEPTIONS.keys()].filter(k => !names.has(k))).toEqual([]);
  });

  it('transform 이동과 translate 속성을 잡는다', () => {
    expect(keyframeOffenders('a.css', '@keyframes a { from { transform: translateY(3px); } to { transform: none; } }')).toHaveLength(1);
    expect(keyframeOffenders('a.css', '@keyframes a { from { translate: 0 3px; opacity: 0; } }')).toHaveLength(1);
    expect(keyframeOffenders('a.css', '@keyframes a-shift { from { translate: 0 3px; } }')).toHaveLength(1);
    expect(keyframeOffenders('a.css', '@keyframes a { from { opacity: 0; transform: scale(0.8); } }')).toEqual([]);
    expect(keyframeOffenders('a.css', '@keyframes fx-wisp-shift { from { translate: 0 3px; } }')).toEqual([]);
  });
});
