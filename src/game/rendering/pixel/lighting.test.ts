import { describe, expect, it, vi } from 'vitest';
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
  it('낮(09:00~16:30)에는 색조와 광원 알파가 모두 0이다', () => {
    for (const h of [9, 12, 14.5, 16.5]) {
      const a = sampleFieldAmbient(h);
      expect(a.tintAlpha, `hour=${h}`).toBe(0);
      expect(a.glowAlpha, `hour=${h}`).toBe(0);
    }
  });

  it('새벽(05:00~08:30)과 황혼/노을(17:00~20:30)에는 색조가 적용되고 황혼 후반부터 광원이 서서히 오른다', () => {
    const dawn = sampleFieldAmbient(6.5);
    expect(dawn.tintAlpha).toBeGreaterThan(0);

    const earlySunset = sampleFieldAmbient(18);
    const lateDusk = sampleFieldAmbient(20);
    expect(earlySunset.tintAlpha).toBeGreaterThan(0);
    expect(lateDusk.glowAlpha).toBeGreaterThan(earlySunset.glowAlpha);
  });

  it('밤(20:30~05:00)에는 가독성을 해치지 않는 깊은 남색 틴트와 양수 광원 알파를 반환한다', () => {
    for (const h of [0, 2, 5, 21.5]) {
      const a = sampleFieldAmbient(h);
      expect(a.tintAlpha, `hour=${h}`).toBeGreaterThan(0.2);
      expect(a.tintAlpha, `hour=${h}`).toBeLessThanOrEqual(0.5);
      expect(a.glowAlpha, `hour=${h}`).toBeGreaterThan(0.4);
    }
  });

  it('0시와 24시, 음수·24 이상 시각을 24시간 순환으로 동일하게 래핑한다', () => {
    expect(sampleFieldAmbient(24)).toEqual(sampleFieldAmbient(0));
    expect(sampleFieldAmbient(-2.5)).toEqual(sampleFieldAmbient(21.5));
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

  it('밤(21.5시)에는 전체 색조 오버레이와 화면 안 광원만 정수 좌표로 그린다', () => {
    const { ctx, rects } = makeLightingCtx();
    drawFieldLighting(ctx, 448, 252, 21.5, [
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
