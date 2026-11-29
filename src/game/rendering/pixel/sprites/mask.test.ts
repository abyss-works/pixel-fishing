// 마스크 페인터 — 수역 라벨을 지형 패스에서 분리했는지 검증한다.
// 필드는 지도 사본을 여러 장 그리므로, 라벨이 지형 안에 섞이면 동쪽 경계에서 다음 사본 지형이
// 앞 사본 라벨을 덮는다. 라벨은 전 사본 지형이 끝난 뒤 drawMaskLabels 한 번으로 그린다.
import { describe, expect, it } from 'vitest';
import { drawMaskLabels, drawMaskTerrain } from './mask';
import { compileMap, snowProbability } from '../../../world/mask';
import type { MapCellDef } from '../../../world/types';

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
  // 75N에서 한 행씩 1° 내려가는 전부 육지인 격자 — 58N 미만까지 포함한다
  const snowRows = Array.from({ length: 20 }, () => 'L'.repeat(40));
  const snow = { latTop: 75, latPerRow: 1, lonLeft: -20, lonPerCol: 1, fromLat: 58, toLat: 70 };
  const snowMap = compileMap(8, 11, { L: { land: true } }, snowRows, undefined, snow);
  const { ctx, rects } = paintCtx();
  drawMaskTerrain(ctx, snowMap, false);

  const snowRects = rects.filter(r => r.color === 'rgba(255,255,255,0.92)');
  const rowOf = (r: number) => snowRects.filter(x => Math.floor(x.y / 11) === r).length;

  it('58N 미만에는 눈이 없다', () => {
    for (const r of [18, 19]) expect(rowOf(r), `${r}행`).toBe(0);
  });

  it('58~70N은 일부만 덮고, 70N 이상은 전부 덮는다', () => {
    const mid = [12, 13, 14, 15, 16].reduce((n, r) => n + rowOf(r), 0);
    const high = [0, 1, 2, 3, 4].reduce((n, r) => n + rowOf(r), 0);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(5 * 40);
    expect(high / (5 * 40)).toBeGreaterThanOrEqual(0.98);
  });

  it('58~70N 확률은 위도가 높을수록 단조 증가한다', () => {
    const p = (lat: number) => snowProbability(lat, snow);
    expect(p(57.9)).toBe(0);
    expect(p(58)).toBe(0);
    expect(p(70)).toBe(1);
    expect(p(75)).toBe(1);
    for (let lat = 58; lat < 70; lat += 0.5) expect(p(lat + 0.5)).toBeGreaterThanOrEqual(p(lat));
  });

  it('전이 구간의 한 행 안에서 눈 셀과 아닌 셀이 섞인다(하드 라인 없음)', () => {
    const mixedRow = [12, 13, 14, 15, 16].some(r => rowOf(r) > 0 && rowOf(r) < 40);
    expect(mixedRow).toBe(true);
  });

  it('detail=true 필드 경로에서도 눈 패치를 찍는다', () => {
    const { ctx: c2, rects: r2 } = paintCtx();
    drawMaskTerrain(c2, snowMap, true);
    const patches = r2.filter(r => r.color === 'rgba(255,255,255,0.92)' || r.color === 'rgba(214,232,244,0.8)');
    expect(patches.length).toBeGreaterThan(0);
  });

  it('눈은 물·얼음(i)·빙하(G)에는 찍히지 않는다', () => {
    const mixed = compileMap(8, 11, {
      L: { land: true }, i: { land: true, landStyle: 'ice' }, G: { land: true, landStyle: 'glacier' },
      '.': { water: true },
    }, ['LiG.', 'LiG.'], undefined, { latTop: 72, latPerRow: 1, lonLeft: -2, lonPerCol: 1 });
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
