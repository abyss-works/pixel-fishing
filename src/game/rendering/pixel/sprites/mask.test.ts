// 마스크 페인터 — 수역 라벨을 지형 패스에서 분리했는지 검증한다.
// 필드는 지도 사본을 여러 장 그리므로, 라벨이 지형 안에 섞이면 동쪽 경계에서 다음 사본 지형이
// 앞 사본 라벨을 덮는다. 라벨은 전 사본 지형이 끝난 뒤 drawMaskLabels 한 번으로 그린다.
import { describe, expect, it } from 'vitest';
import { drawMaskLabels, drawMaskTerrain, usesViewportWater } from './mask';
import { compileMap, SNOW_GRID, SNOW_ORIGIN, snowAt, snowFieldOf, snowProbability } from '../../../world/mask';
import type { CompiledMap, MapCellDef } from '../../../world/types';

const legend: Record<string, MapCellDef> = {
  '.': { water: true },
  z: { water: true, label: '테스트 바다' },
};
const map = compileMap(8, 11, legend, ['zz..', 'z...']);

function paintCtx() {
  const rects: { x: number; y: number; w: number; h: number; color: string }[] = [];
  const ctx = {
    save: () => {}, restore: () => {}, translate: () => {},
    fillStyle: '',
    fillRect: (x: number, y: number, w: number, h: number) => { rects.push({ x, y, w, h, color: String(ctx.fillStyle) }); },
    fillText: () => {},
    measureText: () => ({ width: 10 }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, rects };
}

function recordingCtx() {
  const texts: string[] = [];
  const ctx = {
    save: () => {}, restore: () => {}, translate: () => {},
    fillStyle: '', fillRect: () => {},
    fillText: (text: string) => { texts.push(text); },
    measureText: () => ({ width: 10 }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

describe('drawMaskTerrain 수역 라벨 분리', () => {
  it('labels=false면 지형만 그리고 라벨은 남긴다', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskTerrain(ctx, map, true, 0, undefined, undefined, false);
    expect(texts).toEqual([]);
  });

  it('기본값(라벨 포함)은 지형 패스에서 라벨을 그린다 — 미니맵·아틀라스 등 단일 패스 호출 호환', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskTerrain(ctx, map, true);
    // label()은 그림자와 본 글자를 두 번 찍는다
    expect(texts).toEqual(['테스트 바다', '테스트 바다']);
  });

  it('drawMaskLabels는 라벨만 따로 그린다', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskLabels(ctx, map);
    expect(texts).toEqual(['테스트 바다', '테스트 바다']);
  });

  it('detail이 false면(미니맵) labels 기본값과 무관하게 라벨이 없다', () => {
    const { ctx, texts } = recordingCtx();
    drawMaskTerrain(ctx, map, false);
    expect(texts).toEqual([]);
  });
});

describe('위도 기반 눈', () => {
  // 86N에서 반 행(0.5°)씩 내려가는 전부 육지인 격자 — 58N 미만까지 포함한다
  const snowRows = Array.from({ length: 57 }, () => 'L'.repeat(40));
  const snow = { latTop: 86, latPerRow: 0.5, lonLeft: -20, lonPerCol: 1 };
  const snowMap = compileMap(8, 11, { L: { land: true } }, snowRows, undefined, snow);
  const { ctx, rects } = paintCtx();
  drawMaskTerrain(ctx, snowMap, false);

  const rows = snowRows.length;
  const allRows = Array.from({ length: rows }, (_, r) => r);
  const snowRects = rects.filter(r => r.color === 'rgba(255,255,255,0.92)');
  const rowOf = (r: number) => snowRects.filter(x => Math.floor(x.y / 11) === r).length;
  // 행 중심 위도 — r행은 86 - (r + 0.5) * 0.5
  const rowLat = (r: number) => snow.latTop - (r + 0.5) * snow.latPerRow;

  it('58N 미만에는 눈이 없다', () => {
    const below = allRows.filter(r => rowLat(r) < 58);
    expect(below.length).toBeGreaterThan(0);
    for (const r of below) expect(rowOf(r), `${r}행(${rowLat(r)}N)`).toBe(0);
    // 56~57.9N은 모두 58N 확률 구간 밖이다
    for (const lat of [56, 57, 57.5, 57.9]) expect(snowAt(10, lat, snow), `${lat}N`).toBe(false);
    expect(snowProbability(57.9, snow)).toBe(0);
    expect(snowProbability(57, snow)).toBe(0);
  });

  it('58~63N에서만 확률적으로 덮고, 63N 이상은 98% 상한에 닿되 빈 셀이 남는다', () => {
    const midRows = allRows.filter(r => rowLat(r) > 58 && rowLat(r) < 63);
    expect(midRows.length).toBeGreaterThan(0);
    const mid = midRows.reduce((n, r) => n + rowOf(r), 0);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(midRows.length * 40);
    // 63N 이상(포화 구간)은 0.98 확률 — 98% 이상이되 전부는 아니다
    const highRows = allRows.filter(r => rowLat(r) >= 63);
    expect(highRows[0]).toBe(0);
    expect(highRows[highRows.length - 1]).toBe(45);
    const high = highRows.reduce((n, r) => n + rowOf(r), 0);
    const highTotal = highRows.length * 40;
    expect(high / highTotal).toBeGreaterThanOrEqual(0.98);
    expect(high).toBeLessThan(highTotal);
  });

  it('58~63N 확률은 위도가 높을수록 단조 증가하고 63N에서 0.98이다', () => {
    const p = (lat: number) => snowProbability(lat, snow);
    expect(p(57.9)).toBe(0);
    expect(p(58)).toBe(0);
    expect(p(63)).toBe(0.98);
    expect(p(85)).toBe(0.98);
    expect(p(60)).toBeLessThan(0.98);
    expect(p(58.1)).toBeGreaterThan(0);
    for (let lat = 58; lat < 63; lat += 0.5) expect(p(lat + 0.5)).toBeGreaterThanOrEqual(p(lat));
  });

  it('전이 구간의 한 행 안에서 눈 셀과 아닌 셀이 섞인다(하드 라인 없음)', () => {
    const mixedRow = allRows
      .some(r => rowLat(r) > 58 && rowLat(r) < 63 && rowOf(r) > 0 && rowOf(r) < 40);
    expect(mixedRow).toBe(true);
  });

  it('필드 2×2 렌더 셀이 세계지도 1셀과 같은 눈을 갖는다', () => {
    const painted = (map: CompiledMap, cols: number, rows: number): boolean[] => {
      const { ctx: c, rects: rs } = paintCtx();
      drawMaskTerrain(c, map, false);
      return Array.from({ length: cols * rows }, (_, i) => {
        const cx = (i % cols) * 8, cy = Math.floor(i / cols) * 11;
        return rs.some(r => r.color === 'rgba(255,255,255,0.92)'
          && r.x >= cx && r.x < cx + 8 && r.y >= cy && r.y < cy + 11);
      });
    };
    const seen = new Set<boolean>();
    // 63N 이상 포화·58~63N 전이·58N 미만 공통 격자 칸에서 필드 2×2와 세계지도 1셀을 비교한다.
    // 58.5N이 속한 칸도 포함해 전이 경계 자체의 일치를 확인한다.
    const key585 = Math.floor((SNOW_ORIGIN.lat - 58.5) / SNOW_GRID.lat);
    for (const k of [0, 25, 30, 33, 34, 35, 36, 37, key585, 39]) {
      const latTop = SNOW_ORIGIN.lat - k * SNOW_GRID.lat;
      const win = { lonMin: 10, lonMax: 10.5, latMin: latTop - SNOW_GRID.lat, latMax: latTop };
      const world = compileMap(8, 11, { L: { land: true } }, ['LL', 'LL'], undefined, snowFieldOf(win, 2, 2));
      const earth = compileMap(8, 11, { L: { land: true } }, ['L'], undefined, snowFieldOf(win, 1, 1));
      const worldSnow = painted(world, 2, 2);
      const earthSnow = painted(earth, 1, 1)[0];
      expect(worldSnow, `${k}번째 격자`).toEqual([earthSnow, earthSnow, earthSnow, earthSnow]);
      seen.add(earthSnow);
    }
    expect(seen.has(true), '눈 있는 칸').toBe(true);
    expect(seen.has(false), '눈 없는 칸').toBe(true);
  });

  it('detail=true 필드 경로는 잔점이 아니라 덩이 패치를 찍는다', () => {
    const { ctx: c2, rects: r2 } = paintCtx();
    drawMaskTerrain(c2, snowMap, true);
    const patches = r2.filter(r => r.color === 'rgba(255,255,255,0.92)' || r.color === 'rgba(214,232,244,0.8)');
    expect(patches.length).toBeGreaterThan(0);
    // 낱개 점(3×2)이 아니라 셀을 넓게 덮는 패치다
    for (const p of patches) expect(p.w * p.h, `${p.w}×${p.h}`).toBeGreaterThanOrEqual(9);
    // 한 눈 셀이 덮는 면적은 셀의 1/3 이상 — 고위도일수록 커진다
    const snowCells = new Set(patches.map(p => `${Math.floor(p.x / 8)},${Math.floor(p.y / 11)}`));
    const covered = patches.reduce((sum, p) => sum + p.w * p.h, 0);
    expect(covered / (snowCells.size * 8 * 11)).toBeGreaterThanOrEqual(1 / 3);
  });

  it('눈은 물·얼음(i)·빙하(G)에는 찍히지 않는다', () => {
    const mixed = compileMap(8, 11, {
      L: { land: true }, i: { land: true, landStyle: 'ice' }, G: { land: true, landStyle: 'glacier' },
      '.': { water: true },
    }, ['LiG.', 'LiG.'], undefined, { latTop: 86, latPerRow: 0.5, lonLeft: -2, lonPerCol: 1 });
    const { ctx: c2, rects: r2 } = paintCtx();
    drawMaskTerrain(c2, mixed, false);
    const snowRects2 = r2.filter(r => r.color === 'rgba(255,255,255,0.92)');
    expect(snowRects2.length).toBeGreaterThan(0);
    for (const r of snowRects2) expect(Math.floor(r.x / 8), '눈은 첫 열(L)에만').toBe(0);
  });
});

describe('빙하(G) 렌더', () => {
  it('얼음(i)과 다른 흰빛·푸른 팔레트로 찍고, 미니맵 평면 채움에도 구분된다', () => {
    const map = compileMap(8, 11, {
      G: { land: true, landStyle: 'glacier' }, i: { land: true, landStyle: 'ice' },
    }, ['Gi'], undefined, { latTop: 80, latPerRow: 1, lonLeft: -2, lonPerCol: 1 });
    const { ctx, rects } = paintCtx();
    drawMaskTerrain(ctx, map, false);
    const fill = (c: number) => rects.find(r => r.x === c * 8 && r.w === 8)?.color;
    expect(fill(0)).toBe('#eef8fd');
    expect(fill(1)).toBe('#dfe9ef');
  });
});

describe('usesViewportWater 단일 임계값 및 레거시 글린트 정합성', () => {
  it('mapW > viewW * 2일 때만 뷰포트 수면 연출을 활성화한다', () => {
    expect(usesViewportWater(448, 448)).toBe(false);
    expect(usesViewportWater(700, 448)).toBe(false);
    expect(usesViewportWater(896, 448)).toBe(false);
    expect(usesViewportWater(897, 448)).toBe(true);
    expect(usesViewportWater(11520, 448)).toBe(true);
    expect(usesViewportWater(1000, 0)).toBe(false);
  });

  it('paintGrid는 usesViewportWater가 true일 때만 레거시 글린트를 생략한다(중간 크기 맵 이중 글린트 불가)', () => {
    const legacyGlint = 'rgba(255,255,255,0.28)';
    const view = { x: 0, y: 0, w: 100, h: 100 };

    // 중간 크기 맵(mapW=160: view.w=100 초과, view.w*2=200 이하) -> usesViewportWater=false -> 레거시 글린트 유지
    const medMap = compileMap(8, 11, { '.': { water: true } }, Array.from({ length: 10 }, () => '.'.repeat(20)));
    expect(usesViewportWater(medMap.cols * medMap.cellW, view.w)).toBe(false);
    const med = paintCtx();
    drawMaskTerrain(med.ctx, medMap, true, 1.0, view, undefined, false);
    expect(med.rects.some(r => r.color === legacyGlint)).toBe(true);

    // 대형 맵(mapW=240: view.w*2=200 초과) -> usesViewportWater=true -> 레거시 글린트 생략
    const bigMap = compileMap(8, 11, { '.': { water: true } }, Array.from({ length: 10 }, () => '.'.repeat(30)));
    expect(usesViewportWater(bigMap.cols * bigMap.cellW, view.w)).toBe(true);
    const big = paintCtx();
    drawMaskTerrain(big.ctx, bigMap, true, 1.0, view, undefined, false);
    expect(big.rects.some(r => r.color === legacyGlint)).toBe(false);
  });
});
