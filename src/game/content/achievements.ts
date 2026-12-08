// 업적 콘텐츠 — 선언적 규칙, 카탈로그 빌더, 누적 보너스 계열, 카운터 키, 탭, 보상 타입의 단일 근원.
// 규칙은 대상 선택자·측정 방식·임계값만 갖고, 목표 수는 게임 데이터에서 카탈로그 빌더가 센다.
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.
import { ARTIFACTS, artifactHasLevel } from './artifacts.js';
import { BOUNTIES } from './bounties.js';
import { FISH } from './fish.js';
import type { Fish, FormId } from './fish.js';
import { NAMED, namedById } from './named.js';
import type { RarityId } from './rarity.js';
import { SPOTS } from './spots.js';
import type { SpotId } from './spots.js';
import { HATS } from './wardrobe.js';
import { ZONE_IDS, topZoneOfSpot } from './zones.js';
import type { ZoneId } from './zones.js';
import { spotNameOrFallback, zoneShortNameOrFallback } from './catalogLabels.js';

export const ACHIEVEMENT_COUNTER_KEYS = [
  'sell.gold',
  'energy.spent',
  'catch.perfect',
  'catch.auto',
  'catch.bait',
  'catch.lunch',
  'named.flawless',
] as const;

export type AchievementCounterKey = (typeof ACHIEVEMENT_COUNTER_KEYS)[number];
/** 카운터 맵 — 기본 키 7종에 규칙이 만드는 동적 키(manual.*)를 더한다. 저장은 키-값 표다 */
export type AchievementCounters =
  Partial<Record<AchievementCounterKey, number>> & { [key: string]: number | undefined };

/** 위생 처리와 저장이 받아들이는 카운터 키 — 기본 7종과 수동 집계 접두사 */
export const ACHIEVEMENT_DYNAMIC_COUNTER_PREFIX = 'manual.';
export const isAchievementCounterKey = (key: string): boolean =>
  ACHIEVEMENT_COUNTER_KEYS.includes(key as AchievementCounterKey)
  || key.startsWith(ACHIEVEMENT_DYNAMIC_COUNTER_PREFIX);

export type AchievementStatus = 'claimable' | 'claimed';
export type AchievementMap = Record<string, AchievementStatus>;
export type AchievementTab = 'progress' | 'bonus' | 'cosmetic';
export type CosmeticKind = 'named' | 'night' | 'variant' | 'big' | 'general';

export type AchievementReward =
  | { kind: 'gold'; gold: number }
  | { kind: 'hat'; hatId: string };

export interface AchievementDef {
  id: string;
  tab: Exclude<AchievementTab, 'bonus'>;
  name: string;
  desc: string;
  reward: AchievementReward;
  /** 해역 진행 업적이면 해역 id */
  spot?: SpotId;
  /** 구역 소속이 분명한 업적이면 구역 id */
  zone?: ZoneId;
  /** 치장 탭 세부 분류 */
  cosmeticKind?: CosmeticKind;
  /** 다단계 치장 묶음(네임드 1·5·10회)의 그룹 키 */
  groupId?: string;
  /** 네임드 토벌 치장 업적의 의뢰 id */
  namedQuestId?: string;
  /** 네임드 토벌 치장 업적의 네임드 id */
  namedId?: string;
}

/** 업적 대상 선택자 — 게임 데이터에서 대상을 고른다. 조건 코드는 없다 */
export type AchievementSelector =
  | {
    kind: 'fish';
    spot?: SpotId;
    zone?: ZoneId;
    rarity?: RarityId | readonly RarityId[];
    form?: FormId;
    night?: boolean;
  }
  | { kind: 'named' }
  | { kind: 'artifact' }
  | { kind: 'hat' };

/** 업적 측정 방식 — 진척 엔진이 이 갈래로만 분기한다 */
export type AchievementMetric =
  | { kind: 'discover'; form: FormId }
  | { kind: 'counterSet'; prefix: string }
  | { kind: 'counter'; key: string }
  | { kind: 'set'; field: 'named' | 'artifact' }
  | { kind: 'namedClearCount'; questId: string }
  | { kind: 'bigSpecies' }
  | { kind: 'catchCount' };

export interface AchievementRule {
  id: string;
  tab: Exclude<AchievementTab, 'bonus'>;
  name: string;
  desc: string;
  selector: AchievementSelector;
  metric: AchievementMetric;
  /** 'all'이면 선택자 대상 수를 목표로 쓴다 */
  threshold: 'all' | number;
  reward: AchievementReward;
  spot?: SpotId;
  zone?: ZoneId;
  cosmeticKind?: CosmeticKind;
  groupId?: string;
  namedQuestId?: string;
  namedId?: string;
}

/** 규칙 하나의 카탈로그 항목 — 목표 수는 빌더가 데이터에서 센 값이다 */
export interface AchievementCatalogEntry {
  rule: AchievementRule;
  target: number;
  def: AchievementDef;
}

/** 누적 보너스 효과 종류 */
export type CumulativeBonusKind =
  | 'biteWaitCut'
  | 'mutationWeight'
  | 'rareWeight'
  | 'epicWeight'
  | 'legendaryWeight'
  | 'nightWeight'
  | 'bagCap'
  | 'energyYield'
  | 'baitAmplify'
  | 'lunchAmplify'
  | 'sellBonus'
  | 'namedWeight'
  | 'moveSpeed'
  | 'artifactBoost'
  | 'rodPower';

/** 누적 보너스 측정 방식 — fame은 state.fame 현재값을 직접 읽는다(소급 즉시 판정, 새 저장 없음) */
export type CumulativeBonusMetric =
  | { kind: 'counter'; key: string }
  | { kind: 'legendarySum'; night: boolean }
  | { kind: 'zoneLegendarySum'; zone: ZoneId; night: boolean }
  | { kind: 'dexZoneLegendarySum'; zone: ZoneId; night: boolean }
  | { kind: 'dexZoneVariantSum'; zone: ZoneId }
  | { kind: 'artifactLevel'; artifactId: string }
  | { kind: 'fame' };

/** 누적 보너스 단계 하나 */
export interface CumulativeBonusStep {
  id: string;
  threshold: number;
  /** 단계 도달 시 더해지는 보너스 비율(예: 0.02 = 2%) */
  delta: number;
  /** 단계별 라벨(예: '10마리') */
  label: string;
}

/** 누적 보너스 계열(다단계 카드 하나) */
export interface CumulativeBonusSeries {
  id: string;
  name: string;
  desc: string;
  scope: 'global' | 'zone' | 'artifact' | 'special';
  zone?: ZoneId;
  metric: CumulativeBonusMetric;
  bonusKind: CumulativeBonusKind;
  unit: string;
  steps: readonly CumulativeBonusStep[];
  /** 누적 보너스 업적 집계 가중치(기본 1계열 = 1건, 총 41종) */
  tierCount: number;
}

const NAMED_QUESTS = BOUNTIES.filter(q => q.difficulty === 'named');
const BASIC_GRADES: readonly RarityId[] = ['common', 'rare', 'epic'];

/** 등급 선택자를 어종 등급과 대조한다 — 배열이면 포함, 단일 값이면 일치 */
const rarityMatches = (
  fish: Fish, rarity: Extract<AchievementSelector, { kind: 'fish' }>['rarity'],
): boolean => {
  if (rarity === undefined) return true;
  return typeof rarity === 'string' ? fish.rarity === rarity : rarity.includes(fish.rarity);
};

const selectorFishCache = new WeakMap<AchievementSelector, readonly Fish[]>();

/** 선택자가 고른 어종 — 도감 대상 수와 진척 판정이 같은 목록을 본다 */
export function selectorFish(selector: AchievementSelector): readonly Fish[] {
  if (selector.kind !== 'fish') return [];
  const cached = selectorFishCache.get(selector);
  if (cached) return cached;
  const result = FISH.filter(f =>
    (selector.spot === undefined || f.spot === selector.spot)
    && (selector.zone === undefined || topZoneOfSpot(f.spot) === selector.zone)
    && rarityMatches(f, selector.rarity)
    && (selector.night === undefined || (f.night === true) === selector.night));
  selectorFishCache.set(selector, result);
  return result;
}

/** 선택자의 대상 id 목록 — 카운터 셋과 보유 목록 측정이 쓴다 */
export function selectorIds(selector: AchievementSelector): readonly string[] {
  switch (selector.kind) {
    case 'fish': return selectorFish(selector).map(f => f.id);
    case 'named': return NAMED_QUESTS.map(q => q.id);
    case 'artifact': return ARTIFACTS.map(a => a.id);
    case 'hat': return HATS.map(h => h.id);
  }
}

/** 선택자 대상 수 — 임계값이 'all'인 규칙의 목표 */
export function selectorTargetCount(selector: AchievementSelector): number {
  return selectorIds(selector).length;
}

// ── 1. 진행 업적 34종 (17개 낚시 해역 × 기초/숙련, 총 483,451,480G) ──

const SPOT_PROGRESS_REWARDS: Record<Exclude<SpotId, 'championship'>, { basic: number; full: number }> = {
  pond: { basic: 140, full: 140 },
  river: { basic: 400, full: 400 },
  sea: { basic: 1_200, full: 1_200 },
  deep: { basic: 3_000, full: 3_000 },
  dragonhole: { basic: 6_000, full: 6_000 },
  coron: { basic: 14_000, full: 16_000 },
  barrierreef: { basic: 40_000, full: 60_000 },
  indian: { basic: 140_000, full: 160_000 },
  southindian: { basic: 400_000, full: 400_000 },
  mozstrait: { basic: 600_000, full: 800_000 },
  comorodeep: { basic: 1_400_000, full: 1_400_000 },
  benguela: { basic: 2_000_000, full: 2_000_000 },
  sthelena: { basic: 6_000_000, full: 6_000_000 },
  azores: { basic: 10_000_000, full: 12_000_000 },
  bermuda: { basic: 30_000_000, full: 30_000_000 },
  // 북극해 두 해역 — 시간당 방치 수입 목표(29,160,134 / 67,416,415)의 4시간 기준액 120,000,000 / 260,000,000을 0.5로 나눈 값
  // 1-5·1-6 보상은 어종 가격 보정과 무관하게 기존 값을 유지한다(이미 지급한 계정의 형평과 보상 상향 방지).
  svalbard: { basic: 60_000_000, full: 60_000_000 },
  greenlandfjord: { basic: 130_000_000, full: 130_000_000 },
};

const SPOT_PROGRESS_RULES: AchievementRule[] = SPOTS.flatMap(spot => {
  const rewards = SPOT_PROGRESS_REWARDS[spot.id as Exclude<SpotId, 'championship'>];
  const zone = topZoneOfSpot(spot.id);
  return [
    {
      id: `spot-basic-${spot.id}`,
      tab: 'progress',
      name: `${spot.name} 기초`,
      desc: `${spot.name}에서 전설 등급을 빼고 모든 어종을 모아요.`,
      selector: { kind: 'fish', spot: spot.id, rarity: BASIC_GRADES },
      metric: { kind: 'discover', form: 'normal' },
      threshold: 'all',
      reward: { kind: 'gold', gold: rewards.basic },
      spot: spot.id,
      zone,
    },
    {
      id: `spot-full-${spot.id}`,
      tab: 'progress',
      name: `${spot.name} 숙련`,
      desc: `${spot.name}에서 전설 등급까지 모든 어종을 모아요.`,
      selector: { kind: 'fish', spot: spot.id },
      metric: { kind: 'discover', form: 'normal' },
      threshold: 'all',
      reward: { kind: 'gold', gold: rewards.full },
      spot: spot.id,
      zone,
    },
  ];
});

// ── 2. 치장 업적 52종 (구역 돌연변이 7종 + 밤 도감 12종 + 월척 장부 4종 + 전 구역·전설·완료 5종 + 네임드 다회 토벌 24종) ──

const COSMETIC_LEGACY_AND_COLLECTION_RULES: AchievementRule[] = [
  {
    id: 'variant-village',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'village',
    name: '마을 돌연변이 도감',
    desc: '마을 물가 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'village' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'straw-hat' },
  },
  {
    id: 'variant-pacific',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'pacific',
    name: '태평양 돌연변이 도감',
    desc: '태평양 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'pacific' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'sou-wester' },
  },
  {
    id: 'variant-seasia',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'seasia',
    name: '동남아&오세아니아 돌연변이 도감',
    desc: '동남아&오세아니아 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'seasia' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'coral-bandana' },
  },
  {
    id: 'variant-indian',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'indian',
    name: '인도양 돌연변이 도감',
    desc: '인도양 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'indian' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'saffron-turban' },
  },
  {
    id: 'variant-madagascar',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'madagascar',
    name: '마다가스카르 돌연변이 도감',
    desc: '마다가스카르 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'madagascar' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'worn-tricorn' },
  },
  {
    id: 'variant-southatlantic',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'southatlantic',
    name: '남대서양 돌연변이 도감',
    desc: '남대서양 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'southatlantic' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'fog-beanie' },
  },
  {
    id: 'variant-northatlantic',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    zone: 'northatlantic',
    name: '북대서양 돌연변이 도감',
    desc: '북대서양 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'northatlantic' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'ridge-compass-cap' },
  },
  {
    id: 'variant-all',
    tab: 'cosmetic',
    cosmeticKind: 'variant',
    name: '전 구역 돌연변이 도감',
    desc: '모든 구역 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish' },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'braid-captain-cap' },
  },
  {
    id: 'grade-legendary',
    tab: 'cosmetic',
    cosmeticKind: 'general',
    name: '전설 도감',
    desc: '전설 등급 어종을 모두 모아요.',
    selector: { kind: 'fish', rarity: 'legendary' },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'anchor-beret' },
  },
  {
    id: 'night-normal',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'pacific',
    name: '태평양 한밤 도감',
    desc: '태평양에서 밤에만 나타나는 어종을 모두 모아요.',
    selector: { kind: 'fish', zone: 'pacific', night: true },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'watch-sailor-cap' },
  },
  {
    id: 'night-variant',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'pacific',
    name: '태평양 한밤 돌연변이 도감',
    desc: '태평양에서 밤에만 나타나는 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'pacific', night: true },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'earflap-cap' },
  },
  {
    id: 'night-seasia-normal',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'seasia',
    name: '동남아&오세아니아 한밤 도감',
    desc: '동남아&오세아니아에서 밤에만 나타나는 어종을 모두 모아요.',
    selector: { kind: 'fish', zone: 'seasia', night: true },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'crescent-hood' },
  },
  {
    id: 'night-seasia-variant',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'seasia',
    name: '동남아&오세아니아 한밤 돌연변이 도감',
    desc: '동남아&오세아니아에서 밤에만 나타나는 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'seasia', night: true },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'ink-hood' },
  },
  {
    id: 'night-indian-normal',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'indian',
    name: '인도양 한밤 도감',
    desc: '인도양에서 밤에만 나타나는 어종을 모두 모아요.',
    selector: { kind: 'fish', zone: 'indian', night: true },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'polar-beret' },
  },
  {
    id: 'night-indian-variant',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'indian',
    name: '인도양 한밤 돌연변이 도감',
    desc: '인도양에서 밤에만 나타나는 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'indian', night: true },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'polar-knit-cap' },
  },
  {
    id: 'night-madagascar-normal',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'madagascar',
    name: '마다가스카르 한밤 도감',
    desc: '마다가스카르에서 밤에만 나타나는 어종을 모두 모아요.',
    selector: { kind: 'fish', zone: 'madagascar', night: true },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'strait-night-cap' },
  },
  {
    id: 'night-madagascar-variant',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'madagascar',
    name: '마다가스카르 한밤 돌연변이 도감',
    desc: '마다가스카르에서 밤에만 나타나는 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'madagascar', night: true },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'inkglass-beanie' },
  },
  {
    id: 'night-southatlantic-normal',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'southatlantic',
    name: '남대서양 한밤 도감',
    desc: '남대서양에서 밤에만 나타나는 어종을 모두 모아요.',
    selector: { kind: 'fish', zone: 'southatlantic', night: true },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'lookout-storm-hat' },
  },
  {
    id: 'night-southatlantic-variant',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'southatlantic',
    name: '남대서양 한밤 돌연변이 도감',
    desc: '남대서양에서 밤에만 나타나는 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'southatlantic', night: true },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'pitch-lookout-cap' },
  },
  {
    id: 'night-northatlantic-normal',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'northatlantic',
    name: '북대서양 한밤 도감',
    desc: '북대서양에서 밤에만 나타나는 어종을 모두 모아요.',
    selector: { kind: 'fish', zone: 'northatlantic', night: true },
    metric: { kind: 'discover', form: 'normal' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'ridge-lantern-cap' },
  },
  {
    id: 'night-northatlantic-variant',
    tab: 'cosmetic',
    cosmeticKind: 'night',
    zone: 'northatlantic',
    name: '북대서양 한밤 돌연변이 도감',
    desc: '북대서양에서 밤에만 나타나는 어종의 돌연변이를 모두 모아요.',
    selector: { kind: 'fish', zone: 'northatlantic', night: true },
    metric: { kind: 'discover', form: 'variant' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'vanishing-hood' },
  },
  {
    id: 'big-10',
    tab: 'cosmetic',
    cosmeticKind: 'big',
    groupId: 'big-ledger',
    name: '월척 열 종',
    desc: '월척을 10종 이상 낚아요.',
    selector: { kind: 'fish' },
    metric: { kind: 'bigSpecies' },
    threshold: 10,
    reward: { kind: 'hat', hatId: 'measure-band-cap' },
  },
  {
    id: 'big-25',
    tab: 'cosmetic',
    cosmeticKind: 'big',
    groupId: 'big-ledger',
    name: '월척 스물다섯 종',
    desc: '월척을 25종 이상 낚아요.',
    selector: { kind: 'fish' },
    metric: { kind: 'bigSpecies' },
    threshold: 25,
    reward: { kind: 'hat', hatId: 'iron-hook-hat' },
  },
  {
    id: 'big-50',
    tab: 'cosmetic',
    cosmeticKind: 'big',
    groupId: 'big-ledger',
    name: '월척 장부',
    desc: '월척을 50종 이상 낚아요.',
    selector: { kind: 'fish' },
    metric: { kind: 'bigSpecies' },
    threshold: 50,
    reward: { kind: 'hat', hatId: 'lure-bucket-hat' },
  },
  {
    id: 'big-100-hat',
    tab: 'cosmetic',
    cosmeticKind: 'big',
    groupId: 'big-ledger',
    name: '월척 백 종',
    desc: '월척을 100종 이상 낚아요.',
    selector: { kind: 'fish' },
    metric: { kind: 'bigSpecies' },
    threshold: 100,
    reward: { kind: 'hat', hatId: 'gold-hook-hat' },
  },
  {
    id: 'named-all',
    tab: 'cosmetic',
    cosmeticKind: 'general',
    name: '수배판 완료',
    desc: '모든 네임드를 한 번 이상 쓰러뜨려요.',
    selector: { kind: 'named' },
    metric: { kind: 'set', field: 'named' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'harpooner-pillbox' },
  },
  {
    id: 'artifact-all',
    tab: 'cosmetic',
    cosmeticKind: 'general',
    name: '유물 전집',
    desc: '모든 유물을 모아요.',
    selector: { kind: 'artifact' },
    metric: { kind: 'set', field: 'artifact' },
    threshold: 'all',
    reward: { kind: 'hat', hatId: 'shipowner-bowler' },
  },
  {
    id: 'catch-100000',
    tab: 'cosmetic',
    cosmeticKind: 'general',
    name: '십만 마리 낚시꾼',
    desc: '물고기를 합쳐 100,000마리 이상 낚아요.',
    selector: { kind: 'fish' },
    metric: { kind: 'catchCount' },
    threshold: 100_000,
    reward: { kind: 'hat', hatId: 'salt-fisher-cap' },
  },
];

const NAMED_HAT_TIERS: Readonly<Record<string, readonly [string, string, string]>> = {
  megalodon: ['megalodon-work-cap', 'megalodon-fin-cap', 'megalodon-silver-visor'],
  leviathan: ['leviathan-dive-hood', 'leviathan-bell-cap', 'leviathan-serpent-hat'],
  ananta: ['ananta-lantern-hood', 'ananta-rope-cap', 'ananta-astrolabe-hat'],
  'elder-sixgill': ['dunkleos-trawl-hat', 'dunkleos-rivet-leather', 'dunkleos-jaw-helm'],
  adamastor: ['adamastor-pier-cap', 'adamastor-storm-hood', 'adamastor-lantern-hood'],
  jasconius: ['jasconius-island-cap', 'jasconius-ember-visor', 'jasconius-rockback-hat'],
  'gloucester-serpent': ['gloucester-fog-cap', 'gloucester-vertebra-visor', 'gloucester-crest-hat'],
  guabancex: ['guabancex-sargasso-hood', 'guabancex-eye-hat', 'guabancex-fin-crown'],
};

const NAMED_CLEAR_THRESHOLDS = [1, 5, 10] as const;

const NAMED_MULTI_CLEAR_RULES: AchievementRule[] = NAMED.flatMap(named => {
  const quest = NAMED_QUESTS.find(q => q.targetFish === named.id);
  const hats = NAMED_HAT_TIERS[named.id];
  if (!quest || !hats) return [];
  const zone = named.zones[0];
  return NAMED_CLEAR_THRESHOLDS.map((count, idx): AchievementRule => ({
    id: `named-${named.id}-${count}`,
    tab: 'cosmetic',
    cosmeticKind: 'named',
    groupId: `named-${named.id}`,
    namedQuestId: quest.id,
    namedId: named.id,
    zone,
    spot: named.spot,
    name: `${named.name} 토벌 ${count}회`,
    desc: `${named.name} 토벌을 ${count}회 마쳐요.`,
    selector: { kind: 'named' },
    metric: { kind: 'namedClearCount', questId: quest.id },
    threshold: count,
    reward: { kind: 'hat', hatId: hats[idx] },
  }));
});

/** 미토벌 네임드 스포일러 가림용 출현 위치 이름(해역 우선, 없으면 구역) */
export function namedSpoilerPlace(namedId: string): string {
  const named = namedById(namedId);
  if (!named) return '알 수 없는 바다';
  if (named.spot) return spotNameOrFallback(named.spot);
  return zoneShortNameOrFallback(named.zones[0]);
}

// ── 3. 누적 보너스 업적 41종 (전역 11계열 + 특수 1계열 + 지역 7×3=21계열 + 유물 8계열) ──

/** 명성 낚싯대 파워 단계 — stats.fameRodBonusOf와 같은 값을 본다(단일 정본은 단계 표) */
export const FAME_ROD_THRESHOLDS = [400_000, 1_000_000, 2_000_000, 4_000_000] as const;
/** 단계별 파워 증가분 — 4단계 각 +5 (합계 +20). 낚싯대 레벨 1단계분씩이라 파워가 5단위를 유지한다 */
export const FAME_ROD_DELTAS = [5, 5, 5, 5] as const;

const GLOBAL_BONUS_SERIES: readonly CumulativeBonusSeries[] = [
  {
    id: 'bonus-day-legendary',
    name: '전체 전설 손맛',
    desc: '직접 챔질해 낮에 나타나는 전설 어종을 낚아요.',
    scope: 'global',
    metric: { kind: 'legendarySum', night: false },
    bonusKind: 'rareWeight',
    unit: '마리',
    tierCount: 1,
    steps: [20, 40, 100, 200, 400].map((threshold, idx) => ({
      id: `bonus-day-legendary-${idx + 1}`,
      threshold,
      delta: 0.015,
      label: `${threshold}마리`,
    })),
  },
  {
    id: 'bonus-night-legendary',
    name: '전체 밤 전설 손맛',
    desc: '직접 챔질해 밤에만 나타나는 전설 어종을 낚아요.',
    scope: 'global',
    metric: { kind: 'legendarySum', night: true },
    bonusKind: 'nightWeight',
    unit: '마리',
    tierCount: 1,
    steps: [10, 20, 50, 100, 200].map((threshold, idx) => ({
      id: `bonus-night-legendary-${idx + 1}`,
      threshold,
      delta: 0.015,
      label: `${threshold}마리`,
    })),
  },
  {
    id: 'bonus-manual-variant',
    name: '전체 돌연변이 손맛',
    desc: '직접 챔질로 돌연변이 물고기를 낚아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'manual.variant.total' },
    bonusKind: 'mutationWeight',
    unit: '마리',
    tierCount: 1,
    steps: [500, 1_000, 2_500, 5_000, 10_000].map((threshold, idx) => ({
      id: `bonus-manual-variant-${idx + 1}`,
      threshold,
      delta: 0.015,
      label: `${threshold.toLocaleString('ko-KR')}마리`,
    })),
  },
  {
    id: 'bonus-manual-total',
    name: '수동 손맛',
    desc: '방치 낚시가 아닌 직접 챔질로 물고기를 낚아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'manual.total' },
    bonusKind: 'biteWaitCut',
    unit: '마리',
    tierCount: 1,
    steps: [
      { id: 'bonus-manual-total-1', threshold: 100, delta: 0.012, label: '100마리' },
      { id: 'bonus-manual-total-2', threshold: 200, delta: 0.012, label: '200마리' },
      { id: 'bonus-manual-total-3', threshold: 500, delta: 0.012, label: '500마리' },
      { id: 'bonus-manual-total-4', threshold: 1_000, delta: 0.012, label: '1,000마리' },
      { id: 'bonus-manual-total-5', threshold: 2_000, delta: 0.012, label: '2,000마리' },
      { id: 'bonus-manual-total-6', threshold: 10_000, delta: 0.02, label: '10,000마리' },
    ],
  },
  {
    id: 'bonus-catch-auto',
    name: '방치 낚시',
    desc: '방치 낚시로 물고기를 낚아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'catch.auto' },
    bonusKind: 'bagCap',
    unit: '마리',
    tierCount: 1,
    steps: [
      { id: 'bonus-catch-auto-1', threshold: 5_000, delta: 0.015, label: '5,000마리' },
      { id: 'bonus-catch-auto-2', threshold: 10_000, delta: 0.015, label: '10,000마리' },
      { id: 'bonus-catch-auto-3', threshold: 25_000, delta: 0.015, label: '25,000마리' },
      { id: 'bonus-catch-auto-4', threshold: 50_000, delta: 0.015, label: '50,000마리' },
      { id: 'bonus-catch-auto-5', threshold: 100_000, delta: 0.015, label: '100,000마리' },
      { id: 'bonus-catch-auto-6', threshold: 500_000, delta: 0.025, label: '500,000마리' },
    ],
  },
  {
    id: 'bonus-catch-perfect',
    name: 'PERFECT 챔질',
    desc: 'PERFECT 판정으로 물고기를 낚아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'catch.perfect' },
    bonusKind: 'rareWeight',
    unit: '회',
    tierCount: 1,
    steps: [
      { id: 'bonus-catch-perfect-1', threshold: 50, delta: 0.024, label: '50회' },
      { id: 'bonus-catch-perfect-2', threshold: 100, delta: 0.024, label: '100회' },
      { id: 'bonus-catch-perfect-3', threshold: 250, delta: 0.024, label: '250회' },
      { id: 'bonus-catch-perfect-4', threshold: 500, delta: 0.024, label: '500회' },
      { id: 'bonus-catch-perfect-5', threshold: 1_000, delta: 0.024, label: '1,000회' },
      { id: 'bonus-catch-perfect-6', threshold: 5_000, delta: 0.04, label: '5,000회' },
    ],
  },
  {
    id: 'bonus-catch-bait',
    name: '미끼 손맛',
    desc: '직접 챔질에서 미끼를 써서 물고기를 낚아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'catch.bait' },
    bonusKind: 'baitAmplify',
    unit: '마리',
    tierCount: 1,
    steps: [
      { id: 'bonus-catch-bait-1', threshold: 20, delta: 0.03, label: '20마리' },
      { id: 'bonus-catch-bait-2', threshold: 40, delta: 0.03, label: '40마리' },
      { id: 'bonus-catch-bait-3', threshold: 100, delta: 0.03, label: '100마리' },
      { id: 'bonus-catch-bait-4', threshold: 200, delta: 0.03, label: '200마리' },
      { id: 'bonus-catch-bait-5', threshold: 400, delta: 0.03, label: '400마리' },
      { id: 'bonus-catch-bait-6', threshold: 2_000, delta: 0.05, label: '2,000마리' },
    ],
  },
  {
    id: 'bonus-catch-lunch',
    name: '도시락 방치',
    desc: '도시락 효과가 켜진 상태에서 방치 낚시로 물고기를 낚아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'catch.lunch' },
    bonusKind: 'lunchAmplify',
    unit: '마리',
    tierCount: 1,
    steps: [1_000, 2_000, 5_000, 10_000, 20_000].map((threshold, idx) => ({
      id: `bonus-catch-lunch-${idx + 1}`,
      threshold,
      delta: 0.03,
      label: `${threshold.toLocaleString('ko-KR')}마리`,
    })),
  },
  {
    id: 'bonus-named-flawless',
    name: '무결점 토벌',
    desc: '실패 없이 네임드 결투를 이겨요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'named.flawless' },
    bonusKind: 'namedWeight',
    unit: '회',
    tierCount: 1,
    steps: [1, 2, 5, 10, 20].map((threshold, idx) => ({
      id: `bonus-named-flawless-${idx + 1}`,
      threshold,
      delta: 0.03,
      label: `${threshold}회`,
    })),
  },
  {
    id: 'bonus-sell-gold',
    name: '누적 판매',
    desc: '물고기를 팔아 골드를 모아요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'sell.gold' },
    bonusKind: 'sellBonus',
    unit: 'G',
    tierCount: 1,
    steps: [
      { id: 'bonus-sell-gold-1', threshold: 5_000_000, delta: 0.006, label: '5,000,000G' },
      { id: 'bonus-sell-gold-2', threshold: 10_000_000, delta: 0.006, label: '10,000,000G' },
      { id: 'bonus-sell-gold-3', threshold: 25_000_000, delta: 0.006, label: '25,000,000G' },
      { id: 'bonus-sell-gold-4', threshold: 50_000_000, delta: 0.006, label: '50,000,000G' },
      { id: 'bonus-sell-gold-5', threshold: 100_000_000, delta: 0.006, label: '100,000,000G' },
      { id: 'bonus-sell-gold-6', threshold: 500_000_000, delta: 0.01, label: '500,000,000G' },
      { id: 'bonus-sell-gold-7', threshold: 2_500_000_000, delta: 0.02, label: '2,500,000,000G' },
    ],
  },
  {
    id: 'bonus-energy-spent',
    name: '기운 소모',
    desc: '부엌에서 도시락과 미끼를 요리하며 생명의 기운을 써요.',
    scope: 'global',
    metric: { kind: 'counter', key: 'energy.spent' },
    bonusKind: 'energyYield',
    unit: '개',
    tierCount: 1,
    steps: [5_000, 10_000, 25_000, 50_000, 100_000].map((threshold, idx) => ({
      id: `bonus-energy-spent-${idx + 1}`,
      threshold,
      delta: 0.03,
      label: `${threshold.toLocaleString('ko-KR')}개`,
    })),
  },
  {
    id: 'bonus-fame-rod',
    name: '명성 낚싯대',
    desc: '명성을 쌓으면 낚싯대 파워가 올라가요.',
    scope: 'special',
    metric: { kind: 'fame' },
    bonusKind: 'rodPower',
    unit: '명성',
    tierCount: 1,
    steps: FAME_ROD_THRESHOLDS.map((threshold, idx) => ({
      id: `bonus-fame-rod-${idx + 1}`,
      threshold,
      delta: FAME_ROD_DELTAS[idx],
      label: `${threshold.toLocaleString('ko-KR')}명성`,
    })),
  },
];

const ZONE_STEP_COEF = [1, 2, 3, 4, 5, 10] as const;
const ZONE_STEP_DELTAS = [0.003, 0.003, 0.003, 0.003, 0.003, 0.005] as const;

const ZONE_BONUS_SERIES: readonly CumulativeBonusSeries[] = ZONE_IDS
  .filter((z): z is Exclude<ZoneId, 'village'> => z !== 'village')
  .flatMap((zone, idx): CumulativeBonusSeries[] => {
    const zoneName = zoneShortNameOrFallback(zone);
    const zoneMult = Math.floor(idx / 2) + 1;
    const stepsFor = (idPrefix: string, axisMult: number): CumulativeBonusStep[] =>
      ZONE_STEP_COEF.map((k, stepIdx) => {
        const threshold = zoneMult * axisMult * k;
        return {
          id: `${idPrefix}-${stepIdx + 1}`,
          threshold,
          delta: ZONE_STEP_DELTAS[stepIdx],
          label: `${threshold.toLocaleString('ko-KR')}마리`,
        };
      });
    return [
      {
        id: `bonus-zone-day-legendary-${zone}`,
        name: `${zoneName} 전설`,
        desc: `${zoneName}에서 낮에 나타나는 전설 어종을 낚아요.`,
        scope: 'zone',
        zone,
        metric: { kind: 'dexZoneLegendarySum', zone, night: false },
        bonusKind: 'rareWeight',
        unit: '마리',
        tierCount: 1,
        steps: stepsFor(`bonus-zone-day-legendary-${zone}`, 2),
      },
      {
        id: `bonus-zone-night-legendary-${zone}`,
        name: `${zoneName} 밤 전설`,
        desc: `${zoneName}에서 밤에만 나타나는 전설 어종을 낚아요.`,
        scope: 'zone',
        zone,
        metric: { kind: 'dexZoneLegendarySum', zone, night: true },
        bonusKind: 'nightWeight',
        unit: '마리',
        tierCount: 1,
        steps: stepsFor(`bonus-zone-night-legendary-${zone}`, 1),
      },
      {
        id: `bonus-zone-variant-${zone}`,
        name: `${zoneName} 돌연변이`,
        desc: `${zoneName}에서 돌연변이 물고기를 낚아요.`,
        scope: 'zone',
        zone,
        metric: { kind: 'dexZoneVariantSum', zone },
        bonusKind: 'mutationWeight',
        unit: '마리',
        tierCount: 1,
        steps: stepsFor(`bonus-zone-variant-${zone}`, 50),
      },
    ];
  });

const ARTIFACT_BONUS_SERIES: readonly CumulativeBonusSeries[] = ARTIFACTS.map(a => ({
  id: `bonus-artifact-${a.id}`,
  name: `${a.name} 증폭`,
  desc: artifactHasLevel(a)
    ? `${a.name} 유물을 얻고 단계별로 강화해요.`
    : `${a.name} 유물을 얻으면 강화 없이 보유 즉시 완료돼요.`,
  scope: 'artifact',
  zone: a.zone,
  metric: { kind: 'artifactLevel', artifactId: a.id },
  bonusKind: 'artifactBoost',
  unit: 'Lv',
  tierCount: 1,
  steps: [1, 2, 3, 4, 5].map(lv => ({
    id: `bonus-artifact-${a.id}-${lv}`,
    threshold: lv,
    delta: 0.005,
    label: `Lv${lv}`,
  })),
}));

/** 누적 보너스 업적 계열 41개(전역 11 + 특수 1 + 지역 21 + 유물 8 = 41종) */
export const CUMULATIVE_BONUS_SERIES: readonly CumulativeBonusSeries[] = [
  ...GLOBAL_BONUS_SERIES,
  ...ZONE_BONUS_SERIES,
  ...ARTIFACT_BONUS_SERIES,
];

/** 누적 보너스 업적 총 수 (41) */
export const CUMULATIVE_BONUS_COUNT = CUMULATIVE_BONUS_SERIES.reduce((sum, s) => sum + s.tierCount, 0);

// ── 4. 폐지된 옛 업적 id (재사용·수령·노출 금지) ──

export const ABOLISHED_ACHIEVEMENT_IDS: ReadonlySet<string> = new Set([
  'zone-basic-pacific',
  'zone-full-pacific',
  'zone-basic-seasia',
  'zone-full-seasia',
  'zone-basic-indian',
  'zone-full-indian',
  'zone-basic-madagascar',
  'zone-full-madagascar',
  'zone-basic-southatlantic',
  'zone-full-southatlantic',
  'manual-10',
  'manual-100',
  'manual-1000',
  'manual-10000',
  'manual-legendary-1',
  'manual-legendary-5',
  'manual-legendary-10',
  'manual-legendary-25',
  'manual-variant-1',
  'manual-variant-5',
  'manual-variant-10',
  'manual-variant-25',
  'manual-legendary-zone-village',
  'manual-variant-zone-village',
  'manual-legendary-zone-pacific',
  'manual-variant-zone-pacific',
  'manual-legendary-zone-seasia',
  'manual-variant-zone-seasia',
  'manual-legendary-zone-indian',
  'manual-variant-zone-indian',
  'manual-legendary-zone-madagascar',
  'manual-variant-zone-madagascar',
  'manual-legendary-zone-southatlantic',
  'manual-variant-zone-southatlantic',
  'perfect-100',
  'perfect-1000',
  'perfect-10000',
  'auto-1000',
  'auto-10000',
  'auto-100000',
  'bait-10',
  'bait-100',
  'bait-1000',
  'named-flawless-1',
  'named-flawless-10',
  'named-flawless-50',
  'sell-1000000',
  'sell-10000000',
  'sell-100000000',
  'big-100',
  'big-200',
]);

// ── 5. 수령형 업적 카탈로그 (진행 30종 + 치장 52종 = 82종) ──

export const ACHIEVEMENT_RULES: readonly AchievementRule[] = [
  ...SPOT_PROGRESS_RULES,
  ...COSMETIC_LEGACY_AND_COLLECTION_RULES,
  ...NAMED_MULTI_CLEAR_RULES,
];

/** 규칙의 목표 수 — 숫자 임계값은 그 값, 'all'은 선택자 대상 수 */
export function achievementTargetOf(rule: AchievementRule): number {
  return rule.threshold === 'all' ? selectorTargetCount(rule.selector) : rule.threshold;
}

/** 규칙 목록과 게임 데이터로 카탈로그를 만든다 */
export function buildAchievementCatalog(rules: readonly AchievementRule[]): readonly AchievementCatalogEntry[] {
  return rules.map(rule => ({
    rule,
    target: achievementTargetOf(rule),
    def: {
      id: rule.id,
      tab: rule.tab,
      name: rule.name,
      desc: rule.desc,
      reward: rule.reward,
      ...(rule.spot !== undefined ? { spot: rule.spot } : {}),
      ...(rule.zone !== undefined ? { zone: rule.zone } : {}),
      ...(rule.cosmeticKind !== undefined ? { cosmeticKind: rule.cosmeticKind } : {}),
      ...(rule.groupId !== undefined ? { groupId: rule.groupId } : {}),
      ...(rule.namedQuestId !== undefined ? { namedQuestId: rule.namedQuestId } : {}),
      ...(rule.namedId !== undefined ? { namedId: rule.namedId } : {}),
    },
  }));
}

export const ACHIEVEMENT_CATALOG: readonly AchievementCatalogEntry[] = buildAchievementCatalog(ACHIEVEMENT_RULES);

export const ACHIEVEMENTS: readonly AchievementDef[] = ACHIEVEMENT_CATALOG.map(entry => entry.def);

const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map(a => [a.id, a]));
const ACHIEVEMENT_RULE_BY_ID = new Map(ACHIEVEMENT_RULES.map(r => [r.id, r]));
const ACHIEVEMENT_BY_HAT_ID = new Map(
  ACHIEVEMENTS.flatMap(a => (a.reward.kind === 'hat' ? [[a.reward.hatId, a] as const] : [])),
);

export const achievementById = (id: unknown): AchievementDef | undefined =>
  typeof id === 'string' ? ACHIEVEMENT_BY_ID.get(id) : undefined;

export const achievementRuleById = (id: unknown): AchievementRule | undefined =>
  typeof id === 'string' ? ACHIEVEMENT_RULE_BY_ID.get(id) : undefined;

export const achievementForHatId = (hatId: unknown): AchievementDef | undefined =>
  typeof hatId === 'string' ? ACHIEVEMENT_BY_HAT_ID.get(hatId) : undefined;
