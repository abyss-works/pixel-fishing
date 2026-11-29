// 방치 기준 — 일반 비중 ×5를 기본값으로 둔다. 전체 등급 가중치 합 50000에 ×5가 포함되므로
// 런타임 방치 배수는 1이고, 레벨 차에 따른 완화도 두지 않는다.
// 미달 페널티와 존은 stats.powerZones가 판정한다. 서버 리듀서와 UI는 같은 함수를 쓴다.
import type { SpotId } from '../content/spots.js';

/** 방치 배수는 기준에 포함되어 있다. 도구가 표 모양을 유지하도록 1 한 칸만 둔다. */
export const IDLE_BOOST_STEPS: readonly number[] = [1];

/** 방치 두 축의 배수 — 진입(레벨 차 0)과 플래토(하한). 측정과 관리자 화면의 고정 다이얼이 쓴다 */
export function idleDialsOf(_spot: SpotId): { entry: number; plateau: number } {
  return { entry: 1, plateau: 1 };
}

export function relativeIdleBoost(_power: number, _spot: SpotId): number {
  return 1;
}
