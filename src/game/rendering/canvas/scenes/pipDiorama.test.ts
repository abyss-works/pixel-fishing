import { describe, expect, it } from 'vitest';
import { FISH } from '../../../rules/logic';
import { DEFAULT_FISH_ART_STYLE } from '../../pixel/fishArt/index.js';
import { renderPipDiorama, type PipDioramaLeap, type PipDioramaState } from './pipDiorama';

/** 그리기 호출 수만 센다. 그라데이션은 색 정지점만 받는 빈 객체를 돌려준다 */
function countingCtx() {
  const calls = { n: 0 };
  const ctx = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'createLinearGradient') return () => ({ addColorStop: () => {} });
      return () => { calls.n++; };
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const leap: PipDioramaLeap = {
  elapsedS: 0.3, flipped: false, rarity: 'legendary', form: 'normal', fishSubject: FISH[0] as PipDioramaLeap['fishSubject'],
};
const base: PipDioramaState = {
  timeMs: 0, gameHour: 12, fishingActive: true, spotName: '마을 앞바다', seaTheme: 'default',
  leap: null, fishArtStyle: DEFAULT_FISH_ART_STYLE,
};
const drawCount = (state: Partial<PipDioramaState>) => {
  const { ctx, calls } = countingCtx();
  renderPipDiorama(ctx, 200, 100, { ...base, ...state });
  return calls.n;
};

describe('PiP 디오라마 도약', () => {
  it('동작 축소가 켜지면 도약 물고기와 스파크를 그리지 않는다', () => {
    expect(drawCount({ reducedMotion: true, leap })).toBe(drawCount({ reducedMotion: true, leap: null }));
  });

  it('동작 축소가 꺼져 있으면 도약을 그린다', () => {
    expect(drawCount({ reducedMotion: false, leap })).toBeGreaterThan(drawCount({ reducedMotion: false, leap: null }));
  });
});
