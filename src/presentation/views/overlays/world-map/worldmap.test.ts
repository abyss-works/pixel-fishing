// 미니맵 — 플레이어 중심 crop과 동서 원통 경계의 사본 그리기를 검증한다.
import { describe, expect, it, vi } from 'vitest';
import { minimapView, MINIMAP_VIEW_H, MINIMAP_VIEW_W, renderWorldMap } from './worldmap';
import { WORLD } from '../../../../game/world/regions/world';

const recordCtx = (width = 912) => {
  const fills: { x: number; y: number; w: number; h: number }[] = [];
  const setTransform = vi.fn();
  let fillStyle: unknown = '';
  const ctx = {
    canvas: { width, height: 512 },
    get fillStyle() { return fillStyle; },
    set fillStyle(v: unknown) { fillStyle = v; },
    setTransform,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    fillRect: (x: number, y: number, w: number, h: number) => { fills.push({ x, y, w, h }); },
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: () => ({ width: 10 }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, fills, setTransform };
};

describe('minimapView — 동서 원통', () => {
  it('경계에서 x를 clamp하지 않고 접어 플레이어를 가운데 둔다 (x=5 → 10853)', () => {
    const view = minimapView(WORLD, { x: 5, y: 1930 });
    expect(view.x).toBe(10853);
    expect(view.w).toBe(MINIMAP_VIEW_W);
  });

  it('경계 crop은 오른쪽 끝을 넘어 왼쪽 끝으로 이어진다', () => {
    const view = minimapView(WORLD, { x: 5, y: 1930 });
    expect(view.x).toBeLessThan(WORLD.bounds.x + WORLD.bounds.w);
    expect(view.x + view.w).toBeGreaterThan(WORLD.bounds.x + WORLD.bounds.w);
  });

  it('세로는 기존처럼 crop 높이만큼 clamp한다', () => {
    expect(minimapView(WORLD, { x: 5000, y: 0 }).y).toBe(0);
    expect(minimapView(WORLD, { x: 5000, y: 99999 }).y).toBe(WORLD.bounds.h - MINIMAP_VIEW_H);
  });
});

describe('renderWorldMap — 경계 사본', () => {
  it('경계 crop은 지도 사본 두 개를 그려 양쪽을 잇고, 경계 밖 crop은 사본 하나다', () => {
    const boundary = recordCtx();
    renderWorldMap(boundary.ctx, WORLD, [], { x: 5, y: 1930 }, 1, {
      t: 1, view: minimapView(WORLD, { x: 5, y: 1930 }),
    });
    // 사본 2개 + 마커(점) 1개 → setTransform 3회
    expect(boundary.setTransform.mock.calls.length).toBe(3);
    expect(boundary.fills.length).toBeGreaterThan(0);

    const inside = recordCtx();
    renderWorldMap(inside.ctx, WORLD, [], { x: 5000, y: 1930 }, 1, {
      t: 1, view: minimapView(WORLD, { x: 5000, y: 1930 }),
    });
    // 사본 1개 + 마커 1개 → setTransform 2회
    expect(inside.setTransform.mock.calls.length).toBe(2);
  });
});
