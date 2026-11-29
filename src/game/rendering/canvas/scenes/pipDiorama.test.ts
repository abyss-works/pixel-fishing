import { describe, expect, it } from 'vitest';
import { FISH } from '../../../rules/logic';
import { DEFAULT_FISH_ART_STYLE } from '../../pixel/fishArt/index.js';
import { goldBloomParticles } from '../../pixel/sprites/overlays.js';
import {
  PIP_LEAP_TOTAL_S,
  pipJumpTrail,
  renderPipDiorama,
  type PipDioramaLeap,
  type PipDioramaState,
} from './pipDiorama';

interface PaintedPixel {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

/** fillRect 호출과 그 시점의 fillStyle을 기록한다. 그라데이션은 색 정지점만 받는 빈 객체를 돌려준다 */
function recordingCtx() {
  const pixels: PaintedPixel[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop === 'createLinearGradient') return () => ({ addColorStop: () => {} });
      if (prop === 'fillRect') {
        return (x: number, y: number, w: number, h: number) => {
          pixels.push({ x, y, w, h, color: String(t.fillStyle) });
        };
      }
      if (prop in t) return t[prop as string];
      return () => {};
    },
    set(t, prop, value) {
      t[prop as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, pixels };
}

const leap: PipDioramaLeap = {
  elapsedS: 0.3,
  flipped: false,
  rarity: 'legendary',
  intensity: 'largest',
  form: 'normal',
  fishSubject: FISH[0] as PipDioramaLeap['fishSubject'],
};
const base: PipDioramaState = {
  timeMs: 0,
  gameHour: 12,
  fishingActive: true,
  spotName: '마을 앞바다',
  seaTheme: 'default',
  leap: null,
  fishArtStyle: DEFAULT_FISH_ART_STYLE,
};
const paint = (leapState: PipDioramaLeap | null, extra: Partial<PipDioramaState> = {}) => {
  const { ctx, pixels } = recordingCtx();
  renderPipDiorama(ctx, 200, 100, { ...base, leap: leapState, ...extra });
  return pixels;
};
const countColor = (pixels: PaintedPixel[], color: string) => pixels.filter(p => p.color === color).length;

describe('PiP 디오라마 도약', () => {
  it('동작 축소가 켜지면 도약 물고기와 스파크를 그리지 않는다', () => {
    expect(paint(leap, { reducedMotion: true }).length).toBe(paint(null, { reducedMotion: true }).length);
  });

  it('동작 축소가 꺼져 있으면 도약을 그린다', () => {
    expect(paint(leap).length).toBeGreaterThan(paint(null).length);
  });

  it('물고기 본체는 도약 0.6초까지만 그리고 그 뒤에는 그리지 않는다', () => {
    const commonLeap: PipDioramaLeap = { ...leap, rarity: 'common', intensity: 'small' };
    expect(paint({ ...commonLeap, elapsedS: 0.7 }).length).toBe(paint(null).length);
  });
});

describe('PiP 도약 꼬리 트레일', () => {
  it('도약 경로의 지난 위치를 0.055초 간격으로 돌려준다', () => {
    const points = pipJumpTrail(0.58, 7, 142, 37);
    expect(points).toHaveLength(7);
    for (let k = 1; k <= points.length; k++) {
      const sampleP = (0.58 - 0.055 * k) / 0.6;
      const lift = Math.round(Math.sin(sampleP * Math.PI) * 14);
      const offset = (k % 2 === 0 ? 1 : -1) * (k <= 2 ? 1 : 2);
      expect(points[k - 1]).toEqual({ x: 142 + offset, y: 37 - lift });
    }
    // 이전 시간이 0 이하인 지점은 돌려주지 않는다
    expect(pipJumpTrail(0.1, 7, 142, 37).length).toBeLessThan(7);
  });

  it('영웅은 지난 경로를 따라 보라 스파크를 7개 놓는다', () => {
    const pixels = paint({ ...leap, rarity: 'epic', elapsedS: 0.58 });
    const points = pipJumpTrail(0.58, 7, 142, 37);
    expect(countColor(pixels, '#ba68c8')).toBeGreaterThanOrEqual(7);
    for (const pt of points) {
      const hit = pixels.some(p => p.color === '#ba68c8' && p.y === pt.y * 2 && (p.x === pt.x * 2 || p.x === (pt.x - 1) * 2));
      expect(hit, `(${pt.x}, ${pt.y})`).toBe(true);
    }
  });

  it('작게는 등급과 관계없이 스파크를 내지 않는다', () => {
    const pixels = paint({ ...leap, intensity: 'small', elapsedS: 0.58 });
    expect(countColor(pixels, '#ba68c8')).toBe(0);
    expect(countColor(pixels, '#fff8e1')).toBe(0);
    expect(countColor(pixels, 'rgba(255, 213, 79, 0.75)')).toBe(0);
  });

  it('크게는 전설 스파크를 영웅 스파크로 낮추고 확산 링을 그리지 않는다', () => {
    const pixels = paint({ ...leap, intensity: 'large', elapsedS: 0.58 });
    expect(countColor(pixels, '#ba68c8')).toBeGreaterThanOrEqual(7);
    expect(countColor(pixels, '#fff8e1')).toBe(0);
    expect(countColor(pixels, 'rgba(255, 213, 79, 0.75)')).toBe(0);
  });

  it('가장 크면 전설 금빛 스파크 8개와 확산 링을 함께 그린다', () => {
    const pixels = paint({ ...leap, intensity: 'largest', elapsedS: 0.58 });
    const points = pipJumpTrail(0.58, 8, 142, 37);
    expect(points).toHaveLength(8);
    for (const pt of points) {
      const hit = pixels.some(
        p => (p.color === '#ffd54f' || p.color === '#fff8e1')
          && p.y <= pt.y * 2
          && p.y >= pt.y * 2 - 2
          && p.x >= (pt.x - 1) * 2
          && p.x <= pt.x * 2 + 2,
      );
      expect(hit, `(${pt.x}, ${pt.y})`).toBe(true);
    }
    // k가 1,2인 스파크의 심지와 k가 6 이상인 작은 스파크가 밝은 픽셀을 쓴다
    expect(countColor(pixels, '#fff8e1')).toBe(5);
    expect(countColor(pixels, 'rgba(255, 213, 79, 0.75)')).toBe(1);
  });
});

describe('PiP 전설 피어오름', () => {
  it('가장 큰 강도의 전설은 도약이 끝난 뒤 찌 위치에서 금빛 입자를 피어올린다', () => {
    const bloomed = paint({ ...leap, elapsedS: 0.9 });
    const noBloom = paint({ ...leap, intensity: 'large', elapsedS: 0.9 });
    expect(bloomed.length).toBeGreaterThan(noBloom.length);
    const nearBob = bloomed.filter(
      p => (p.color === '#ffd54f' || p.color === '#fff8e1')
        && p.x >= 120 * 2
        && p.x <= 164 * 2
        && p.y >= 20 * 2
        && p.y <= 36 * 2,
    );
    expect(nearBob.length).toBeGreaterThan(0);
  });

  it('도약이 끝난 0.6초부터 피어오름 입자를 그린다', () => {
    const started = paint({ ...leap, elapsedS: 0.6 });
    const noBloom = paint({ ...leap, intensity: 'large', elapsedS: 0.6 });
    const firstParticles = goldBloomParticles(0, 142, 37);
    expect(started.length - noBloom.length).toBe(firstParticles.length);
    expect(firstParticles.length).toBeGreaterThan(0);
  });

  it('도약 상태 수명은 도약 0.6초에 피어오름 길이를 더한 값이다', () => {
    expect(PIP_LEAP_TOTAL_S).toBeCloseTo(0.6 + 1.7, 5);
  });
});
