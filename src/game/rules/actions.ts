// 액션 리듀서 — 모든 상태 변경의 유일한 진입점 (서버 권위 v0.5.0)
// 서버 처리와 로컬 폴백은 같은 함수를 실행한다.
// 기존 게임 규칙 함수의 "조합만" 한다 — 규칙을 여기 새로 쓰지 않는다 (이중 구현 금지 원칙).
// 상대경로 .js 확장자 필수 — Node 순수 ESM 로더가 직접 import한다.
import {
  addCatch, buildCatchInfo, catchFameOf, makeInstance, migrate,
  redeemCoupon, rollCatchExtras, sellSelected, setLocked, applyAutoLock, applyCatchAutoLock, tryBuyBoat, tryUpgrade,
  overflowUids, release, instanceFish, formName, travel, applyRelief, moveExhibit,
  addItem, takeItem, nextDexRec, mutationWeightsOf, priceOf, pruneAutoLockedIds,
} from './logic.js';
import type { FastBagAccumulator, GameState, Judgment, CatchInfo, CatchExtras, DrawOptions, FishInstance, FormRecord, FormId, ReliefGrant, Fish, Coupon, CouponItem } from './logic.js';
import { fishById } from '../content/fish.js';
import { isKnownLocation } from '../content/places.js';
import {
  accrueSpeciesPity, clearDuelWound, drawNamedEncounter, recordDuelFailure, resolveSpeciesPity, settleSpeciesPity, speciesPityCandidates,
} from './pity.js';
import type { SpeciesPity } from './pity.js';
import { firstCatchTarget, settleFirstCatch } from './firstCatch.js';
import type { FirstCatch } from './firstCatch.js';
import { relativeIdleBoost } from './power.js';
import {
  applyEnergyGain, canCancelCook, canCook, canTransmuteEnergy, cookRefundOf, planOverflow, canEat, canExtractEnergy, canUseEnergy, energyGain, settleCooking,
  appliedSlots, isActiveSlot, maxBaitSlots, slotEffects, slotEndsAt, NO_COOK_EFFECTS,
} from './cooking.js';
import type { ActiveCookEffects, SlotAmplify } from './cooking.js';
import {
  ENERGY_ITEM_IDS, ENERGY_TRANSMUTE_RATIO, ENERGY_UNIT, recipeById, recipeCostStored, recipeWaitMs, transmuteTargetOf,
} from '../content/cooking.js';
import { itemStorageAmount } from '../content/itemCatalog.js';
import { potionById } from '../content/potions.js';
import { RARITY_ORDER } from '../content/rarity.js';
import type { RarityId } from '../content/rarity.js';
import { LEGACY_SNOWMAN_ITEMS } from '../content/wardrobe.js';
import { spotById } from '../content/spots.js';
import { bountyById } from '../content/bounties.js';
import { artifactById, artifactLevelCost, artifactOfNamed } from '../content/artifacts.js';
import { artifactLevelOf, commonWeightCutOf, epicWeightOf, extraCookChance, namedRewardOf, rareWeightOf } from './artifactLevel.js';
import { isTutorialId } from '../content/tutorials.js';
import type { SpotId } from '../content/spots.js';
import type { CatchValue } from '../content/catalog.js';
import type { LocationRef } from '../content/places.js';
import { canBuyBoat, canBuyHat, canBuyOutfit, canChangeClothes, canClaimAchievement, canClaimAllAchievements, canFish, canTravel, canUpgradeRod, canUsePotion, canWearBoatSkin, canWearCostume, canWearHat, canWearOutfit, encounterQuests } from './rules.js';
import { boatSkinById, costumeById, hatById, outfitById } from '../content/wardrobe.js';
import { ACHIEVEMENTS, achievementById } from '../content/achievements.js';
import { achievementBonusesOf, counterIncrementsForEvents, evaluateAchievements } from './achievements.js';
import { NO_ACHIEVEMENT_BONUSES, bagCapacityOf, createPlayerContext } from './effects.js';
import type { AchievementBonuses } from './effects.js';
import {
  canAbandonQuest, canAcceptQuest, canDeliverBounty, canExchangeArtifact, canLevelUpArtifact, canExhibit, canResolveChallenge,
} from './rules.js';
import type { RejectReason, BountyCtx } from './rules.js';
import { powerZones, rodAxes, rodPower } from './stats.js';
import type { PowerZone } from './stats.js';
import { checkNickname } from './nickname.js';
import { reduceDebug } from './debug.js';
import type { DevBountySnapshot } from './debug.js';
import { addGradeEffect, rollFish } from './logic.js';
import { JUDGMENT_MULT } from './balance.js';
import { gameDayOf, isNight, nightDepth } from './time.js';
import type { DayPhase } from './time.js';
import { NO_GUILD_EFFECTS } from './guild.js';
import type { GuildEffects } from './guild.js';
import { ensureFortune, totalLuckMultOf } from './fortune.js';
import { redZoneCenter, timingPos, verifyClaimedJudgment } from './timing.js';

export interface DebugStepInput {
  command: string;
  args?: Record<string, unknown>;
}

export type GameAction =
  | { type: 'catch'; spot: SpotId; judgment: Judgment; biteElapsed?: number; forceEncounter?: true; forcePhase?: DayPhase } // forceEncounter/forcePhase: 테스트용(서버가 비허용 시 떼어 낸다)
  | { type: 'sell'; uids: string[] }            // 판매 원자 단위 = 개체 (세이브 v8)
  | { type: 'upgradeRod' }
  | { type: 'buyBoat' }
  | { type: 'setLocked'; uids: string[]; locked: boolean }
  | { type: 'autoLock' }                        // 자동 잠금 — 계획은 서버가 현재 가방으로 계산한다
  | { type: 'setAutoLockOnCatch'; on: boolean } // 토글식 자동 잠금 설정 — 다음 포획부터 적용한다
  | { type: 'travel'; to: LocationRef }
  | { type: 'sendLetter'; text: string }
  | { type: 'redeemCoupon'; code: string }
  | { type: 'claimRelief'; code: string }       // 지원 코드 — 제재 소프트 랜딩
  | { type: 'claimMail'; id: number }           // 우편 골드 받기 — 받을 금액은 서버가 우편 표에서 주입한다
  | { type: 'debug'; command: string; args?: Record<string, unknown> } // 개발 도구 명령 — 운영 서버는 거부한다
  | { type: 'debugBatch'; steps: DebugStepInput[] }                  // 개발 도구 명령 일괄 실행 — 단일 트랜잭션으로 순서대로 적용한다
  | { type: 'debugSnapshot' }                                        // 개발 도구 스냅샷 저장용 수배 DB 행 읽기 — 운영 서버는 거부한다
  | { type: 'dismissBaitRefund' }                            // 미끼 환불 안내를 닫는다 — 영수증을 지운다
  | { type: 'extractEnergy'; uids: string[] }                // 기운 얻기 — 거점이나 가공 플랜트선에서 가방 개체를 등급별 기운으로 바꾼다
  | { type: 'setEnergyTarget'; spot: SpotId; on: boolean }   // 기운 얻기 기본 선택의 해역별 덮어쓰기 — 고른 값은 기본값과 같아도 남는다
  | { type: 'resetEnergyTargets' }                           // 덮어쓰기를 모두 지워 기본값으로 되돌린다
  | { type: 'cook'; recipe: string; count: number }          // 조리 시작 — 집 거점, 기운 즉시 차감, 추가 완성은 서버가 추첨한다
  | { type: 'cancelCook'; id: string }                       // 조리 취소 — 완성분 정산 뒤 미완성 수량 기운 100% 환급
  | { type: 'transmuteEnergy'; from: RarityId; count: number } // 기운 변환 — 하위 기운 10개 → 상위 기운 1개 정방향 변환
  | { type: 'eat'; item: string; replaceSlot?: 'bait' | 'bait2' } // 먹기(쓰기) — 가방의 완성 요리 하나를 슬롯에 넣는다. 위치 제한 없음
  | { type: 'usePotion'; id: string }                        // 비약 사용 — 가방의 비약 1개를 쓰고 오늘 게임 날짜 끝까지 지속한다
  | { type: 'boot'; buildId?: unknown }                      // 접속(부팅) 기록 — DAU 정본. 그날 첫 접속이면 운세를 굴려 고정한다
  | { type: 'setNickname'; nickname: unknown }     // 닉네임 변경 — 형태는 리듀서, 중복은 서버(DB)가 본다
  | { type: 'seeTutorial'; id: unknown }           // 튜토리얼 창을 봤다 — 같은 트리거에서 다시 뜨지 않게 남긴다
  | { type: 'wearCostume'; costume: unknown }       // 코스튬 입기 — null이면 벗는다, 보유 코스튬만
  | { type: 'wearBoatSkin'; boatSkin: unknown }     // 배 스킨 적용 — null이면 해제, 보유 스킨 + 배 1단계 이상만
  | { type: 'wearOutfit'; outfit: unknown }         // 의상 입기 — 기본 의상 또는 보유 의상, 비용 없음
  | { type: 'buyOutfit'; outfit: unknown }          // 의상 사기 — 골드 소모, 보유 의상에 더한다
  | { type: 'changeClothes'; shirt: unknown; pants: unknown } // 옷 색 바꾸기 — 팔레트 번호, 비용 없음
  | { type: 'buyHat'; hat: unknown }               // 모자 사기 — 골드 소모, 가진 모자에 더한다
  | { type: 'wearHat'; hat: unknown }               // 모자 쓰기 — null이면 벗는다
  | { type: 'acceptQuest'; questId: string; port: string } // 의뢰 수주 — 조건은 상태, 하루 한도와 수주 중 여부는 서버 주입 진실로
  | { type: 'deliverBounty'; questId: string }     // 의뢰 납품 — 완료 여부는 서버 주입, 보상은 리듀서가
  | { type: 'abandonQuest'; questId: string }      // 의뢰 포기 — 진행 중인 미완료 의뢰를 포기한다
  | { type: 'exchangeArtifact'; artifact: string } // 유물 교환 — 재료 1개 소모, 유물 영구 소유
  | { type: 'levelUpArtifact'; artifact: string } // 유물 레벨업 — 그 유물의 교환 재료를 레벨별 수만큼 쓰고 레벨을 하나 올린다
  | { type: 'exhibit'; uid: string; slot: number | null } // 전시대 — slot 번호면 진열, null이면 회수
  | { type: 'resolveChallenge'; questId: string; success: boolean; hits: number; misses: number }
  | { type: 'claimAchievement'; id: string }
  | { type: 'claimAllAchievements' }
  | { type: 'enterEventZone'; eventId?: string }
  | { type: 'leaveEventZone' }
  | { type: 'settleEventReward'; eventId?: string }
  | { type: 'startIdle'; spot: SpotId }
  | { type: 'stopIdle'; supportsSlice?: boolean }
  | { type: 'settleIdle'; keepActive?: boolean; supportsSlice?: boolean }
  | { type: 'import'; save: unknown };          // 이사 코드 불러오기 — 검증 없이 수입, 흔적만 남김

// 서버와 공유하는 화이트리스트 — Record가 유니온과의 완전 일치를 강제한다
// (액션 추가 시 여기 빠뜨리면 컴파일 에러 — 수동 이중 목록 드리프트 방지)
const ACTION_TYPE_MAP: Record<GameAction['type'], true> = {
  catch: true, sell: true, upgradeRod: true, buyBoat: true,
  setLocked: true, autoLock: true, setAutoLockOnCatch: true, travel: true, sendLetter: true, redeemCoupon: true,
  claimRelief: true, claimMail: true, debug: true, debugBatch: true, debugSnapshot: true, setNickname: true,
  dismissBaitRefund: true, extractEnergy: true, setEnergyTarget: true, resetEnergyTargets: true, cook: true, cancelCook: true, transmuteEnergy: true, eat: true, usePotion: true,
  boot: true, import: true,
  acceptQuest: true, deliverBounty: true, abandonQuest: true, exchangeArtifact: true, levelUpArtifact: true, exhibit: true, resolveChallenge: true,
  seeTutorial: true, wearCostume: true, wearBoatSkin: true, wearOutfit: true, buyOutfit: true, changeClothes: true, buyHat: true, wearHat: true,
  claimAchievement: true, claimAllAchievements: true,
  enterEventZone: true, leaveEventZone: true, settleEventReward: true,
  startIdle: true, stopIdle: true, settleIdle: true,
};
export const ACTION_TYPES = Object.keys(ACTION_TYPE_MAP) as GameAction['type'][];

export interface EventSettleGrant {
  eventId: string;
  gold: number;
  fame: number;
}

/** 주입 의존성 — 서버는 실난수/서버시각, 테스트는 목킹, 동적 쿠폰은 호출자가 DB에서 조회해 공급 */
export interface ActionDeps {
  rng: () => number;
  today: string;         // YYYY-MM-DD, 유저 체감 날짜(KST) — 도감 첫 조우일
  now: string;           // ISO datetime — 개체의 caughtAt
  newUid: () => string;  // 개체 uid 생성기 (서버/로컬 = crypto.randomUUID, 테스트는 결정적 목)
  dynamicCoupon?: Coupon | null;
  /** 지원 코드 자산 — 서버가 코드를 조회해 지급분을 공급하고, 소비는 서버가 저장 확정과 함께 한다. 로컬 dev엔 항상 없다 */
  relief?: ReliefGrant | null;
  /** 수배 DB 진실 — 서버가 오늘 클리어 횟수·수주 중 의뢰·완료 목록을 조회해 공급한다 (relief 선례).
   *  로컬 dev(LocalGameGateway)엔 항상 없다 — 오프라인 수주·납품 불가가 의도다. */
  bounty?: BountyCtx | null;
  /** 받을 우편 — 서버가 본인의 받지 않은 우편(골드·아이템·모자·의상·코스튬·배 스킨 첨부)을 조회해 공급한다. 로컬 dev엔 항상 없다 */
  mail?: { id: number; gold: number; items?: readonly { id: string; qty: number }[]; hats?: readonly string[]; outfits?: readonly string[]; costumes?: readonly string[]; boatSkins?: readonly string[] } | null;
  /** 길드 보너스 효과 — 서버가 소속 길드의 보너스 단계로 계산해 공급한다. 로컬 dev엔 길드가 없어 항상 없다 */
  guild?: GuildEffects | null;
  /** 라이브 이벤트 활성·정산 진실 — 서버가 DB에서 조회해 공급한다. 로컬 dev엔 없다 */
  event?: { championshipActive: boolean; settle?: EventSettleGrant | null } | null;
  /** 계정을 연결하지 않은 익명 계정인가 - 서버가 공급한다. 게스트는 가방 초과 때 기운을 얻지 않고 놓아준다 */
  guest?: boolean;
  /** 서버가 계정별로 계산해 공급하는 추첨 보정 최종 배수. 없으면 중립(1)이다 */
  integrityModifier?: number;
  /** 수동 캐치 시 빨간 존 중심 계산에 쓰는 시드 — 주어지면 catch 이벤트에 redPos/redWidth를 기록한다 */
  redZoneSeed?: string;
}

// 클라 연출용 부가 결과 — HTTP 경계를 넘으므로 직렬화 가능해야 한다 (Fish 객체 대신 id)
export type ActionResult =
  /** released = 이 캐치로 가방이 넘쳐 놓아준 개체들. 유저에게 반드시 알려야 한다.
   *  extracted·energy = 가공 플랜트선이 넘친 개체를 기운으로 바꾼 개체들과 얻은 등급별 기운(저장 단위). 없으면 생략한다
   *  bountyProgressed = 서버에서 일반 의뢰 진행도가 실제로 올랐을 때만 true. 없으면 생략한다
   *  guildUpdated = 서버에서 길드 기여도·항해일지 등 길드 상태가 실제로 갱신됐을 때만 true. 없으면 생략한다 */
  | { type: 'catch'; fishId: string; uid: string; info: CatchInfo; released: ReleasedFish[]; extracted?: ReleasedFish[];
      energy?: Record<RarityId, number>; ticket?: string; bountyProgressed?: true; guildUpdated?: true;
      value?: CatchValue; hatsGranted?: string[]; eventDexCompleted?: ('normal' | 'variant')[]; isPersonalBest?: boolean }
  | { type: 'sell'; gold: number; guildUpdated?: true }
  | { type: 'coupon'; gold: number; items?: readonly CouponItem[]; desc: string }
  | { type: 'mail'; gold: number; items?: readonly { id: string; qty: number }[]; hats?: readonly string[]; outfits?: readonly string[]; costumes?: readonly string[]; boatSkins?: readonly string[] }
  /** energy = 이번 기운 얻기로 얻은 등급별 기운(저장 단위) */
  | { type: 'extract'; energy: Record<RarityId, number> }
  /** 조리 취소 결과 — 취소된 레시피·수량과 등급별 환급 기운(저장 단위) */
  | { type: 'cancelCook'; recipe: string; count: number; refund: Record<RarityId, number> }
  /** 기운 변환 결과 — 소모·획득 기운(저장 단위) */
  | { type: 'transmuteEnergy'; from: RarityId; to: RarityId; count: number; spent: number; gained: number }
  /** schoolDay = 현재 대양 어군 배치 날짜(게임 날짜, KST 06:00 경계) — 시계의 정본은 서버다 */
  | { type: 'boot'; schoolDay: string }
  /** claimAllAchievements 확정 — 받은 골드 합계와 모자 id 목록. 클라가 이 값으로 수령 문구를 만든다
   *  (단건 claimAchievement는 로컬 업적 정의(def.reward)로 만들 수 있어 결과를 싣지 않는다) */
  | { type: 'claimAllAchievements'; gold: number; hats: string[] }
  | { type: 'eventSettle'; eventId: string; gold: number; fame: number }
  | { type: 'idleSettled'; catches: number; settledMs?: number; summary?: unknown; bountyProgressed?: true; guildUpdated?: true; hasMore?: boolean; locked?: boolean }
  | { type: 'debugSnapshot'; bounty: DevBountySnapshot }
  | { type: 'none'; guildUpdated?: true };

/** 와이어 델타 — 서버가 계산한 상태 변화의 베껴적기.
 *  규칙 판단은 포함하지 않는다: 클라는 이 값을 "적용"만 하고, 다음 액션의 판정은
 *  서버가 DB 진실에서 다시 계산한다. devtools로 캐시를 뜯어고쳐도 다음 액션·새로고침에
 *  정상화되므로 변조 통로가 새로 생기지 않는다 (서버는 클라 상태를 입력으로 받지 않는다).
 *  HTTP 경계를 넘으므로 직렬화 가능해야 한다 (ActionResult와 같은 계약). */
export interface StatePatch {
  /** 커밋된 saves_current.nextVersion — 적용 후 캐시 버전이 된다 */
  version: number;
  /** 읽은 saves_current.version — 캐시 버전과 다르면 순서가 어긋난 것이므로 버린다.
   *  연속 액션이 역순 도착해도 골드·가방이 과거값에 고착되지 않는 장치다. */
  baseVersion: number;
  /** bag/exhibit/dex와 어종 천장 진척을 뺀 나머지 — 통째 교체 (액션당 수백B).
   *  어종 천장과 첫 경험 보장 진척은 화면에 쓰지 않고 서버 blob에만 있으면 되므로 보내지 않는다(클라는 이전 값을 유지).
   *  네임드 천장 상태는 조우 창이 그날의 상처(결투 체력 감소)를 그려야 해서 보낸다 */
  scalars: Omit<GameState, 'v' | 'bag' | 'exhibit' | 'dex' | 'pity' | 'firstCatch'>;
  /** bag/exhibit/dex 변경분 — diffWrites가 뽑은 것과 동일한 형태 */
  writes: StateWrites;
}

/** 풀 상태에서 스칼라 분리 — 서버 응답용. bag/exhibit/dex는 writes로 간다 */
export function pickScalars(state: GameState): StatePatch['scalars'] {
  const { v: _v, bag: _b, exhibit: _e, dex: _d, pity: _p, firstCatch: _f, ...rest } = state;
  return rest;
}

/** 델타 적용 — diffWrites의 역연산. 순서 보장:
 *  bag = (prev 순서 − 제거 − 전시이동) + (추가분 writes 순서대로) + (전시→가방 이동분).
 *  addCatch가 맨 뒤에 붙이고 release/sell이 걸러내기만 하므로 서버 순서와 일치한다.
 *  전시대는 슬롯 인덱스로 재조립한다 (희소는 희소대로 — forEach는 빈 칸을 건너뛴다).
 *  도감은 바뀐 종×폼만 절대값 교체한다. 대상 부재(제거·이동·잠금 uid가 캐시에 없음)는
 *  무시한다 — 버전 어긋남이 있어도 크래시 대신 다음 풀재동기가 메운다. */
export function applyPatch(prev: GameState, patch: StatePatch): GameState {
  const removed = new Set(patch.writes.instancesRemoved);
  const movedTo = new Map(patch.writes.instancesMoved.map(m => [m.uid, m.slot]));
  const lockedTo = new Map(patch.writes.instancesLocked.map(l => [l.uid, l.locked]));
  const withLock = (inst: FishInstance): FishInstance => {
    const locked = lockedTo.get(inst.uid);
    return locked === undefined || locked === inst.locked ? inst : { ...inst, locked };
  };
  const bag: FishInstance[] = [];
  for (const inst of prev.bag) {
    if (removed.has(inst.uid)) continue;
    const slot = movedTo.get(inst.uid);
    if (slot !== undefined && slot !== null) continue; // 가방 → 전시장 이동
    bag.push(withLock(inst));
  }
  // 전시 → 가방 이동분 (현재 전시 액션은 없어 항상 빈 집합이나, 계약상 보장한다)
  for (const inst of prev.exhibit) {
    if (!inst) continue;
    if (removed.has(inst.uid)) continue;
    if (movedTo.get(inst.uid) === null) bag.push(withLock(inst));
  }
  for (const { inst, slot } of patch.writes.instancesAdded) {
    if (slot === null || slot === undefined) bag.push(withLock(inst));
  }
  const exhibit: FishInstance[] = [];
  const putExhibit = (inst: FishInstance, slot: number): void => {
    exhibit[slot] = withLock(inst);
  };
  prev.exhibit.forEach((inst, i) => {
    if (!inst || removed.has(inst.uid)) return;
    const slot = movedTo.get(inst.uid);
    if (slot === null) return; // 전시장 → 가방 이동 (위에서 처리)
    if (slot === undefined && movedTo.has(inst.uid)) return; // 도달 불가 방어
    putExhibit(inst, slot ?? i);
  });
  for (const { inst, slot } of patch.writes.instancesAdded) {
    if (slot !== null && slot !== undefined) putExhibit(inst, slot);
  }
  for (const { uid, slot } of patch.writes.instancesMoved) {
    if (slot === null || slot === undefined) continue;
    const fromBag = prev.bag.find(i => i.uid === uid);
    const fromExhibit = prev.exhibit.find(i => i?.uid === uid);
    const src = fromBag ?? fromExhibit;
    if (src) putExhibit(src, slot);
  }
  const dex: GameState['dex'] = { ...prev.dex };
  for (const { fishId, form } of patch.writes.recordsRemoved ?? []) {
    if (!dex[fishId]) continue;
    const { [form]: _gone, ...rest } = dex[fishId];
    if (Object.keys(rest).length === 0) delete dex[fishId];
    else dex[fishId] = rest;
  }
  for (const { fishId, form, rec } of patch.writes.records) {
    dex[fishId] = { ...dex[fishId], [form]: { ...rec } };
  }
  return { ...prev, ...patch.scalars, v: prev.v, bag, exhibit, dex };
}
export const LETTER_MAX = 1000;

/** 놓아준 개체의 표시용 요약 — HTTP 경계를 넘으므로 Fish 객체 대신 이름만 */
export interface ReleasedFish { uid: string; name: string }

/** 감사/집계 스트림(events 테이블)에 남길 레코드 — 랭킹·업적의 정본 (v0.6+) */
export interface GameEvent { type: string; payload: Record<string, unknown> }

/** 정규화 저장을 위한 변경분 — 서버가 "무엇이 바뀌었나"를 알아야 테이블에 흩어 쓴다.
    리듀서 본문은 이걸 만들지 않는다: 전후 상태를 비교해 파생한다(케이스마다 손으로 채우면
    새 액션에서 빠뜨린다). saves_current는 어차피 낙관 락으로 통째 갱신하므로 델타가 없다. */
export interface StateWrites {
  instancesAdded: { inst: FishInstance; slot: number | null }[];
  instancesRemoved: string[];                              // uid
  instancesMoved: { uid: string; slot: number | null }[];  // 가방 ↔ 전시
  instancesLocked: { uid: string; locked: boolean }[];      // 잠금 토글
  records: { fishId: string; form: FormId; rec: FormRecord }[];
  recordsRemoved?: { fishId: string; form: FormId }[];
}

export type ApplyOutcome =
  | { ok: true; state: GameState; result: ActionResult; events: GameEvent[]; writes: StateWrites }
  // 거부 사유는 타입이 있다  — 유저 문구는 REJECT_TEXT가 단일 근원
  | { ok: false; error: RejectReason };

/** 개체 → 슬롯 색인. 가방은 slot null, 전시대는 배열 인덱스가 곧 슬롯 번호다. */
function slotIndex(s: GameState): Map<string, { inst: FishInstance; slot: number | null }> {
  const m = new Map<string, { inst: FishInstance; slot: number | null }>();
  for (const inst of s.bag) m.set(inst.uid, { inst, slot: null });
  s.exhibit.forEach((inst, i) => m.set(inst.uid, { inst, slot: i }));
  return m;
}

/** 전후 비교로 변경분을 뽑는다 — 새 액션이 추가돼도 자동으로 잡힌다 */
export function diffWrites(prev: GameState, next: GameState): StateWrites {
  const before = slotIndex(prev), after = slotIndex(next);
  const w: StateWrites = {
    instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [],
  };

  for (const [uid, cur] of after) {
    const old = before.get(uid);
    if (!old) { w.instancesAdded.push(cur); continue; }
    if (old.slot !== cur.slot) w.instancesMoved.push({ uid, slot: cur.slot });
    if (old.inst.locked !== cur.inst.locked) w.instancesLocked.push({ uid, locked: cur.inst.locked });
  }
  for (const uid of before.keys()) if (!after.has(uid)) w.instancesRemoved.push(uid);

  // 도감은 종×폼 단위로 바뀐 행만 — 절대값이라 실패해도 다음 캐치가 자가 치유한다
  const recordsRemoved: { fishId: string; form: FormId }[] = [];
  for (const [fishId, forms] of Object.entries(prev.dex)) {
    for (const [form, old] of Object.entries(forms)) {
      if (!old || old.count <= 0) continue;
      const cur = next.dex[fishId]?.[form as FormId];
      if (!cur || cur.count <= 0) {
        recordsRemoved.push({ fishId, form: form as FormId });
      }
    }
  }
  if (recordsRemoved.length > 0) w.recordsRemoved = recordsRemoved;
  for (const [fishId, forms] of Object.entries(next.dex)) {
    for (const [form, rec] of Object.entries(forms)) {
      if (!rec) continue;
      const old = prev.dex[fishId]?.[form as FormId];
      if (!old || old.count !== rec.count || old.maxSize !== rec.maxSize || old.first !== rec.first) {
        w.records.push({ fishId, form: form as FormId, rec });
      }
    }
  }
  return w;
}

function shouldSkipAchievementEval(action: GameAction): boolean {
  if (action.type === 'debug') {
    return action.command === 'achievement.evaluate'
      || (action.command === 'achievement.resetCounters' && action.args?.resetAchievements === true);
  }
  if (action.type === 'debugBatch') {
    let suppress = false;
    for (const step of action.steps) {
      if (step.command === 'achievement.evaluate'
          || (step.command === 'achievement.resetCounters' && step.args?.resetAchievements === true)) {
        suppress = true;
      } else if (step.command === 'dex.completeZone' || step.command === 'dex.fill'
          || step.command === 'named.unlock' || step.command === 'artifact.set'
          || step.command === 'achievement.setCounter' || step.command === 'snapshot.restore') {
        suppress = false;
      }
    }
    return suppress;
  }
  return action.type === 'debugSnapshot';
}

export interface ApplyActionOptions {
  skipDiffWrites?: boolean;
  skipAchievementEval?: boolean;
  achievementBonuses?: AchievementBonuses;
  /** 일괄 정산 중 가방 복사·선형 스캔을 생략하는 증분 최소 힙 누산기. 호출자가 루프 종료 후 toArray()로 가방을 실체화한다 */
  bagAccumulator?: FastBagAccumulator;
}

const EMPTY_WRITES: StateWrites = {
  instancesAdded: [],
  instancesRemoved: [],
  instancesMoved: [],
  instancesLocked: [],
  records: [],
};

export function applyAction(
  state: GameState,
  action: GameAction,
  deps: ActionDeps,
  opts?: ApplyActionOptions,
): ApplyOutcome {
  const out = reduce(state, action, deps, opts?.achievementBonuses, opts?.bagAccumulator);
  if (!out.ok) return out;
  const inc = counterIncrementsForEvents(out.events);
  let nextState = out.state;
  const incEntries = Object.entries(inc).filter(([, v]) => v !== undefined) as [string, number][];
  if (incEntries.length > 0) {
    const counters = { ...nextState.achievementCounters };
    for (const [k, v] of incEntries) counters[k] = (counters[k] ?? 0) + v;
    nextState = { ...nextState, achievementCounters: counters };
  }
  let events = out.events;
  if (!opts?.skipAchievementEval && !shouldSkipAchievementEval(action)) {
    const evaluated = evaluateAchievements(nextState);
    if (evaluated.newlyClaimable.length > 0) {
      nextState = { ...nextState, achievements: evaluated.achievements };
      events = [
        ...out.events,
        ...evaluated.newlyClaimable.map(id => ({ type: 'unlockAchievement', payload: { id } })),
      ];
    }
  }
  const writes = opts?.skipDiffWrites ? EMPTY_WRITES : diffWrites(state, nextState);
  return { ok: true, state: nextState, result: out.result, events, writes };
}

type ReduceOutcome =
  | { ok: true; state: GameState; result: ActionResult; events: GameEvent[] }
  | { ok: false; error: RejectReason };

/** 추첨 준비 — 판정 강등·시간대를 한 곳에서 계산한다.
 *  리듀서 catch와 서버 fast path가 공유하는 단일 진실원.
 *  pz는 호출자가 이미 계산한 값을 넘긴다 (재계산 없음). */
export interface CatchDraw {
  judgment: Judgment;
  /** 시간대와 등급 가중치 보너스(요리 슬롯)를 담은 추첨 옵션 */
  phaseOpts: DrawOptions & { phase: DayPhase };
  /** 이 캐치에 적용하는 요리 슬롯 효과 — 돌연변이 가중은 drawCatch가, 네임드 조우 가중은 namedWeightBonus가 쓴다 */
  cook: ActiveCookEffects;
}
export function prepareCatchDraw(
  state: Pick<GameState, 'slots'>, claimed: Judgment, now: string, pz: PowerZone,
  forcePhase?: DayPhase,
  amplify?: SlotAmplify,
): CatchDraw {
  // 파워 게이트 백스톱 — 클라 주장을 존이 허용하는 최고 등급으로 내린다: PERFECT→GOOD→NORMAL.
  let judgment = claimed;
  if (judgment === 'perfect' && pz.red <= 0) judgment = pz.yellow > 0 ? 'good' : 'normal';
  else if (judgment === 'good' && pz.yellow <= 0) judgment = 'normal';
  // 요리 슬롯 효과 — 서버 시각(now)으로 적용 여부를 정한다. 방치와 수동의 구분은 주장 판정으로 하며 강등으로 바뀌지 않는다.
  const cook = slotEffects(state, now, claimed, amplify);
  // 시간대 — 판정은 서버(액션 시각)라 클라가 시각을 주장할 수 없다 (게임 시계).
  // 개발 도구 forcePhase가 허용되면 요청 단위로 낮/밤을 전환한다. 밤 어종 출현 미끼는 낮에도 밤 풀을 쓴다.
  const nightNow = forcePhase ? forcePhase === 'night' : isNight(now);
  const phase: DayPhase = nightNow || cook.nightUnlock ? 'night' : 'day';
  let phaseOpts: DrawOptions & { phase: DayPhase } = phase === 'night'
    ? { phase, nightDepth: cook.nightUnlock || forcePhase === 'night' ? 1 : nightDepth(now) }
    : { phase };
  for (const [grade, bonus] of Object.entries(cook.rarityWeight) as [RarityId, number][]) {
    phaseOpts = addGradeEffect(phaseOpts, grade, bonus);
  }
  return { judgment, phaseOpts, cook };
}

/** 네임드 조우 가중치에 더하는 비율 — 길드 보너스, 요리 슬롯(도시락 증폭 반영), 업적 누적 보너스의 합. 리듀서와 서버 fast path가 같이 쓴다 */
export function namedWeightBonus(
  state: Pick<GameState, 'slots'>,
  judgment: Judgment,
  now: string,
  guild: GuildEffects = NO_GUILD_EFFECTS,
  achievements: AchievementBonuses = NO_ACHIEVEMENT_BONUSES,
): number {
  const cookNamed = slotEffects(state, now, judgment, { bait: achievements.baitAmplify, lunch: achievements.lunchAmplify }).namedWeight;
  return guild.named + cookNamed + achievements.namedWeight;
}

/** 일반 등급 가중치에 걸리는 기본 규칙 배수 — 보너스 효과는 포함하지 않는다.
 *  judgment는 나누는 판정 배수(수동: JUDGMENT_MULT, 방치: 1), idle은 방치 기준(수동: 1), penalty는 파워 미달 벌점,
 *  total은 실제 곱해지는 값 idle × penalty ÷ judgment다. 표시는 이 값을 읽어 실제 적용값과 맞춘다. */
export interface CommonWeightMultiplier { judgment: number; idle: number; penalty: number; total: number }
export function commonWeightMultiplier(
  judgment: Judgment, power: number, spot: SpotId, pzMult: number,
): CommonWeightMultiplier {
  const divisor = judgment === 'auto' ? 1 : JUDGMENT_MULT[judgment];
  const idle = judgment === 'auto' ? relativeIdleBoost(power, spot) : 1;
  return { judgment: divisor, idle, penalty: pzMult, total: idle * pzMult / divisor };
}

/** 추첨 다이얼 — auto는 해역 요구 파워 대비 방치 배수, 수동은 판정 배수.
 *  추첨(rollCatchFish)과 천장 누적(accrueSpeciesPity)이 같은 다이얼을 쓴다. */
export function catchDrawOptions(
  judgment: Judgment, power: number, spot: SpotId,
  pzMult: number, phaseOpts: DrawOptions & { phase: DayPhase },
): DrawOptions & { phase: DayPhase; rareMult: number; commonMult: number } {
  const m = commonWeightMultiplier(judgment, power, spot, pzMult);
  return { ...phaseOpts, rareMult: m.judgment, commonMult: m.idle * m.penalty };
}

/** 추첨 실행 — 호출 순서 고정: 추첨 → 부가 롤 (구 클라와 동일한 rng 소비 순서). */
export function rollCatchFish(
  spot: SpotId, judgment: Judgment, power: number,
  pzMult: number, rng: () => number, phaseOpts: DrawOptions & { phase: DayPhase },
): Fish {
  const o = catchDrawOptions(judgment, power, spot, pzMult, phaseOpts);
  return rollFish(spot, o.rareMult, rng, o.commonMult, o);
}

/** 캐치의 어종 결정 — 첫 경험 보장 대상이 있으면 그 어종(일반 폼), 어종 천장이 확정한 대상이 있으면 그 어종(일반 폼),
 *  없으면 통상 추첨. 보장 캐치와 천장 캐치는 크기는 정상 추첨하고 폼만 일반으로 고정하며,
 *  어종 천장의 누적과 정산은 그대로 거친다.
 *  보장 어종을 고르는 rng 한 번이 통상 추첨 자리를 대신한다(추첨 → 부가 롤 순서).
 *  리듀서 catch와 서버 fast path가 공유한다 — 소유 여부(ownsNormal)와 길드 효과만 호출자가 공급한다.
 *  요리 슬롯의 돌연변이 가중(cook)은 유물과 합산해 폼 가중치를 정한다(등급 가중은 prepareCatchDraw가 추첨 옵션에 얹는다).
 *  길드 효과는 여기서 한 번만 얹는다 — 일반 등급 가중치 효과(−합, 미끼 등 같은 등급 효과와 합산)와 돌연변이 확률 퍼센트포인트. 천장 누적도
 *  같은 다이얼·폼 확률을 써서 실제 확률을 쌓는다. */
export function drawCatch(
  state: Pick<GameState, 'pity' | 'artifacts' | 'artifactLevels' | 'firstCatch'>, spot: SpotId, judgment: Judgment, power: number,
  pzMult: number, rng: () => number, basePhaseOpts: DrawOptions & { phase: DayPhase },
  ownsNormal: (fishId: string) => boolean, guild: GuildEffects = NO_GUILD_EFFECTS, cook: ActiveCookEffects = NO_COOK_EFFECTS,
  achievements: AchievementBonuses = NO_ACHIEVEMENT_BONUSES,
): { fish: Fish; extras: CatchExtras; pity: SpeciesPity; firstCatch: FirstCatch; byCeiling: boolean } {
  const commonCut = guild.rare + commonWeightCutOf(state, achievements.artifactBoost);
  let phaseOpts = commonCut > 0 ? addGradeEffect(basePhaseOpts, 'common', -commonCut) : basePhaseOpts;
  if (achievements.rareWeight > 0) {
    for (const r of ['rare', 'epic', 'legendary'] as const) {
      phaseOpts = addGradeEffect(phaseOpts, r, achievements.rareWeight);
    }
  }
  if (achievements.epicWeight > 0) {
    for (const r of ['epic', 'legendary'] as const) {
      phaseOpts = addGradeEffect(phaseOpts, r, achievements.epicWeight);
    }
  }
  if (achievements.legendaryWeight > 0) {
    phaseOpts = addGradeEffect(phaseOpts, 'legendary', achievements.legendaryWeight);
  }
  const artifactRare = rareWeightOf(state, achievements.artifactBoost);
  if (artifactRare > 0) {
    for (const r of ['rare', 'epic', 'legendary'] as const) {
      phaseOpts = addGradeEffect(phaseOpts, r, artifactRare);
    }
  }
  const artifactEpic = epicWeightOf(state, achievements.artifactBoost);
  if (artifactEpic > 0) {
    for (const r of ['epic', 'legendary'] as const) {
      phaseOpts = addGradeEffect(phaseOpts, r, artifactEpic);
    }
  }
  if (achievements.nightWeight > 0) {
    phaseOpts = { ...phaseOpts, nightWeightBonus: (phaseOpts.nightWeightBonus ?? 0) + achievements.nightWeight };
  }
  const candidates = speciesPityCandidates(state.pity, spot, phaseOpts);
  const resolved = resolveSpeciesPity(state.pity, candidates, ownsNormal);
  const target = resolved.target ? fishById(resolved.target) : undefined;
  const guaranteed = firstCatchTarget(state.firstCatch, spot, phaseOpts.phase, ownsNormal, rng);
  const fish = guaranteed ?? target ?? rollCatchFish(spot, judgment, power, pzMult, rng, phaseOpts);
  const pityFixed = !guaranteed && target !== undefined;
  const mutationMult = Math.round(cook.mutationMult * (basePhaseOpts.mutationLuck ?? 1) * 1e9) / 1e9;
  const forms = mutationWeightsOf(
    state, spot, cook.mutationWeight, achievements.mutationWeight, 1 + achievements.artifactBoost, guild.mutation,
    mutationMult,
  );
  const extras = rollCatchExtras(fish, rng, (guaranteed !== null || pityFixed) ? { normal: 1, variant: 0 } : forms);
  const opts = catchDrawOptions(judgment, power, spot, pzMult, phaseOpts);
  const accrued = accrueSpeciesPity(resolved.pity, spot, opts, forms.normal / (forms.normal + forms.variant));
  const ownsAfter = (id: string) => ownsNormal(id) || (id === fish.id && extras.form === 'normal');
  return {
    fish, extras, pity: settleSpeciesPity(accrued, fish.id, extras.form),
    firstCatch: settleFirstCatch(state.firstCatch, spot, ownsAfter), byCeiling: pityFixed,
  };
}

function debugEventPayload(command: string, args: Record<string, unknown>, next: GameState): Record<string, unknown> {
  return command === 'snapshot.restore'
    ? {
      command,
      bagCount: next.bag.length,
      exhibitCount: next.exhibit.filter(Boolean).length,
      dexCount: Object.keys(next.dex).length,
    }
    : { command, args };
}

function reduce(
  state: GameState,
  action: GameAction,
  deps: ActionDeps,
  precomputedAchievementBonuses?: AchievementBonuses,
  bagAccumulator?: FastBagAccumulator,
): ReduceOutcome {
  switch (action.type) {
    case 'catch': {
      // 이벤트 전용 구역 어획은 이벤트 전용 경로가 처리한다
      if (action.spot === 'championship') return { ok: false, error: 'event-inactive' };
      // 서버가 게이트를 재검증한다 — 클라 사전 체크(UX용)와 별개 (R5b)
      const gate = canFish(state, action.spot);
      if (!gate.ok) return { ok: false, error: gate.reason };
      // 오늘의 운세 — 하루 첫 판정에서 굴려 그 게임 날짜에 고정한다. 같은 날짜면
      // 이미 굴린 운세를 그대로 쓴다(불변 — rng를 쓰지 않는다)
      state = ensureFortune(state, deps.now, deps.rng);
      // 네임드 조우 — 통상 추첨과 병행한다. 명중해도 이번 캐치는 그대로 진행하고
      // 도전권 발급 이벤트만 덧붙인다 (낚시 중단 없음). 발급 행 기록은
      // 서버가 이벤트를 보고 bounty_tickets에 쓴다.
      // 네임드 조우 천장도 여기서 센다(drawNamedEncounter) — 진척은 상태에 남는다.
      const guild = deps.guild ?? NO_GUILD_EFFECTS;
      const achBonuses = precomputedAchievementBonuses ?? achievementBonusesOf(state);
      const integrity = typeof deps.integrityModifier === 'number' && Number.isFinite(deps.integrityModifier) && deps.integrityModifier > 0
        ? deps.integrityModifier
        : 1;
      // 파워 게이트(서버 권위 백스톱)·요리 슬롯 효과·시간대 — prepareCatchDraw가 단일 계산한다(rng를 쓰지 않는다).
      const pz = powerZones(state, action.spot);
      const { judgment, phaseOpts, cook } = prepareCatchDraw(
        state, action.judgment, deps.now, pz, action.forcePhase,
        { bait: achBonuses.baitAmplify, lunch: achBonuses.lunchAmplify },
      );
      const named = drawNamedEncounter(state.namedPity, encounterQuests(deps.bounty), action.spot, deps.now,
        deps.rng, action.forceEncounter === true, namedWeightBonus(state, action.judgment, deps.now, guild, achBonuses),
        totalLuckMultOf(state, deps.now, 'named') * integrity);
      const namedHit = named.quest;
      const ticketEvents: GameEvent[] = namedHit
        ? [{ type: 'ticket', payload: { questId: namedHit.id, ...(named.byCeiling ? { pity: true } : {}) } }]
        : [];
      const ticketResult = namedHit ? { ticket: namedHit.id } : {};
      // 호출 순서 고정: 추첨 → 부가 롤 — 구 클라이언트(Field)와 동일한 rng 소비 순서.
      // 어종 천장의 소유 판정은 리듀서가 가진 도감으로 한다.
      const drawn = drawCatch(state, action.spot, judgment, rodPower(state), pz.mult, deps.rng,
        {
          ...phaseOpts,
          rarityLuck: totalLuckMultOf(state, deps.now, 'rarity') * integrity,
          legendaryLuck: totalLuckMultOf(state, deps.now, 'legendary') * integrity,
          nightLuck: totalLuckMultOf(state, deps.now, 'night'),
          mutationLuck: totalLuckMultOf(state, deps.now, 'mutation') * integrity,
        },
        id => (state.dex[id]?.normal?.count ?? 0) > 0, guild, cook, achBonuses);
      const { fish, extras } = drawn;
      // NEW 판정은 폼별 — 변이는 별개 개체 (v0.3.3)
      const isNew = (state.dex[fish.id]?.[extras.form]?.count ?? 0) === 0;
      const info = buildCatchInfo(fish, extras, isNew, totalLuckMultOf(state, deps.now, 'bigCatch') * integrity);
      const rawInst = makeInstance(fish, extras, {
        uid: deps.newUid(), now: deps.now, spot: action.spot, judgment,
      });
      // 토글식 자동 잠금은 가방 초과(방생·자동 기운 얻기)보다 먼저 적용한다 — 새 잠금 개체는 보호되고,
      // 방금 잠금이 풀린 기존 자동 잠금 개체는 초과 후보에 들어간다.
      const fameLuck = totalLuckMultOf(state, deps.now, 'fame');
      const gainedFame = catchFameOf(fish, fameLuck);
      const ctx = createPlayerContext({ state, guild, now: deps.now, achievements: achBonuses });
      const prevRec = state.dex[fish.id]?.[extras.form];

      let inst: FishInstance;
      let gone: FishInstance[];
      let taken: FishInstance[];
      let plan: ReturnType<typeof planOverflow>;
      let afterOverflow: GameState;

      if (bagAccumulator) {
        const decision = bagAccumulator.applyCatchAutoLock(state.autoLockOnCatch, state.autoLockedIds, rawInst);
        inst = decision.inst;
        const cap = bagCapacityOf(ctx, bagAccumulator.size).value;
        const evicted = bagAccumulator.pushAndTrim(inst, cap);
        plan = evicted.length > 0
          ? planOverflow(
            { boat: state.boat, energyTargets: state.energyTargets, bag: evicted },
            evicted.map(e => e.uid),
            deps.guest === true,
            achBonuses.energyYield,
            totalLuckMultOf(state, deps.now, 'energy'),
          )
          : { released: [] as string[], gain: { uids: [] as string[], byGrade: { common: 0, rare: 0, epic: 0, legendary: 0 } as Record<RarityId, number> } };
        if (evicted.length === 1) {
          gone = plan.released.length === 1 ? evicted : [];
          taken = plan.gain.uids.length === 1 ? evicted : [];
        } else if (evicted.length > 1) {
          const evictedByUid = new Map(evicted.map(e => [e.uid, e]));
          gone = plan.released.map(uid => evictedByUid.get(uid)!);
          taken = plan.gain.uids.map(uid => evictedByUid.get(uid)!);
        } else {
          gone = [];
          taken = [];
        }
        let nextAutoLocked = decision.autoLockedIds;
        if (evicted.length > 0) {
          const evictedSet = new Set(evicted.map(e => e.uid));
          for (const v of Object.values(nextAutoLocked)) {
            if (evictedSet.has(v)) {
              nextAutoLocked = pruneAutoLockedIds(nextAutoLocked, evictedSet);
              break;
            }
          }
        }
        const rec = nextDexRec(prevRec, inst.size, deps.today);
        afterOverflow = {
          ...state,
          dex: { ...state.dex, [inst.fishId]: { ...state.dex[inst.fishId], [inst.form]: rec } },
          fame: state.fame + gainedFame,
          autoLockedIds: nextAutoLocked,
        };
        if (plan.gain.uids.length > 0) {
          for (const r of RARITY_ORDER) afterOverflow = addItem(afterOverflow, ENERGY_ITEM_IDS[r], plan.gain.byGrade[r]);
        }
      } else {
        const autoLocked = applyCatchAutoLock(state, rawInst);
        inst = autoLocked.inst;
        const caught = addCatch(autoLocked.state, inst, fish, deps.today, fameLuck);
        // 가방이 넘치면 가장 안 특별한 개체를 놓아준다. 방금 잡은 놈이 후보일 수도 있다
        // ("가방이 꽉 차서 그 자리에서 놓아줬다") — 명성·도감은 이미 확정됐으므로 남는다.
        // 상한은 **캐치 전** 가방으로 잰다(래칫). 그래야 이미 넘겨 든 유저도 한 번에 한 마리만 나간다.
        const overflow = overflowUids(caught.bag, bagCapacityOf(ctx, state.bag.length).value);
        // 가공 플랜트선은 내보낼 개체가 기운 대상이면 놓아주지 않고 기운으로 바꾼다
        let overflowIdx = -1;
        let overflowItem: FishInstance | undefined;
        if (overflow.length === 1) {
          const targetUid = overflow[0];
          if (targetUid === inst.uid) {
            overflowIdx = caught.bag.length - 1;
            overflowItem = inst;
          } else {
            const bagArr = caught.bag;
            for (let i = 0; i < bagArr.length; i++) {
              if (bagArr[i].uid === targetUid) {
                overflowIdx = i;
                overflowItem = bagArr[i];
                break;
              }
            }
          }
        }
        plan = overflow.length > 0
          ? planOverflow(
            overflowItem
              ? { boat: state.boat, energyTargets: state.energyTargets, bag: [overflowItem] }
              : { ...caught, boat: state.boat, energyTargets: state.energyTargets },
            overflow,
            deps.guest === true,
            achBonuses.energyYield,
            totalLuckMultOf(state, deps.now, 'energy'),
          )
          : { released: [] as string[], gain: { uids: [] as string[], byGrade: { common: 0, rare: 0, epic: 0, legendary: 0 } as Record<RarityId, number> } };
        const findInCaughtBag = (uid: string) =>
          overflowItem && overflowItem.uid === uid ? overflowItem : caught.bag.find(b => b.uid === uid)!;
        gone = plan.released.map(findInCaughtBag);
        taken = plan.gain.uids.map(findInCaughtBag);
        if (overflow.length === 0) {
          afterOverflow = caught;
        } else if (overflow.length === 1 && (plan.released.length + plan.gain.uids.length) === 1) {
          const goneUid = plan.released[0] ?? plan.gain.uids[0];
          let nextBag: FishInstance[];
          if (goneUid === inst.uid) {
            nextBag = autoLocked.state.bag;
          } else {
            // caught.bag는 위 addCatch가 새로 만든 배열이므로 직접 1건 제거해 재복사를 피한다
            nextBag = caught.bag;
            if (overflowIdx >= 0) nextBag.splice(overflowIdx, 1);
          }
          let nextAutoLocked = caught.autoLockedIds;
          for (const v of Object.values(caught.autoLockedIds)) {
            if (v === goneUid) {
              const out: Record<string, string> = {};
              for (const [k, val] of Object.entries(caught.autoLockedIds)) {
                if (val !== goneUid) out[k] = val;
              }
              nextAutoLocked = out;
              break;
            }
          }
          afterOverflow = { ...caught, bag: nextBag, autoLockedIds: nextAutoLocked };
          if (plan.gain.uids.length > 0) {
            for (const r of RARITY_ORDER) afterOverflow = addItem(afterOverflow, ENERGY_ITEM_IDS[r], plan.gain.byGrade[r]);
          }
        } else {
          afterOverflow = applyEnergyGain(release(caught, plan.released), plan.gain);
        }
      }
      const toReleased = (i: FishInstance): ReleasedFish => {
        const f = instanceFish(i);
        return { uid: i.uid, name: f ? formName(f, i.form) : i.fishId };
      };
      const released: ReleasedFish[] = gone.map(toReleased);
      const extracted: ReleasedFish[] = taken.map(toReleased);
      const pos = timingPos(action.biteElapsed, rodAxes(state).sweep.value);
      const redWidth = pz.red / 100;
      const redPos = judgment !== 'auto' && deps.redZoneSeed
        ? redZoneCenter(deps.redZoneSeed, pz.yellow / 100, redWidth)
        : null;
      const claimCheck = redPos !== null
        ? verifyClaimedJudgment(action.judgment, pos, redPos, pz.yellow / 100, redWidth)
        : null;
      const isPersonalBest = prevRec !== undefined && prevRec.maxSize !== null && inst.size !== null && inst.size > prevRec.maxSize;
      const events: GameEvent[] = [{ type: 'catch', payload: {
        mode: 'regular',
        // uid를 남긴다 — 이벤트 스트림과 가방 개체를 잇는 유일한 연결고리 (감사·집계의 근거)
        // judgment는 강등 확정값 — 감사에서 "PERFECT 주장이 서버에서 살아남았나"를 보려면 이 값이다
        uid: inst.uid, fishId: fish.id, judgment, spot: action.spot,
        size: info.size, form: info.form, isNew: info.isNew, isBig: info.isBig, fame: gainedFame,
        ...(drawn.byCeiling ? { pity: true } : {}),
        ...(pos !== null ? { pos } : {}),
        ...(redPos !== null ? { redPos, redWidth, claimCheck } : {}),
        // 걸린 슬롯(도시락=방치, 미끼=수동) — 집계가 읽는다. 적용 범위는 appliedSlots가 정한다
        ...appliedSlots(state, deps.now, action.judgment),
      } }];
      // 방생도 스트림에 남긴다 — 개체가 사라진 이유가 판매인지 넘침인지 구분돼야 집계가 선다
      if (gone.length > 0) {
        // fish는 놓아준 개체의 어종·폼 — 놓친 가치를 셀 수 있게 uids 옆에 덧붙인다
        events.push({ type: 'autoRelease', payload: { uids: plan.released, reason: 'bag-full',
          fish: gone.map(i => ({ uid: i.uid, fishId: i.fishId, form: i.form })) } });
      }
      if (taken.length > 0) {
        events.push({ type: 'autoExtractEnergy', payload: { uids: plan.gain.uids, reason: 'bag-full', energy: plan.gain.byGrade,
          fish: taken.map(i => ({ uid: i.uid, fishId: i.fishId, form: i.form })) } });
      }
      const next = { ...afterOverflow, pity: drawn.pity, firstCatch: drawn.firstCatch, namedPity: named.pity };
      return {
        ok: true,
        state: next,
        result: {
          type: 'catch',
          fishId: fish.id,
          uid: inst.uid,
          info,
          released,
          value: { kind: 'gold', amount: priceOf(fish, inst.form) },
          ...(isPersonalBest ? { isPersonalBest: true } : {}),
          ...(taken.length > 0 ? { extracted, energy: plan.gain.byGrade } : {}),
          ...ticketResult,
        },
        events: [...events, ...ticketEvents],
      };
    }
    case 'sell': {
      if (!Array.isArray(action.uids)) return { ok: false, error: 'bad-request' };
      const uids = action.uids.filter(u => typeof u === 'string');
      // 오늘의 운세 — 하루 첫 판정에서 굴려 그 게임 날짜에 고정한다 (catch와 같은 규칙)
      state = ensureFortune(state, deps.now, deps.rng);
      const totalSellBonus = Math.round(((deps.guild ?? NO_GUILD_EFFECTS).sell + achievementBonusesOf(state).sellBonus) * 1e9) / 1e9;
      const next = sellSelected(state, uids, totalSellBonus, totalLuckMultOf(state, deps.now, 'sell'));
      const gold = next.gold - state.gold;
      // 실제로 사라진 개체만 = 가방 차집합 (없는 uid·잠긴 개체는 자동 제외)
      const remaining = new Set(next.bag.map(i => i.uid));
      const soldUids = state.bag.filter(i => !remaining.has(i.uid)).map(i => i.uid);
      return {
        ok: true, state: next,
        result: { type: 'sell', gold },
        events: [{ type: 'sell', payload: {
          gold, count: state.bag.length - next.bag.length, uids: soldUids,
        } }],
      };
    }
    case 'upgradeRod': {
      const check = canUpgradeRod(state);
      if (!check.ok) return { ok: false, error: check.reason };
      const next = tryUpgrade(state)!;
      return {
        ok: true, state: next, result: { type: 'none' },
        events: [{ type: 'upgradeRod', payload: { toLevel: next.rod, cost: state.gold - next.gold } }],
      };
    }
    case 'buyBoat': {
      const check = canBuyBoat(state);
      if (!check.ok) return { ok: false, error: check.reason };
      const next = tryBuyBoat(state)!;
      return {
        ok: true, state: next, result: { type: 'none' },
        events: [{ type: 'buyBoat', payload: { tier: next.boat, cost: state.gold - next.gold } }],
      };
    }
    case 'travel': {
      const to = action.to;
      if (!to || typeof to.id !== 'string'
          || !isKnownLocation(to)) return { ok: false, error: 'bad-request' };
      const check = canTravel(state, to);
      if (!check.ok) return { ok: false, error: check.reason };
      const next = travel(state, to);
      // 첫 방문만 이벤트로 남긴다 — 오갈 때마다 남기면 스트림이 이동 로그로 뒤덮인다.
      // 업적 진행도는 state.visited가 들고 있으므로 이벤트는 "언제 처음 갔나"의 기록이다.
      const first = to.kind === 'region' && !state.visited.includes(to.id);
      return {
        ok: true, state: next, result: { type: 'none' },
        events: first ? [{ type: 'visit', payload: { region: to.id } }] : [],
      };
    }
    case 'sendLetter': {
      // 편지는 **게임 상태가 아니다.** 상태를 안 바꾸고 이벤트만 남긴다(감사 사본).
      // 영구 보존은 letters 테이블이 맡는다 — 서버가 이 이벤트도 기록하며, 실패 시 500이다.
      // 그래서 콜드 아카이브(events 보관주기)는 날짜만으로 안전하다.
      const text = typeof action.text === 'string' ? action.text.trim() : '';
      if (!text || text.length > LETTER_MAX) return { ok: false, error: 'bad-request' };
      return {
        ok: true, state, result: { type: 'none' },
        events: [{ type: 'letter', payload: { text } }],
      };
    }
    case 'setLocked': {
      if (!Array.isArray(action.uids) || action.uids.some(u => typeof u !== 'string')
          || typeof action.locked !== 'boolean') return { ok: false, error: 'bad-request' };
      // 잠금은 감사 가치가 없어 이벤트를 남기지 않는다
      return {
        ok: true, state: setLocked(state, action.uids, action.locked),
        result: { type: 'none' }, events: [],
      };
    }
    case 'autoLock':
      return { ok: true, state: applyAutoLock(state), result: { type: 'none' }, events: [] };
    case 'setAutoLockOnCatch': {
      if (typeof action.on !== 'boolean') return { ok: false, error: 'bad-request' };
      // 설정 토글은 감사 가치가 없어 이벤트를 남기지 않는다. 켜도 기존 가방에는 즉시 적용하지 않는다
      if (state.autoLockOnCatch === action.on) return { ok: true, state, result: { type: 'none' }, events: [] };
      return { ok: true, state: { ...state, autoLockOnCatch: action.on }, result: { type: 'none' }, events: [] };
    }
    case 'redeemCoupon': {
      if (typeof action.code !== 'string') return { ok: false, error: 'bad-request' };
      const code = action.code.trim();
      const extra = deps.dynamicCoupon ? { [code]: deps.dynamicCoupon } : {};
      const res = redeemCoupon(state, code, extra);
      if (!res.ok) return { ok: false, error: res.reason === 'used' ? 'coupon-used' : 'coupon-invalid' };
      const itemsField = res.reward.items.length > 0 ? { items: res.reward.items } : {};
      return {
        ok: true, state: res.state,
        result: { type: 'coupon', gold: res.reward.gold, ...itemsField, desc: res.reward.desc },
        events: [{ type: 'coupon', payload: { code, gold: res.reward.gold, ...itemsField } }],
      };
    }
    case 'claimRelief': {
      // 지원 코드 — 검증·소비는 서버가 저장 확정과 함께 하고 여기엔 결과 자산만 주입된다.
      // 로컬 dev(LocalGameGateway)엔 deps.relief가 항상 없다 — 오프라인 발급 불가가 의도다.
      if (!deps.relief) return { ok: false, error: 'relief-invalid' };
      return {
        ok: true,
        state: applyRelief(state, deps.relief),
        result: { type: 'none' },
        events: [{ type: 'claimRelief', payload: {
          code: typeof action.code === 'string' ? action.code.trim() : '',
        } }],
      };
    }
    case 'claimMail': {
      // 우편 골드·아이템·모자 받기 — 대상·금액·첨부 검증과 받은 기록은 서버(우편 표, 확정 문장)가 한다. 여기엔 지급분만 주입된다.
      if (!deps.mail || deps.mail.id !== action.id) return { ok: false, error: 'mail-unavailable' };
      let next = state;
      const claimedItems: { id: string; qty: number }[] = [];
      for (const item of deps.mail.items ?? []) {
        const amount = itemStorageAmount(item.id, item.qty);
        if (amount < 1) continue;
        next = addItem(next, item.id, amount);
        claimedItems.push({ id: item.id, qty: item.qty });
      }
      const nextHats = [...state.hats];
      const claimedHats: string[] = [];
      for (const rawHatId of deps.mail.hats ?? []) {
        const hat = hatById(rawHatId);
        if (!hat || nextHats.includes(hat.id)) continue;
        nextHats.push(hat.id);
        claimedHats.push(hat.id);
      }
      const nextOutfits = [...state.outfits];
      const claimedOutfits: string[] = [];
      for (const rawOutfitId of deps.mail.outfits ?? []) {
        const outfit = outfitById(rawOutfitId);
        if (!outfit || outfit.source === 'starter' || nextOutfits.includes(outfit.id)) continue;
        nextOutfits.push(outfit.id);
        claimedOutfits.push(outfit.id);
      }
      const nextCostumes = [...state.costumes];
      const claimedCostumes: string[] = [];
      const claimedCostumeIds = [
        ...(deps.mail.costumes ?? []),
        // 마이그레이션 전 우편에 남은 은퇴 눈사람 세트 첨부도 코스튬으로 받는다
        ...(deps.mail.hats ?? []),
        ...(deps.mail.outfits ?? []),
      ];
      for (const rawCostumeId of claimedCostumeIds) {
        const id = costumeById(rawCostumeId)?.id
          ?? LEGACY_SNOWMAN_ITEMS[rawCostumeId]?.costume;
        if (!id || nextCostumes.includes(id)) continue;
        nextCostumes.push(id);
        claimedCostumes.push(id);
      }
      const nextBoatSkins = [...state.boatSkins];
      const claimedBoatSkins: string[] = [];
      for (const rawBoatSkinId of deps.mail.boatSkins ?? []) {
        const skin = boatSkinById(rawBoatSkinId);
        if (!skin || nextBoatSkins.includes(skin.id)) continue;
        nextBoatSkins.push(skin.id);
        claimedBoatSkins.push(skin.id);
      }
      const itemsField = claimedItems.length > 0 ? { items: claimedItems } : {};
      const hatsField = claimedHats.length > 0 ? { hats: claimedHats } : {};
      const outfitsField = claimedOutfits.length > 0 ? { outfits: claimedOutfits } : {};
      const costumesField = claimedCostumes.length > 0 ? { costumes: claimedCostumes } : {};
      const boatSkinsField = claimedBoatSkins.length > 0 ? { boatSkins: claimedBoatSkins } : {};
      return {
        ok: true,
        state: {
          ...next,
          gold: next.gold + deps.mail.gold,
          hats: claimedHats.length > 0 ? nextHats : next.hats,
          outfits: claimedOutfits.length > 0 ? nextOutfits : next.outfits,
          costumes: claimedCostumes.length > 0 ? nextCostumes : next.costumes,
          boatSkins: claimedBoatSkins.length > 0 ? nextBoatSkins : next.boatSkins,
        },
        result: { type: 'mail', gold: deps.mail.gold, ...itemsField, ...hatsField, ...outfitsField, ...costumesField, ...boatSkinsField },
        events: [{ type: 'claimMail', payload: { mailId: deps.mail.id, gold: deps.mail.gold, ...itemsField, ...hatsField, ...outfitsField, ...costumesField, ...boatSkinsField } }],
      };
    }
    case 'extractEnergy': {
      // 기운 얻기 — 대상 개체와 등급은 서버가 정한다(클라가 보낸 uid만 받는다). 잠금, 전시, 가방에 없는 개체는 제외한다.
      // 도감과 명성은 잡을 때 이미 남았으므로 건드리지 않는다.
      if (!Array.isArray(action.uids) || action.uids.some(u => typeof u !== 'string')) return { ok: false, error: 'bad-request' };
      const check = canExtractEnergy(state, deps.guest);
      if (!check.ok) return { ok: false, error: check.reason };
      state = ensureFortune(state, deps.now, deps.rng);
      const gain = energyGain(
        state,
        action.uids,
        achievementBonusesOf(state).energyYield,
        totalLuckMultOf(state, deps.now, 'energy'),
      );
      if (gain.uids.length === 0) return { ok: true, state, result: { type: 'extract', energy: gain.byGrade }, events: [] };
      return {
        ok: true, state: applyEnergyGain(state, gain),
        result: { type: 'extract', energy: gain.byGrade },
        // 개체가 사라진 이유가 판매인지 기운 얻기인지 구분되게 uid를 남긴다
        events: [{ type: 'extractEnergy', payload: { uids: gain.uids, energy: gain.byGrade } }],
      };
    }
    case 'setEnergyTarget': {
      if (typeof action.spot !== 'string' || !spotById(action.spot) || typeof action.on !== 'boolean') {
        return { ok: false, error: 'bad-request' };
      }
      const check = canUseEnergy(state);
      if (!check.ok) return { ok: false, error: check.reason };
      const spot: string = action.spot;
      // 고른 값은 기본값과 같아도 지우지 않는다 — 배 단계가 바뀌어도 고른 대로 남는다
      const energyTargets = { ...state.energyTargets, [spot]: action.on };
      return { ok: true, state: { ...state, energyTargets }, result: { type: 'none' }, events: [] };
    }
    case 'resetEnergyTargets': {
      const check = canUseEnergy(state);
      if (!check.ok) return { ok: false, error: check.reason };
      return { ok: true, state: { ...state, energyTargets: {} }, result: { type: 'none' }, events: [] };
    }
    case 'cook': {
      const check = canCook(state, action.recipe, action.count, deps.now, deps.guest);
      if (!check.ok) return { ok: false, error: check.reason };
      const recipe = recipeById(action.recipe)!;
      // 조리가 끝난 앞 요리는 보관함으로 정산한 뒤 기운을 차감한다. 대기 0이면 즉시 보관함으로, 아니면 대기열을 쓴다
      let next = settleCooking(state, deps.now);
      for (const r of RARITY_ORDER) next = takeItem(next, ENERGY_ITEM_IDS[r], recipeCostStored(recipe, r) * action.count);
      // 추가 완성은 시작할 때 수량마다 추첨해 저장한다 — 추가분은 기운을 차감하지 않는다
      const chance = extraCookChance(state, achievementBonusesOf(state).artifactBoost);
      const bonus = Array.from({ length: action.count }, () => deps.rng() < chance);
      const bonusCount = bonus.filter(Boolean).length;
      if (recipeWaitMs(recipe) === 0) {
        next = addItem(next, recipe.id, action.count + bonusCount);
      } else {
        const id = deps.newUid();
        next = next.cooking === null
          ? { ...next, cooking: { id, recipe: recipe.id, count: action.count, bonus, startedAt: deps.now } }
          : { ...next, cookingQueue: [...next.cookingQueue, { id, recipe: recipe.id, count: action.count, bonus }] };
      }
      return {
        ok: true,
        state: next,
        result: { type: 'none' },
        events: [{ type: 'cook', payload: { recipe: recipe.id, count: action.count, bonus: bonusCount } }],
      };
    }
    case 'cancelCook': {
      const check = canCancelCook(state, action.id, deps.now, deps.guest);
      if (!check.ok) return { ok: false, error: check.reason };
      let next = settleCooking(state, deps.now);
      let recipeId: string;
      let cancelCount: number;
      if (next.cooking?.id === action.id) {
        recipeId = next.cooking.recipe;
        cancelCount = next.cooking.count;
        if (next.cookingQueue.length > 0) {
          const [head, ...rest] = next.cookingQueue;
          next = {
            ...next,
            cooking: { id: head.id, recipe: head.recipe, count: head.count, bonus: [...head.bonus], startedAt: deps.now },
            cookingQueue: rest,
          };
        } else {
          next = { ...next, cooking: null, cookingQueue: [] };
        }
      } else {
        const target = next.cookingQueue.find(q => q.id === action.id)!;
        recipeId = target.recipe;
        cancelCount = target.count;
        next = { ...next, cookingQueue: next.cookingQueue.filter(q => q.id !== action.id) };
      }
      const recipe = recipeById(recipeId)!;
      const refund = cookRefundOf(recipe, cancelCount);
      for (const r of RARITY_ORDER) next = addItem(next, ENERGY_ITEM_IDS[r], refund[r]);
      return {
        ok: true,
        state: next,
        result: { type: 'cancelCook', recipe: recipe.id, count: cancelCount, refund },
        events: [{ type: 'cancelCook', payload: { id: action.id, recipe: recipe.id, count: cancelCount, refund } }],
      };
    }
    case 'transmuteEnergy': {
      const check = canTransmuteEnergy(state, action.from, action.count, deps.guest);
      if (!check.ok) return { ok: false, error: check.reason };
      const to = transmuteTargetOf(action.from)!;
      const spent = action.count * ENERGY_TRANSMUTE_RATIO * ENERGY_UNIT;
      const gained = action.count * ENERGY_UNIT;
      let next = takeItem(state, ENERGY_ITEM_IDS[action.from], spent);
      next = addItem(next, ENERGY_ITEM_IDS[to], gained);
      return {
        ok: true,
        state: next,
        result: { type: 'transmuteEnergy', from: action.from, to, count: action.count, spent, gained },
        events: [{ type: 'transmuteEnergy', payload: { from: action.from, to, count: action.count, spent, gained } }],
      };
    }
    case 'eat': {
      if (action.replaceSlot !== undefined && action.replaceSlot !== 'bait' && action.replaceSlot !== 'bait2') {
        return { ok: false, error: 'bad-request' };
      }
      const check = canEat(state, action.item, deps.now);
      if (!check.ok) return { ok: false, error: check.reason };
      const recipe = recipeById(action.item)!;
      // 완성품을 먼저 정산한 뒤 하나를 꺼내 슬롯에 넣는다. 든 것이 있으면 이전 효과는 즉시 끝난다
      const settled = takeItem(settleCooking(state, deps.now), recipe.id);
      const endsAt = slotEndsAt(recipe, deps.now, settled);

      if (recipe.kind === 'lunch') {
        const prev = settled.slots.lunch;
        const replacedId = isActiveSlot(prev, 'lunch', deps.now) ? prev.id : null;
        return {
          ok: true,
          state: { ...settled, slots: { ...settled.slots, lunch: { id: recipe.id, endsAt } } },
          result: { type: 'none' },
          events: [{ type: 'eat', payload: { item: recipe.id, endsAt, replaced: replacedId } }],
        };
      }

      if (maxBaitSlots(settled) <= 1) {
        const prev = settled.slots.bait;
        const replacedId = isActiveSlot(prev, 'bait', deps.now) ? prev.id : null;
        const { bait2: _staleBait2, ...restSlots } = settled.slots;
        return {
          ok: true,
          state: { ...settled, slots: { ...restSlots, bait: { id: recipe.id, endsAt } } },
          result: { type: 'none' },
          events: [{ type: 'eat', payload: { item: recipe.id, endsAt, replaced: replacedId } }],
        };
      }

      const b1 = isActiveSlot(settled.slots.bait, 'bait', deps.now) ? settled.slots.bait : null;
      const b2 = isActiveSlot(settled.slots.bait2, 'bait', deps.now) ? settled.slots.bait2 : null;
      let targetKey: 'bait' | 'bait2';
      let replacedId: string | null = null;

      if (b1?.id === recipe.id) {
        targetKey = 'bait';
        replacedId = b1.id;
      } else if (b2?.id === recipe.id) {
        targetKey = 'bait2';
        replacedId = b2.id;
      } else if (!b1) {
        targetKey = 'bait';
      } else if (!b2) {
        targetKey = 'bait2';
      } else if (action.replaceSlot === 'bait' || action.replaceSlot === 'bait2') {
        targetKey = action.replaceSlot;
        replacedId = targetKey === 'bait' ? b1.id : b2.id;
      } else {
        targetKey = Date.parse(b1.endsAt) <= Date.parse(b2.endsAt) ? 'bait' : 'bait2';
        replacedId = targetKey === 'bait' ? b1.id : b2.id;
      }

      const nextSlots: GameState['slots'] = {
        ...settled.slots,
        bait: b1,
        bait2: b2,
        [targetKey]: { id: recipe.id, endsAt },
      };
      if (!nextSlots.bait2) delete nextSlots.bait2;
      return {
        ok: true,
        state: { ...settled, slots: nextSlots },
        result: { type: 'none' },
        events: [{ type: 'eat', payload: { item: recipe.id, endsAt, replaced: replacedId } }],
      };
    }
    case 'usePotion': {
      const check = canUsePotion(state, action.id, deps.now);
      if (!check.ok) return { ok: false, error: check.reason };
      const potion = potionById(action.id)!;
      const day = gameDayOf(deps.now);
      const taken = takeItem(state, potion.id, 1);
      const nextPotions: Record<string, string> = {};
      for (const [k, d] of Object.entries(taken.potions)) {
        if (d === day) nextPotions[k] = d;
      }
      nextPotions[potion.id] = day;
      return {
        ok: true,
        state: { ...taken, potions: nextPotions },
        result: { type: 'none' },
        events: [{ type: 'usePotion', payload: { id: potion.id, day } }],
      };
    }
    case 'dismissBaitRefund': {
      // 화면 안내만 닫는다 — 환불 골드는 이관이 이미 더했으므로 영수증 외에는 바꾸지 않는다
      if (state.baitRefund === null) return { ok: true, state, result: { type: 'none' }, events: [] };
      return { ok: true, state: { ...state, baitRefund: null }, result: { type: 'none' }, events: [] };
    }
    case 'setNickname': {
      // 형태 검증은 리듀서가 맡는다 (로컬 dev·서버 공통). 중복 검사는 DB가 있어야
      // 하므로 서버가 리듀서 전에 끝낸다 — 여기 오면 이름은 쓸 수 있는 것으로 본다.
      const check = checkNickname(action.nickname);
      if (!check.ok) return { ok: false, error: check.reason };
      return {
        ok: true, state, result: { type: 'none' },
        events: [{ type: 'setNickname', payload: { nickname: action.nickname } }],
      };
    }
    case 'seeTutorial': {
      if (!isTutorialId(action.id)) return { ok: false, error: 'bad-request' };
      if (state.tutorials.includes(action.id)) return { ok: true, state, result: { type: 'none' }, events: [] };
      return { ok: true, state: { ...state, tutorials: [...state.tutorials, action.id] }, result: { type: 'none' }, events: [] };
    }
    case 'wearCostume': {
      const check = canWearCostume(state, action.costume);
      if (!check.ok) return { ok: false, error: check.reason };
      const costume = action.costume as string | null;
      if (state.look.costume === costume) {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      return {
        ok: true, state: { ...state, look: { ...state.look, costume } },
        result: { type: 'none' }, events: [{ type: 'wearCostume', payload: { costume } }],
      };
    }
    case 'wearBoatSkin': {
      const check = canWearBoatSkin(state, action.boatSkin);
      if (!check.ok) return { ok: false, error: check.reason };
      const boatSkin = action.boatSkin as string | null;
      if (state.look.boatSkin === boatSkin) {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      return {
        ok: true,
        state: { ...state, look: { ...state.look, boatSkin } },
        result: { type: 'none' },
        events: [{ type: 'wearBoatSkin', payload: { boatSkin } }],
      };
    }
    case 'wearOutfit': {
      // 옷장은 집에서만 열리는 것을 화면이 보장한다. 업그레이드·배 구매처럼 서버는 위치를 따로 검사하지 않는다.
      const check = canWearOutfit(state, action.outfit);
      if (!check.ok) return { ok: false, error: check.reason };
      const outfit = outfitById(action.outfit)!.id;
      if (state.look.outfit === outfit) {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      return {
        ok: true, state: { ...state, look: { ...state.look, outfit } },
        result: { type: 'none' }, events: [],
      };
    }
    case 'buyOutfit': {
      const check = canBuyOutfit(state, action.outfit);
      if (!check.ok) return { ok: false, error: check.reason };
      const outfit = outfitById(action.outfit)!;
      return {
        ok: true,
        state: { ...state, gold: state.gold - outfit.price, outfits: [...state.outfits, outfit.id] },
        result: { type: 'none' },
        events: [{ type: 'buyOutfit', payload: { outfit: outfit.id, cost: outfit.price } }],
      };
    }
    case 'changeClothes': {
      const check = canChangeClothes(action.shirt, action.pants);
      if (!check.ok) return { ok: false, error: check.reason };
      const shirt = action.shirt as number;
      const pants = action.pants as number;
      if (state.look.shirt === shirt && state.look.pants === pants) {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      return {
        ok: true, state: { ...state, look: { ...state.look, shirt, pants } },
        result: { type: 'none' }, events: [],
      };
    }
    case 'buyHat': {
      const check = canBuyHat(state, action.hat);
      if (!check.ok) return { ok: false, error: check.reason };
      const hat = hatById(action.hat)!;
      return {
        ok: true, state: { ...state, gold: state.gold - hat.price, hats: [...state.hats, hat.id] },
        result: { type: 'none' },
        events: [{ type: 'buyHat', payload: { hat: hat.id, cost: hat.price } }],
      };
    }
    case 'wearHat': {
      const check = canWearHat(state, action.hat);
      if (!check.ok) return { ok: false, error: check.reason };
      const hat = action.hat as string | null;
      if (state.look.hat === hat) return { ok: true, state, result: { type: 'none' }, events: [] };
      return {
        ok: true, state: { ...state, look: { ...state.look, hat } },
        result: { type: 'none' }, events: [],
      };
    }
    case 'boot': {
      // 접속(부팅) 기록 — 이벤트 스트림에 접속 행이 생기는 순간 DAU·리텐션이
      // '행동한 유저'가 아니라 '들어온 유저'의 정본이 된다(새로고침 = 1부팅).
      // buildId를 함께 남겨 어느 배포 시점의 접속인지도 쪼갤 수 있다. 식별자 상한 64자 —
      // 깨진 클라이언트가 이벤트 payload를 무한히 부리지 않게 (LETTER_MAX와 같은 판단).
      // 결과에는 현재 어군 배치 날짜를 싣는다 — deps.now가 서버 시계라 모든 클라이언트가
      // 같은 배치를 계산한다. 세션 중 06:00 경계가 지나면 서버가 실시간 채널로 새 날짜를
      // 보내고, 클라이언트는 그 날짜로 세션 중에도 배치를 바꾼다.
      // 상태 유일 변경은 운세 — 그 게임 날짜의 첫 접속에서 굴려 고정해, 접속 모달과
      // 판매 미리보기가 첫 판정 전에도 그날의 운세를 안다.
      const buildId = typeof action.buildId === 'string'
        ? action.buildId.trim().slice(0, 64) : '';
      return {
        ok: true, state: ensureFortune(state, deps.now, deps.rng),
        result: { type: 'boot', schoolDay: gameDayOf(deps.now) },
        events: [{ type: 'boot', payload: buildId ? { buildId } : {} }],
      };
    }
    case 'debug': {
      // 개발 도구 명령 — 계산은 reduceDebug(기존 규칙 함수 조합), 허용 판정은 서버가 먼저 한다
      const args = action.args ?? {};
      const next = reduceDebug(state, action.command, args, deps.today, deps.now, deps.newUid);
      if (!next) return { ok: false, error: 'bad-request' };
      return {
        ok: true, state: next, result: { type: 'none' },
        events: [{ type: 'debug', payload: debugEventPayload(action.command, args, next) }],
      };
    }
    case 'debugBatch': {
      if (!Array.isArray(action.steps) || action.steps.length === 0 || action.steps.length > 50) {
        return { ok: false, error: 'bad-request' };
      }
      let cur = state;
      const events: GameEvent[] = [];
      for (const step of action.steps) {
        if (!step || typeof step.command !== 'string') return { ok: false, error: 'bad-request' };
        const args = step.args ?? {};
        const next = reduceDebug(cur, step.command, args, deps.today, deps.now, deps.newUid);
        if (!next) return { ok: false, error: 'bad-request' };
        cur = next;
        events.push({ type: 'debug', payload: debugEventPayload(step.command, args, next) });
      }
      return { ok: true, state: cur, result: { type: 'none' }, events };
    }
    case 'debugSnapshot': {
      return {
        ok: true,
        state,
        result: { type: 'debugSnapshot', bounty: { clears: [], progress: [], tickets: [] } },
        events: [],
      };
    }
    case 'import': {
      // v0.3.2 교훈: 검증하지 않고 수입한다 — 대신 events에 흔적을 남겨 v0.6 랭킹 정책의 근거로
      const next = migrate(action.save, deps.newUid);
      return {
        ok: true, state: next, result: { type: 'none' },
        events: [{ type: 'import', payload: { gold: next.gold, fame: next.fame } }],
      };
    }
    case 'acceptQuest': {
      // 수주도 상태가 아니다 — 수주 기록·진행 행은 서버가 bounty_accepts·bounty_progress에 쓴다.
      // 하루 한도는 수주가 아니라 클리어(아래 납품)가 쓴다. 리듀서는 형태·위치·주입 진실을
      // 검증하고 감사 흔적만 남긴다.
      if (typeof action.questId !== 'string' || typeof action.port !== 'string') {
        return { ok: false, error: 'bad-request' };
      }
      const check = canAcceptQuest(state, action.questId, action.port, deps.bounty ?? undefined);
      if (!check.ok) return { ok: false, error: check.reason };
      return {
        ok: true, state, result: { type: 'none' },
        events: [{ type: 'acceptQuest', payload: { questId: action.questId, port: action.port } }],
      };
    }
    case 'deliverBounty': {
      // 납품은 골드를 만든다 — 완료 여부는 서버 주입(DB 진행도)으로만 증명된다.
      // 서버가 같은 확정 문장에서 bounty_clears에 클리어를 남겨 하루 한도를 쓴다.
      // 네임드 토벌에는 교환 재료 1개가 따라온다 (유물 교환의 유일한 입구).
      if (typeof action.questId !== 'string') return { ok: false, error: 'bad-request' };
      const check = canDeliverBounty(action.questId, deps.bounty ?? undefined);
      if (!check.ok) return { ok: false, error: check.reason };
      const quest = bountyById(action.questId)!;
      const mat = quest.difficulty === 'named' ? artifactOfNamed(quest.targetFish ?? '') : undefined;
      const rich = mat ? addItem(state, mat.materialId, 1) : state;
      // 네임드 토벌 골드만 보유 유물(전설)의 보상 감소를 받는다 — 재료 수는 그대로다
      const reward = quest.difficulty === 'named' ? namedRewardOf(state, quest.reward) : quest.reward;
      return {
        ok: true, state: { ...rich, gold: rich.gold + reward },
        result: { type: 'none' },
        events: [{ type: 'deliverBounty', payload: { questId: quest.id, reward } }],
      };
    }
    case 'abandonQuest': {
      // 의뢰 포기도 상태가 아니다 — 수주·진행·도전권 행 정리는 서버가 맡고,
      // 네임드에게 입힌 상처(namedPity.wounds)와 오늘 클리어 횟수는 그대로 유지한다.
      if (typeof action.questId !== 'string') return { ok: false, error: 'bad-request' };
      const check = canAbandonQuest(state, action.questId, deps.bounty ?? undefined);
      if (!check.ok) return { ok: false, error: check.reason };
      return {
        ok: true, state, result: { type: 'none' },
        events: [{ type: 'abandonQuest', payload: { questId: action.questId } }],
      };
    }
    case 'resolveChallenge': {
      // 네임드 도전 결과 확정 — 시도 자체는 클라 주장이라 서버는 티켓 유효 +
      // 수주 활성 + 주장 정합성만 본다 (rules.canResolveChallenge).
      // 성공하면 도감에 올리고(납품 가능해진다) 서버가 진행도 +1을 뒤에서 처리한다.
      // 티켓은 성공·실패 모두 서버가 소모한다 — 실패는 상태를 바꾸지 않고 감사 이벤트만 남긴다.
      if (typeof action.questId !== 'string' || typeof action.success !== 'boolean'
          || typeof action.hits !== 'number' || typeof action.misses !== 'number') {
        return { ok: false, error: 'bad-request' };
      }
      const check = canResolveChallenge(action.questId,
        { success: action.success, hits: action.hits, misses: action.misses },
        deps.now, deps.bounty ?? undefined, state.namedPity);
      if (!check.ok) return { ok: false, error: check.reason };
      const payload = { questId: action.questId,
        success: action.success, hits: action.hits, misses: action.misses };
      if (!action.success) {
        // 실패는 그날 다음 조우의 천장을 줄이고, 맞힌 히트를 그 네임드의 상처로 남긴다
        return { ok: true,
          state: { ...state, namedPity: recordDuelFailure(state.namedPity, deps.now, action.questId, action.hits) },
          result: { type: 'none' }, events: [{ type: 'resolveChallenge', payload }] };
      }
      const quest = bountyById(action.questId)!;
      const target = quest.targetFish!;
      const prev = state.dex[target]?.normal;
      const rec = nextDexRec(prev, null, deps.today);
      const clearedNamed = [...state.clearedNamed, action.questId];
      return {
        ok: true,
        state: { ...state, dex: { ...state.dex, [target]: { ...state.dex[target], normal: rec } },
          namedPity: clearDuelWound(state.namedPity, action.questId),
          clearedNamed },
        result: { type: 'none' },
        events: [{ type: 'resolveChallenge', payload }],
      };
    }
    case 'claimAchievement': {
      const check = canClaimAchievement(state, action.id, deps.guest);
      if (!check.ok) return { ok: false, error: check.reason };
      const def = achievementById(action.id)!;
      const achievements = { ...state.achievements, [def.id]: 'claimed' as const };
      if (def.reward.kind === 'gold') {
        return {
          ok: true,
          state: { ...state, gold: state.gold + def.reward.gold, achievements },
          result: { type: 'none' },
          events: [{ type: 'claimAchievement', payload: { id: def.id, gold: def.reward.gold } }],
        };
      }
      const hatId = def.reward.hatId;
      const hats = state.hats.includes(hatId) ? state.hats : [...state.hats, hatId];
      return {
        ok: true,
        state: { ...state, hats, achievements },
        result: { type: 'none' },
        events: [{ type: 'claimAchievement', payload: { id: def.id, hat: hatId } }],
      };
    }
    case 'claimAllAchievements': {
      const check = canClaimAllAchievements(state, deps.guest);
      if (!check.ok) return { ok: false, error: check.reason };
      const ids: string[] = [];
      let gold = 0;
      const rewardHats: string[] = [];
      const nextHats = [...state.hats];
      const nextAchievements = { ...state.achievements };
      for (const a of ACHIEVEMENTS) {
        if (nextAchievements[a.id] !== 'claimable') continue;
        ids.push(a.id);
        nextAchievements[a.id] = 'claimed';
        if (a.reward.kind === 'gold') {
          gold += a.reward.gold;
        } else if (!nextHats.includes(a.reward.hatId)) {
          nextHats.push(a.reward.hatId);
          rewardHats.push(a.reward.hatId);
        }
      }
      return {
        ok: true,
        state: { ...state, gold: state.gold + gold, hats: nextHats, achievements: nextAchievements },
        result: { type: 'claimAllAchievements', gold, hats: rewardHats },
        events: [{ type: 'claimAllAchievements', payload: { ids, gold, hats: rewardHats } }],
      };
    }
    case 'exhibit': {
      // 전시대 진열·회수 — 개체는 uid를 유지한 채 가방 ↔ 칸을 오간다(델타는 move).
      // 전시 중인 개체는 가방에 없으므로 판매·자동 방생 후보에서 자연히 빠진다.
      // 잠금처럼 감사 가치가 없어 이벤트를 남기지 않는다.
      if (typeof action.uid !== 'string'
          || !(action.slot === null || typeof action.slot === 'number')) {
        return { ok: false, error: 'bad-request' };
      }
      const ctx = createPlayerContext({
        state,
        guild: deps.guild ?? NO_GUILD_EFFECTS,
        now: deps.now,
        achievements: achievementBonusesOf(state),
      });
      const check = canExhibit(state, action.uid, action.slot, bagCapacityOf(ctx, state.bag.length).value);
      if (!check.ok) return { ok: false, error: check.reason };
      return {
        ok: true, state: moveExhibit(state, action.uid, action.slot),
        result: { type: 'none' }, events: [],
      };
    }
    case 'exchangeArtifact': {
      // 유물 교환 — 재료 1개를 유물 1개로 바꾼다. 보관은 수배판 유물 탭에서만.
      // 이미 가진 유물은 멱등 수용(상태 그대로·이벤트 없음).
      if (typeof action.artifact !== 'string') return { ok: false, error: 'bad-request' };
      const art = artifactById(action.artifact);
      if (!art) return { ok: false, error: 'bad-request' };
      if (state.artifacts.includes(art.id)) {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      const check = canExchangeArtifact(state, art.id);
      if (!check.ok) return { ok: false, error: check.reason };
      const spent = takeItem(state, art.materialId);
      return {
        ok: true, state: { ...spent, artifacts: [...spent.artifacts, art.id] },
        result: { type: 'none' },
        events: [{ type: 'exchangeArtifact', payload: { artifact: art.id } }],
      };
    }
    case 'levelUpArtifact': {
      // 유물 레벨업 — 다음 레벨 비용만큼 그 유물의 교환 재료를 쓰고 레벨을 하나 올린다.
      if (typeof action.artifact !== 'string') return { ok: false, error: 'bad-request' };
      const check = canLevelUpArtifact(state, action.artifact);
      if (!check.ok) return { ok: false, error: check.reason };
      const art = artifactById(action.artifact)!;
      const level = artifactLevelOf(state, art.id) + 1;
      const spent = takeItem(state, art.materialId, artifactLevelCost(level));
      return {
        ok: true, state: { ...spent, artifactLevels: { ...spent.artifactLevels, [art.id]: level } },
        result: { type: 'none' },
        events: [{ type: 'levelUpArtifact', payload: { artifact: art.id, level } }],
      };
    }
    case 'enterEventZone': {
      if (deps.guest) return { ok: false, error: 'account-only' };
      if (!deps.event?.championshipActive) return { ok: false, error: 'event-inactive' };
      if (state.location.kind === 'region' && state.location.id === 'championship') {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      return {
        ok: true,
        state: {
          ...state,
          location: { kind: 'region', id: 'championship' },
          eventReturn: { ...state.location },
        },
        result: { type: 'none' },
        events: [{ type: 'enterEventZone', payload: { eventId: action.eventId ?? null } }],
      };
    }
    case 'leaveEventZone': {
      if (state.location.kind !== 'region' || state.location.id !== 'championship') {
        return { ok: true, state, result: { type: 'none' }, events: [] };
      }
      const remembered = state.eventReturn;
      const to = remembered && isKnownLocation(remembered) && canTravel(state, remembered).ok
        ? remembered
        : { kind: 'base', id: state.boat >= 1 ? 'harbor' : 'home' } as const;
      return {
        ok: true,
        state: { ...state, location: to, eventReturn: null },
        result: { type: 'none' },
        events: [{ type: 'leaveEventZone', payload: { to: to.id } }],
      };
    }
    case 'settleEventReward': {
      if (deps.guest) return { ok: false, error: 'account-only' };
      const grant = deps.event?.settle;
      if (!grant || (grant.gold <= 0 && grant.fame <= 0)) {
        return { ok: false, error: 'event-nothing-to-settle' };
      }
      return {
        ok: true,
        state: {
          ...state,
          gold: state.gold + grant.gold,
          fame: state.fame + grant.fame,
        },
        result: { type: 'eventSettle', eventId: grant.eventId, gold: grant.gold, fame: grant.fame },
        events: [{ type: 'settleEventReward', payload: { eventId: grant.eventId, gold: grant.gold, fame: grant.fame } }],
      };
    }
    case 'startIdle': {
      if (action.spot === 'championship') return { ok: false, error: 'event-inactive' };
      const gate = canFish(state, action.spot);
      if (!gate.ok) return { ok: false, error: gate.reason };
      return { ok: true, state, result: { type: 'none' }, events: [] };
    }
    case 'stopIdle':
    case 'settleIdle': {
      return { ok: true, state, result: { type: 'idleSettled', catches: 0, settledMs: 0 }, events: [] };
    }
    default:
      return { ok: false, error: 'bad-request' };
  }
}
