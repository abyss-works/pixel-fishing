// 세계지도 마커 복제 — 평면 아틀라스에서 날짜변경선에 붙은 플레이어를 반대편 끝에도 보여 준다.
import { describe, expect, it } from 'vitest';
import {
  ATLAS_H, ATLAS_SEAM_MARKER_BAND, EARTH_SNOW_OPACITY, earthMap, renderAtlasBase,
  renderAtlasOverlay, seamMarkerCopies, worldToEarth,
} from './atlas';
import { FULL_VIEW } from './mapView';
import { compileMap, snowProbability, zoneLabelAnchors } from '../../../../game/world/mask';
import { WORLD_BOUNDS, WORLD_MAP } from '../../../../game/world/regions/world';

const EARTH_MAP = earthMap();
const W = WORLD_BOUNDS.w;

describe('seamMarkerCopies', () => {
  it('경계에서 먼 플레이어는 마커 하나다', () => {
    expect(seamMarkerCopies({ x: W / 2, y: 1200 })).toEqual([{ x: W / 2, y: 1200 }]);
    expect(seamMarkerCopies({ x: ATLAS_SEAM_MARKER_BAND + 1, y: 10 }))
      .toEqual([{ x: ATLAS_SEAM_MARKER_BAND + 1, y: 10 }]);
  });

  it('서쪽 끝(x=0 근처)이면 오른쪽 끝에도 같은 거리만큼 안쪽에 하나 더 그린다', () => {
    expect(seamMarkerCopies({ x: 1, y: 1930 })).toEqual([{ x: 1, y: 1930 }, { x: W - 1, y: 1930 }]);
  });

  it('동쪽 끝(x=W 근처)이면 왼쪽 끝에도 하나 더 그린다', () => {
    expect(seamMarkerCopies({ x: W - 1, y: 1930 })).toEqual([{ x: W - 1, y: 1930 }, { x: 1, y: 1930 }]);
  });

  it('경계 바로 위(x=0, x=W)도 복제하고, 지도 위 두 점은 좌우 끝에 놓인다', () => {
    expect(seamMarkerCopies({ x: 0, y: 500 })).toHaveLength(2);
    expect(seamMarkerCopies({ x: W, y: 500 })).toHaveLength(2);
    const [a, b] = seamMarkerCopies({ x: 0, y: 500 });
    expect(worldToEarth(a.x, a.y).x).toBe(0);
    expect(worldToEarth(b.x, b.y).x).toBeCloseTo(5760, 6);
  });
});

describe('renderAtlasOverlay 마커 복제', () => {
  const tinyMap = compileMap(8, 11, { '.': { water: true } }, ['..']);
  const record = () => {
    const fills: { x: number; y: number; w: number; h: number; style: unknown }[] = [];
    let style: unknown = '';
    const ctx = {
      canvas: { width: 1280, height: 604 },
      setTransform: () => {},
      get fillStyle() { return style; },
      set fillStyle(v: unknown) { style = v; },
      strokeStyle: '', lineWidth: 1, textAlign: 'left', font: '',
      fillRect: (x: number, y: number, w: number, h: number) => { fills.push({ x, y, w, h, style }); },
      fillText: () => {}, strokeRect: () => {},
    } as unknown as CanvasRenderingContext2D;
    return { ctx, fills };
  };

  it('경계에 붙은 플레이어는 두 점을 그리고, 오른쪽 끝 점은 캔버스 끝에서 잘린다', () => {
    const { ctx, fills } = record();
    renderAtlasOverlay(ctx, tinyMap, { x: 0, y: 1000 }, 0, FULL_VIEW);
    const markers = fills.filter(f => f.style === '#ffffff');
    expect(markers).toHaveLength(2);
    // 왼쪽 끝 점은 x=0에 걸치고, 복제 점은 지도 오른쪽 끝(x=캔버스 폭)에 걸친다
    expect(markers[0].x + markers[0].w / 2).toBe(0);
    expect(markers[1].x + markers[1].w / 2).toBeCloseTo(1280, 6);
    expect(markers[1].x).toBeLessThan(1280);
  });

  it('경계에서 먼 플레이어는 한 점만 그린다', () => {
    const { ctx, fills } = record();
    renderAtlasOverlay(ctx, tinyMap, { x: WORLD_BOUNDS.w / 2, y: 1000 }, 0, FULL_VIEW);
    expect(fills.filter(f => f.style === '#ffffff')).toHaveLength(1);
  });
});

describe('아틀라스 화면 y와 눈 전이 위도 대응', () => {
  const snow = EARTH_MAP.snow!;
  // 아틀라스는 전지구(-85..85N)를 ATLAS_H 픽셀에 담는다 — 같은 선형 변환으로 위도를 화면 y로 옮긴다
  const atlasY = (lat: number) => Math.round((snow.latTop - lat) / (snow.latPerRow * EARTH_MAP.rows) * ATLAS_H);

  it('아틀라스 높이는 604px이고 전지구 세로를 덮는다', () => {
    expect(ATLAS_H).toBe(604);
    expect(snow.latTop).toBe(85);
    expect(snow.latTop - snow.latPerRow * EARTH_MAP.rows).toBeCloseTo(-85, 6);
  });

  it('58~63N 전이 폭은 화면에서 짧고, 그 위는 눈이 이어진다', () => {
    const y63 = atlasY(63), y58 = atlasY(58);
    expect(y63).toBeLessThan(y58);
    // 5° 전이가 화면에서 약 18px의 짧은 경계다
    expect(y58 - y63).toBeGreaterThanOrEqual(10);
    expect(y58 - y63).toBeLessThanOrEqual(25);
    // 그 위(66.5N·85N)는 전이 폭 위쪽에서 0.98로 포화돼 눈이 끊기지 않는다
    expect(atlasY(66.5)).toBeLessThan(y63);
    expect(snowProbability(63, snow)).toBe(0.98);
    expect(snowProbability(66.5, snow)).toBe(0.98);
    expect(snowProbability(85, snow)).toBe(0.98);
  });

  it('화면 y 전이 구간의 확률이 0에서 0.98로 올라간다', () => {
    expect(snowProbability(57.9, snow)).toBe(0);
    expect(snowProbability(58, snow)).toBe(0);
    expect(snowProbability(60, snow)).toBeGreaterThan(0);
    expect(snowProbability(60, snow)).toBeLessThan(0.98);
    expect(snowProbability(63, snow)).toBe(0.98);
  });
});

describe('아틀라스 렌더 스모크(mock ctx)', () => {
  const surface = () => {
    const fills: string[] = [];
    let style: unknown = '';
    const ctx = {
      canvas: { width: 1280, height: 604 },
      setTransform: () => {}, save: () => {}, restore: () => {}, translate: () => {},
      clearRect: () => {}, imageSmoothingEnabled: false,
      get fillStyle() { return style; },
      set fillStyle(v: unknown) { style = v; },
      strokeStyle: '', lineWidth: 1, textAlign: 'left', font: '',
      fillRect: () => { fills.push(String(style)); },
      fillText: () => {}, strokeRect: () => {}, drawImage: () => {},
      measureText: () => ({ width: 10 }),
    } as unknown as CanvasRenderingContext2D;
    return { ctx, fills };
  };

  it('지구 마스크 base를 실제로 그리고, 눈은 옅은 색으로만 찍는다', () => {
    const { ctx, fills } = surface();
    expect(() => renderAtlasBase(ctx, EARTH_MAP)).not.toThrow();
    expect(fills.length).toBeGreaterThan(0);
    // 지구 마스크의 눈은 지도 가독성을 위해 옅게(0.92 × 0.3) — 필드·미니맵의 진한 눈과 다르다
    expect(fills).toContain('rgba(255,255,255,0.28)');
    expect(fills).not.toContain('rgba(255,255,255,0.92)');
    expect(EARTH_MAP.snow?.opacity).toBe(EARTH_SNOW_OPACITY);
  });

  it('오버레이는 world 마스크 라벨·항구·플레이어를 예외 없이 그린다', () => {
    const { ctx, fills } = surface();
    expect(() => renderAtlasOverlay(ctx, WORLD_MAP, { x: 6000, y: 300 }, 0.5, FULL_VIEW)).not.toThrow();
    expect(fills.length).toBeGreaterThan(0);
    // player가 없어도(마을 씬) 그린다
    expect(() => renderAtlasOverlay(ctx, WORLD_MAP, null, 0.5, FULL_VIEW)).not.toThrow();
  });

  it('구역 라벨 앵커는 world 마스크에서 한 번만 계산한다(WeakMap 캐시)', () => {
    expect(zoneLabelAnchors(WORLD_MAP)).toBe(zoneLabelAnchors(WORLD_MAP));
    // 오버레이를 여러 번 그려도 같은 배열을 쓴다 — 매 프레임 505k셀 재계산 금지
    const { ctx } = surface();
    renderAtlasOverlay(ctx, WORLD_MAP, null, 0.1, FULL_VIEW);
    const first = zoneLabelAnchors(WORLD_MAP);
    renderAtlasOverlay(ctx, WORLD_MAP, null, 0.2, FULL_VIEW);
    expect(zoneLabelAnchors(WORLD_MAP)).toBe(first);
  });
});
