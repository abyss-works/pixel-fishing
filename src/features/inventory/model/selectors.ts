// 게임 상태 셀렉터 — 파생 표시값의 단일 출처.
// useGame이 통째 game을 내려주는 동안은 호출부가 이 함수들로 파생값을 읽고,
// 나중에 외부 스토어로 옮기면 같은 함수가 구독 셀렉터가 된다.
// 게임 규칙 함수는 여기서 조합만 하고, 규칙 자체는 도메인 계층에서 관리한다.
import { autoLockPlan, sellableValue } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { achievementBonusesOf } from '../../../game/rules/achievements';
import { bagCapacityOf, createPlayerContext } from '../../../game/rules/effects';
import { selectSellLuck } from '../../fortune/model/fortune';
import { NO_GUILD_EFFECTS } from '../../../game/rules/guild';
import type { Stat } from '../../../game/rules/stats';
import { saleProceeds } from './catalog';
import { boatNameOf } from '../../../game/content/boats';
import { ARTIFACTS } from '../../../game/content/artifacts';
import type { Artifact } from '../../../game/content/artifacts';
import { fishNameOrFallback, zoneShortNameOrFallback } from '../../../game/content/catalogLabels';

export { fishNameOrFallback };

/** 가방 채움 경고 단계 — 이 비율(%) 이상이면 warn·danger */
export const BAG_WARN_PERCENT = 75;
export const BAG_DANGER_PERCENT = 95;

export type BagLevel = 'normal' | 'warn' | 'danger';
export interface BagStatus { count: number; cap: number; capStat: Stat; full: boolean; percent: number; level: BagLevel }

/** 가방 현황 — 수량·상한·비율(내림 정수 %)·경고 단계를 한 번에. 래칫 상한은 bagCapacityOf가 정한다.
 *  bagBonus는 서버가 알려 준 길드 가방 용량 보너스다(표시용, 판정은 서버가 한다). */
export function selectBagStatus(game: GameState, bagBonus = 0): BagStatus {
  const count = game.bag.length;
  const capStat = bagCapacityOf(
    createPlayerContext({
      state: game,
      guild: { ...NO_GUILD_EFFECTS, bag: bagBonus },
      now: '',
      achievements: achievementBonusesOf(game),
    }),
    count,
  );
  const cap = capStat.value;
  const percent = cap > 0 ? Math.floor(count / cap * 100) : 0;
  const level: BagLevel = percent >= BAG_DANGER_PERCENT ? 'danger'
    : percent >= BAG_WARN_PERCENT ? 'warn' : 'normal';
  return { count, cap, capStat, full: count >= cap, percent, level };
}

export interface BagOverview extends BagStatus {
  /** 판매로 받는 금액 - 잠기지 않은 개체의 기본가 합에 길드 판매가 보너스와 운 배율(돈 운의 날)을 적용한 내역 */
  sellable: Stat;
  /** 자동 잠금 계획 — 어종×폼별 최대만 잠그고 나머지 잠금은 푼다 */
  autoLock: { lock: string[]; unlock: string[] };
}

/** 가방 탭의 수량·상한(길드 보너스 포함)·판매 가치·자동 잠금 계획을 한 번에 제공한다. */
export function selectBagOverview(
  game: GameState, sellBonus: number, bagBonus = 0, now: string = new Date().toISOString(),
): BagOverview {
  const luck = selectSellLuck(game, now);
  return {
    ...selectBagStatus(game, bagBonus),
    sellable: saleProceeds(
      sellableValue(game), sellBonus, achievementBonusesOf(game).sellBonus,
      luck.mult, { fortuneBonus: luck.fortuneBonus, potions: luck.potions },
    ),
    autoLock: autoLockPlan(game.bag),
  };
}

/** 보유 유물 — 레지스트리(ARTIFACTS) 순서. 세이브의 소유 목록 순서는 획득 순이라 표시 기준으로 쓰지 않는다 */
export function selectOwnedArtifacts(game: Pick<GameState, 'artifacts'>): Artifact[] {
  const owned = new Set(game.artifacts);
  return ARTIFACTS.filter(a => owned.has(a.id));
}

export interface BagArtifactEntry {
  artifact: Artifact;
  owned: boolean;
  zoneName: string;
}

/** 가방 유물 목록 — 전체 유물을 레지스트리 순서로 내고 보유 여부와 구역명을 함께 돌려준다 */
export function selectBagArtifacts(game: Pick<GameState, 'artifacts'>): BagArtifactEntry[] {
  const owned = new Set(game.artifacts);
  return ARTIFACTS.map(artifact => ({
    artifact,
    owned: owned.has(artifact.id),
    zoneName: zoneShortNameOrFallback(artifact.zone),
  }));
}

/** 헤더 자원 바의 배와 낚싯대 - 배는 티어와 이름(맨발은 티어 0, 없음), 낚싯대는 레벨 */
export function selectGearSummary(game: Pick<GameState, 'boat' | 'rod'>) {
  return { boatTier: game.boat, boatName: boatNameOf(game.boat), rodLevel: game.rod };
}
