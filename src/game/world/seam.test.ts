// 동서 원통 경계 콘텐츠 감사 — 날짜변경선(x=0 = x=W)에서 지형·구역·라벨·시설·어군이
// 끊기거나 겹치지 않는지 마스크와 팩 데이터를 직접 훑어 검증한다.
import { describe, expect, it } from 'vitest';
import { CELL_H, CELL_W, COLS, MASK_ROWS } from './regions/generated/world.mask';
import { WORLD, WORLD_LEGEND } from './regions/world';
import { zoneLabelAnchors } from './mask';
import { generateWorldSchools, SEAM_SCHOOL_DEAD_ZONE } from './schools';
import { CAST_RANGE } from '../rules/balance';
import type { Rect } from './types';

const B = WORLD.bounds;
const EDGE_CELLS = MASK_ROWS.length;

/** 마스크 좌우 끝 열의 문자 쌍 */
const edgePairs = () => MASK_ROWS.map((row, r) => ({ r, west: row[0], east: row[COLS - 1] }));

describe('경계 지형 — 좌우 끝 열', () => {
  it('좌우 끝 열은 같은 물/육지다 (해안선 한 칸 차이 1행만 허용)', () => {
    const mismatched = edgePairs().filter(({ west, east }) =>
      !!WORLD_LEGEND[west]?.land !== !!WORLD_LEGEND[east]?.land);
    // 베링 해협의 해안선 한 칸: 물/육지가 갈리는 행은 한 곳뿐이고, 그 밖은 모두 물/물·육지/육지다
    expect(mismatched.length).toBeLessThanOrEqual(1);
    for (const { r, west, east } of edgePairs()) {
      if (mismatched.some(m => m.r === r)) continue;
      expect(!!WORLD_LEGEND[west]?.land, `${r}행`).toBe(!!WORLD_LEGEND[east]?.land);
    }
    expect(EDGE_CELLS).toBe(WORLD.map!.rows);
  });

  it('좌우 끝 열의 구역은 북극 arctic뿐이고 라벨·미개방(closed) 셀은 없다', () => {
    for (const { r, west, east } of edgePairs()) {
      for (const ch of [west, east]) {
        const def = WORLD_LEGEND[ch];
        expect(def, `${r}행 ${ch}`).toBeDefined();
        if (def?.zone !== undefined) expect(def.zone, `${r}행 ${ch}`).toBe('arctic');
        expect(def?.label, `${r}행 ${ch}`).toBeUndefined();
        expect(def?.closed, `${r}행 ${ch}`).toBeUndefined();
      }
    }
    const arcticEdges = edgePairs().filter(({ west, east }) =>
      WORLD_LEGEND[west]?.zone === 'arctic' && WORLD_LEGEND[east]?.zone === 'arctic');
    expect(arcticEdges.length, '날짜변경선을 넘는 북극 q').toBeGreaterThan(0);
  });

  it('구역 라벨 앵커는 경계 열에서 한 칸 이상 떨어져 있다', () => {
    const anchors = zoneLabelAnchors(WORLD.map!);
    expect(anchors.length).toBeGreaterThan(0);
    for (const a of anchors) {
      expect(a.x, a.text).toBeGreaterThan(B.x + CELL_W);
      expect(a.x, a.text).toBeLessThan(B.x + B.w - CELL_W);
    }
  });
});

describe('경계 시설 — 트리거·건물·부두·라벨', () => {
  // 시설은 경계에서 한 칸(CELL_W) 이상 떨어져야 한다 — x=0..5처럼 경계에 밀착한 rect도 잡는다
  const clearOfBoundary = (r: Rect): boolean =>
    r.x >= B.x + CELL_W && r.x + r.w <= B.x + B.w - CELL_W
    && r.y >= B.y + CELL_H && r.y + r.h <= B.y + B.h - CELL_H;

  it('건물·부두·접안 트리거는 경계에서 한 칸 이상 떨어져 있다', () => {
    const rects: [string, Rect][] = [
      ...WORLD.buildings.map((b, i): [string, Rect] => [`건물 ${i}`, b.rect]),
      ...(WORLD.decks ?? []).map((d, i): [string, Rect] => [`부두 ${i}`, d.rect]),
      ...WORLD.triggers.map((t, i): [string, Rect] => [`트리거 ${i}`, t.rect]),
    ];
    expect(rects.length).toBeGreaterThan(0);
    for (const [name, r] of rects) expect(clearOfBoundary(r), name).toBe(true);
  });

  it('항구 이름표·시설 라벨은 경계에서 충분히 안쪽이다', () => {
    for (const l of WORLD.labels) {
      expect(l.x, l.text).toBeGreaterThan(B.x + CELL_W);
      expect(l.x, l.text).toBeLessThan(B.x + B.w - CELL_W);
    }
  });
});

describe('경계 어군 — 데드존과 ID', () => {
  const DAYS = ['2026-11-08', '2026-11-09', '2026-12-31', '2027-03-01'];

  it('경계 양쪽 데드존 안에는 어군이 없고, 어군 ID는 겹치지 않는다', () => {
    for (const day of DAYS) {
      const schools = generateWorldSchools(day);
      expect(schools.length, day).toBeGreaterThan(0);
      const ids = new Set<string>();
      for (const s of schools) {
        expect(s.x, `${day} ${s.id}`).toBeGreaterThanOrEqual(B.x + SEAM_SCHOOL_DEAD_ZONE);
        expect(s.x, `${day} ${s.id}`).toBeLessThan(B.x + B.w - SEAM_SCHOOL_DEAD_ZONE);
        expect(ids.has(s.id), `${day} 중복 ID ${s.id}`).toBe(false);
        ids.add(s.id);
      }
    }
  });

  it('데드존 밖 경계 부근 어군은 원통 반대편과 사거리 안에서 겹치지 않는다', () => {
    // 경계를 사이에 두고 사거리 안에 들어오는 서로 다른 어군 쌍이 없어야 한다
    const schools = generateWorldSchools('2026-11-08');
    const closePairs: string[] = [];
    for (let i = 0; i < schools.length; i++) {
      for (let j = i + 1; j < schools.length; j++) {
        const a = schools[i], b = schools[j];
        const dx = Math.abs(b.x - a.x) > B.w / 2 ? B.w - Math.abs(b.x - a.x) : Math.abs(b.x - a.x);
        if (Math.hypot(dx, b.y - a.y) < CAST_RANGE) closePairs.push(`${a.id}↔${b.id}`);
      }
    }
    expect(closePairs).toEqual([]);
  });
});
