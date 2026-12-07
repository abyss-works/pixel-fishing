import { describe, expect, it } from 'vitest';
import { WORLD, WORLD_MAP } from '../../../world/regions/world.js';
import { cellDefAt, compileMap } from '../../../world/mask.js';
import { collectViewportWaterDetails } from '../../pixel/sprites/mask.js';
import type { MapCellDef } from '../../../world/types.js';

describe('collectViewportWaterDetails 대양 뷰포트 수면 연출', () => {
  it('WORLD 뷰포트(448×252) 열린 바다에서 물결 12개 이상·글린트 5개 이상을 정수 좌표로 생성한다', () => {
    // 태평양 열린 바다(중앙부) — 물 셀이 대부분인 시야
    const view = { x: 400, y: 2200, w: 448, h: 252 };
    const details = collectViewportWaterDetails(WORLD_MAP, view, 1.25, WORLD.bounds.w);

    const visibleWaves = details.waves.filter(
      w => w.x + w.w >= view.x && w.x <= view.x + view.w && w.y >= view.y && w.y <= view.y + view.h,
    );
    const visibleGlints = details.glints.filter(
      g => g.x + g.w >= view.x && g.x <= view.x + view.w && g.y >= view.y && g.y <= view.y + view.h,
    );

    expect(visibleWaves.length).toBeGreaterThanOrEqual(12);
    expect(visibleGlints.length).toBeGreaterThanOrEqual(5);

    for (const w of visibleWaves) {
      expect(Number.isInteger(w.x)).toBe(true);
      expect(Number.isInteger(w.y)).toBe(true);
      const wx = ((w.x % WORLD.bounds.w) + WORLD.bounds.w) % WORLD.bounds.w;
      const def = cellDefAt(WORLD_MAP, wx, w.y);
      expect(def?.water).toBe(true);
      expect(def?.land).toBeFalsy();
    }
    for (const g of visibleGlints) {
      expect(Number.isInteger(g.x)).toBe(true);
      expect(Number.isInteger(g.y)).toBe(true);
      expect(g.w).toBeGreaterThanOrEqual(1);
      expect(g.w).toBeLessThanOrEqual(3);
    }
  });

  it('wrapX 경계(x=0과 x=11520)에서 해시 좌표와 속성이 완전히 연속된다', () => {
    const W = WORLD.bounds.w;
    expect(W).toBe(11520);
    const leftView = { x: 0, y: 1400, w: 240, h: 252 };
    const wrappedView = { x: W, y: 1400, w: 240, h: 252 };

    const a = collectViewportWaterDetails(WORLD_MAP, leftView, 2.4, W);
    const b = collectViewportWaterDetails(WORLD_MAP, wrappedView, 2.4, W);

    expect(a.waves.length).toBeGreaterThan(0);
    expect(b.waves).toEqual(a.waves.map(item => ({ ...item, x: item.x + W })));
    expect(b.glints).toEqual(a.glints.map(item => ({ ...item, x: item.x + W })));
    expect(b.whitecaps).toEqual(a.whitecaps.map(item => ({ ...item, x: item.x + W })));
  });

  it('wrapX 경계에 걸친 카메라 뷰포트에서 양쪽 해안 백파가 중복 없이 1회씩 생성되고 경계 제외 사각형도 적용된다', () => {
    const legend: Record<string, MapCellDef> = {
      L: { land: true },
      '.': { water: true, style: 'sea' },
    };
    // col 0(물) 옆 col 1(육지), col 59(물) 옆 col 58(육지) — W=480 경계 양쪽에 해안이 맞닿는다
    const row = `.L${'.'.repeat(56)}L.`;
    const wrapCoast = compileMap(8, 11, legend, Array.from({ length: 12 }, () => row));
    const W = wrapCoast.cols * wrapCoast.cellW; // 480
    const seamView = { x: 400, y: 0, w: 160, h: 132 }; // [400, 560] → W=480 경계를 걸친다

    const details = collectViewportWaterDetails(wrapCoast, seamView, 1.0, W);
    const westCaps = details.whitecaps.filter(c => c.x < W);
    const eastCaps = details.whitecaps.filter(c => c.x >= W);
    expect(westCaps.length).toBeGreaterThan(0);
    expect(eastCaps.length).toBeGreaterThan(0);
    // 동일 좌표 중복 백파가 없다
    const capKeys = details.whitecaps.map(c => `${c.x},${c.y},${c.w},${c.h}`);
    expect(new Set(capKeys).size).toBe(capKeys.length);

    // 경계 건너편([0, 80))과 경계 걸침([460, 500)) 제외 사각형이 물결·글린트를 정상 제외한다
    const waterOnly = compileMap(8, 11, legend, Array.from({ length: 12 }, () => '.'.repeat(60)));
    const seamExcluded = [
      { x: 0, y: 0, w: 80, h: 132 },
      { x: 460, y: 0, w: 40, h: 132 },
    ];
    const filtered = collectViewportWaterDetails(waterOnly, seamView, 1.0, W, seamExcluded);
    for (const item of [...filtered.waves, ...filtered.glints]) {
      const wx = ((item.x % W) + W) % W;
      expect(wx < 80 || wx >= 460).toBe(false);
    }
  });

  it('육지 셀과 제외 사각형(항구) 안에는 물결·글린트를 생성하지 않는다', () => {
    const legend: Record<string, MapCellDef> = {
      L: { land: true },
      '.': { water: true, style: 'sea' },
    };
    const landOnly = compileMap(8, 11, legend, Array.from({ length: 30 }, () => 'L'.repeat(60)));
    const landDetails = collectViewportWaterDetails(landOnly, { x: 0, y: 0, w: 448, h: 252 }, 1.0);
    expect(landDetails.waves).toHaveLength(0);
    expect(landDetails.glints).toHaveLength(0);
    expect(landDetails.whitecaps).toHaveLength(0);

    const waterOnly = compileMap(8, 11, legend, Array.from({ length: 30 }, () => '.'.repeat(60)));
    const harborRect = { x: 0, y: 0, w: 480, h: 330 };
    const blockedDetails = collectViewportWaterDetails(waterOnly, { x: 0, y: 0, w: 448, h: 252 }, 1.0, undefined, [harborRect]);
    expect(blockedDetails.waves).toHaveLength(0);
    expect(blockedDetails.glints).toHaveLength(0);
  });

  it('육지와 맞닿은 해안 경계 수역 셀에 2프레임 교대 1px 백파를 뷰포트 안에만 생성한다', () => {
    const legend: Record<string, MapCellDef> = {
      L: { land: true },
      '.': { water: true, style: 'sea' },
    };
    // 왼쪽 절반 육지, 오른쪽 절반 바다
    const coastMap = compileMap(8, 11, legend, Array.from({ length: 24 }, () => `${'L'.repeat(10)}${'.'.repeat(20)}`));
    const view = { x: 40, y: 20, w: 120, h: 120 };
    const f0 = collectViewportWaterDetails(coastMap, view, 0.0);
    const f1 = collectViewportWaterDetails(coastMap, view, 0.5);

    expect(f0.whitecaps.length).toBeGreaterThan(0);
    expect(f1.whitecaps.length).toBe(f0.whitecaps.length);
    // 2프레임 교대로 위치가 1px 달라진다
    expect(f1.whitecaps).not.toEqual(f0.whitecaps);
    for (const c of f0.whitecaps) {
      expect(Number.isInteger(c.x)).toBe(true);
      expect(Number.isInteger(c.y)).toBe(true);
      expect(Math.min(c.w, c.h)).toBe(1);
    }
  });
});
