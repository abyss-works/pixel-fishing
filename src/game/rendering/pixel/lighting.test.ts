import { describe, expect, it, vi } from 'vitest';
import {
  DAY_DEFAULT_HOUR,
  DAY_START_HOUR,
  NIGHT_PEAK_HOUR,
  NIGHT_START_HOUR,
  nightDepthAtHour,
} from '../../rules/time.js';
import { drawFieldLighting, pixelGlow, sampleFieldAmbient } from './lighting.js';
import type { Ctx } from './common.js';

function makeLightingCtx() {
  const rects: { x: number; y: number; w: number; h: number; fillStyle: string; alpha: number; composite: string }[] = [];
  let fillStyle = '';
  let globalAlpha = 1;
  let globalCompositeOperation = 'source-over';
  const stack: { globalAlpha: number; globalCompositeOperation: string }[] = [];
  const ctx = {
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v: number) { globalAlpha = v; },
    get globalCompositeOperation() { return globalCompositeOperation; },
    set globalCompositeOperation(v: string) { globalCompositeOperation = v; },
    save() { stack.push({ globalAlpha, globalCompositeOperation }); },
    restore() {
      const prev = stack.pop();
      if (prev) {
        globalAlpha = prev.globalAlpha;
        globalCompositeOperation = prev.globalCompositeOperation;
      }
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, fillStyle, alpha: globalAlpha, composite: globalCompositeOperation });
    },
  } as unknown as Ctx;
  return { ctx, rects };
}

describe('sampleFieldAmbient 24시간 색조·광원 샘플링', () => {
  it('한낮(08:30~19:00)에는 색조와 광원 알파가 모두 0이다', () => {
    for (const h of [8.5, DAY_DEFAULT_HOUR, 15, 19]) {
      const a = sampleFieldAmbient(h);
      expect(a.tintAlpha, `hour=${h}`).toBe(0);
      expect(a.glowAlpha, `hour=${h}`).toBe(0);
    }
  });

  it('time.ts 낮/밤 경계(06:00 새벽·22:00 해 짐) 전후로 색조와 광원이 연속 전이한다', () => {
    const dawnStart = sampleFieldAmbient(DAY_START_HOUR);
    const dawnBefore = sampleFieldAmbient(DAY_START_HOUR - 0.001);
    expect(dawnStart.tintAlpha).toBeGreaterThan(0);
    expect(dawnStart.tintAlpha).toBeCloseTo(dawnBefore.tintAlpha, 2);
    expect(dawnStart.glowAlpha).toBeCloseTo(dawnBefore.glowAlpha, 2);

    const earlySunset = sampleFieldAmbient(20);
    const duskEnd = sampleFieldAmbient(NIGHT_START_HOUR - 0.001);
    const nightStart = sampleFieldAmbient(NIGHT_START_HOUR);
    expect(earlySunset.tintAlpha).toBeGreaterThan(0);
    expect(nightStart.glowAlpha).toBeGreaterThan(earlySunset.glowAlpha);
    expect(nightStart.tintAlpha).toBeCloseTo(duskEnd.tintAlpha, 2);
    expect(nightStart.glowAlpha).toBeCloseTo(duskEnd.glowAlpha, 2);
  });

  it('time.ts 밤 구간(22:00~06:00)에는 nightDepth 정점(02:00)에서 가장 깊고 가독성 한도(<=0.5)를 지킨다', () => {
    const peak = sampleFieldAmbient(NIGHT_PEAK_HOUR);
    expect(nightDepthAtHour(NIGHT_PEAK_HOUR)).toBe(1);
    for (const h of [NIGHT_START_HOUR, 23, 0, NIGHT_PEAK_HOUR, 4, 5]) {
      const a = sampleFieldAmbient(h);
      expect(a.tintAlpha, `hour=${h}`).toBeGreaterThan(0.2);
      expect(a.tintAlpha, `hour=${h}`).toBeLessThanOrEqual(0.5);
      expect(a.glowAlpha, `hour=${h}`).toBeGreaterThan(0.4);
      expect(peak.tintAlpha).toBeGreaterThanOrEqual(a.tintAlpha);
      expect(peak.glowAlpha).toBeGreaterThanOrEqual(a.glowAlpha);
    }
  });

  it('0시와 24시, 음수·24 이상 시각을 24시간 순환으로 동일하게 래핑한다', () => {
    expect(sampleFieldAmbient(24)).toEqual(sampleFieldAmbient(0));
    expect(sampleFieldAmbient(-2)).toEqual(sampleFieldAmbient(22));
    expect(sampleFieldAmbient(26)).toEqual(sampleFieldAmbient(2));
    expect(sampleFieldAmbient(36)).toEqual(sampleFieldAmbient(12));
  });

  it('비정상 숫자(NaN, Infinity)는 낮 기본값으로 안전 처리한다', () => {
    expect(sampleFieldAmbient(Number.NaN).tintAlpha).toBe(0);
    expect(sampleFieldAmbient(Number.POSITIVE_INFINITY).glowAlpha).toBe(0);
  });
});

describe('pixelGlow 및 drawFieldLighting', () => {
  it('pixelGlow는 lighter 합성과 정수 좌표 사각형으로 광원을 그린다', () => {
    const { ctx, rects } = makeLightingCtx();
    pixelGlow(ctx, 100.4, 50.6, 10, [255, 213, 79], 0.4);
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) {
      expect(r.composite).toBe('lighter');
      expect(Number.isInteger(r.x)).toBe(true);
      expect(Number.isInteger(r.y)).toBe(true);
      expect(Number.isInteger(r.w)).toBe(true);
      expect(Number.isInteger(r.h)).toBe(true);
    }
  });

  it('낮(12시)에는 drawFieldLighting이 아무것도 그리지 않는다', () => {
    const { ctx, rects } = makeLightingCtx();
    drawFieldLighting(ctx, 448, 252, 12, [{ x: 100, y: 100, radius: 18, rgb: [255, 214, 130] }]);
    expect(rects).toHaveLength(0);
  });

  it('밤(23시)에는 전체 색조 오버레이와 화면 안 광원만 정수 좌표로 그린다', () => {
    const { ctx, rects } = makeLightingCtx();
    drawFieldLighting(ctx, 448, 252, 23, [
      { x: 200.3, y: 120.7, radius: 14, rgb: [255, 214, 130], alpha: 0.4 },
      { x: -100, y: 120, radius: 14, rgb: [255, 214, 130], alpha: 0.4 },
    ]);
    // 첫 rect는 전체 화면 틴트
    expect(rects[0]).toMatchObject({ x: 0, y: 0, w: 448, h: 252, composite: 'source-over' });
    expect(rects[0].alpha).toBeGreaterThan(0);
    // 이후 rect는 화면 안 광원의 lighter 합성만 존재
    const glows = rects.slice(1);
    expect(glows.length).toBeGreaterThan(0);
    for (const g of glows) {
      expect(g.composite).toBe('lighter');
      expect(g.x).toBeGreaterThan(0);
    }
    vi.restoreAllMocks();
  });
});
