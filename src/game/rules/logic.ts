// 순수 게임 규칙 — DOM 의존 없음.
// 수치 튜닝은 밸런스 규칙, 콘텐츠 값은 게임 데이터에서 관리한다. 이 모듈은 기존 호출부를 위해 재수출한다.
// 상대경로 import에는 .js 확장자를 쓴다 — 서버의 Node 순수 ESM 해석(NodeNext)이
// 이 모듈을 직접 불러온다. Vite(브라우저 빌드)는 확장자 없어도 되지만 Node ESM은 필수라
// 둘 다 만족시키려면 .js로 적어야 한다(소스는 .ts, 컴파일 결과가 .js).
import {
  JUDGMENT_MULT, ROD, upgradeCost,
  MUTATION_WEIGHTS, SIZE_MEAN_BASE, SIZE_MEAN_PER_PRICE, SIZE_STD_RATIO, BIG_CATCH_PERCENTILE,
  VARIANT_PRICE_MULT, NAMED_ENCOUNTER_WEIGHTS, EXHIBIT_SLOTS, NIGHT_FISH_WEIGHT,
} from './balance.js';
import { RARITY, RARITY_ORDER } from '../content/rarity.js';
import type { RarityId } from '../content/rarity.js';
import { spotById } from '../content/spots.js';
import { rarityWeightOf, stableRarityShare } from '../content/rarityWeights.js';
import type { SpotId } from '../content/spots.js';
import type { BaseId, LocationRef, RegionId } from '../content/places.js';
import { isKnownLocation } from '../content/places.js';
import { FISH, fishById } from '../content/fish.js';
import type { Fish, FormId } from '../content/fish.js';
import { BOATS, MAX_BOAT, WALK_BAG_CAP, boatAt } from '../content/boats.js';
import { topZoneOfSpot } from '../content/zones.js';
import { zoneShortNameOrFallback } from '../content/catalogLabels.js';
import { bountyById } from '../content/bounties.js';
import type { BountyQuest, BountyTier, BountyZone } from '../content/bounties.js';
import { COOK_STORAGE_CAP, ENERGY_UNIT, LEGACY_BAIT_REFUND, isEnergyItemId, recipeById, recipeWaitMs } from '../content/cooking.js';
import { ARTIFACT_MAX_LEVEL, artifactById, artifactHasLevel } from '../content/artifacts.js';
import { variantBoostOf } from './artifactLevel.js';
import type { ArtifactHolder } from './artifactLevel.js';
import { namedById } from '../content/named.js';
import { isTutorialId } from '../content/tutorials.js';
import type { TutorialId } from '../content/tutorials.js';
import { DEFAULT_LOOK, LEGACY_SNOWMAN_ITEMS, PANTS_COLORS, SHIRT_COLORS, hatById, inPalette, isStarterOutfit, safeBoatSkins, safeCostumes, safeLook, safeOutfits } from '../content/wardrobe.js';
import type { Look } from '../content/wardrobe.js';
import { isAchievementCounterKey } from '../content/achievements.js';
import type { AchievementCounters, AchievementMap } from '../content/achievements.js';
import { canBuyBoat, canFish, canUpgradeRod } from './rules.js';
import type { DayPhase } from './time.js';
import { duelWoundCapOf } from './pity.js';
import type { NamedPity, SpeciesPity } from './pity.js';
import {
  FIRST_CATCH_SPOT_CAPS, FIRST_CATCH_SPOTS,
  endedFirstCatch, endedFirstCatchSpot, firstCatchOfLegacy, newFirstCatch, newFirstCatchSpot,
} from './firstCatch.js';
import type { FirstCatch, FirstCatchSpot, FirstCatchSpotId } from './firstCatch.js';
import { safeFortune } from './fortune.js';
import type { DailyFortune } from './fortune.js';

export { JUDGMENT_MULT, BIG_CATCH_PERCENTILE };
export type { AchievementCounters, AchievementMap } from '../content/achievements.js';
export { RARITY, RARITY_ORDER } from '../content/rarity.js';
export type { Rarity, RarityId } from '../content/rarity.js';
export { SPOTS, powerReqOf } from '../content/spots.js';
export { rarityWeightOf } from '../content/rarityWeights.js';
export type { Spot, SpotId } from '../content/spots.js';
export { catalogFishById, catalogFishOfSpot, catalogValueOf } from '../content/catalog.js';
export type { CatalogFish, CatchValue, FishCatalogKind } from '../content/catalog.js';
export { FISH } from '../content/fish.js';
export type { Fish, FormId } from '../content/fish.js';
export { BOATS, MAX_BOAT, WALK_BAG_CAP, boatNameOf } from '../content/boats.js';
export type { Boat } from '../content/boats.js';
import { COUPONS } from '../content/coupons.js';
import type { Coupon, CouponItem } from '../content/coupons.js';
import { itemStorageAmount } from '../content/itemCatalog.js';

export { COUPONS } from '../content/coupons.js';
export type { Coupon, CouponItem } from '../content/coupons.js';
export { canBuyBoat, canFish, canUpgradeRod, REJECT_TEXT } from './rules.js';
export { hashToUnit, judgeTiming, redZoneCenter, timingPos } from './timing.js';
export { canAcceptQuest, canDeliverBounty } from './rules.js';
export type { RejectReason, RuleCheck, BountyCtx } from './rules.js';

export type Judgment = 'perfect' | 'good' | 'normal' | 'auto';

/** 가방/전시대의 물고기 개체 — 잡는 순간의 문맥을 통째로 새긴다 (세이브 v8).
    팔면 개체는 소멸하고 종×폼별 집계(dex)와 서버 records에 기록만 남는다. */
export interface FishInstance {
  uid: string;                // 개체 식별자 — 판매/전시/이벤트가 이 값으로 개체를 가리킨다
  fishId: string;
  form: FormId;
  size: number | null;        // cm. null = v7 이관 개체 "크기 미상"
  caughtAt: string | null;    // ISO datetime — 명패·부패도·통계 대비
  spot: SpotId | null;        // 포획 수역
  judgment: Judgment | null;  // perfect/normal/auto — 명패 플레이버·통계
  locked: boolean;            // 실수 판매 방지 — 개체 단위 (구버전은 어종 단위였다)
}

/** 종×폼별 도감 기록 — 개체가 사라져도 남는 집계 */
export interface FormRecord {
  count: number;
  maxSize: number | null;   // 역대 최대(cm). null = 크기 미상 기록뿐
  first: string | null;     // 처음 잡은 날 YYYY-MM-DD
}

/** 조리 중인 것 — 완성 수는 startedAt과 서버 시각에서 파생하므로 저장하지 않는다 */
export interface Cooking {
  id: string;           // 조리 작업 고유 id
  recipe: string;       // 레시피 id
  count: number;        // 넣은 수량
  bonus: boolean[];     // 수량별 추가 완성 여부 — 조리를 시작할 때 서버가 정한다
  startedAt: string;    // 시작 시각(UTC ISO)
}

/** 조리 대기열 항목 — 현재 조리 뒤에 순서대로 이어질 대기 작업 */
export interface CookingQueueItem {
  id: string;           // 대기 작업 고유 id
  recipe: string;       // 레시피 id(대기 시간이 있는 레시피만 허용)
  count: number;        // 넣은 수량
  bonus: boolean[];     // 수량별 추가 완성 여부
}

/** 슬롯에 들어간 요리 — 끝나는 시각(UTC ISO) 전까지 효과가 이어진다 */
export interface SlotEffect { id: string; endsAt: string }

/** 이관이 돌려준 이전 미끼 환불 영수증 — 안내를 닫으면 null로 지운다 */
export interface BaitRefund {
  gold: number;                  // 환불한 골드 합계
  items: Record<string, number>; // 이전 미끼 id → 환불한 개수
}

export interface GameState {
  v: 10;
  gold: number;
  fame: number; // 명성 — 무한 누적, 직접 상태 변화 없음, 구매 시 하한 검증용
  boat: number; // 0(없음, 마을 낚시만)~4
  rod: number;  // 1~∞ (무한 강화, 입질은 레벨마다 곱연산 단축)
  bag: FishInstance[];      // 잡은 개체 목록 (미판매)
  exhibit: FishInstance[];  // 전시대 — v8은 필드만 신설(항상 빈 배열), 액션·UI는 전시 릴리즈에서
  /** 도감 = 종 → 폼 → 기록. 폼이 늘어도 키 하나만 늘어난다 (구 병렬 Record 6개를 흡수) */
  dex: Record<string, Partial<Record<FormId, FormRecord>>>;
  coupons: string[];              // 사용한 쿠폰 코드
  /** 마지막으로 있던 곳 — 새로고침하면 여기서 재개한다(좌표 없이 지역 spawn에서).
   *  전에는 클라 `useState`였어서 태평양에서 새로고침하면 집으로 돌아갔다. */
  location: LocationRef;
  /** 이벤트 구역에 들어가기 전 장소 — 퇴장하면 여기로 돌아가고 비운다. 이벤트 구역 밖이면 null */
  eventReturn: LocationRef | null;
  /** 가 본 지역 — 업적("모든 지역 방문")의 근거. events가 아니라 상태에 두는 이유:
   *  events는 보관주기 정책 대상이라 지워지면 진행도가 증발한다
   *  통계의 수명은 이벤트 스트림의 수명과 분리한다.
   *  오픈월드화로 병합 바다 'world'도 방문 대상이다(구 지역 id는 구세이브 잔존분). */
  visited: RegionId[];
  /** 획득한 아티팩트 id — **슬롯도 장착도 없다.** 한 번 얻으면 영구 적용이라 소유 목록이면 끝.
   *  v8 시점엔 필드만 파둔다(전시대 `exhibit`와 같은 방식) — 이관을 한 번으로 끝내기 위해. */
  artifacts: string[];
  /** 유물 레벨 — 유물 id → 레벨(2~5). 레벨이 있는 유물(희귀, 영웅)만 두고, 맵이 없거나 값이 없으면 Lv1로 읽는다.
   *  세이브 버전을 올리지 않고 위생 처리의 기본값 채움으로 이관한다 */
  artifactLevels?: Record<string, number>;
  /** 아이템 보유량(스택형) — id(기운, 완성 요리 등) → 개수. 물고기 개체성(uid)이 없는 소모품
   *  축이다. 아이템 종류가 늘어도 키 하나(레지스트리 행)면 된다 — 세이브 v8에 접어서 도입
   *  (없는 필드는 위생 처리에서 기본값으로 자가 치유 — migrate 주석 참조). */
  items: Record<string, number>;
  /** 조리 중인 것. 조리하지 않으면 null */
  cooking: Cooking | null;
  /** 현재 조리 뒤에 대기 중인 조리 목록 */
  cookingQueue: CookingQueueItem[];
  /** 도시락 슬롯과 미끼 슬롯 — 비어 있으면 null (bait2는 다중 미끼 유물 보유 시 사용, 없으면 생략) */
  slots: { lunch: SlotEffect | null; bait: SlotEffect | null; bait2?: SlotEffect | null };
  /** 기운 얻기 기본 선택의 해역별 덮어쓰기 — 해역 id → 기운 대상 여부. 덮어쓴 해역만 둔다.
   *  모르는 해역 키는 버리지 않는다 */
  energyTargets: Record<string, boolean>;
  /** 미끼 환불 영수증 — v8→v9 이관이 환불한 것이 있을 때만 남기고, 안내를 닫으면 null */
  baitRefund: BaitRefund | null;
  /** 어종 천장 진척 — 어종 → 누적 확률 질량(끝나면 -1). 화면에 보이지 않아 응답 스칼라에서 뺀다 */
  pity: SpeciesPity;
  /** 네임드 조우 천장 진척 — 게임 날짜 단위. 화면에 보이지 않아 응답 스칼라에서 뺀다 */
  namedPity: NamedPity;
  /** 새 계정 첫 경험 보장 진척. 화면에 보이지 않아 응답 스칼라에서 뺀다 */
  firstCatch: FirstCatch;
  /** 본 튜토리얼 — 트리거마다 한 번만 뜨게 한다. 세이브 v8에 접어서 도입(없으면 빈 목록) */
  tutorials: TutorialId[];
  /** 캐릭터 외형 — 입은 의상과 쓴 모자. 세이브 v8에 접어서 도입(없으면 기본 외형) */
  look: Look;
  /** 가진 모자 id — 쓴 모자(look.hat)는 이 목록에 있다. 없으면 빈 목록 */
  hats: string[];
  /** 산 골드 의상 id — 시작 의상은 여기 없다. 없으면 빈 목록 */
  outfits: string[];
  /** 보유 코스튬 id — 전신 코스튬 보상으로 받는다. 없으면 빈 목록 */
  costumes: string[];
  /** 보유 배 스킨 id — 이벤트 보상으로 받는다. 없으면 빈 목록 */
  boatSkins: string[];
  /** 업적 상태 — id에서 수령 가능·수령 완료로. 모르는 업적 id도 보존한다 */
  achievements: AchievementMap;
  /** 업적 카운터 — 런타임·패치 전달용 */
  achievementCounters: AchievementCounters;
  /** 토벌 완료한 네임드 의뢰 id 목록 — 런타임·패치 전달용 */
  clearedNamed: string[];
  /** 토글식 자동 잠금 설정(기본 false) — 켜 두면 포획 시 어종×폼별 더 큰 개체를 자동 잠금·교체한다 */
  autoLockOnCatch: boolean;
  /** 토글식·일괄 자동 잠금이 관리하는 `${fishId}|${form}` → 개체 uid 맵(기본 {}). 수동 잠금과 구분해 보호한다 */
  autoLockedIds: Record<string, string>;
  /** 오늘의 운세 — 굴린 게임 날짜에 고정된다. 첫 판정(catch·sell)에서 서버가 굴리고, 그날 안에서는 불변 */
  fortune: DailyFortune | null;
  /** 사용 중인 비약 — 비약 id → 효과가 지속되는 게임 날짜(YYYY-MM-DD, KST 06:00 경계) */
  potions: Record<string, string>;
}

export interface RodStats {
  biteMin: number; // 입질 최소 대기(초)
  biteMax: number; // 입질 최대 대기(초)
  sweep: number;   // 타이밍 바 커서가 끝까지 가는 시간(초) = 챔질 가능 시간
}

// ⚠️ 구 zone 스탯(레벨당 PERFECT 존 확대)은 폐기됐다 — 존은 이제 전부 수역 파워 게이트의
// 초과 보너스에서 온다(stats.powerZones). 낚싯대는 파워 하나로 존 간접 성장(파워 상승 → 초과 증가).

// 낚싯대 = 무한 강화. 입질 대기는 강화마다 최소와 최대 중 한쪽이 같은 비율로 줄어든다(상한 없음).
// 레벨 L의 최소 = 기본 최소 × 감쇠^내림((L-1)/2), 최대 = 기본 최대 × 감쇠^올림((L-1)/2).
export function rodStats(level: number): RodStats {
  return {
    biteMin: ROD.biteMin * Math.pow(ROD.biteDecay, Math.floor((level - 1) / 2)),
    biteMax: ROD.biteMax * Math.pow(ROD.biteDecay, Math.ceil((level - 1) / 2)),
    sweep: ROD.sweep,
  };
}

// 추첨 — 모든 판정이 가중치 추첨(pickWeighted)이다. 캐치 한 번의 순서:
//   ① 네임드 조우(namedWeightsOf) → ② 등급(rarityDrawWeights) → ③ 어종(fishDrawWeight) → 크기 → ④ 폼(mutationWeightsOf)
//   등급 가중치는 해역의 **절대치**다(수역 덮어쓰기, 없으면 지역 단계 프리셋 — 합 50000, 일반은 나머지). 분모는 그 해역에
//   있는 등급 가중치의 합이라 해역마다 다르다. 일반 다이얼(commonMult ÷ rareMult — 판정 배수·방치 기준·
//   해역 게이트)는 일반 등급 가중치에만 곱한다. 어종 가중치는 같은 등급 안의 배분이다(기본 1).
//   열람용으로 등급×어종을 한 줄로 펼친 값은 drawRows·goldEV가 쓴다.

/** 추첨 시뮬레이션 옵션 — 미지정 필드는 현행 규칙값. 관리자 샌드박스 전용 오버라이드 포함. */
export interface DrawOptions {
  rareMult?: number;                     // 일반 가중치 ÷rareMult (판정 배수)
  commonMult?: number;                   // 일반 가중치 ×commonMult (파워 게이트·방치 기준)
  /** 등급 예산 오버라이드 — 샌드박스용(저장 안 됨). 미지 등급은 수역 값 */
  budgets?: Partial<Record<RarityId, number>>;
  /** 개체 가중치 오버라이드 — fishId → 가중치(기본 1). 등급 내 배분 비율을 바꾼다 */
  fishWeights?: Record<string, number>;
  /** 시간대 — 기본 'day'(밤 전용 어종 제외). 'night'면 낮+밤 전부(합류).
   *  미지정 호출 전부가 day라 기존 낮 어종만 있는 지금은 분포 불변(night 어종 추가 후 안전망). */
  phase?: DayPhase;
  /** 밤 깊이(0~1) — 낮 0, 밤 시작(22:00) 0 → 정점(02:00) 1 → 06:00 0. 미지정 시 1 */
  nightDepth?: number;
  /** 등급 가중치에 걸리는 보너스 효과의 합(미끼 +, 길드 희귀 어종 보너스 −). 등급마다 (1 + 합)을 한 번 곱한다.
   *  효과는 addGradeEffect로 더하고, 다이얼(판정·방치 기준·파워 미달)과는 곱한다 */
  weightEffects?: Partial<Record<RarityId, number>>;
  /** 행운 배수 — 희귀 이상 등급 가중치에 곱하는 최종 배수(풍어운·만선 대길·비약). 다른 보너스를 다 적용한 마지막 곱이다 */
  rarityLuck?: number;
  /** 행운 배수 — 전설 등급 가중치에만 추가로 곱하는 최종 배수(금비늘 운·신기루 운) */
  legendaryLuck?: number;
  /** 밤 어종 개체 가중치 보너스 합 — NIGHT_FISH_WEIGHT × nightDepth × (1 + 합) */
  nightWeightBonus?: number;
  /** 행운 배수 — 밤 전용 어종 개체 가중치에 곱하는 최종 배수(초승달 밤운·만월 밤바다 운) */
  nightLuck?: number;
  /** 행운 배수 — 돌연변이 폼 가중치에 곱하는 최종 배수(묘한/오색 물빛 운·신기루 운) */
  mutationLuck?: number;
}

/** 등급 가중치 효과를 더한 옵션 — 같은 등급의 효과는 합쳐진다. 효과를 거는 유일한 길이다 */
export function addGradeEffect<T extends DrawOptions>(o: T, rarity: RarityId, amount: number): T {
  return { ...o, weightEffects: { ...o.weightEffects, [rarity]: (o.weightEffects?.[rarity] ?? 0) + amount } };
}

/** 수역 어종 풀 — 시간대 필터. 낮에는 night 어종이 아예 풀에서 빠진다(등급 분포 불변),
 *  밤에는 합류(낮 어종 그대로 + 밤만 추가). */
export function fishPool(spotId: SpotId, phase: DayPhase = 'day'): Fish[] {
  const pool = FISH.filter(f => f.spot === spotId);
  return phase === 'day' ? pool.filter(f => !f.night) : pool;
}

// 가중치 추첨 — 모든 확률 판정(네임드 조우·등급·어종·폼)의 단일 방식.
// 확률 = 항목 가중치 / 가중치 합. 분모는 그 판정에 들어온 가중치의 합이라 해역마다 다를 수 있다.
// rng 1회를 소비하고, 항목 순서대로 누적해 고른다. 합이 0이면 마지막 항목.
export function pickWeighted<K>(entries: readonly (readonly [K, number])[], rng: () => number): K {
  const active = entries.filter(([, w]) => w > 0);
  const pool = active.length > 0 ? active : entries;
  const total = pool.reduce((sum, [, w]) => sum + w, 0);
  let r = rng() * total;
  for (const [key, w] of pool) {
    r -= w;
    if (r < 0) return key;
  }
  return pool[pool.length - 1][0];
}

/**
 * 해역의 네임드 조우 가중치 — 해역 오버라이드 → 전역 기본.
 * @param bonus 네임드 가중치에 더하는 비율(길드 네임드 조우 보너스). 네임드 가중치에 (1 + bonus)를 한 번 곱한다
 * @param luck 행운 배수 — 보너스를 다 적용한 네임드 가중치에 곱하는 최종 배수(그림자 운)
 */
export function namedWeightsOf(spot: SpotId, bonus = 0, luck = 1): { named: number; none: number } {
  const w = { ...NAMED_ENCOUNTER_WEIGHTS, ...spotById(spot)?.namedWeight };
  const mult = (1 + bonus) * luck;
  return mult !== 1 ? { named: w.named * mult, none: w.none } : w;
}

/** 해역의 네임드 조우 확률 — 조우 가중치에서 계산한다(분석 도구용) */
export function namedEncounterShare(spot: SpotId): number {
  const w = namedWeightsOf(spot);
  return w.named / (w.named + w.none);
}

/** 이 해역 캐치에서 조우할 수 있는 수주 중 네임드 의뢰 — 비어 있으면 조우 게이트가 돌지 않는다 */
export function namedEncounterCandidates(activeIds: readonly string[], spot: SpotId): BountyQuest[] {
  const zone = topZoneOfSpot(spot);
  return activeIds
    .map(id => bountyById(id))
    .filter((q): q is BountyQuest =>
      q !== undefined && q.difficulty === 'named' && q.zone === zone
      && (namedById(q.targetFish ?? '')?.spot ?? spot) === spot);
}

// 네임드 조우 게이트 — 캐치 추첨의 맨 첫 단계다 (통상 추첨보다 앞선다).
// 수주 중인 네임드 의뢰가 있고 그 해역에서 낚시할 때만 돈다. 네임드에 출현 수역(spot)이
// 적혀 있으면 그 수역에서만 돈다(코모로 심해의 둔클레오스). 명중해도 이번 캐치는 그대로
// 진행하고, 호출부가 도전권 발급 이벤트만 덧붙인다.
// rng 소비: 후보 없음 0회 · 빗나감 1회 · 명중 2회(게이트+후보 선택).
// force는 테스트용 강제 조우다 — 확률 게이트만 건너뛰고 rng 소비 횟수는 같게 둔다.
// bonus는 네임드 가중치에 더하는 비율이고 luck은 그 뒤에 곱하는 행운 배수다(namedWeightsOf).
export function rollNamedEncounter(
  activeIds: readonly string[], spot: SpotId, rng: () => number = Math.random, force = false,
  bonus = 0, luck = 1,
): BountyQuest | null {
  const cands = namedEncounterCandidates(activeIds, spot);
  if (cands.length === 0) return null;
  const w = namedWeightsOf(spot, bonus, luck);
  const drawn = pickWeighted([['named', w.named], ['none', w.none]] as const, rng);
  if (drawn === 'none' && !force) return null;
  return cands[Math.floor(rng() * cands.length)];
}

export function zoneDexSpecies(
  zone: BountyZone, grades: readonly RarityId[],
): Fish[] {
  return FISH.filter(f => topZoneOfSpot(f.spot) === zone && grades.includes(f.rarity));
}

// 해역 도감 미완성 목록 — 일반 폼만 본다 (돌연변이 제외).
// 밤어종도 포함된다 — 밤 시간대에 잡아야 채워지는 시간 게이트다.
export function zoneDexMissing(
  state: GameState, zone: BountyZone, grades: readonly RarityId[],
): string[] {
  return zoneDexSpecies(zone, grades)
    .filter(f => (state.dex[f.id]?.normal?.count ?? 0) === 0)
    .map(f => f.id);
}

/** 해역 도감 진행도 — 해당 해역 전체 어종 중 지정한 폼으로 잡힌 종 수와 완료 여부를 돌려준다 */
export function spotDexProgress(
  dex: GameState['dex'], spotId: SpotId, form: FormId = 'normal',
): { found: number; total: number; completed: boolean } {
  const species = FISH.filter(f => f.spot === spotId);
  const found = species.filter(f => (dex[f.id]?.[form]?.count ?? 0) > 0).length;
  const total = species.length;
  return { found, total, completed: total > 0 && found === total };
}

/** 해역 일반 폼 도감 진행도 — 해당 해역 전체 어종 중 일반 폼으로 잡힌 종 수와 완료 여부를 돌려준다 */
export function spotNormalDexProgress(
  dex: GameState['dex'], spotId: SpotId,
): { found: number; total: number; completed: boolean } {
  return spotDexProgress(dex, spotId, 'normal');
}

/** 해역 일반 폼 도감 100% 완성 여부 */
export function isSpotNormalDexComplete(dex: GameState['dex'], spot: SpotId): boolean {
  return spotNormalDexProgress(dex, spot).completed;
}

/** 이번 도감 변화로 해당 해역의 일반 폼 도감이 새로 100% 완성되었으면 그 해역 id, 아니면 null */
export function newlyCompletedSpotDex(
  prevDex: GameState['dex'], nextDex: GameState['dex'], spot: SpotId,
): SpotId | null {
  return !isSpotNormalDexComplete(prevDex, spot) && isSpotNormalDexComplete(nextDex, spot) ? spot : null;
}

/** 라이선스 조건 — 도감. UI 체크리스트와 리듀서 판정의 단일 근원 */
export interface LicenseCondition { key: 'dex'; label: string; ok: boolean }
/** 라이선스 단계별 도감 판정 등급 — 판정과 개발 도구(도감 채우기)가 같은 표를 본다.
 *  도감은 일반 모습(돌연변이 제외)만 센다. 일반 의뢰(basic)는 도감 조건이 없고, 네임드 토벌(named)은 전설을 뺀 등급만 본다 */
export const LICENSE_GRADES: Record<BountyTier, readonly RarityId[]> = {
  basic: [],
  named: ['common', 'rare', 'epic'],
};
export function licenseConditions(
  state: GameState, zone: BountyZone, tier: BountyTier,
): LicenseCondition[] {
  const grades = LICENSE_GRADES[tier];
  if (grades.length === 0) return [];
  const missing = zoneDexMissing(state, zone, grades).length;
  const area = zoneShortNameOrFallback(zone);
  // 미달이면 남은 어종 수를 붙인다 — 어떤 어종인지는 밝히지 않는다(도감이 보여 준다)
  const left = missing > 0 ? ` (남은 ${missing}종)` : '';
  return [
    { key: 'dex', label: `${area} 전설을 뺀 모든 어종 모으기${left}`, ok: missing === 0 },
  ];
}

// 바운티 헌팅 진행 판정 — catch 성공 1건이 의뢰 조건(해역·등급/대상)을 만족하는가.
// 서버가 catch 이벤트마다 DB 진행 행에 대해 이 함수로 검사해
// 진행도를 올린다. 수주 시점 이전 어획은 서버가 started_at으로 걸러낸다.
export function matchBountyCatch(quest: BountyQuest, spot: SpotId, fishId: string): boolean {
  if (topZoneOfSpot(spot) !== quest.zone) return false;
  if (quest.difficulty === 'named') return fishId === quest.targetFish;
  return FISH.find(f => f.id === fishId)?.rarity === quest.grade;
}

// 열람용 어종별 유효 가중치 — 등급 가중치 × (어종 가중치 / 같은 등급 어종 가중치 합).
// rollFish의 2단계 추첨과 같은 확률을 한 줄로 펼친 값이다(drawRows·goldEV 전용).
function drawWeights(pool: Fish[], spotId: SpotId, o: DrawOptions): number[] {
  const gradeW = new Map(rarityDrawWeights(pool, spotId, o));
  const fwSum = new Map<RarityId, number>();
  for (const f of pool) fwSum.set(f.rarity, (fwSum.get(f.rarity) ?? 0) + fishDrawWeight(f, o));
  return pool.map(f => {
    const sum = fwSum.get(f.rarity) ?? 0;
    return sum > 0 ? (gradeW.get(f.rarity) ?? 0) * (fishDrawWeight(f, o) / sum) : 0;
  });
}

/** 등급 단계의 가중치 — 풀에 있는 등급만, 등급 예산 × 일반 다이얼 × (1 + 그 등급의 효과 합).
 *  보너스 효과를 합쳐 적용하는 유일한 지점이다. rollFish와 drawWeights가 공유한다 */
function rarityDrawWeights(pool: Fish[], spotId: SpotId, o: DrawOptions): [RarityId, number][] {
  const present = new Set(pool.map(f => f.rarity));
  return RARITY_ORDER.filter(r => present.has(r)).map(r => {
    const luckMult = r === 'common'
      ? (o.commonMult ?? 1) / (o.rareMult ?? 1)
      : (o.rarityLuck ?? 1) * (r === 'legendary' ? (o.legendaryLuck ?? 1) : 1);
    return [r,
      (o.budgets?.[r] ?? rarityWeightOf(spotId, r))
        * (luckMult * Math.max(0, 1 + (o.weightEffects?.[r] ?? 0)))];
  });
}

/** 어종 단계의 가중치 — 다이얼(fishWeights)이 없으면 어종 데이터의 개체 가중치.
 *  기본은 1이고 밤 어종은 NIGHT_FISH_WEIGHT × nightDepth × (1 + nightWeightBonus) × nightLuck */
export const fishDrawWeight = (f: Fish, o: DrawOptions): number => {
  if (o.fishWeights && Object.hasOwn(o.fishWeights, f.id)) return o.fishWeights[f.id]!;
  if (!f.night) return f.weight ?? 1;
  const raw = o.nightDepth ?? 1;
  const depth = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 1;
  const nightScale = Math.max(0, 1 + (o.nightWeightBonus ?? 0));
  return (f.weight ?? NIGHT_FISH_WEIGHT * depth * nightScale) * Math.max(0, o.nightLuck ?? 1);
};

// 통상 추첨 — 등급을 가중치로 뽑고(rng 1회), 그 등급의 어종을 가중치로 뽑는다(rng 1회).
export function rollFish(
  spotId: SpotId, rareMult = 1, rng: () => number = Math.random, commonMult = 1,
  o: DrawOptions = {},
): Fish {
  const pool = fishPool(spotId, o.phase);
  const opts = { ...o, rareMult, commonMult };
  const rarity = pickWeighted(rarityDrawWeights(pool, spotId, opts), rng);
  const cands = pool.filter(f => f.rarity === rarity);
  return pickWeighted(cands.map(f => [f, fishDrawWeight(f, opts)] as const), rng);
}

/** 해역의 등급 확률 — 해역 등급 가중치 / 그 해역에 있는 등급 가중치의 합(시간대 무관, 판정 보정 없음) */
export function rarityShareOf(spotId: SpotId, rarity: RarityId): number {
  const present = new Set(FISH.filter(f => f.spot === spotId).map(f => f.rarity));
  if (!present.has(rarity)) return 0;
  const total = RARITY_ORDER.reduce((sum, r) => sum + (present.has(r) ? rarityWeightOf(spotId, r) : 0), 0);
  return rarityWeightOf(spotId, rarity) / total;
}

/** 전역 기본 등급 확률 — 안정화 프리셋 기준 */
export const globalRarityShare = (rarity: RarityId): number => stableRarityShare(rarity);

/** 수역 추첨 모델 열람 — 관리자 대시보드 단일 출처(rollFish와 같은 산식, 다이얼 기본 중립).
 *  등급 실질확률이 어종 수와 무관하게 설계 가중치 비율과 일치함을 보여주는 게 절반의 가치다. */
export interface DrawRow {
  fish: Fish;
  rarityWeight: number;     // 등급 예산 (수역 오버라이드/샌드박스 반영)
  gradePct: number;         // 등급 실질확률 % — 설계표와 일치 (부재 등급 제외 재균등)
  individualWeight: number; // 개체 가중치 (기본 1, 밤 어종 NIGHT_FISH_WEIGHT — fishWeights로 비율 조정 가능)
  fishPct: number;          // 개체 실질확률 %
}
export function drawRows(spotId: SpotId, o: DrawOptions = {}): DrawRow[] {
  const pool = fishPool(spotId, o.phase);
  const present = new Set<RarityId>();
  for (const f of pool) present.add(f.rarity);

  // 부재 등급은 예산에서 빠지고 나머지가 재균등한다. 샌드박스 budgets도 같은 규칙.
  const budgetTotal = RARITY_ORDER.reduce(
    (s, r) => s + (present.has(r) ? (o.budgets?.[r] ?? rarityWeightOf(spotId, r)) : 0), 0);
  const weights = drawWeights(pool, spotId, o);

  const rows = pool.map((f, i) => ({
    fish: f,
    rarityWeight: o.budgets?.[f.rarity] ?? rarityWeightOf(spotId, f.rarity),
    gradePct: 0, // 아래에서 등급 합계로 확정 — 표시·계산이 한 경로(등급 % ≡ Σ개체 %)
    individualWeight: fishDrawWeight(f, o),
    fishPct: weights[i] / budgetTotal * 100,
  }));
  const gradeSum = new Map<RarityId, number>();
  for (const row of rows) {
    gradeSum.set(row.fish.rarity, (gradeSum.get(row.fish.rarity) ?? 0) + row.fishPct);
  }
  return rows.map(r => ({ ...r, gradePct: gradeSum.get(r.fish.rarity) ?? 0 }));
}

/** 이번 추첨에서 각 어종이 나올 확률 — rollFish와 같은 산식에 다이얼(판정·방치·미끼·시간대)까지 반영한 값 */
export function fishDrawShares(spotId: SpotId, o: DrawOptions = {}): { fish: Fish; share: number }[] {
  const pool = fishPool(spotId, o.phase);
  const weights = drawWeights(pool, spotId, o);
  const total = weights.reduce((s, w) => s + w, 0);
  return pool.map((fish, i) => ({ fish, share: total > 0 ? weights[i] / total : 0 }));
}

/** 수역 골드 기댓값 — rollFish와 같은 가중치 산식의 닫힌형(관리자·분석·도구 공용 모듈).
 *  다이얼 기본값 = 중립(판정 없음). 일반 폼 기준이며 변이는 공통 승수라 별도 인자 없음.
 *  budgets/fishWeights를 넘기면 관리자 샌드박스 시나리오의 EV가 된다. */
export function goldEV(
  spotId: SpotId, o: DrawOptions = {},
): number {
  const pool = fishPool(spotId, o.phase);
  const weights = drawWeights(pool, spotId, o);
  let total = 0, ev = 0;
  for (let i = 0; i < pool.length; i++) {
    total += weights[i];
    ev += weights[i] * pool[i].price;
  }
  return total > 0 ? ev / total : 0;
}

export function newState(): GameState {
  return {
    v: 10, gold: 0, fame: 0, boat: 0, rod: 1,
    bag: [], exhibit: [], dex: {},
    coupons: [],
    location: { kind: 'region', id: 'village' },
    eventReturn: null,
    visited: [],
    artifacts: [],
    items: {},
    cooking: null,
    cookingQueue: [],
    slots: { lunch: null, bait: null },
    energyTargets: {},
    baitRefund: null,
    pity: {},
    namedPity: { day: '', misses: 0, fails: 0, wounds: {} },
    firstCatch: newFirstCatch(),
    tutorials: [],
    look: DEFAULT_LOOK,
    hats: [],
    outfits: [],
    costumes: [],
    boatSkins: [],
    achievements: {},
    achievementCounters: {},
    clearedNamed: [],
    autoLockOnCatch: false,
    autoLockedIds: {},
    fortune: null,
    potions: {},
  };
}

// ---------- 도감 파생 (UI는 dex를 직접 파헤치지 않고 이 헬퍼만 읽는다) ----------

export const dexRecord = (
  state: GameState, fishId: string, form: FormId,
): FormRecord | undefined => state.dex[fishId]?.[form];

/** 종 누적 마릿수 = 전 폼 합산 (구 state.caught[id]) */
export const speciesCount = (state: GameState, fishId: string): number =>
  Object.values(state.dex[fishId] ?? {}).reduce((n, r) => n + (r?.count ?? 0), 0);

/** 종 발견 여부 — 폼 무관 (지역 탭 등 "이 종을 아는가") */
export const speciesDiscovered = (state: GameState, fishId: string): boolean =>
  speciesCount(state, fishId) > 0;

/** 폼 발견 여부 — 도감 카드의 ??? 판정 (변이만 잡았으면 일반 폼은 여전히 미발견) */
export const formDiscovered = (state: GameState, fishId: string, form: FormId): boolean =>
  (dexRecord(state, fishId, form)?.count ?? 0) > 0;

export const variantDiscovered = (state: GameState, fishId: string): boolean =>
  formDiscovered(state, fishId, 'variant');

/** 도감에 오른 종 수 (거점 라벨) */
export const dexSpeciesCount = (state: GameState): number =>
  Object.keys(state.dex).filter(id => FISH.some(f => f.id === id) && speciesCount(state, id) > 0).length;

// ---------- 월척(크기)·변이  ----------
// 신규 어종/등급 로직 없이 기존 어종 데이터(price)에서 크기 분포를 유도하는 저비용 콘텐츠.

// 가격이 클수록(대체로 큰 어종일수록) 평균 크기도 커지는 단일 공식 — 어종별 수동 지정 없음
export function sizeParams(fish: Fish): { mean: number; std: number } {
  const mean = SIZE_MEAN_BASE + fish.price * SIZE_MEAN_PER_PRICE;
  return { mean, std: mean * SIZE_STD_RATIO };
}

// Box-Muller 변환으로 정규분포 크기(cm) 롤 — 최소 1cm
export function rollSize(fish: Fish, rng: () => number = Math.random): number {
  const { mean, std } = sizeParams(fish);
  const u1 = Math.max(rng(), Number.EPSILON); // log(0) 방지
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.max(mean + z * std, 1);
}

// 표준정규 CDF Φ(z) = ½(1 + erf(z/√2)) — erf는 Abramowitz-Stegun 7.1.26 근사(최대오차 1.5e-7)
function stdNormalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741
    + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  return 0.5 * (1 + Math.sign(z) * erf);
}

// 이 크기가 해당 어종 분포에서 상위 몇 %인지 — 소수 1자리 올림이라 상위 0%로 표시되지 않는다
export function sizePercentile(fish: Fish, size: number): number {
  const { mean, std } = sizeParams(fish);
  const z = (size - mean) / std;
  return Math.ceil((1 - stdNormalCdf(z)) * 1000) / 10;
}

export interface CatchExtras {
  size: number;
  form: FormId;
}

// 캐치 시점 부가 롤 — 어종 추첨(rollFish)과 독립적으로 어종당 변이 1종.
// 폼은 가중치로 뽑는다 — 호출자가 mutationWeightsOf로 넘긴다(기본 전역 MUTATION_WEIGHTS).
// rng 소비 순서 고정(크기 2회 → 폼 1회) — 바꾸면 시드 기반 테스트가 전부 깨진다
export function rollCatchExtras(
  fish: Fish, rng: () => number = Math.random,
  weights: Record<FormId, number> = MUTATION_WEIGHTS,
): CatchExtras {
  const size = rollSize(fish, rng);
  return { size, form: pickWeighted([['variant', weights.variant], ['normal', weights.normal]] as const, rng) };
}

/** 돌연변이 확률 — 폼 가중치에서 계산한다(기본 전역 가중치). 안내 문구가 이 값을 보인다 */
export function variantShare(weights: Record<FormId, number> = MUTATION_WEIGHTS): number {
  return weights.variant / (weights.variant + weights.normal);
}

/** 폼 가중치 — 보너스 효과(유물 × 유물 배율 + 요리 슬롯 + 업적 누계 + 길드 돌연변이의 합) → 해역 오버라이드 → 전역 기본 순에 독립 배수(mutationMult)를 마지막에 곱한다.
 *  slotBoost는 슬롯의 돌연변이 가중 증가율(slotEffects), achievementBoost는 업적 누적 증가율, guildMutation은 길드 돌연변이 보너스, mutationMult는 억제 요리 독립 배수다. 보너스 합이 0보다 크면 해역 오버라이드를 쓰지 않는다 */
export function mutationWeightsOf(
  state: ArtifactHolder,
  spot: SpotId,
  slotBoost = 0,
  achievementBoost = 0,
  relicScale = 1,
  guildMutation = 0,
  mutationMult = 1,
): Record<FormId, number> {
  const boost = Math.round((variantBoostOf(state) * relicScale + slotBoost + achievementBoost + guildMutation) * 1e9) / 1e9;
  const base = boost > 0
    ? { variant: MUTATION_WEIGHTS.variant * (1 + boost), normal: MUTATION_WEIGHTS.normal }
    : { ...MUTATION_WEIGHTS, ...spotById(spot)?.mutationWeight };
  if (mutationMult === 1) return base;
  return {
    variant: Math.round(base.variant * mutationMult * 1e9) / 1e9,
    normal: base.normal,
  };
}

// ---------- 개체 (세이브 v8) ----------
// 가방은 FishInstance[] — 구 'id'/'id*' 문자열 엔트리 체계를 대체한다.

/** 폼별 판매가 배수 — 폼 추가 = 행 추가 (없으면 1배) */
const FORM_PRICE_MULT: Partial<Record<FormId, number>> = { variant: VARIANT_PRICE_MULT };

// 판매가 — 가격을 표시하는 모든 UI는 이 함수를 거친다
// (기본가 fish.price를 직접 찍으면 변이 문맥에서 틀린다 — v0.3.3 도감 가격 버그의 원인)
export function priceOf(fish: Fish, form: FormId): number {
  return fish.price * (FORM_PRICE_MULT[form] ?? 1);
}

/** 폼별 표시 이름 — 변이는 변이 이름이 곧 이름 */
export function formName(fish: Fish, form: FormId): string {
  return form === 'variant' ? fish.variant.name : fish.name;
}

export const instanceFish = (inst: FishInstance): Fish | undefined =>
  fishById(inst.fishId);

export function priceOfInstance(inst: FishInstance): number {
  const fish = instanceFish(inst);
  return fish ? priceOf(fish, inst.form) : 0;
}

export function instanceName(inst: FishInstance): string {
  const fish = instanceFish(inst);
  return fish ? formName(fish, inst.form) : inst.fishId;
}

/** 캐치 문맥 — 개체에 새겨질 "언제/어디서/어떻게" (호출자가 주입) */
export interface CatchContext {
  uid: string;
  now: string;        // ISO datetime
  spot: SpotId;
  judgment: Judgment;
}

export function makeInstance(fish: Fish, extras: CatchExtras, ctx: CatchContext): FishInstance {
  return {
    uid: ctx.uid, fishId: fish.id, form: extras.form, size: extras.size,
    caughtAt: ctx.now, spot: ctx.spot, judgment: ctx.judgment,
    locked: false, // 새로 잡힌 개체는 잠기지 않는다 — 잠금은 유저가 명시적으로 건다
  };
}

// 캐치 오버레이(획득 카드)용 종합 정보 — 순수 계산이라 로직에 두고 UI는 이 값만 그린다
export interface CatchInfo extends CatchExtras {
  percentile: number; // 크기가 이 어종 분포에서 상위 몇 %인지
  isBig: boolean;      // 상위 BIG_CATCH_PERCENTILE% 안 — "월척"
  isNew: boolean;      // 이번 캐치 전까지 도감에 없던 어종
}

export const isBigSize = (fish: Fish, size: number, bigCatchLuck = 1): boolean =>
  sizePercentile(fish, size) <= Math.min(100, BIG_CATCH_PERCENTILE * Math.max(0, bigCatchLuck));

export function buildCatchInfo(
  fish: Fish, extras: CatchExtras, isNew: boolean, bigCatchLuck = 1,
): CatchInfo {
  const percentile = sizePercentile(fish, extras.size);
  return {
    ...extras,
    percentile,
    isBig: percentile <= Math.min(100, BIG_CATCH_PERCENTILE * Math.max(0, bigCatchLuck)),
    isNew,
  };
}

// 쿠폰 데이터는 게임 데이터에서 관리하고 검증·지급 규칙은 여기서 처리한다.
export type CouponResult =
  | { ok: true; state: GameState; reward: { gold: number; items: readonly CouponItem[]; desc: string } }
  | { ok: false; reason: 'invalid' | 'used' };

// extra — DB(coupons 테이블)에서 조회한 동적 쿠폰. 정적 COUPONS와 병합해 판정한다.
export function redeemCoupon(
  state: GameState, codeRaw: string,
  extra: Record<string, Coupon> = {},
): CouponResult {
  const code = codeRaw.trim();
  const c = COUPONS[code] ?? extra[code];
  if (!c) return { ok: false, reason: 'invalid' };
  if (state.coupons.includes(code)) return { ok: false, reason: 'used' };
  let next = { ...state, gold: state.gold + c.gold, coupons: [...state.coupons, code] };
  const grantedItems: CouponItem[] = [];
  for (const item of c.items ?? []) {
    const amount = itemStorageAmount(item.id, item.qty);
    if (amount < 1) continue;
    next = addItem(next, item.id, amount);
    grantedItems.push({ id: item.id, qty: item.qty });
  }
  return {
    ok: true,
    reward: { gold: c.gold, items: grantedItems, desc: c.desc },
    state: next,
  };
}

// ---------- 제재된 계정의 지원 코드 자산 병합 ----------
// 운영자가 발급한 일회성 패키지(gold·fame·rod·boat·dex)를 새 계정 상태에 얹는다.
// 도감은 "기록"이라 **합산하지 않는다** — count·maxSize는 큰 값을 유지하고 first는 더 이른 날을
// 남긴다. 새 계정의 미래 캐치가 위에 더해져도 절대값 정합이 깨지지 않게 하는 게 요점이다.
// 낚싯대·배는 둘 중 큰 값(배는 상한 클램프), 골드·명성은 음수 방어 가산.

export interface ReliefGrant {
  gold: number;
  fame: number;
  rod: number;
  boat: number;
  dex: GameState['dex'];
}

const pickMaxSize = (x: number | null | undefined, y: number | null | undefined): number | null =>
  x == null ? y ?? null : y == null ? x : Math.max(x, y);
const pickEarliest = (x: string | null | undefined, y: string | null | undefined): string | null =>
  x == null ? y ?? null : y == null ? x : x <= y ? x : y;

export function applyRelief(state: GameState, r: ReliefGrant): GameState {
  const dex: GameState['dex'] = {};
  const fishIds = new Set([...Object.keys(state.dex), ...Object.keys(r.dex)]);
  for (const fishId of fishIds) {
    const forms = new Set([
      ...Object.keys(state.dex[fishId] ?? {}),
      ...Object.keys(r.dex[fishId] ?? {}),
    ]);
    for (const form of forms) {
      const a = state.dex[fishId]?.[form as FormId];
      const b = r.dex[fishId]?.[form as FormId];
      if (!a && !b) continue;
      dex[fishId] = {
        ...dex[fishId],
        [form]: {
          count: Math.max(a?.count ?? 0, b?.count ?? 0),
          maxSize: pickMaxSize(a?.maxSize, b?.maxSize),
          first: pickEarliest(a?.first, b?.first),
        },
      };
    }
  }
  return {
    ...state,
    gold: state.gold + Math.max(0, r.gold),
    fame: state.fame + Math.max(0, r.fame),
    rod: Math.max(state.rod, r.rod),
    boat: Math.min(Math.max(state.boat, r.boat), MAX_BOAT),
    dex,
  };
}

// 도감 기록에서 명성 소급 계산 — **마이그레이션 전용**(v3→v4 보상: 명성 도입 전 유저에게
// 잡은 만큼 전부 인정). 구 "fame = computeFame(caught) 불변식"은 폐기됐다: 서버 권위에서
// 상태를 만드는 쪽이 서버라 클라 변조 검증이 성립하지 않고, v8 도감은 폼별로 쪼개져 있다.
// 인자는 v3 시점 스키마(종→마릿수)라 그대로 둔다 — 마이그레이션 체인 내부에서만 호출된다.
export function computeFame(caught: Record<string, number>): number {
  let fame = 0;
  for (const [id, n] of Object.entries(caught)) {
    const f = FISH.find(x => x.id === id);
    if (f && typeof n === 'number') fame += RARITY[f.rarity].fame * n;
  }
  return fame;
}

// ---------- 세이브 마이그레이션 체인  ----------
// 스키마가 바뀔 때마다 "vN → vN+1" 함수 하나를 추가한다. 옛 세이브는 순차 적용으로
// 항상 최신 스키마에 도달 — 하위호환 절대 규칙의 구현.

type AnySave = Record<string, unknown>;

const safeCaught = (s: AnySave): Record<string, number> =>
  typeof s.caught === 'object' && s.caught !== null ? (s.caught as Record<string, number>) : {};

const safeRecord = <T>(v: unknown): Record<string, T> =>
  typeof v === 'object' && v !== null ? (v as Record<string, T>) : {};

// uid: 개체 식별자 생성기 — v7→v8이 구 가방 엔트리를 개체로 합성할 때만 쓴다
const MIGRATIONS: Record<number, (s: AnySave, uid: () => string) => AnySave> = {
  // v1(xp 시절, v 필드 없음) → v2: 배 시스템 도입 — 기존 유저에게 조각배 증정
  1: s => ({ ...s, v: 2, boat: typeof s.boat === 'number' ? s.boat : 1 }),
  // v2 → v3: 배 0단계(없음) 허용 — 필드 변화 없음
  2: s => ({ ...s, v: 3 }),
  // v3 → v4: 명성 도입(도감에서 소급 계산) + 쿠폰 기록
  3: s => ({
    ...s,
    v: 4,
    fame: typeof s.fame === 'number' ? s.fame : computeFame(safeCaught(s)),
    coupons: [],
    location: { kind: 'base', id: 'home' },
    visited: [],
    artifacts: [],
  }),
  // v4 → v5: 어종 잠금 도입 (전부 판매 제외 목록)
  4: s => ({ ...s, v: 5, locked: [] }),
  // v5 → v6: 월척(크기)·변이·첫 조우일 도입 — 병렬 신규 필드, caught 무변경 
  5: s => ({ ...s, v: 6, maxSize: {}, mutated: {}, firstCaught: {} }),
  // v6 → v7: 변이를 "종만 같고 다른 개체"로 분리 (v0.3.3) — mutated(boolean)를 흡수해
  // variantCaught(마릿수)로 승격. 발견만 기록됐던 구세이브는 최소 추정치 1마리로 시딩.
  // 크기/첫 조우일 기록은 폼 구분 없이 쌓였던 것이라 일반 폼 기록으로 간주(근사), 변이 기록은 빈 시작.
  6: s => ({
    ...s,
    v: 7,
    variantCaught: Object.fromEntries(
      Object.entries(safeRecord<boolean>(s.mutated)).filter(([, v]) => v).map(([id]) => [id, 1])),
    variantMaxSize: {},
    variantFirstCaught: {},
    mutated: undefined,
  }),
  // v7 → v8: 물고기를 개체화(FishInstance)하고 병렬 Record 6개를 dex(종→폼→기록)로 접는다.
  // 구 가방 엔트리('carp'/'carp*')는 종·폼만 알 수 있으므로 나머지는 null = "크기 미상" 개체로
  // 합성한다(UI가 폴백을 그린다). 도감 집계는 무손실 — 일반 폼 마릿수 = caught − variantCaught.
  7: (s, uid) => {
    const caught = safeCaught(s);
    const vCaught = safeRecord<number>(s.variantCaught);
    const maxSize = safeRecord<number>(s.maxSize);
    const vMaxSize = safeRecord<number>(s.variantMaxSize);
    const firstCaught = safeRecord<string>(s.firstCaught);
    const vFirstCaught = safeRecord<string>(s.variantFirstCaught);

    const dex: GameState['dex'] = {};
    // 종 목록 = caught ∪ variantCaught (변이만 기록된 손상 세이브도 흡수)
    for (const id of new Set([...Object.keys(caught), ...Object.keys(vCaught)])) {
      const total = typeof caught[id] === 'number' ? caught[id] : 0;
      const vn = Math.max(vCaught[id] ?? 0, 0);
      const normal = Math.max(total - vn, 0); // 음수 클램프 — 손상 세이브 위생
      const forms: Partial<Record<FormId, FormRecord>> = {};
      if (normal > 0) {
        forms.normal = {
          count: normal, maxSize: maxSize[id] ?? null, first: firstCaught[id] ?? null,
        };
      }
      if (vn > 0) {
        forms.variant = {
          count: vn, maxSize: vMaxSize[id] ?? null, first: vFirstCaught[id] ?? null,
        };
      }
      if (forms.normal || forms.variant) dex[id] = forms;
    }

    const bag = (Array.isArray(s.bag) ? s.bag : [])
      .filter((e): e is string => typeof e === 'string')
      .map((e): FishInstance => {
        const fishId = e.endsWith('*') ? e.slice(0, -1) : e;
        return {
          uid: uid(),
          fishId,
          form: e.endsWith('*') ? 'variant' : 'normal',
          size: null, caughtAt: null, spot: null, judgment: null, // 이관 개체 = 크기 미상
          // 어종 잠금(v5~v7) → 개체 잠금. 잠갔던 종의 개체는 전부 잠긴 채로 넘어온다
          locked: Array.isArray(s.locked) && s.locked.includes(fishId),
        };
      });

    return {
      ...s, v: 8, bag, exhibit: [], dex, locked: undefined,
      caught: undefined, maxSize: undefined, firstCaught: undefined,
      variantCaught: undefined, variantMaxSize: undefined, variantFirstCaught: undefined,
    };
  },
  // v8 → v9: 이전 미끼 환불. 보유 개수를 정가로 골드에 바꾸고 그 아이템 행과 activeBait를 지운다.
  // 환불한 것이 있을 때만 영수증을 남긴다. 조리·슬롯·기운 덮어쓰기는 빈 상태로 시작한다.
  // 한 번만 일어나야 하므로 버전을 올리는 링크로 둔다(v9 세이브는 이 링크를 다시 지나지 않는다).
  8: s => {
    const items = safeItems(s.items);
    const refunded: Record<string, number> = {};
    let refund = 0;
    for (const [id, price] of Object.entries(LEGACY_BAIT_REFUND)) {
      const n = items[id];
      if (n === undefined) continue;
      refunded[id] = n;
      refund += n * price;
      delete items[id];
    }
    const { activeBait: _activeBait, ...rest } = s;
    return {
      ...rest, v: 9,
      gold: (typeof s.gold === 'number' ? s.gold : 0) + refund,
      items,
      cooking: null, slots: { lunch: null, bait: null }, energyTargets: {},
      baitRefund: refund > 0 ? { gold: refund, items: refunded } : null,
    };
  },
  // v9 → v10: 기운 수량을 10분의 1 단위 정수로 옮긴다. 기운 키의 정수 수량에만 ENERGY_UNIT을 곱하고,
  // 다른 키와 깨진 값은 건드리지 않는다(깨진 행은 최종 위생 처리가 버린다). 곱셈은 한 번만 일어나야 하므로 버전을 올리는 링크로 둔다.
  9: s => {
    const items: Record<string, unknown> = { ...safeRecord<unknown>(s.items) };
    for (const [id, n] of Object.entries(items)) {
      if (isEnergyItemId(id) && typeof n === 'number' && Number.isInteger(n)) items[id] = n * ENERGY_UNIT;
    }
    return { ...s, v: 10, items };
  },
};

const safeStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

// 유물 레벨 위생 — 보유한 레벨 유물만, 정수로 접어 1~최고 레벨에 가둔다. Lv1은 기본값이라 행을 접는다
// 올린 유물이 없으면 필드를 두지 않는다(없음과 같은 뜻이라 세이브가 쓰레기로 쌓이지 않는다)
function safeArtifactLevels(v: unknown, owned: string[]): { artifactLevels?: Record<string, number> } {
  const out: Record<string, number> = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  for (const [id, raw] of Object.entries(v as Record<string, unknown>)) {
    const art = artifactById(id);
    if (!art || !artifactHasLevel(art) || !owned.includes(id)) continue;
    if (typeof raw !== 'number' || !Number.isInteger(raw)) continue;
    const level = Math.min(ARTIFACT_MAX_LEVEL, Math.max(1, raw));
    if (level > 1) out[id] = level;
  }
  return Object.keys(out).length > 0 ? { artifactLevels: out } : {};
}

// 아이템 위생 — id → 개수 스택 맵. 정수 0~백만만 통과시킨다(기운은 저장 단위라 상한도 ENERGY_UNIT배).
// **모르는 키는 버리지 않는다**(safeDex의 폼 키와 같은 원칙 — 미래 아이템 축 전방 호환). 값이 깨진 행만 탈락.
export const ITEM_CAP = 1_000_000;
export const itemCapOf = (id: string): number => (isEnergyItemId(id) ? ITEM_CAP * ENERGY_UNIT : ITEM_CAP);

function safeItems(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(safeRecord<number>(v))) {
    const cap = itemCapOf(id);
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= cap) out[id] = n;
  }
  // 개수 0인 행은 저장하지 않는다 — 보유 부재와 동일한 의미라 세이브가 쓰레기로 쌓이지 않는다
  for (const [id, n] of Object.entries(out)) if (n === 0) delete out[id];
  return out;
}

/** 활성 비약 위생 — 비약 id → 게임 날짜(비어 있지 않은 문자열)만 살린다. 모르는 비약 id도 전방 호환으로 보존한다 */
function safePotions(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const [id, day] of Object.entries(v as Record<string, unknown>)) {
    if (id.length > 0 && id !== '__proto__' && id !== 'constructor' && id !== 'prototype'
      && typeof day === 'string' && day.length > 0) {
      out[id] = day;
    }
  }
  return out;
}

/** 어종 천장 위생 — 유한한 수만 살린다(끝 표시 -1 포함) */
function safePity(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(safeRecord<number>(v))) {
    if (typeof n === 'number' && Number.isFinite(n) && n >= -1) out[id] = n;
  }
  return out;
}

/** 네임드 천장 위생 — 형태가 틀리면 처음 상태 */
function safeNamedPity(v: unknown): NamedPity {
  const r = safeRecord<unknown>(v);
  const count = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 0);
  const wounds: Record<string, number> = {};
  for (const [questId, n] of Object.entries(safeRecord<unknown>(r.wounds))) {
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) {
      const clamped = Math.min(n, duelWoundCapOf(questId));
      if (clamped > 0) wounds[questId] = clamped;
    }
  }
  return { day: typeof r.day === 'string' ? r.day : '', misses: count(r.misses), fails: count(r.fails), wounds };
}

/** 첫 경험 보장 위생 — 새 해역별 구조는 보존하고, 구 해역별/단일 객체는 안전하게 이관하며, 완료 계정은 재활성화하지 않는다 */
function safeFirstCatch(v: unknown, dex: GameState['dex'], fame: number): FirstCatch {
  const r = safeRecord<unknown>(v);
  const int = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000;
  const parseSpot = (raw: unknown, cap: number): FirstCatchSpot | null => {
    const o = safeRecord<unknown>(raw);
    if (int(o.n) && typeof o.active === 'boolean') {
      return o.active && (o.n as number) < cap
        ? { n: o.n as number, active: true }
        : endedFirstCatchSpot();
    }
    if (int(o.n) && int(o.legendAt) && typeof o.epic === 'boolean' && typeof o.legend === 'boolean') {
      return (o.epic || o.legend) && (o.n as number) < cap
        ? { n: o.n as number, active: true }
        : endedFirstCatchSpot();
    }
    return null;
  };
  const parsed = {} as Partial<Record<FirstCatchSpotId, FirstCatchSpot>>;
  let allSpotsValid = true;
  for (const s of FIRST_CATCH_SPOTS) {
    const spotState = parseSpot(r[s], FIRST_CATCH_SPOT_CAPS[s] ?? 0);
    if (!spotState) {
      allSpotsValid = false;
      break;
    }
    parsed[s] = spotState;
  }
  if (allSpotsValid) return parsed as FirstCatch;
  if (int(r.n) && int(r.legendAt) && typeof r.epic === 'boolean' && typeof r.legend === 'boolean') {
    if (!r.epic && !r.legend) return endedFirstCatch();
    const pondCap = FIRST_CATCH_SPOT_CAPS.pond ?? 0;
    const hasRiverCatch = FISH.some(f => f.spot === 'river'
      && Object.values(dex[f.id] ?? {}).some(rec => (rec?.count ?? 0) > 0));
    return {
      pond: (r.n as number) < pondCap ? { n: r.n as number, active: true } : endedFirstCatchSpot(),
      river: hasRiverCatch ? endedFirstCatchSpot() : newFirstCatchSpot(),
    };
  }
  const dexCatches = Object.values(dex).reduce((sum, forms) =>
    sum + Object.values(forms).reduce((s, rec) => s + (rec?.count ?? 0), 0), 0);
  return firstCatchOfLegacy(dexCatches, fame);
}

const isIsoTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** 조리 위생 — 대기 시간 있는 레시피 id, 수량(1~보관함 상한), 수량과 같은 길이의 boolean 목록, ISO 시각이 모두 성립해야 살린다 */
function safeCooking(v: unknown, uidGen: () => string): Cooking | null {
  const r = v as Partial<Cooking> | null;
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return null;
  const recipe = recipeById(r.recipe);
  if (!recipe || recipeWaitMs(recipe) <= 0) return null;
  if (typeof r.count !== 'number' || !Number.isInteger(r.count) || r.count < 1 || r.count > COOK_STORAGE_CAP) return null;
  if (!Array.isArray(r.bonus) || r.bonus.length !== r.count || !r.bonus.every(b => typeof b === 'boolean')) return null;
  if (!isIsoTime(r.startedAt)) return null;
  const id = typeof r.id === 'string' && r.id.length > 0 ? r.id : uidGen();
  return { id, recipe: recipe.id, count: r.count, bonus: [...r.bonus], startedAt: r.startedAt };
}

/** 조리 대기열 위생 — 현재 조리가 있을 때만 유효 대기 레시피·수량·bonus 항목을 보관함 상한까지 남긴다 */
function safeCookingQueue(
  v: unknown, cooking: Cooking | null, uidGen: () => string,
): CookingQueueItem[] {
  if (!cooking || !Array.isArray(v)) return [];
  const out: CookingQueueItem[] = [];
  let used = cooking.count;
  for (const raw of v) {
    const r = raw as Partial<CookingQueueItem> | null;
    if (typeof r !== 'object' || r === null || Array.isArray(r)) continue;
    const recipe = recipeById(r.recipe);
    if (!recipe || recipeWaitMs(recipe) <= 0) continue;
    if (typeof r.count !== 'number' || !Number.isInteger(r.count) || r.count < 1 || r.count > COOK_STORAGE_CAP) continue;
    if (!Array.isArray(r.bonus) || r.bonus.length !== r.count || !r.bonus.every(b => typeof b === 'boolean')) continue;
    if (used + r.count > COOK_STORAGE_CAP) break;
    const id = typeof r.id === 'string' && r.id.length > 0 ? r.id : uidGen();
    out.push({ id, recipe: recipe.id, count: r.count, bonus: [...r.bonus] });
    used += r.count;
  }
  return out;
}

/** 슬롯 한 칸 위생 — 그 슬롯에 넣는 종류의 요리 id와 ISO 시각만 살린다 */
function safeSlot(v: unknown, kind: 'lunch' | 'bait'): SlotEffect | null {
  const r = v as Partial<SlotEffect> | null;
  if (typeof r !== 'object' || r === null) return null;
  if (recipeById(r.id)?.kind !== kind || !isIsoTime(r.endsAt)) return null;
  return { id: r.id as string, endsAt: r.endsAt };
}

function safeSlots(v: unknown): GameState['slots'] {
  const r = typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const bait2 = safeSlot(r.bait2, 'bait');
  return {
    lunch: safeSlot(r.lunch, 'lunch'),
    bait: safeSlot(r.bait, 'bait'),
    ...(bait2 ? { bait2 } : {}),
  };
}

/** 기운 얻기 해역 덮어쓰기 위생 — boolean 값만 살린다. 모르는 해역 키는 버리지 않는다(전방 호환) */
function safeEnergyTargets(v: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const [zone, on] of Object.entries(v)) if (typeof on === 'boolean') out[zone] = on;
  return out;
}

/** 환불 영수증 위생 — 골드는 0 이상 정수, 항목은 이전 미끼 id의 양의 정수 개수만 살린다. 항목이 없으면 영수증이 아니다 */
function safeBaitRefund(v: unknown): BaitRefund | null {
  const r = v as Partial<BaitRefund> | null;
  if (typeof r !== 'object' || r === null) return null;
  if (typeof r.gold !== 'number' || !Number.isInteger(r.gold) || r.gold < 0) return null;
  const items: Record<string, number> = {};
  for (const [id, n] of Object.entries(safeRecord<unknown>(r.items))) {
    if (Object.hasOwn(LEGACY_BAIT_REFUND, id) && typeof n === 'number' && Number.isInteger(n) && n > 0) items[id] = n;
  }
  return Object.keys(items).length > 0 ? { gold: r.gold, items } : null;
}

// 위치 위생 — 모르는 값이면 집으로. 지역 id만 존재를 검사하지 않고 통과시킨다:
// 세이브 위생은 형태의 복구고, 없는 목적지의 이동을 거부하는 행동 검증은
// travel 액션 처리의 isKnownLocation이 따로 한다.
// **런타임 문자열 통과** — 구세이브의 구 지역 id(ocean 등)도 형태만 맞으면 그대로 남긴다.
// 없는 지역이 들어와도 부팅 시 App이 팩을 못 찾으면 고향 항구로 떨어진다(sceneOf).
function safeLocation(v: unknown): LocationRef {
  const l = v as Partial<LocationRef> | undefined;
  if (l && typeof l.id === 'string') {
    if (l.kind === 'region') return { kind: 'region', id: l.id as RegionId };
    if (l.kind === 'base' && isKnownLocation({ kind: 'base', id: l.id })) {
      return { kind: 'base', id: l.id as BaseId };
    }
  }
  return { kind: 'base', id: 'home' };
}

// 이벤트 구역 복귀 장소 위생 — 실제 있는 장소 가운데 이벤트 구역이 아닌 곳만 살린다.
// 없거나 손상된 값은 null로 두어 퇴장 시 배 단계에 따른 기본 복귀를 쓴다.
function safeEventReturn(v: unknown): LocationRef | null {
  if (typeof v !== 'object' || v === null) return null;
  const l = v as Partial<LocationRef>;
  if (typeof l.id !== 'string' || !isKnownLocation({ kind: l.kind ?? '', id: l.id })) return null;
  if (l.kind === 'region') return l.id === 'championship' ? null : { kind: 'region', id: l.id as RegionId };
  return { kind: 'base', id: l.id as BaseId };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 개체 위생 — uid/fishId/form이 성립하지 않는 항목은 버린다 (손상 세이브·수입 방어)
function safeInstance(raw: unknown, uid: () => string): FishInstance | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const i = raw as Partial<FishInstance>;
  if (typeof i.fishId !== 'string') return null;
  return {
    uid: typeof i.uid === 'string' && i.uid ? i.uid : uid(),
    fishId: i.fishId,
    form: i.form === 'variant' ? 'variant' : 'normal',
    size: typeof i.size === 'number' ? i.size : null,
    caughtAt: typeof i.caughtAt === 'string' ? i.caughtAt : null,
    spot: typeof i.spot === 'string' ? i.spot : null,
    judgment: i.judgment === 'perfect' || i.judgment === 'good' || i.judgment === 'normal' || i.judgment === 'auto'
      ? i.judgment : null,
    locked: i.locked === true,
  };
}

/** Postgres uuid 열 진입 경계용 정규화 — bag·exhibit 개체 중 비-UUID 또는 대소문자 무시 중복 uid를 재발급하고,
 *  보존되는 유효 UUID도 소문자로 정규화한다.
 *  전시대(exhibit)의 희소 슬롯 인덱스를 보존하고, 모든 개체가 이미 고유한 소문자 유효 UUID면 원본 상태를 그대로 돌려준다. */
export function ensureUuidInstances(
  state: GameState,
  newUid: () => string = () => crypto.randomUUID(),
): GameState {
  const seen = new Set<string>();
  let bagNeedsFix = false;
  let exhibitNeedsFix = false;

  for (const inst of state.bag) {
    const lower = inst.uid.toLowerCase();
    if (!UUID_RE.test(inst.uid) || seen.has(lower)) {
      bagNeedsFix = true;
    } else {
      seen.add(lower);
      if (lower !== inst.uid) bagNeedsFix = true;
    }
  }
  state.exhibit.forEach(inst => {
    if (!inst) return;
    const lower = inst.uid.toLowerCase();
    if (!UUID_RE.test(inst.uid) || seen.has(lower)) {
      exhibitNeedsFix = true;
    } else {
      seen.add(lower);
      if (lower !== inst.uid) exhibitNeedsFix = true;
    }
  });
  if (!bagNeedsFix && !exhibitNeedsFix) return state;

  const assigned = new Set<string>();
  const allocateUnique = (): string => {
    let next = newUid();
    while (!UUID_RE.test(next) || seen.has(next.toLowerCase()) || assigned.has(next.toLowerCase())) {
      next = newUid();
    }
    const lower = next.toLowerCase();
    seen.add(lower);
    assigned.add(lower);
    return lower;
  };
  const normalize = (inst: FishInstance): FishInstance => {
    const lower = inst.uid.toLowerCase();
    if (UUID_RE.test(inst.uid) && !assigned.has(lower)) {
      assigned.add(lower);
      return lower === inst.uid ? inst : { ...inst, uid: lower };
    }
    return { ...inst, uid: allocateUnique() };
  };

  let bag = state.bag;
  if (bagNeedsFix) {
    bag = state.bag.map(normalize);
  } else {
    for (const inst of state.bag) assigned.add(inst.uid.toLowerCase());
  }
  let exhibit = state.exhibit;
  if (exhibitNeedsFix) {
    exhibit = [];
    state.exhibit.forEach((inst, idx) => {
      if (!inst) return;
      exhibit[idx] = normalize(inst);
    });
  }
  return { ...state, bag, exhibit };
}

function safeInstances(v: unknown, uid: () => string): FishInstance[] {
  if (!Array.isArray(v)) return [];
  const out: FishInstance[] = [];
  for (const raw of v) {
    const inst = safeInstance(raw, uid);
    if (inst) out.push(inst);
  }
  return out;
}

// 전시대 위생 — 인덱스가 칸 번호라 **자리를 보존**한다. JSON 왕복은 구멍을 null로 쓰므로
// 무효 항목은 건너뛰되 뒤 항목을 당기지 않는다 (safeInstances처럼 접으면 칸이 밀린다).
function safeExhibit(v: unknown, uid: () => string): FishInstance[] {
  if (!Array.isArray(v)) return [];
  const out: FishInstance[] = [];
  v.forEach((raw, idx) => {
    const inst = safeInstance(raw, uid);
    if (inst) out[idx] = inst;
  });
  return out;
}

// 도감 위생 — 종→폼→기록 3중 구조 검사. 모르는 폼 키는 버리지 않고 통과시킨다
// (미래 폼이 붙은 세이브를 구 코드가 열었다가 되돌아와도 기록이 날아가지 않게)
function safeDex(v: unknown): GameState['dex'] {
  const out: GameState['dex'] = {};
  for (const [id, forms] of Object.entries(safeRecord<unknown>(v))) {
    if (typeof forms !== 'object' || forms === null) continue;
    const kept: Partial<Record<FormId, FormRecord>> = {};
    for (const [form, rec] of Object.entries(forms as Record<string, unknown>)) {
      if (typeof rec !== 'object' || rec === null) continue;
      const r = rec as Partial<FormRecord>;
      if (typeof r.count !== 'number' || r.count <= 0) continue;
      kept[form as FormId] = {
        count: r.count,
        maxSize: typeof r.maxSize === 'number' ? r.maxSize : null,
        first: typeof r.first === 'string' ? r.first : null,
      };
    }
    if (Object.keys(kept).length > 0) out[id] = kept;
  }
  return out;
}

/** uidGen: 이관 개체에 붙일 식별자 생성기 — 순수성 유지를 위한 주입 지점
    (기본값만 전역 crypto를 읽는다. Node 19+/모든 근래 브라우저에 존재) */
export function migrate(raw: unknown, uidGen: () => string = () => crypto.randomUUID()): GameState {
  const base = newState();
  if (typeof raw !== 'object' || raw === null) return base;
  let s: AnySave = { ...(raw as AnySave) };
  let v = typeof s.v === 'number' ? s.v : 1;
  while (v < base.v) {
    const step = MIGRATIONS[v];
    if (!step) break;
    s = step(s, uidGen);
    v++;
  }
  // 최종 위생 처리 — 손상된 필드는 기본값으로
  // 은퇴한 눈사람 세트는 위생 함수가 legacy id를 버리기 전에 먼저 코스튬으로 옮긴다.
  const retired = retireSnowmanSet(s);
  const boat = typeof s.boat === 'number' ? s.boat : 0;
  const hats = safeHats(retired.hats);
  const outfits = safeOutfits(retired.outfits);
  const costumes = safeCostumes(retired.costumes);
  const boatSkins = safeBoatSkins(retired.boatSkins);
  const look = safeLook(retired.look);
  const dex = safeDex(s.dex);
  const fame = typeof s.fame === 'number' ? s.fame : 0;
  const cooking = safeCooking(s.cooking, uidGen);
  return {
    ...base,
    gold: typeof s.gold === 'number' ? s.gold : 0,
    fame,
    boat,
    rod: typeof s.rod === 'number' ? s.rod : 1,
    bag: safeInstances(s.bag, uidGen),
    exhibit: safeExhibit(s.exhibit, uidGen),
    dex,
    coupons: safeStrings(s.coupons),
    location: safeLocation(s.location),
    eventReturn: safeEventReturn(s.eventReturn),
    visited: safeStrings(s.visited) as RegionId[],
    artifacts: safeStrings(s.artifacts),
    ...safeArtifactLevels(s.artifactLevels, safeStrings(s.artifacts)),
    items: safeItems(s.items),
    cooking,
    cookingQueue: safeCookingQueue(s.cookingQueue, cooking, uidGen),
    slots: safeSlots(s.slots),
    energyTargets: safeEnergyTargets(s.energyTargets),
    baitRefund: safeBaitRefund(s.baitRefund),
    pity: safePity(s.pity),
    namedPity: safeNamedPity(s.namedPity),
    firstCatch: safeFirstCatch(s.firstCatch, dex, fame),
    tutorials: Array.isArray(s.tutorials) ? s.tutorials.filter(isTutorialId) : [],
    look: sanitizeLook(look, hats, outfits, costumes, boatSkins, boat),
    hats,
    outfits,
    costumes,
    boatSkins,
    achievements: safeAchievements(s.achievements),
    achievementCounters: safeAchievementCounters(s.achievementCounters),
    clearedNamed: safeStrings(s.clearedNamed),
    autoLockOnCatch: s.autoLockOnCatch === true,
    autoLockedIds: safeAutoLockedIds(s.autoLockedIds),
    fortune: safeFortune(s.fortune),
    potions: safePotions(s.potions),
  };
}

/** 은퇴한 눈사람 세트를 코스튬으로 옮긴다 — 보유·착용 어느 쪽이든 legacy가 있으면 `snowman`을 지급한다.
 *  legacy id는 목록과 외형에서 지우고, 착용 중이었고 이미 코스튬이 없으면 `snowman`을 입힌다.
 *  legacy가 없으면 원본을 그대로 돌려준다. 같은 세이브를 다시 이관해도 결과가 같다. */
function retireSnowmanSet(s: AnySave): AnySave {
  const hats = Array.isArray(s.hats) ? s.hats : null;
  const outfits = Array.isArray(s.outfits) ? s.outfits : null;
  const legacyHatOwned = hats?.some(h => typeof h === 'string' && LEGACY_SNOWMAN_ITEMS[h] !== undefined) ?? false;
  const legacyOutfitOwned = outfits?.some(o => typeof o === 'string' && LEGACY_SNOWMAN_ITEMS[o] !== undefined) ?? false;
  const rec = typeof s.look === 'object' && s.look !== null ? s.look as Record<string, unknown> : null;
  const wearingHat = rec?.hat === 'snowman-head';
  const wearingOutfit = rec?.outfit === 'snowman-body';
  if (!legacyHatOwned && !legacyOutfitOwned && !wearingHat && !wearingOutfit) return s;

  const costumes = Array.isArray(s.costumes) ? [...s.costumes] : [];
  if (!costumes.includes('snowman')) costumes.push('snowman');
  const look = rec === null ? s.look : {
    ...rec,
    ...(wearingHat ? { hat: null } : {}),
    ...(wearingOutfit ? { outfit: 'base' } : {}),
    ...((wearingHat || wearingOutfit) && (rec.costume === undefined || rec.costume === null)
      ? { costume: 'snowman' } : {}),
  };
  return {
    ...s,
    ...(hats ? { hats: hats.filter(h => !(typeof h === 'string' && LEGACY_SNOWMAN_ITEMS[h] !== undefined)) } : {}),
    ...(outfits ? { outfits: outfits.filter(o => !(typeof o === 'string' && LEGACY_SNOWMAN_ITEMS[o] !== undefined)) } : {}),
    costumes,
    look,
  };
}

/** 외형 위생 — 모자는 보유 목록에 있어야 하고, 의상은 시작 의상이거나 보유 목록에 있어야 한다.
 *  코스튬은 보유 목록에, 배 스킨은 보유 목록에 있으면서 배 1단계 이상이어야 한다. 어긋나면 기본값으로 되돌린다 */
function sanitizeLook(
  look: Look,
  hats: readonly string[],
  outfits: readonly string[],
  costumes: readonly string[],
  boatSkins: readonly string[],
  boat: number,
): Look {
  const hat = look.hat === null || hats.includes(look.hat) ? look.hat : null;
  const outfit = isStarterOutfit(look.outfit) || outfits.includes(look.outfit) ? look.outfit : DEFAULT_LOOK.outfit;
  const costume = look.costume === null || costumes.includes(look.costume) ? look.costume : null;
  const boatSkin = boat >= 1 && look.boatSkin !== null && boatSkins.includes(look.boatSkin) ? look.boatSkin : null;
  const shirt = inPalette(look.shirt, SHIRT_COLORS) ? look.shirt : DEFAULT_LOOK.shirt;
  const pants = inPalette(look.pants, PANTS_COLORS) ? look.pants : DEFAULT_LOOK.pants;
  return { shirt, pants, hat, outfit, costume, boatSkin };
}

/** 자동 잠금 추적 맵 위생 — 비어 있지 않은 문자열 키와 문자열 uid만 살린다.
 *  fastCatch 등 가방 없이 조립하는 경로도 통과하므로 bag 존재 여부로 걸러내지 않는다 */
function safeAutoLockedIds(raw: unknown): Record<string, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.length > 0 && k !== '__proto__' && k !== 'constructor' && k !== 'prototype'
      && typeof v === 'string' && v.length > 0) {
      out[k] = v;
    }
  }
  return out;
}

/** 업적 맵 위생 — 문자열 키와 'claimable' | 'claimed' 값이면 모르는 업적 id도 보존한다 */
function safeAchievements(raw: unknown): AchievementMap {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: AchievementMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && k.length > 0 && (v === 'claimable' || v === 'claimed')) {
      out[k] = v;
    }
  }
  return out;
}

/** 업적 카운터 위생 — 기본 7종과 수동 집계(manual.*) 키의 유한 비음수 정수만 보존한다 */
function safeAchievementCounters(raw: unknown): AchievementCounters {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: AchievementCounters = {};
  for (const [k, v] of Object.entries(src)) {
    if (!isAchievementCounterKey(k)) continue;
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
      out[k] = v;
    }
  }
  return out;
}

/** 가진 모자 위생 — 있는 모자 id만 처음 나온 순서로 한 번씩 살린다 */
function safeHats(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((h): h is string => hatById(h) !== undefined))];
}

// ---------- 아이템 (스택형 — 세이브 v8 접기) ----------

/** 아이템 추가(구매·지급) — n은 1 이상 정수만. 음수 지원 안 함(차감은 takeItem 하나). 상한(ITEM_CAP)을 넘지 않는다 */
export function addItem(state: GameState, itemId: string, n: number): GameState {
  if (!Number.isInteger(n) || n < 1) return state;
  const cur = state.items[itemId] ?? 0;
  const next = Math.min(itemCapOf(itemId), cur + n);
  if (next === cur) return state;
  return { ...state, items: { ...state.items, [itemId]: next } };
}

/** 아이템 차감 — 기본 1개, 유물 레벨업은 개수를 넘긴다. 모자라면 무변환(위 방어).
 *  0에 도달하면 행을 접는다(보유 부재와 동의어라 세이브가 쓰레기로 쌓이지 않는다) */
export function takeItem(state: GameState, itemId: string, count = 1): GameState {
  const cur = state.items[itemId] ?? 0;
  if (cur < count || cur <= 0) return state;
  if (cur - count <= 0) {
    const { [itemId]: _gone, ...rest } = state.items;
    return { ...state, items: rest };
  }
  return { ...state, items: { ...state.items, [itemId]: cur - count } };
}

// ---------- 상태 변경 ----------

// 로컬 기준 오늘 날짜 — toISOString은 UTC라 KST 오전 9시 전 캐치가 전날로 찍힌다
export function localDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 개체를 가방에 넣고 도감(dex)을 갱신한다 — 폼 분기 없이 dex[id][form] 키 접근 하나.
// today는 주입(순수성): caughtAt(ISO/UTC)에서 날짜를 잘라 쓰면 KST 오전 9시 전 캐치가
// 전날로 찍힌다 (v0.3.1 firstCaught UTC 버그 재발 금지).
/** 도감 1행 전진 — addCatch와 서버 fast path의 단일 근원.
 *  count+1 · maxSize 갱신(null 크기면 유지) · first 최초 1회. */
export function nextDexRec(
  prev: FormRecord | undefined, size: number | null, today: string,
): FormRecord {
  return {
    count: (prev?.count ?? 0) + 1,
    maxSize: size === null
      ? (prev?.maxSize ?? null)
      : Math.max(prev?.maxSize ?? 0, size),
    first: prev?.first ?? today, // 최초 1회만
  };
}

/** 이번 캐치로 얻는 명성 — 등급 기본 명성에 행운 배수(fameLuck)를 곱해 반올림한다 */
export function catchFameOf(fish: Fish, fameLuck = 1): number {
  return Math.round(RARITY[fish.rarity].fame * Math.max(0, fameLuck));
}

export function addCatch(
  state: GameState, inst: FishInstance, fish: Fish, today: string = localDate(), fameLuck = 1,
): GameState {
  const rec = nextDexRec(state.dex[inst.fishId]?.[inst.form], inst.size, today);
  return {
    ...state,
    bag: [...state.bag, inst],
    dex: { ...state.dex, [inst.fishId]: { ...state.dex[inst.fishId], [inst.form]: rec } },
    fame: state.fame + catchFameOf(fish, fameLuck),
  };
}

// ---------- 가방 용량 ----------
// "가장 안 특별한" 순서 — 놓아줄 후보를 고르는 단일 기준.
// 등급 → 개체 판매가(priceOfInstance) → 크기 → uid(결정성). 판매가가 폼 배수를 포함하므로
// 비싼 폼(변이)은 같은 어종 일반보다 늦게 나가고, 더 싼 어종의 변이보다 일반이 늦을 수 있다.
// 크기 미상(이관 개체)은 가장 작은 것 취급: 정보가 없는 개체를 붙들고 있을 이유가 없고,
// 기록은 어차피 records에 남는다.
/** 어종 x 폼 판매가표 — 서버가 SQL에서 compareBlandness와 같은 순서로 후보를 고르는 데 쓴다.
 *  가격은 priceOf 그대로다. 서버는 이 표를 조인해 (판매가, 크기, uid) 순으로 정렬한다. */
export function evictionPriceRows(): { fishId: string; rarity: Fish['rarity']; form: FormId; price: number }[] {
  return FISH.flatMap(f => (Object.keys(MUTATION_WEIGHTS) as FormId[]).map(form => ({
    fishId: f.id, rarity: f.rarity, form, price: priceOf(f, form),
  })));
}

/** 개체 간 "안 특별함" 비교 — overflowUids 정렬과 서버 피해자 선정의 단일 근원.
 *  0 미만 = a가 더 먼저 놓아줄 후보. */
export function compareBlandness(a: FishInstance, b: FishInstance): number {
  const fa = instanceFish(a);
  const fb = instanceFish(b);
  const ra = fa ? RARITY[fa.rarity].order : -1;
  const rb = fb ? RARITY[fb.rarity].order : -1;
  if (ra !== rb) return ra - rb;
  const pa = fa ? priceOf(fa, a.form) : 0;
  const pb = fb ? priceOf(fb, b.form) : 0;
  if (pa !== pb) return pa - pb;
  const sa = a.size ?? -1;
  const sb = b.size ?? -1;
  if (sa !== sb) return sa - sb;
  return a.uid.localeCompare(b.uid);
}

/** 등급 우선순위 피해자 선정 — 서버가 등급별 top-1행(삭제·일반·희귀·영웅·전설 순)만
 *  읽어와 이 함수에 넘긴다. 풀가방 정렬(overflowUids)과 같은 개체를 고른다:
 *  등급이 먼저 갈리고, 동급 내에서는 compareBlandness다.
 *  unlockedPrev는 토글식 자동 잠금 교체로 방금 잠금이 풀린 기존 개체(DB에서는 아직 잠김) — 있으면 기존 후보에 합류한다.
 *  반환: evictUid(구 놈 방생) — 없으면 null. evictNew(새 놈 즉시 방생) 여부. */
export function pickEvict(
  tops: readonly (FishInstance | null)[], inst: FishInstance, unlockedPrev: FishInstance | null = null,
): { evictUid: string | null; evictNew: boolean } {
  const dbTop = tops.find(t => t !== null) ?? null;
  const top = dbTop && unlockedPrev
    ? (compareBlandness(dbTop, unlockedPrev) <= 0 ? dbTop : unlockedPrev)
    : (dbTop ?? unlockedPrev);
  if (!top) return { evictUid: null, evictNew: false }; // 전부 잠김 — 상한 초과 유지
  if (inst.locked) return { evictUid: top.uid, evictNew: false }; // 새로 잠긴 개체는 초과 대상에서 보호한다
  return compareBlandness(top, inst) <= 0
    ? { evictUid: top.uid, evictNew: false }
    : { evictUid: null, evictNew: true }; // 새 놈이 가장 안 특별 — 그 자리에서 놓아준다
}

/** 이 가방에 실제로 적용되는 상한 — **래칫**이다. 이미 상한을 넘겨 들고 있으면 그 수가 상한이 된다.
 *
 * v0.4.0 가방은 어종 문자열 배열이라 수천 마리를 쌓아둔 유저가 있다. 고정 상한을 그대로 들이대면
 * 이관 후 **첫 캐치 한 번에 수천 마리가 골드 0원에 방생된다** — 방생은 명성만 남기는데 명성은
 * 이미 받은 뒤라 순수 손실이다. 상한의 뜻은 "더 담지 못한다"지 "몰수한다"가 아니다.
 *
 * 래칫이면 자산을 하나도 건드리지 않고 의미가 성립한다: 넘겨 든 유저는 **늘리지 못할 뿐**이고,
 * 팔아서 기본 상한 아래로 내려오면 그때부터 평소 규칙이 적용된다. 골드를 지어내지도 않는다.
 */
export const bagCapacity = (boat: number, bag: readonly FishInstance[], bonus = 0): number =>
  Math.max(capOfBoat(boat, bonus), bag.length);

// boat는 상태에서 항상 0..MAX_BOAT로 정규화되지만, 방어적으로 범위 밖이면 클램프한다.
// 맨발(0)은 BOATS 행이 없으므로 WALK_BAG_CAP, 이상은 행의 bagCap을 쓴다.
// bonus는 배의 가방 칸에 더하는 비율(길드 가방 용량 보너스)이다. 칸 수에 한 번 더하고 반올림한다.
export const capOfBoat = (boat: number, bonus = 0): number => {
  const base = boat < 1 ? WALK_BAG_CAP : boatAt(boat)!.bagCap;
  return base + Math.round(base * bonus);
};

const BLAND_META: Record<string, { order: number; normalPrice: number; variantPrice: number }> = Object.create(null);
for (const f of FISH) {
  BLAND_META[f.id] = {
    order: RARITY[f.rarity].order,
    normalPrice: priceOf(f, 'normal'),
    variantPrice: priceOf(f, 'variant'),
  };
}

/** 넘친 만큼 놓아줄 개체를 고른다 — 잠근 개체는 절대 후보가 아니다 */
export function overflowUids(bag: readonly FishInstance[], capacity: number): string[] {
  const over = bag.length - capacity;
  if (over <= 0) return [];
  if (over === 1) {
    let i = 0;
    let best: FishInstance | null = null;
    for (; i < bag.length; i++) {
      if (!bag[i].locked) { best = bag[i]; i++; break; }
    }
    if (best === null) return [];
    const firstMeta = BLAND_META[best.fishId];
    let bestR = firstMeta ? firstMeta.order : -1;
    let bestP = firstMeta ? (best.form === 'variant' ? firstMeta.variantPrice : firstMeta.normalPrice) : 0;
    let bestS = best.size ?? -1;
    for (; i < bag.length; i++) {
      const item = bag[i];
      if (item.locked) continue;
      if (item.fishId === best.fishId && item.form === best.form) {
        const s = item.size ?? -1;
        if (s > bestS || (s === bestS && item.uid.localeCompare(best.uid) >= 0)) continue;
        best = item;
        bestS = s;
        continue;
      }
      const meta = BLAND_META[item.fishId];
      const r = meta ? meta.order : -1;
      if (r > bestR) continue;
      const p = meta ? (item.form === 'variant' ? meta.variantPrice : meta.normalPrice) : 0;
      if (r === bestR && p > bestP) continue;
      const s = item.size ?? -1;
      if (r === bestR && p === bestP && (s > bestS || (s === bestS && item.uid.localeCompare(best.uid) >= 0))) continue;
      best = item;
      bestR = r;
      bestP = p;
      bestS = s;
    }
    return [best.uid];
  }
  const candidates = bag.filter(i => !i.locked).sort(compareBlandness);
  // 전부 잠갔으면 놓아줄 게 없다 — 상한을 넘긴 채로 둔다.
  // 잠금은 유저가 개체마다 명시적으로 건 것이고, 여기서 캐치를 거부하면 실패 페널티가 된다.
  return candidates.slice(0, over).map(i => i.uid);
}

/** 일괄 어획 시 매 캐치 가방 배열 복사·전체 선형 스캔을 없애는 증분 최소 힙 가방 누산기.
 *  compareBlandness(등급 → 판매가 → 크기 → uid.localeCompare)와 완전히 동일한 순서로 잠기지 않은 개체를 방생하며,
 *  삽입 순서를 보존한 최종 FishInstance[]를 루프 종료 후 한 번에 실체화한다. */
export class FastBagAccumulator {
  private readonly bagLog: (FishInstance | null)[];
  private liveCount: number;
  private readonly heapIdx: number[] = [];
  private readonly heapOrder: number[] = [];
  private readonly heapPrice: number[] = [];
  private readonly heapSize: number[] = [];
  private readonly heapUid: string[] = [];
  private readonly lockedMaxByKey = new Map<string, number>();
  private readonly lockedIndexByUid = new Map<string, number>();

  constructor(initialBag: readonly FishInstance[]) {
    const len = initialBag.length;
    this.bagLog = new Array<FishInstance | null>(len);
    this.liveCount = len;
    for (let i = 0; i < len; i++) {
      const inst = initialBag[i];
      this.bagLog[i] = inst;
      if (inst.locked) {
        this.recordLocked(i, inst);
      } else {
        this.appendHeapNode(i, inst);
      }
    }
    // Floyd bottom-up heapify — 초기 O(M) 구성
    for (let k = (this.heapIdx.length >> 1) - 1; k >= 0; k--) {
      this.siftDown(k);
    }
  }

  /** 현재 가방에 살아 있는 개체 수 */
  get size(): number {
    return this.liveCount;
  }

  /** 토글식 자동 잠금 판정을 O(1) 색인으로 수행하고, 잠금이 풀린 기존 자동 잠금 개체를 힙 후보에 합류시킨다 */
  applyCatchAutoLock(
    autoLockOnCatch: boolean,
    autoLockedIds: Readonly<Record<string, string>>,
    rawInst: FishInstance,
  ): CatchAutoLockDecision {
    if (!autoLockOnCatch) {
      return { inst: rawInst, autoLockedIds: autoLockedIds as Record<string, string>, unlockedPrev: null };
    }
    const key = autoLockKey(rawInst.fishId, rawInst.form);
    const maxLockedSize = this.lockedMaxByKey.get(key) ?? null;
    const prevUid = Object.hasOwn(autoLockedIds, key) ? autoLockedIds[key] : undefined;
    const prevIdx = prevUid !== undefined ? this.lockedIndexByUid.get(prevUid) : undefined;
    const prevAuto = prevIdx !== undefined ? this.bagLog[prevIdx] : null;
    const decision = decideCatchAutoLock(autoLockOnCatch, autoLockedIds, rawInst, maxLockedSize, prevAuto);
    if (decision.unlockedPrev && prevIdx !== undefined) {
      this.bagLog[prevIdx] = decision.unlockedPrev;
      this.lockedIndexByUid.delete(decision.unlockedPrev.uid);
      this.heapPush(prevIdx, decision.unlockedPrev);
    }
    return decision;
  }

  /** 새 개체를 추가하고 래칫 상한(Math.max(cap, prevLen))을 넘는 만큼 최소 힙에서 O(log M)으로 방생한다 */
  pushAndTrim(inst: FishInstance, cap: number): FishInstance[] {
    const prevLen = this.liveCount;
    const effectiveCap = Math.max(cap, prevLen);
    const idx = this.bagLog.length;
    this.bagLog.push(inst);
    this.liveCount += 1;
    if (inst.locked) {
      this.recordLocked(idx, inst);
    } else {
      this.heapPush(idx, inst);
    }
    let over = this.liveCount - effectiveCap;
    if (over <= 0) return [];
    const evicted: FishInstance[] = [];
    while (over > 0 && this.heapIdx.length > 0) {
      const evictIdx = this.heapPop();
      const item = this.bagLog[evictIdx];
      if (item === null) continue;
      this.bagLog[evictIdx] = null;
      this.liveCount -= 1;
      evicted.push(item);
      over -= 1;
    }
    return evicted;
  }

  /** 원래 삽입 순서를 유지한 현재 가방 배열을 단 1회 순회로 실체화한다 */
  toArray(): FishInstance[] {
    const out = new Array<FishInstance>(this.liveCount);
    let w = 0;
    for (let i = 0; i < this.bagLog.length; i++) {
      const item = this.bagLog[i];
      if (item !== null) out[w++] = item;
    }
    if (w !== out.length) out.length = w;
    return out;
  }

  private recordLocked(idx: number, inst: FishInstance): void {
    this.lockedIndexByUid.set(inst.uid, idx);
    const key = autoLockKey(inst.fishId, inst.form);
    const sz = inst.size ?? -1;
    const prevMax = this.lockedMaxByKey.get(key);
    if (prevMax === undefined || sz > prevMax) this.lockedMaxByKey.set(key, sz);
  }

  private appendHeapNode(bagIdx: number, inst: FishInstance): void {
    const meta = BLAND_META[inst.fishId];
    this.heapIdx.push(bagIdx);
    this.heapOrder.push(meta ? meta.order : -1);
    this.heapPrice.push(meta ? (inst.form === 'variant' ? meta.variantPrice : meta.normalPrice) : 0);
    this.heapSize.push(inst.size ?? -1);
    this.heapUid.push(inst.uid);
  }

  private less(i: number, j: number): boolean {
    const oi = this.heapOrder[i];
    const oj = this.heapOrder[j];
    if (oi !== oj) return oi < oj;
    const pi = this.heapPrice[i];
    const pj = this.heapPrice[j];
    if (pi !== pj) return pi < pj;
    const si = this.heapSize[i];
    const sj = this.heapSize[j];
    if (si !== sj) return si < sj;
    return this.heapUid[i].localeCompare(this.heapUid[j]) < 0;
  }

  private swap(i: number, j: number): void {
    const ti = this.heapIdx[i]; this.heapIdx[i] = this.heapIdx[j]; this.heapIdx[j] = ti;
    const to = this.heapOrder[i]; this.heapOrder[i] = this.heapOrder[j]; this.heapOrder[j] = to;
    const tp = this.heapPrice[i]; this.heapPrice[i] = this.heapPrice[j]; this.heapPrice[j] = tp;
    const ts = this.heapSize[i]; this.heapSize[i] = this.heapSize[j]; this.heapSize[j] = ts;
    const tu = this.heapUid[i]; this.heapUid[i] = this.heapUid[j]; this.heapUid[j] = tu;
  }

  private heapPush(bagIdx: number, inst: FishInstance): void {
    this.appendHeapNode(bagIdx, inst);
    this.siftUp(this.heapIdx.length - 1);
  }

  private heapPop(): number {
    const top = this.heapIdx[0];
    const last = this.heapIdx.length - 1;
    if (last > 0) {
      this.heapIdx[0] = this.heapIdx[last];
      this.heapOrder[0] = this.heapOrder[last];
      this.heapPrice[0] = this.heapPrice[last];
      this.heapSize[0] = this.heapSize[last];
      this.heapUid[0] = this.heapUid[last];
    }
    this.heapIdx.pop();
    this.heapOrder.pop();
    this.heapPrice.pop();
    this.heapSize.pop();
    this.heapUid.pop();
    if (this.heapIdx.length > 0) this.siftDown(0);
    return top;
  }

  private siftUp(pos: number): void {
    let i = pos;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  private siftDown(pos: number): void {
    const n = this.heapIdx.length;
    let i = pos;
    while (true) {
      const left = (i << 1) + 1;
      if (left >= n) break;
      const right = left + 1;
      const smallest = right < n && this.less(right, left) ? right : left;
      if (!this.less(smallest, i)) break;
      this.swap(i, smallest);
      i = smallest;
    }
  }
}

/** 자동 잠금 추적 키 — 어종×폼별 최대 1마리를 가리킨다 */
export const autoLockKey = (fishId: string, form: FormId): string => `${fishId}|${form}`;

/** autoLockedIds에서 지정된 uid 집합에 해당하는 항목을 뺀다. 변경이 없으면 원본 참조를 유지한다 */
export function pruneAutoLockedIds(
  map: Readonly<Record<string, string>>, uids: ReadonlySet<string>,
): Record<string, string> {
  if (uids.size === 0) return map as Record<string, string>;
  let changed = false;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) {
    if (uids.has(v)) { changed = true; continue; }
    out[k] = v;
  }
  return changed ? out : (map as Record<string, string>);
}

/** 방생 — 개체만 사라진다. 명성·도감은 잡는 순간 이미 확정됐으므로 건드리지 않는다 */
export function release(state: GameState, uids: readonly string[]): GameState {
  if (uids.length === 0) return state;
  if (uids.length === 1) {
    const uid = uids[0];
    let nextAutoLocked = state.autoLockedIds;
    for (const v of Object.values(state.autoLockedIds)) {
      if (v === uid) {
        nextAutoLocked = pruneAutoLockedIds(state.autoLockedIds, new Set([uid]));
        break;
      }
    }
    const bag = state.bag;
    let nextBag: FishInstance[];
    if (bag.length > 0 && bag[bag.length - 1].uid === uid) {
      nextBag = bag.slice(0, -1);
    } else {
      let idx = -1;
      for (let i = 0; i < bag.length; i++) {
        if (bag[i].uid === uid) { idx = i; break; }
      }
      if (idx === -1) return { ...state, autoLockedIds: nextAutoLocked };
      nextBag = bag.slice();
      nextBag.splice(idx, 1);
    }
    return {
      ...state,
      bag: nextBag,
      autoLockedIds: nextAutoLocked,
    };
  }
  const gone = new Set(uids);
  return {
    ...state,
    bag: state.bag.filter(i => !gone.has(i.uid)),
    autoLockedIds: pruneAutoLockedIds(state.autoLockedIds, gone),
  };
}

export function bagValue(state: GameState): number {
  return state.bag.reduce((s, i) => s + priceOfInstance(i), 0);
}

// 판매 가능액 = 가방 중 잠기지 않은 개체만 (잠금 = 실수 판매 방지, R1b)
export function sellableValue(state: GameState): number {
  return state.bag
    .filter(i => !i.locked)
    .reduce((s, i) => s + priceOfInstance(i), 0);
}

/** 판매 총액에 더하는 길드 판매가 보너스 금액 — 총액에 비율을 곱해 한 번 반올림한다. 화면 미리보기도 이 값을 쓴다 */
export function saleBonusOf(base: number, bonus: number): number {
  return Math.round(base * bonus);
}

// 선택 판매 — uid로 개체를 지목한다 (판매의 원자 단위 = 개체).
// 잠근 개체는 uid가 와도 팔리지 않는다(이중 방어)
// bonus는 판매가에 더하는 비율(길드 판매가 보너스)이다. 판매 총액에 한 번 더하고 반올림한다.
// luck은 보너스를 다 적용한 수령액에 곱하는 행운 배수(재물운)다 — 반올림은 마지막 곱 뒤 한 번.
export function sellSelected(state: GameState, uids: readonly string[], bonus = 0, luck = 1): GameState {
  const want = new Set(uids);
  const sold = state.bag.filter(i => want.has(i.uid) && !i.locked);
  const soldUids = new Set(sold.map(i => i.uid));
  const base = sold.reduce((s, i) => s + priceOfInstance(i), 0);
  return {
    ...state,
    gold: state.gold + Math.round((base + saleBonusOf(base, bonus)) * luck),
    bag: state.bag.filter(i => !soldUids.has(i.uid)),
    autoLockedIds: pruneAutoLockedIds(state.autoLockedIds, soldUids),
  };
}

// 전부 판매 — 잠근 개체는 가방에 남는다
export function sellAll(state: GameState): GameState {
  return sellSelected(state, state.bag.map(i => i.uid));
}

// 장소 이동 — 위치를 기록하고, 지역이면 방문 목록에 넣는다.
// **지역 게이트는 검증하지 않는다.** 낚시는 `canFish`가 서버에서 배 단계를 재검증하므로
// 클라가 못 갈 지역을 주장해도 얻는 게 없다. 이 액션의 목적은 **새로고침 후 재개 위치**와
// **방문 기록**이다. 항구는 여객선 빠른 이동으로 바다를 건너뛰어 닿으므로 리듀서가
// `canEnterBase`로 그 바다의 진입 배 단계를 재검증한다.
export function travel(state: GameState, to: LocationRef): GameState {
  const visited = to.kind === 'region' && !state.visited.includes(to.id)
    ? [...state.visited, to.id]
    : state.visited;
  return { ...state, location: to, visited };
}

// 개체 잠금 토글 — uid 목록을 받아 **일괄 지정**한다.
// 목록을 받는 이유: 가방 행 머리의 "이 종 전부 잠금"이 개체 N개를 한 액션으로 바꿔야 하고,
// 토글이 아니라 지정이라야 부분 잠금 상태에서 눌러도 결과가 예측 가능하다.
export function setLocked(state: GameState, uids: readonly string[], locked: boolean): GameState {
  const want = new Set(uids);
  return {
    ...state,
    bag: state.bag.map(i => (want.has(i.uid) && i.locked !== locked ? { ...i, locked } : i)),
    // 개별 잠금 걸기(수동 승격)와 풀기 모두 자동 잠금 추적에서 뺀다
    autoLockedIds: pruneAutoLockedIds(state.autoLockedIds, want),
  };
}

// 전시대 이동 — exhibit는 **희소 배열**이고 인덱스가 곧 칸 번호다. 빈 칸은 구멍으로 둔다
// (접으면 뒤 칸 물고기가 앞으로 밀린다). forEach는 구멍을 건너뛰므로 재조립에 안전하다.
// 규칙 검증(칸 범위·찬 칸·가방 상한)은 rules.canExhibit — 여기는 상태 전이만 한다.
export function moveExhibit(state: GameState, uid: string, slot: number | null): GameState {
  if (slot === null) {
    const inst = state.exhibit.find(i => i?.uid === uid);
    if (!inst) return state;
    const exhibit: FishInstance[] = [];
    state.exhibit.forEach((i, idx) => { if (i.uid !== uid) exhibit[idx] = i; });
    return { ...state, bag: [...state.bag, inst], exhibit };
  }
  const inst = state.bag.find(i => i.uid === uid);
  if (!inst) return state;
  const exhibit = [...state.exhibit];
  exhibit[slot] = inst;
  return {
    ...state,
    bag: state.bag.filter(i => i.uid !== uid),
    exhibit,
    autoLockedIds: pruneAutoLockedIds(state.autoLockedIds, new Set([uid])),
  };
}

/** 가장 앞의 빈 전시 칸 — 다 찼으면 null. 진열 버튼이 칸을 고르지 않게 하는 단일 출처 */
export function freeExhibitSlot(exhibit: readonly FishInstance[]): number | null {
  for (let i = 0; i < EXHIBIT_SLOTS; i++) if (!exhibit[i]) return i;
  return null;
}

/** 자동 잠금 계획 — 어종×폼(일반/돌연변이)마다 가장 큰 1마리만 잠긴 상태로 맞춘다.
 *  - lock: 그 최대 개체가 아직 안 잠겼으면 잠근다.
 *  - unlock: 같은 어종×폼에서 최대가 아닌데 잠긴 개체는 푼다(손으로 잠근 것도 포함 — 잠금 기준이
 *    대개 가장 큰 개체라 정리 대상으로 본다. 화면이 누르기 전에 확인을 받는다).
 *  - 이미 정리된 가방이면 둘 다 비어 있다(멱등).
 *  - 크기 미상(null)은 최소 취급(blandness와 같은 규약), 동률은 uid 사전순으로 결정적.
 *  계획은 이 순수 함수, 적용은 applyAutoLock — 서버가 현재 상태로 계획을 다시 계산해 한 액션으로 적용한다. */
export function autoLockPlan(bag: readonly FishInstance[]): { lock: string[]; unlock: string[] } {
  const bigger = (a: FishInstance, b: FishInstance): boolean => {
    const as = a.size ?? -1, bs = b.size ?? -1;
    return as > bs || (as === bs && a.uid.localeCompare(b.uid) < 0);
  };
  const top = new Map<string, FishInstance>();
  for (const i of bag) {
    const k = autoLockKey(i.fishId, i.form);
    const cur = top.get(k);
    if (!cur || bigger(i, cur)) top.set(k, i);
  }
  const tops = new Set([...top.values()].map(i => i.uid));
  return {
    lock: [...top.values()].filter(i => !i.locked).map(i => i.uid).sort(),
    unlock: bag.filter(i => i.locked && !tops.has(i.uid)).map(i => i.uid).sort(),
  };
}

/** 자동 잠금 적용 — 현재 가방의 계획을 계산해 잠금과 해제를 한 번에 반영하고,
 *  정리된 어종×폼별 최대 개체들을 autoLockedIds에 기록한다(기존 맵 교체). */
export function applyAutoLock(state: GameState): GameState {
  const { lock, unlock } = autoLockPlan(state.bag);
  const next = setLocked(setLocked(state, lock, true), unlock, false);
  const autoLockedIds: Record<string, string> = {};
  for (const i of next.bag) {
    if (i.locked) autoLockedIds[autoLockKey(i.fishId, i.form)] = i.uid;
  }
  return { ...next, autoLockedIds };
}

/** 토글식 자동 잠금 포획 판정 결과 — 풀 경로(applyAction)와 서버 fastCatch의 단일 진실원 */
export interface CatchAutoLockDecision {
  /** 잠금 여부가 반영된 새 개체 */
  inst: FishInstance;
  /** 갱신된 autoLockedIds 맵 */
  autoLockedIds: Record<string, string>;
  /** 자동 교체로 잠금이 풀린 기존 가방 개체(없으면 null). 가방 초과 후보에 합류한다 */
  unlockedPrev: FishInstance | null;
}

/** 포획 시 토글식 자동 잠금 판정 — maxLockedSize는 같은 어종×폼의 현재 가방 잠김 개체(수동·자동 모두 포함) 중
 *  size ?? -1의 최댓값(잠긴 개체가 없으면 null), prevAuto는 autoLockedIds[key]가 가리키는 현재 가방 개체다.
 *  기존 잠긴 개체가 없거나 새 개체가 최대 크기보다 크면 새 개체를 잠그고, 기존 자동 잠금 개체만 해제한다(수동 보호). */
export function decideCatchAutoLock(
  autoLockOnCatch: boolean,
  autoLockedIds: Readonly<Record<string, string>>,
  inst: FishInstance,
  maxLockedSize: number | null,
  prevAuto: FishInstance | null,
): CatchAutoLockDecision {
  if (!autoLockOnCatch) return { inst, autoLockedIds: autoLockedIds as Record<string, string>, unlockedPrev: null };
  const shouldLock = maxLockedSize === null || (inst.size ?? -1) > maxLockedSize;
  if (!shouldLock) return { inst, autoLockedIds: autoLockedIds as Record<string, string>, unlockedPrev: null };
  const key = autoLockKey(inst.fishId, inst.form);
  const nextInst: FishInstance = { ...inst, locked: true };
  const nextAutoLockedIds: Record<string, string> = { ...autoLockedIds, [key]: inst.uid };
  const unlockedPrev = prevAuto && prevAuto.locked && prevAuto.fishId === inst.fishId && prevAuto.form === inst.form
    ? { ...prevAuto, locked: false }
    : null;
  return { inst: nextInst, autoLockedIds: nextAutoLockedIds, unlockedPrev };
}

/** 풀 경로용 토글식 자동 잠금 적용 — 현재 가방에서 최대 잠금 크기와 기존 자동 잠금 개체를 읽어 decideCatchAutoLock에 넘긴다 */
export function applyCatchAutoLock(
  state: GameState, inst: FishInstance,
): { state: GameState; inst: FishInstance; unlockedPrev: FishInstance | null } {
  if (!state.autoLockOnCatch) return { state, inst, unlockedPrev: null };
  const key = autoLockKey(inst.fishId, inst.form);
  const prevUid = Object.hasOwn(state.autoLockedIds, key) ? state.autoLockedIds[key] : undefined;
  let maxLockedSize: number | null = null;
  let prevAuto: FishInstance | null = null;
  const bagRef = state.bag;
  for (let i = 0; i < bagRef.length; i++) {
    const b = bagRef[i];
    if (!b.locked) continue;
    if (b.fishId === inst.fishId && b.form === inst.form) {
      const sz = b.size ?? -1;
      if (maxLockedSize === null || sz > maxLockedSize) maxLockedSize = sz;
    }
    if (prevUid !== undefined && b.uid === prevUid) prevAuto = b;
  }
  const decision = decideCatchAutoLock(state.autoLockOnCatch, state.autoLockedIds, inst, maxLockedSize, prevAuto);
  const bag = decision.unlockedPrev
    ? state.bag.map(b => (b.uid === decision.unlockedPrev!.uid ? { ...b, locked: false } : b))
    : state.bag;
  const nextState = decision.autoLockedIds === state.autoLockedIds && bag === state.bag
    ? state
    : { ...state, bag, autoLockedIds: decision.autoLockedIds };
  return { state: nextState, inst: decision.inst, unlockedPrev: decision.unlockedPrev };
}

// 아래 세 판정은 공통 규칙 함수에 위임해 중복 구현을 막는다.
// 여기 남는 것은 "허용됐을 때 상태를 어떻게 바꾸는가"뿐. 반환 형태(null)는 기존 계약 유지.

// 낚싯대 강화: 골드 박치기, 상한 없음 (무한 골드 싱크)
export function tryUpgrade(state: GameState): GameState | null {
  if (!canUpgradeRod(state).ok) return null;
  return { ...state, gold: state.gold - upgradeCost(state.rod), rod: state.rod + 1 };
}

// 배 구매: 골드 차감 + 명성 하한 검증(명성은 소모하지 않음). boat 0 → 조각배부터.
export function tryBuyBoat(state: GameState): GameState | null {
  if (!canBuyBoat(state).ok) return null;
  const next = BOATS[state.boat]; // tier = boat+1
  return { ...state, gold: state.gold - next.price, boat: next.tier };
}

// 해역 낚시 자격: 배 단계 (마을 연못/강은 0 = 항상 가능)
export function canFishSpot(state: GameState, spotId: SpotId): boolean {
  return canFish(state, spotId).ok;
}

// 항해 속도 — 배가 있어야 대양에 나갈 수 있으므로 boat>=1 전제
export function boatSpeed(state: GameState): number {
  return BOATS[Math.max(state.boat, 1) - 1].speed;
}
