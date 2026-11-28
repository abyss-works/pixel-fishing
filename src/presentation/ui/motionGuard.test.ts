// 효과 길이 가드 - 효과 길이는 기준값 토큰(index.css의 --duration-*)만 쓴다. 토큰 정의 밖의 스타일시트와 표현 코드에
// 길이 리터럴(ms, s)이 새로 생기지 않게 막는다. 연출과 홀드가 정하는 길이는 예외다. 예외 목록은 줄이기만 한다(새 예외를 더하지 않는다).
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
/** CSS 선언: 길이를 담는 속성과 애니메이션 토큰. 무한 반복 주기(infinite)는 연출이라 검사하지 않는다 */
const CSS_DECL = /^\s*(?:transition|animation)(?:-duration)?\s*:|^\s*--animate-/;
/** Tailwind 길이 유틸(duration-300, duration-[120ms])과 인라인 길이 속성. 토큰 참조 duration-(--x)는 통과한다 */
const TS_DURATION = /\bduration-(?:\d|\[)|\b(?:transitionDuration|animationDuration)\s*:/;

/** 허용 예외 - 경로|줄 내용. 이유를 같이 적는다 */
const EXCEPTIONS = new Map<string, string>([
  ['index.css|animation-duration: 0.01ms !important;', '동작 축소 시 애니메이션을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['index.css|transition-duration: 0.01ms !important;', '동작 축소 시 전환을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['presentation/ui/pip/pipMonitor.css|animation-duration: 0.01ms !important;', '동작 축소 시 애니메이션을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
  ['presentation/ui/pip/pipMonitor.css|transition-duration: 0.01ms !important;', '동작 축소 시 전환을 즉시 끝내는 값 - 효과 길이가 아니라 끔 처리'],
]);

function offenders(): string[] {
  const found: string[] = [];
  for (const { path, src } of files) {
    for (const raw of src.split('\n')) {
      const line = raw.trim();
      const bad = path.endsWith('.css')
        ? CSS_DECL.test(raw) && LITERAL.test(raw) && !/\binfinite\b/.test(raw)
        : TS_DURATION.test(raw);
      if (bad) found.push(`${path}|${line}`);
    }
  }
  return found;
}

describe('효과 길이 가드', () => {
  it('효과 길이 리터럴은 토큰 정의 밖에 새로 생기지 않는다', () => {
    expect(offenders().filter(o => !EXCEPTIONS.has(o))).toEqual([]);
  });

  it('예외 목록에 더는 해당하지 않는 항목이 남지 않는다', () => {
    const found = new Set(offenders());
    expect([...EXCEPTIONS.keys()].filter(k => !found.has(k))).toEqual([]);
  });
});
