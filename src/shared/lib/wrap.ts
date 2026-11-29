// 동서 원통 좌표의 주기 산술 — 순수 함수. 서버 규칙(rules/live)과 화면(world/wrap)이 함께 쓴다.
// Rect 기반 조회는 world/wrap이 이 값 위에 얹는다(정의 중복 없음).

/** 동서 최단 차이 — 결과는 [-period/2, period/2) */
export function wrapDelta(dx: number, period: number): number {
  const r = ((dx % period) + period) % period;
  return r >= period / 2 ? r - period : r;
}

/** 두 점의 최단 동서 차이(a - b) — x=W-5와 x=5는 거리 10이다 */
export function wrappedDx(a: number, b: number, period: number): number {
  return wrapDelta(a - b, period);
}
