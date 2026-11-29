// 세계지도 마커 복제 — 평면 아틀라스에서 날짜변경선에 붙은 플레이어를 반대편 끝에도 보여 준다.
import { describe, expect, it } from 'vitest';
import { ATLAS_SEAM_MARKER_BAND, renderAtlasOverlay, seamMarkerCopies, worldToEarth } from './atlas';
import { FULL_VIEW } from './mapView';
import { compileMap } from '../../../../game/world/mask';
import { WORLD_BOUNDS } from '../../../../game/world/regions/world';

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
