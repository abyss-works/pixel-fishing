// 세계지도 마커 복제 — 평면 아틀라스에서 날짜변경선에 붙은 플레이어를 반대편 끝에도 보여 준다.
import { describe, expect, it } from 'vitest';
import { ATLAS_SEAM_MARKER_BAND, seamMarkerCopies, worldToEarth } from './atlas';
import { WORLD_BOUNDS } from '../../../../game/world/regions/world';

const W = WORLD_BOUNDS.w;

describe('seamMarkerCopies', () => {
  it('경계에서 먼 플레이어는 마커 하나다', () => {
    expect(seamMarkerCopies({ x: W / 2, y: 1200 })).toEqual([{ x: W / 2, y: 1200 }]);
    expect(seamMarkerCopies({ x: ATLAS_SEAM_MARKER_BAND + 1, y: 10 }))
      .toEqual([{ x: ATLAS_SEAM_MARKER_BAND + 1, y: 10 }]);
  });

  it('서쪽 끝(x=0 근처)이면 오른쪽 끝에도 같은 거리만큼 안쪽에 하나 더 그린다', () => {
    expect(seamMarkerCopies({ x: 4, y: 1930 })).toEqual([{ x: 4, y: 1930 }, { x: W - 4, y: 1930 }]);
  });

  it('동쪽 끝(x=W 근처)이면 왼쪽 끝에도 하나 더 그린다', () => {
    expect(seamMarkerCopies({ x: W - 4, y: 1930 })).toEqual([{ x: W - 4, y: 1930 }, { x: 4, y: 1930 }]);
  });

  it('경계 바로 위(x=0, x=W)도 복제하고, 지도 위 두 점은 좌우 끝에 놓인다', () => {
    expect(seamMarkerCopies({ x: 0, y: 500 })).toHaveLength(2);
    expect(seamMarkerCopies({ x: W, y: 500 })).toHaveLength(2);
    const [a, b] = seamMarkerCopies({ x: 0, y: 500 });
    expect(worldToEarth(a.x, a.y).x).toBe(0);
    expect(worldToEarth(b.x, b.y).x).toBeCloseTo(5760, 6);
  });
});
