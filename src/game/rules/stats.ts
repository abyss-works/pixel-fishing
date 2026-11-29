// 스탯 서비스 — 파생 스탯의 단일 출구 (v0.6.1)
// UI가 규칙을 재구현해 드리프트하는 것을 막는다. 모든 파생은
// { base, mods[], value }를 담는다 — 기여 내역 구조. `항해 속도 = 배 기본 ·
// 밤 감속 · 유물 보너스`처럼 환경 요소는 mods 행으로 얹힌다(유물이 첫 환경 기여).
//
// 표시 원칙: 낚싯대는 **파워 한 축**이고 나머지 성능은 전부
// 계산값이다. 시간 항목은 스탯창에 내지 않고, PERFECT 존·희귀 어드밴티지 등은 수역별로
// 다르게 갈 예정이라 절대값 표를 만들지 않는다 — 파워의 도움말로만 보여준다.
//
// 순수 곡선(rodStats·boatSpeed)은 게임 규칙 계산에 둔다: AdminPanel 가상 레벨 표와
// 시설 미리보기(rod+1)는 레벨만으로 계산한다.
import { rodStats } from './logic.js';
import type { GameState } from './logic.js';
import type { SpotId } from '../content/spots.js';
import { powerReqOf } from '../content/spots.js';
import type { GuildBonusId } from './guild.js';

export type StatModSource =
  | { kind: 'guild'; bonus: GuildBonusId }
  | { kind: 'relic'; id: string }
  | { kind: 'slot'; recipe: string }
  | { kind: 'achievement'; id: string }
  | { kind: 'rule'; id: 'night' | 'power' }
  /** "운" 출처 — 다른 보너스를 다 적용한 뒤 곱하는 최종 배율의 몫 */
  | { kind: 'fortune' }
  | { kind: 'potion'; id: string };

export interface StatMod {
  id: string;    // 기여 원 식별자 — 낚싯대/밤/아티팩트…
  label: string; // 스탯창 표시명
  delta: number; // value = base + Σ delta
  source?: StatModSource;
}

export interface Stat {
  base: number;
  mods: StatMod[];
  value: number;
}

export type Movement = 'walk' | 'sail';

/** 밤 이동 감속 비율 — 밤이면 항해 속도가 이 비율만큼 줄어든다. 도보(마을)도 밤이면 같이 느리다.
 *  값은 "약간" 수준 — 어두우면 조심히 걷는 느낌만, 진행을 막지 않는다. */
export const NIGHT_SPEED_FACTOR = 0.85;

// 낚싯대 축 — 파워(레벨) 하나에서 파생되는 어드밴티지 (roadmap 2.1).
// 렌더(타이밍 바)가 쓴다; 스탯창에는 절대값을 나열하지 않는다(표시 원칙 주석).
// ⚠️ 구 zone 축은 폐기 — 존은 이제 수역 파워 게이트(powerZones)가 전담한다.
export interface RodAxes {
  biteMin: Stat;
  biteMax: Stat;
  sweep: Stat;
}

const staticStat = (base: number): Stat => ({ base, mods: [], value: base });

export function rodAxes(state: GameState): RodAxes {
  const st = rodStats(state.rod);
  return {
    biteMin: staticStat(st.biteMin),
    biteMax: staticStat(st.biteMax),
    sweep: staticStat(st.sweep),
  };
}

// 파워 수치화 — 해역 게이트가 레벨 단위 하드코딩이 아니라 이 숫자 하나를 보게 한다
// (roadmap 2.1 "데이터 테이블 하나" 원칙). 레벨당 5씩 단조 증가(단순 선형)에 명성 가산을 더한다.
// 합산 입구는 rodPower 한 곳이다 — powerZones와 화면·서버는 같은 값을 본다.
// 설계 반환 FameRodBonus가 정본이다 — 기본·가산 분리 표시도 이 결과를 쓴다.
export interface FameRodBonus {
  /** 현재 명성(state.fame 현재값, 소급 즉시 판정) */
  fame: number;
  /** 레벨 기본 파워(powerOfLevel) */
  base: number;
  /** 명성 가산(40만·100만·200만·400만 각 +1, 합계 +4) */
  bonus: number;
  /** 합산 파워(기본 + 가산) — rodPower와 powerZones가 쓰는 값 */
  value: number;
  /** 달성 단계 수(0~4) */
  completedSteps: number;
  /** 다음 단계 문턱(없으면 null — 400만 잠금) */
  nextThreshold: number | null;
}

/** 명성 파워 가산 — state.fame 현재값 즉시 판정, 새 저장 필드 없음 */
export function famePowerBonusOf(fame: number): number {
  if (typeof fame !== 'number' || !Number.isFinite(fame) || fame <= 0) return 0;
  const current = Math.floor(fame);
  let bonus = 0;
  if (current >= 400_000) bonus += 1;
  if (current >= 1_000_000) bonus += 1;
  if (current >= 2_000_000) bonus += 1;
  if (current >= 4_000_000) bonus += 1;
  return bonus;
}

/** 설계 반환 FameRodBonus — 기본·가산 분리 표시와 합산의 정본 */
export function fameRodBonusOf(state: GameState): FameRodBonus {
  const raw = state.fame;
  const fame = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  const base = powerOfLevel(state.rod);
  const bonus = famePowerBonusOf(fame);
  let completedSteps = 0;
  if (fame >= 400_000) completedSteps += 1;
  if (fame >= 1_000_000) completedSteps += 1;
  if (fame >= 2_000_000) completedSteps += 1;
  if (fame >= 4_000_000) completedSteps += 1;
  const nextThreshold =
    fame < 400_000 ? 400_000
    : fame < 1_000_000 ? 1_000_000
    : fame < 2_000_000 ? 2_000_000
    : fame < 4_000_000 ? 4_000_000
    : null;
  return { fame, base, bonus, value: base + bonus, completedSteps, nextThreshold };
}

export function rodPower(state: GameState): number {
  return fameRodBonusOf(state).value;
}

// ---------- 해역 파워 게이트 (파워 기반 존, 낚싯대 zone 스탯 없음) ----------
// 초과(파워 ≥ 요구량): GOOD 총 폭은 20, 40, 60, 80%로 넓어진다.
//   PERFECT는 +3레벨 이상에서만 20% 열리고 GOOD 80% 중 20%를 덮는다.
// 미달(파워 < 요구량): 존이 없고 일반 가중치만 ×4, ×8, ×16, ×32처럼 부족 1레벨마다 두 배로 커진다.
//   상한은 두지 않고, 입질 시간도 바꾸지 않는다.
export interface PowerZone {
  power: number;      // 내 파워
  req: number;        // 수역 요구량 (0 = 제한 없음)
  yellow: number;     // 노란(GOOD) 존 폭 % — 미달이면 0
  red: number;        // 빨간(PERFECT) 존 폭 % — +3레벨 이상 20, 미달이면 0
  mult: number;       // 일반 가중치 배수 — 초과 시 1, 미달 시 부족 1레벨마다 두 배
  biteExtra: number;  // 호환용. 파워 미달은 입질 대기를 바꾸지 않으므로 항상 0
}

const ZONE_STEP = 20; // 초과 1레벨마다 GOOD 총 폭이 넓어지는 양(%p)
const BASE_ZONE = 20; // 기준 파워에서 GOOD 총 폭(%)
const PERFECT_FROM_LEVEL = 3; // PERFECT가 열리는 초과 레벨
const PERFECT_WIDTH = 20; // PERFECT 폭(%)
const ZONE_CAP = 80; // GOOD 총 폭 상한(%)

/** 파워 게이트 규칙 상수 — AdminPanel 개발자 화면이 같은 값을 보여준다(단일 출처).
 *  값 변경은 서버 리듀서와 함께 배포돼야 한다 — 클라만 바꾸면 판정이 갈라진다. */
export const POWER_RULES = {
  perfectFromLevel: PERFECT_FROM_LEVEL,
  shortStep: 5,  // 미달 페널티 구간 — 낚싯대 1레벨(파워 5)당 한 단계
  lineCutMs: 2000, // 미달 수역 — 던진 뒤 이 시간이 지나면 물고기가 바늘을 끊어먹는다
} as const;

export function powerOfLevel(level: number): number {
  return 10 + (level - 1) * 5;
}

/** powerOfLevel의 역 — 해당 파워를 충족하는 최소 레벨 (스탯창 '요구 Lv' 표기 단일 출처) */
export function minLevelOfPower(power: number): number {
  return power <= powerOfLevel(1) ? 1 : Math.ceil((power - 10) / 5) + 1;
}

/** 파워·요구량만으로 존/페널티 계산 — powerZones의 순수 코어(시뮬레이터가 직접 쓴다) */
export function zonesFor(power: number, req: number): Omit<PowerZone, 'power' | 'req'> {
  const d = power - req;
  if (d >= 0) {
    const level = Math.min(3, Math.ceil(d / POWER_RULES.shortStep));
    const total = Math.min(ZONE_CAP, BASE_ZONE + level * ZONE_STEP);
    const red = level >= PERFECT_FROM_LEVEL ? PERFECT_WIDTH : 0;
    return { yellow: total - red, red, mult: 1, biteExtra: 0 };
  }
  const short = req - power;
  const level = Math.ceil(short / POWER_RULES.shortStep);
  return { yellow: 0, red: 0, mult: 2 ** (level + 1), biteExtra: 0 };
}

/** 해역 파워 게이트의 존 */
export function powerZones(state: GameState, spotId: SpotId): PowerZone {
  const power = rodPower(state);
  const req = powerReqOf(spotId);
  const z = zonesFor(power, req);
  return { power, req, ...z };
}

// 도움말 문장 — 스탯창 HelpHint가 띄운다. UI가 규칙 서술을 재작성하지 않게 서비스가 든다.
// 톤 규칙: **해요체 안내, 수치 금지** — 숫자는 각 행이 이미
// 보여주고, 손으로 적은 수치는 밸런스를 바꾸는 순간 옛값으로 남는다(HelpPanel 선례).

export function powerHelpText(): string {
  return '강해질수록 입질이 빨라지고, 해역 요구 파워를 넘을수록 GOOD 영역과 PERFECT 영역이 넓어져요.\n'
    + '다만 해역마다 요구하는 파워가 달라서, 같은 낚싯대라도 해역마다 효과가 달라요.';
}

export function autoPenaltyHelpText(): string {
  return '방치는 기준 상태예요.\n'
    + '파워가 기준에 못 미치면 희귀한 어종이 잘 걸리지 않아요.\n'
    + '파워를 넘으면 수동 GOOD과 PERFECT 영역이 넓어져요.';
}
