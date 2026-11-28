/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOTION_EASE, MOTION_MS } from './motion';

// 효과 길이 기준값과 가감속 - 스타일 테마(index.css)가 정본이고 캔버스·TS는 같은 값을 복제한다.
const css = readFileSync('src/index.css', 'utf-8');

function cssValue(name: string): string {
  const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
  expect(m, `index.css에 --${name}가 있어야 한다`).not.toBeNull();
  return m![1].trim();
}

describe('효과 길이 기준값 동기', () => {
  it.each(Object.entries(MOTION_MS))('길이 %s는 스타일 테마와 같다', (name, ms) => {
    expect(cssValue(`duration-${name}`)).toBe(`${ms}ms`);
  });

  it.each(Object.entries(MOTION_EASE))('가감속 %s는 스타일 테마와 같다', (name, curve) => {
    expect(cssValue(`ease-${name}`)).toBe(curve);
  });

  it('길이는 순간, 짧게, 기본, 길게 네 단계이고 오름차순이다', () => {
    expect(Object.keys(MOTION_MS)).toEqual(['instant', 'short', 'base', 'long']);
    const values = Object.values(MOTION_MS);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('가감속은 나타남과 바뀜 두 종류다', () => {
    expect(Object.keys(MOTION_EASE)).toEqual(['enter', 'change']);
  });
});
