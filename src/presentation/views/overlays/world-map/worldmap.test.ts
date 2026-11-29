// 미니맵 — 플레이어 중심 crop과 동서 원통 경계의 사본 그리기를 검증한다.
import { describe, expect, it, vi } from 'vitest';
import { minimapView, MINIMAP_VIEW_H, MINIMAP_VIEW_W, renderWorldMap } from './worldmap';
import { WORLD } from '../../../../game/world/regions/world';
import { UI } from '../../../../game/rendering/pixel/common.js';
import { nearestCopyX } from '../../../../game/world/wrap.js';

const recordCtx = (width = 912) => {
  const fills: { x: number; y: number; w: number; h: number; style: unknown }[] = [];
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
    fillRect: (x: number, y: number, w: number, h: number) => { fills.push({ x, y, w, h, style: fillStyle }); },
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


describe('renderWorldMap — 마커 사본의 반 주기 동률', () => {
  it('화면 중심에서 정확히 반 주기 떨어진 길드원은 결정적으로 한 사본(+)에만 그린다', () => {
    const W = WORLD.bounds.w;
    const player = { x: 5000, y: 1000 };
    const view = minimapView(WORLD, player);
    const mate = { x: player.x + W / 2, y: 1000 }; // 정확히 반 주기 — 두 사본이 똑같이 가깝다
    const { ctx, fills } = recordCtx(912);
    renderWorldMap(ctx, WORLD, [], player, 1, { t: 0, view, mates: [mate] });
    const guild = fills.filter(f => f.style === UI.guild);
    // 같은 길드원을 두 번 그리지 않는다
    expect(guild.length).toBe(1);
    // nearestCopyX의 반올림 규칙이 고른 사본(양수 x 쪽)에 그린다 — 음수 사본으로 뒤집히지 않는다
    const center = view.x + view.w / 2;
    const drawn = guild[0].x + guild[0].w / 2;
    // R이 픽셀 좌표를 정수로 내리므로 1px 안쪽 오차를 허용한다
    expect(Math.abs(drawn - nearestCopyX(mate.x, center, W))).toBeLessThanOrEqual(1);
    expect(drawn).toBeGreaterThan(0);
  });
});

describe('renderWorldMap — 경계 사본', () => {
  it('경계 crop은 지도 사본 두 개를 그려 양쪽을 잇고, 경계 밖 crop은 사본 하나다', () => {
    const boundary = recordCtx();
    renderWorldMap(boundary.ctx, WORLD, [], { x: 5, y: 1930 }, 1, {
      t: 0, view: minimapView(WORLD, { x: 5, y: 1930 }),
    });
    // 사본 2개 + 마커 1사본 → setTransform 3회
    expect(boundary.setTransform.mock.calls.length).toBe(3);
    expect(boundary.fills.length).toBeGreaterThan(0);

    const inside = recordCtx();
    renderWorldMap(inside.ctx, WORLD, [], { x: 5000, y: 1930 }, 1, {
      t: 0, view: minimapView(WORLD, { x: 5000, y: 1930 }),
    });
    // 사본 1개 + 마커 1사본 → setTransform 2회
    expect(inside.setTransform.mock.calls.length).toBe(2);
  });

  it('경계에서도 플레이어 점은 화면 가운데(912px 기준 456)에 한 번만 그린다', () => {
    const { ctx, fills } = recordCtx(912);
    const view = minimapView(WORLD, { x: 5, y: 1930 });
    renderWorldMap(ctx, WORLD, [], { x: 5, y: 1930 }, 1, { t: 0, view });
    const white = fills.filter(f => f.style === '#ffffff');
    expect(white.length).toBe(1);
    const s = 912 / view.w;
    // R이 픽셀 좌표를 정수로 내리므로 1px 안쪽 오차를 허용한다
    expect(Math.abs((white[0].x + white[0].w / 2 - view.x) * s - 456)).toBeLessThanOrEqual(1);
  });
});
