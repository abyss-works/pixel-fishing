// 동서 원통 좌표 — world 팩의 x만 주기로 접는다. y는 유한하다.
// 규칙·저장·서버는 canonical x 하나를 쓰고, 화면만 "보이는 사본"을 1~2개 그린다.
// 이 파일은 순수 함수만 둔다(그리기·상태 없음) — 경계 판정을 한 곳에 모아 테스트한다.
import type { Rect } from './types';

/** x를 [b.x, b.x + b.w)로 접는다 — 음수·b.w·부동소수 오차를 한 곳에서 흡수한다 */
export function wrapX(x: number, b: Rect): number {
  return b.x + ((((x - b.x) % b.w) + b.w) % b.w);
}

/** 동서 최단 차이 — 결과는 [-period/2, period/2) */
export function wrapDelta(dx: number, period: number): number {
  const r = ((dx % period) + period) % period;
  return r >= period / 2 ? r - period : r;
}

/** 두 점의 최단 동서 차이(a - b) — x=W-5와 x=5는 거리 10이다 */
export function wrappedDx(a: number, b: number, period: number): number {
  return wrapDelta(a - b, period);
}

/** target + k*period 중 ref와 가장 가까운 값 — 마커·연출이 화면 안 사본을 고를 때 쓴다 */
export function nearestCopyX(target: number, ref: number, period: number): number {
  return target + Math.round((ref - target) / period) * period;
}

/** 경계를 걸칠 수 있는 rect 판정 — x는 주기로 접어 비교하고 y는 그대로 본다.
 *  rect가 주기를 넘어 양쪽에 걸쳐 있어도 세 사본(r.x, r.x±b.w)으로 검사한다. */
export function inRectWrapped(x: number, y: number, r: Rect, b: Rect): boolean {
  if (y < r.y || y >= r.y + r.h) return false;
  const cx = wrapX(x, b);
  return (r.x <= cx && cx < r.x + r.w)
    || (r.x - b.w <= cx && cx < r.x - b.w + r.w)
    || (r.x + b.w <= cx && cx < r.x + b.w + r.w);
}

/** 카메라 시야가 걸치는 지도 사본의 k 목록. 사본의 그리기 원점은 view.x - k*b.w이고,
 *  경계를 걸치지 않으면 [0] 하나, 걸치면 정확히 두 개가 나온다.
 *  팩이 wrap하지 않으면 호출부가 [0]을 그대로 쓴다. */
export function visibleWorldCopies(view: Rect, b: Rect): number[] {
  const out: number[] = [];
  const span = Math.ceil(view.w / b.w) + 1;
  const base = Math.round((view.x - b.x) / b.w);
  for (let k = base - span; k <= base + span; k++) {
    const copyX = view.x - k * b.w;
    if (copyX < b.x + b.w && copyX + view.w > b.x) out.push(k);
  }
  return out;
}
