import { BOATS } from '../../../game/content/boats';
import type { Boat } from '../../../game/content/boats';
import { SPOTS } from '../../../game/content/spots';
import type { Spot } from '../../../game/content/spots';
import { MAX_BOAT, canBuyBoat, canUpgradeRod, capOfBoat, rodStats } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { upgradeCost } from '../../../game/rules/balance';
import { fameRodBonusOf, powerOfLevel } from '../../../game/rules/stats';

/** 낚싯대 강화 전후 수치와 구매 가능 판정을 계산한다. */
export function selectRodUpgradePreview(game: GameState) {
  const currentBonus = fameRodBonusOf(game);
  return {
    cost: upgradeCost(game.rod),
    current: rodStats(game.rod),
    next: rodStats(game.rod + 1),
    /** 파워 — 해역 요구 파워와 견주는 값. 강화마다 오르는 축이라 바 시간(레벨 무관 고정) 대신 보인다 */
    power: { current: currentBonus.value, next: powerOfLevel(game.rod + 1) + currentBonus.bonus },
    /** 표시 분리 — 기본(레벨)과 가산(명성). 합계는 power와 같다 */
    powerBreakdown: { base: currentBonus.base, bonus: currentBonus.bonus },
    canUpgrade: canUpgradeRod(game),
  };
}

export type BoatPurchasePreview =
  | { kind: 'max'; boatName: string }
  | {
    kind: 'available';
    next: Boat;
    openedSpot: Spot | undefined;
    /** 지금 탄 배 이름. 맨발이면 null */
    currentName: string | null;
    currentSpeed: number | null;
    /** 현재 배(맨발이면 도보 상한)의 기본 가방 상한 — 구매 비교 표의 두 번째 축(래칫·길드 보너스 제외) */
    currentBagCap: number;
    check: ReturnType<typeof canBuyBoat>;
  };

/** 다음 배 또는 최고 배 상태와 구매 표시에 필요한 조건을 계산한다. */
export function selectBoatPurchasePreview(game: GameState): BoatPurchasePreview {
  if (game.boat >= MAX_BOAT) {
    return { kind: 'max', boatName: BOATS[MAX_BOAT - 1].name };
  }
  const next = BOATS[game.boat];
  return {
    kind: 'available',
    next,
    openedSpot: SPOTS.find(spot => spot.boatTier === next.tier),
    currentName: game.boat === 0 ? null : BOATS[game.boat - 1].name,
    currentSpeed: game.boat === 0 ? null : BOATS[game.boat - 1].speed,
    currentBagCap: capOfBoat(game.boat),
    check: canBuyBoat(game),
  };
}

export type LadderState = 'done' | 'current' | 'next' | 'locked';

export interface BoatLadderRow { boat: Boat; state: LadderState; openedSpot: Spot | undefined }

/** 배 사다리 — 가진 배는 done, 현재 배는 current, 바로 다음은 next, 그 뒤는 locked.
 *  맨발(0)은 사다리에 없다 — 첫 행이 next가 된다. */
export function selectBoatLadder(game: GameState): BoatLadderRow[] {
  return BOATS.map(boat => ({
    boat,
    openedSpot: SPOTS.find(spot => spot.boatTier === boat.tier),
    state: boat.tier < game.boat ? 'done'
      : boat.tier === game.boat ? 'current'
      : boat.tier === game.boat + 1 ? 'next' : 'locked',
  }));
}

export interface RodLadderRow {
  level: number;
  stats: ReturnType<typeof rodStats>;
  /** 해역 요구 파워와 견주는 값 */
  power: number;
  /** 그 레벨로 올리는 비용 */
  cost: number;
  state: LadderState;
}

/** 낚싯대 목록에 앞서 보이는 지난 단계 수 */
const ROD_LADDER_BEFORE = 2;
/** 낚싯대 목록의 행 수 — 상한이 없어 지난 단계 둘, 현재, 그 뒤 단계로 고정 길이만 자른다 */
const ROD_LADDER_ROWS = 7;

/** 낚싯대 단계 목록 — 현재 레벨 앞 두 단계부터 일곱 행. 1레벨 아래로는 내려가지 않고 그만큼 뒤를 더 보인다 */
export function selectRodLadder(game: GameState): RodLadderRow[] {
  const first = Math.max(1, game.rod - ROD_LADDER_BEFORE);
  const bonus = fameRodBonusOf(game).bonus;
  return Array.from({ length: ROD_LADDER_ROWS }, (_, i) => {
    const level = first + i;
    return {
      level, stats: rodStats(level), power: powerOfLevel(level) + bonus, cost: level > 1 ? upgradeCost(level - 1) : 0,
      state: level < game.rod ? 'done' : level === game.rod ? 'current' : level === game.rod + 1 ? 'next' : 'locked',
    };
  });
}

/** 배 구매 완료 토스트에 쓸 이름과 새로 열린 수역을 반환한다. */
export function selectBoatPurchaseResult(tier: number): {
  boatName: string;
  openedSpots: Spot[];
} {
  return {
    boatName: BOATS[tier - 1].name,
    openedSpots: SPOTS.filter(spot => spot.boatTier === tier),
  };
}
