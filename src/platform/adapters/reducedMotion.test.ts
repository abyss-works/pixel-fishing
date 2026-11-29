import { afterEach, describe, expect, it, vi } from 'vitest';
import { getReducedMotion, subscribeReducedMotion } from './reducedMotion';

afterEach(() => { vi.unstubAllGlobals(); });

describe('연출 재생 판정', () => {
  it('브라우저가 동작 줄이기를 보고해도 항상 꺼짐이고 미디어 질의를 부르지 않는다', () => {
    const matchMedia = vi.fn(() => ({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('window', { matchMedia });
    expect(getReducedMotion()).toBe(false);
    expect(matchMedia).not.toHaveBeenCalled();
  });

  it('구독은 리스너를 부르지 않고 해제 함수만 돌려준다', () => {
    const listener = vi.fn();
    const off = subscribeReducedMotion(listener);
    expect(listener).not.toHaveBeenCalled();
    expect(typeof off).toBe('function');
    expect(() => off()).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });

  it('window가 없는 환경에서도 꺼짐이다', () => {
    expect(getReducedMotion()).toBe(false);
  });
});
