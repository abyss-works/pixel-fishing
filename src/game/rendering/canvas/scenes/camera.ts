// 카메라 — 플레이어 중심. 세로는 월드 경계 클램프, 가로는 wrap 팩이면 주기로 접는다.
// 계층: 컴포지터 보조 (게임 규칙 없음 — 좌표만 계산한다)
import type { Point, Rect } from '../../../world/types';
import type { ViewSize } from '../../../world/fieldView';
import { wrapX as wrapCoordX } from '../../../world/wrap.js';

/** 카메라 위치(시야 서북 모서리) — 플레이어가 시야 가운데에 오되 세로는 bounds 밖으로 나가지 않는다.
 *  wrapX면 가로를 [bounds.x, bounds.x + bounds.w)로 접어 시야가 날짜변경선을 걸칠 수 있게 한다.
 *  시야가 세계보다 넓으면(현실에서는 없음) 가로는 bounds.x에 둔다. */
export function cameraFor(p: Point, bounds: Rect, view: ViewSize, wrapX = false): Point {
  const targetX = p.x - view.w / 2;
  const x = wrapX
    ? (view.w >= bounds.w ? bounds.x : wrapCoordX(targetX, bounds))
    : Math.max(bounds.x, Math.min(targetX, bounds.x + bounds.w - view.w));
  return {
    x,
    y: Math.max(bounds.y, Math.min(p.y - view.h / 2, bounds.y + bounds.h - view.h)),
  };
}
