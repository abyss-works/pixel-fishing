// 네임드 결투의 움직임 — 조우 창이 그리는 커서·존·속도. 판정 횟수 규칙(네임드 체력만큼 히트면 성공·3번째 실패 탈락)은
// 게임 규칙(strikeChallenge)이 정본이고, 여기서는 그 시도를 어떻게 보여 줄지만 정한다.
// 판정 폭은 기존 노란 존(CHALLENGE_YELLOW)을 그대로 쓰고, 판정 함수도 기존 judgeTiming을 쓴다.
import { CHALLENGE_RED, CHALLENGE_YELLOW } from '../../../game/rules/balance';
import { judgeTiming } from '../../../game/rules/logic';

/** 벽 도달 후 치지 않고 이만큼(편도 기준) 지나가면 기회 1칸 차감 — 4 = 온전한 2회 왕복 */
export const DUEL_IDLE_SWEEPS = 4;
/** 결투 시작 직후 첫 존과 커서를 보여 주는 준비 시간(ms) */
export const DUEL_START_DELAY_MS = 350;
/** 마지막 실패 직후 결과를 보여 준 채 머무는 시간(ms) */
export const DUEL_LOSS_HOLD_MS = 600;
/** 연속 수동 입력 채터링을 무시하는 최소 간격(ms) */
export const DUEL_STRIKE_DEBOUNCE_MS = 80;
/** 왕복 여유 진행선이 경고 톤으로 바뀌는 비율 */
export const DUEL_IDLE_WARN_RATIO = 0.7;

/** 편도 시간 — 바 시간의 80%로 시작해 맞힐 때마다 가속 단위(15% × 가속 배수)씩 세 번 줄고 멈춘다.
 *  최저 속도는 따로 두지 않고 가속 횟수가 정한다(배수 1이면 35%).
 *  네임드 체력이 클수록(뒤 구역) 최고 속도로 치는 횟수가 늘어난다 */
const START_SWEEP_RATIO = 0.8;
const SPEEDUP_PER_HIT = 0.15;
const SPEEDUP_COUNT = 3;

/** 맞힌 횟수별 존 중심 — 양 끝 벽 여백을 13% 이상 확보한 구간 안에서 좌우를 오간다 */
const ZONE_CENTERS = [0.5, 0.28, 0.72, 0.38, 0.7, 0.3, 0.62] as const;
/** 직전 커서 위치와 새 존 중심의 최소 이격 거리 */
const MIN_ZONE_SHIFT = 0.22;

/** 진행량 u(편도 1 = 1.0) → 커서 위치 0~1. 끝에서 돌아오며 왕복한다 */
export function duelCursor(u: number): number {
  const phase = ((u % 2) + 2) % 2;
  return phase <= 1 ? phase : 2 - phase;
}

/** 마지막 시도 시점 strikeU 기준으로 무입력 실패가 발동하는 진행량 u 한계 */
export function duelIdleLimitU(strikeU: number): number {
  return Math.ceil(strikeU) + DUEL_IDLE_SWEEPS;
}

/** 현재 진행량 u가 무입력 실패 한계까지 얼마나 찼는지(0~1) */
export function duelIdleProgress(u: number, strikeU: number): number {
  return Math.min(1, Math.max(0, (u - strikeU) / Math.max(1e-6, duelIdleLimitU(strikeU) - strikeU)));
}

/** 맞힌 횟수 → 존 중심. 커서 위치를 넘기면 직전 커서와 겹치지 않는 첫 중심을 고른다 */
export function duelZoneCenter(hits: number, cursorPos?: number): number {
  const half = CHALLENGE_YELLOW / 2;
  const clamp = (c: number) => Math.min(Math.max(c, half), 1 - half);
  const start = ((hits % ZONE_CENTERS.length) + ZONE_CENTERS.length) % ZONE_CENTERS.length;
  if (cursorPos === undefined) return clamp(ZONE_CENTERS[start]);
  for (let i = 0; i < ZONE_CENTERS.length; i++) {
    const c = clamp(ZONE_CENTERS[(start + i) % ZONE_CENTERS.length]);
    if (Math.abs(c - cursorPos) >= MIN_ZONE_SHIFT - 1e-9) return c;
  }
  return clamp(ZONE_CENTERS[start]);
}

/** 맞힌 횟수 → 편도 시간(ms). 기본은 낚싯대 바 시간이고, 가속 배수는 네임드 배수 × 유물 배수다 */
export function duelSweepMs(baseMs: number, hits: number, speedupScale = 1): number {
  const ratio = START_SWEEP_RATIO - SPEEDUP_PER_HIT * speedupScale * Math.min(hits, SPEEDUP_COUNT);
  return Math.round(baseMs * ratio);
}

/** 커서가 존 안에 있는가 — 존을 가운데로 옮겨 기존 판정 함수로 본다 */
export function duelHit(pos: number, center: number): boolean {
  return judgeTiming(pos - center + 0.5, CHALLENGE_YELLOW, CHALLENGE_RED) !== 'normal';
}
