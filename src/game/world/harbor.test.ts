// 항구 배치 계약: 기준점과 바다 방향 두 값에서 건물·부두·접안 자리·출항 자리가 같은 규칙으로 정해진다.
import { describe, expect, it } from 'vitest';
import { BASE_PACKS, WORLD } from './index';
import { HARBORS } from './regions/world';
import { DEPARTURE_DIST, SEA_VECTOR } from './harborPlacement';
import { cellDefAt } from './mask';
import type { Rect } from './types';

const WORLD_MAP = WORLD.map!;
const isLand = (x: number, y: number) => !!cellDefAt(WORLD_MAP, x, y)?.land;
const isWater = (x: number, y: number) => !!cellDefAt(WORLD_MAP, x, y)?.water;

function fraction(r: Rect, test: (x: number, y: number) => boolean): number {
  let hit = 0;
  for (let x = r.x; x < r.x + r.w; x++) for (let y = r.y; y < r.y + r.h; y++) if (test(x, y)) hit++;
  return hit / (r.w * r.h);
}
const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const gap = (a: Rect, b: Rect) => Math.hypot(
  Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0), Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0));
const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const EXPECTED_FACING = { harbor: 'south', manila: 'west', colombo: 'west', toamasina: 'east', walvisbay: 'west', lisbon: 'west', nyalesund: 'west' };

describe.each(Object.entries(HARBORS))('항구 %s 배치', (id, h) => {
  it('건물은 전부 육지이고 기준점에서 바다 반대쪽에 있다', () => {
    expect(fraction(h.building, isLand)).toBe(1);
    const { x: ux, y: uy } = SEA_VECTOR[h.facing];
    const b = center(h.building);
    expect((b.x - h.anchor.x) * ux + (b.y - h.anchor.y) * uy).toBeLessThan(0);
  });

  it('부두는 건물에 빈칸도 겹침도 없이 맞닿는다', () => {
    expect(gap(h.building, h.dock)).toBe(0);
    expect(overlap(h.building, h.dock)).toBe(0);
  });

  it('부두는 건물의 바다 쪽 가장자리에 붙고 접안 자리는 부두 끝에 있다', () => {
    const { x: ux, y: uy } = SEA_VECTOR[h.facing];
    const edge = (r: Rect) => ux !== 0 ? (ux > 0 ? r.x + r.w : r.x) : (uy > 0 ? r.y + r.h : r.y);
    const start = (r: Rect) => ux !== 0 ? (ux > 0 ? r.x : r.x + r.w) : (uy > 0 ? r.y : r.y + r.h);
    expect(start(h.dock)).toBe(edge(h.building));
    expect(start(h.berth)).toBe(edge(h.dock));
    expect(edge(h.building)).toBe(ux !== 0 ? h.anchor.x : h.anchor.y);
  });

  it('바다 방향과 그림 반전이 정해진 값이다 — 서향만 뒤집는다', () => {
    expect(h.facing).toBe(EXPECTED_FACING[id as keyof typeof EXPECTED_FACING]);
    expect(h.flip).toBe(h.facing === 'west');
  });

  it('접안 자리는 전부 물이고 부두 끝에 맞닿으며 부두와 겹치지 않는다', () => {
    expect(fraction(h.berth, isWater)).toBe(1);
    expect(gap(h.dock, h.berth)).toBe(0);
    expect(overlap(h.dock, h.berth)).toBe(0);
  });

  it('출항 자리는 물 위이고 접안 자리 밖이며 접안 중심에서 공통 거리만큼 떨어져 있다', () => {
    expect(isWater(h.departure.x, h.departure.y)).toBe(true);
    const { x: ux, y: uy } = SEA_VECTOR[h.facing];
    const b = center(h.berth);
    expect((h.departure.x - b.x) * ux + (h.departure.y - b.y) * uy).toBeGreaterThan(0);
    const c = center(h.berth);
    expect(Math.hypot(h.departure.x - c.x, h.departure.y - c.y)).toBe(DEPARTURE_DIST);
    expect(overlap(h.berth, { ...h.departure, w: 1, h: 1 })).toBe(0);
  });

  it('접안 중심에서 출항 자리까지 직선에 육지가 없다', () => {
    const c = center(h.berth);
    let land = 0;
    for (let i = 0; i <= DEPARTURE_DIST; i++) {
      const t = i / DEPARTURE_DIST;
      if (isLand(Math.round(c.x + (h.departure.x - c.x) * t), Math.round(c.y + (h.departure.y - c.y) * t))) land++;
    }
    expect(land).toBe(0);
  });

  it('지역 데이터가 같은 값을 쓴다 — 건물, 부두, 접안 트리거, 출항 자리', () => {
    expect(WORLD.buildings.some(b => b.rect === h.building && b.sprite === 'harbor')).toBe(true);
    expect(WORLD.decks!.some(d => d.rect === h.dock)).toBe(true);
    expect(WORLD.triggers.find(t => t.action === 'base' && t.base === id)?.rect).toEqual(h.berth);
    expect(BASE_PACKS[id as keyof typeof BASE_PACKS].exitAt).toEqual(h.departure);
  });
});

describe('니올레순항 좌표 계약', () => {
  const h = HARBORS.nyalesund;

  it('앵커·건물·부두·접안·출항 자리가 확정 좌표와 같다', () => {
    expect(h.anchor).toEqual({ x: 6157, y: 195, facing: 'west' });
    expect(h.building).toEqual({ x: 6157, y: 181, w: 36, h: 28 });
    expect(h.dock).toEqual({ x: 6141, y: 191, w: 16, h: 8 });
    expect(h.berth).toEqual({ x: 6125, y: 187, w: 16, h: 16 });
    expect(h.departure).toEqual({ x: 6109, y: 195 });
  });

  it('건물 중심은 육지, 접안 칸과 출항점은 물이다', () => {
    expect(isLand(6175, 195), '건물 중심').toBe(true);
    for (let x = h.berth.x; x < h.berth.x + h.berth.w; x++) {
      for (let y = h.berth.y; y < h.berth.y + h.berth.h; y++) expect(isWater(x, y), `접안 (${x},${y})`).toBe(true);
    }
    expect(isWater(h.departure.x, h.departure.y), '출항점').toBe(true);
  });
});

it('모든 항구가 같은 크기의 건물·부두·접안 자리를 쓴다', () => {
  const all = Object.values(HARBORS);
  const uniq = (f: (h: (typeof all)[number]) => unknown) => new Set(all.map(h => JSON.stringify(f(h)))).size;
  expect(uniq(h => [h.building.w, h.building.h])).toBe(1);
  expect(uniq(h => [h.berth.w, h.berth.h])).toBe(1);
  expect(uniq(h => [Math.max(h.dock.w, h.dock.h), Math.min(h.dock.w, h.dock.h)])).toBe(1);
});
