// 개발 도구 전 도메인 카탈로그·순수 계산기 — 순수 TypeScript (React·DOM·platform API 미참조).
// 표현 계층의 QA 스튜디오 UI와 미니 테스트 바가 게임 런타임 값을 직접 import하지 않고
// 모든 콘텐츠 카탈로그·해역 파워 계산·일일 의뢰·가방 요약을 읽을 수 있도록 단일 출구로 제공한다.
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_COUNTER_KEYS,
  CUMULATIVE_BONUS_SERIES,
  FAME_ROD_DELTAS,
  FAME_ROD_THRESHOLDS,
} from '../../../game/content/achievements';
import type {
  AchievementReward,
  AchievementTab,
  CosmeticKind,
  CumulativeBonusSeries,
} from '../../../game/content/achievements';
import {
  ARTIFACT_MAX_LEVEL,
  ARTIFACTS,
  artifactHasLevel,
  artifactLevelCost,
} from '../../../game/content/artifacts';
import { BOATS, WALK_BAG_CAP } from '../../../game/content/boats';
import {
  BOUNTIES,
  BOUNTY_ZONES,
  dailyQuestFor,
  portOfZone,
  zoneOfPort,
} from '../../../game/content/bounties';
import type { BountyDifficulty, BountyPort, BountyZone } from '../../../game/content/bounties';
import { ENERGY_ITEM_IDS, RECIPES } from '../../../game/content/cooking';
import type { CookKind } from '../../../game/content/cooking';
import { FISH } from '../../../game/content/fish';
import type { Fish } from '../../../game/content/fish';
import { NAMED } from '../../../game/content/named';
import { BASE_REGION } from '../../../game/content/places';
import type { BaseId } from '../../../game/content/places';
import { POTIONS } from '../../../game/content/potions';
import type { Potion } from '../../../game/content/potions';
import { RARITY, RARITY_ORDER } from '../../../game/content/rarity';
import type { DisplayGradeId, RarityId } from '../../../game/content/rarity';
import { EVENT_SPOTS, SPOTS, powerReqOf, spotById } from '../../../game/content/spots';
import type { SpotId } from '../../../game/content/spots';
import { TUTORIAL_IDS } from '../../../game/content/tutorials';
import type { TutorialId } from '../../../game/content/tutorials';
import {
  BOAT_SKINS,
  COSTUMES,
  HATS,
  LOOK_PRESETS,
  OUTFITS,
  PANTS_COLORS,
  SHIRT_COLORS,
} from '../../../game/content/wardrobe';
import type { BoatSkin, Costume, Hat, Outfit } from '../../../game/content/wardrobe';
import { ZONE_IDS, subtreeSpots, topZoneOfSpot, zoneById } from '../../../game/content/zones';
import type { ZoneId } from '../../../game/content/zones';
import { achievementBonusesOf } from '../../../game/rules/achievements';
import { bagCapacityOf, createPlayerContext } from '../../../game/rules/effects';
import { FORTUNE_CATALOG, fortuneKeyOf } from '../../../game/rules/fortune';
import type { FortuneKind, FortuneTier } from '../../../game/rules/fortune';
import { NO_GUILD_EFFECTS } from '../../../game/rules/guild';
import type { GameState } from '../../../game/rules/logic';
import { duelWoundCapOf, namedWoundOf } from '../../../game/rules/pity';
import {
  POWER_RULES,
  famePowerBonusOf,
  minLevelOfPower,
  powerOfLevel,
  powerZones,
  rodPower,
} from '../../../game/rules/stats';
import type { PowerZone } from '../../../game/rules/stats';
import { selectFortuneCatalogOptions } from '../../fortune/model/fortune';

const BASE_LABELS: Record<BaseId, string> = {
  home: '집',
  harbor: '부산항',
  manila: '마닐라항',
  colombo: '콜롬보항',
  toamasina: '투아마시나항',
  walvisbay: '월비스베이항',
  lisbon: '리스본항',
  nyalesund: '니올레순항',
};

const TUTORIAL_LABELS: Record<TutorialId, string> = {
  village: '마을에 오신 걸 환영해요',
  sea: '바다에 나왔어요',
  'bounty-quests': '일반 의뢰',
  'bounty-named': '네임드 토벌',
};

const DIFFICULTY_LABELS: Record<Exclude<BountyDifficulty, 'named'>, string> = {
  easy: '쉬움',
  normal: '보통',
  hard: '어려움',
};

export interface DevBaseCatalogItem {
  id: BaseId;
  name: string;
  label: string;
  zone: ZoneId;
  zoneLabel: string;
  requiredBoat: number;
  hasBounty: boolean;
}

export interface DevSpotCatalogItem {
  id: SpotId;
  name: string;
  label: string;
  zone: ZoneId;
  zoneLabel: string;
  powerReq: number;
  requiredBoat: number;
  requiredRod: number;
  isEvent: boolean;
}

export interface DevBoatCatalogItem {
  tier: number;
  name: string;
  bagCap: number;
  price: number;
  fameReq: number;
}

export interface DevZoneCatalogItem {
  id: ZoneId;
  name: string;
  shortName: string;
  entryBoat: number;
  isBountyZone: boolean;
  portId: BountyPort | null;
}

export interface DevFishCatalogItem {
  id: string;
  name: string;
  spot: SpotId;
  zone: ZoneId;
  zoneLabel: string;
  rarity: RarityId;
  rarityLabel: string;
  night: boolean;
}

export interface DevNamedCatalogItem {
  questId: string;
  fishId: string;
  name: string;
  zone: BountyZone;
  zoneLabel: string;
  spot: SpotId | null;
  spotName: string;
  hp: number;
  maxWounds: number;
  portId: BountyPort;
}

export type DevWoundSelection = 'keep' | number;

export interface DevArtifactCatalogItem {
  id: string;
  name: string;
  grade: RarityId;
  hasLevel: boolean;
  maxLevel: number;
  materialId: string;
  materialName: string;
  levelCosts: readonly number[];
  portId: BountyPort;
  zone: BountyZone;
  zoneLabel: string;
}

export interface DevEnergyCatalogItem {
  id: string;
  rarity: RarityId;
  name: string;
}

export interface DevRecipeCatalogItem {
  id: string;
  name: string;
  kind: CookKind;
  grade: DisplayGradeId;
  waitMs: number;
}

export interface DevFortuneCatalogItem {
  key: string;
  kind: FortuneKind;
  index: 3 | 5;
  tier: FortuneTier;
  name: string;
  label: string;
  summary: string;
}

export interface DevAchievementCatalogItem {
  id: string;
  name: string;
  tab: Exclude<AchievementTab, 'bonus'>;
  desc: string;
  zone?: ZoneId;
  spot?: SpotId;
  cosmeticKind?: CosmeticKind;
  reward: AchievementReward;
}

export interface DevAchievementCounterItem {
  key: string;
  label: string;
}

export interface DevBonusTier {
  step: number;
  target: number;
  label: string;
}

export interface DevBonusSeriesItem {
  id: string;
  label: string;
  counterKey: string;
  tiers: readonly DevBonusTier[];
}

export interface DevTutorialCatalogItem {
  id: TutorialId;
  label: string;
}

export interface FameBonusTier {
  step: number;
  fame: number;
  bonus: number;
  label: string;
}

export type SpotPowerStatus = 'under' | 'exact' | 'good' | 'perfect';
export type SpotPowerMode = 'under3' | 'under1' | 'exact' | 'good' | 'perfect';

export interface SpotPowerInfo {
  spotId: SpotId;
  currentPower: number;
  basePower: number;
  fameBonus: number;
  reqPower: number;
  diff: number;
  status: SpotPowerStatus;
  zones: PowerZone;
  powerZonesSummary: string;
  requiredBoat: number;
  requiredRod: number;
}

export interface SpotPowerPlan {
  rod: number;
  fame?: number;
  boat?: number;
}

export interface DevDailyGeneralQuest {
  id: string;
  difficulty: Exclude<BountyDifficulty, 'named'>;
  difficultyLabel: string;
  title: string;
  grade: RarityId | null;
  count: number;
  reward: number;
}

export interface BagCountSummary {
  count: number;
  cap: number;
  lockedCount: number;
}

/** 8개 거점 목록 */
export const DEV_BASES: readonly DevBaseCatalogItem[] = (Object.keys(BASE_REGION) as BaseId[]).map(id => {
  const bZone = zoneOfPort(id);
  const zone: ZoneId = bZone ?? 'village';
  const requiredBoat = bZone ? (zoneById(bZone)?.entryBoat ?? 0) : 0;
  return {
    id,
    name: BASE_LABELS[id],
    label: BASE_LABELS[id],
    zone,
    zoneLabel: zoneById(zone)?.shortName ?? zone,
    requiredBoat,
    hasBounty: bZone !== undefined,
  };
});

/** 17개 일반 해역 + 대회장(championship) 목록 */
export const DEV_SPOTS: readonly DevSpotCatalogItem[] = [
  ...SPOTS.map(s => {
    const zone = topZoneOfSpot(s.id) ?? 'village';
    const entryBoat = zoneById(zone)?.entryBoat ?? 0;
    const powerReq = s.powerReq ?? 0;
    return {
      id: s.id,
      name: s.name,
      label: s.name,
      zone,
      zoneLabel: zoneById(zone)?.shortName ?? zone,
      powerReq,
      requiredBoat: Math.max(s.boatTier, entryBoat),
      requiredRod: minLevelOfPower(powerReq),
      isEvent: false,
    };
  }),
  ...EVENT_SPOTS.map(s => {
    const zone = topZoneOfSpot(s.id) ?? 'championship';
    const powerReq = s.powerReq ?? 0;
    return {
      id: s.id,
      name: s.name,
      label: s.name,
      zone,
      zoneLabel: zoneById(zone)?.shortName ?? zone,
      powerReq,
      requiredBoat: s.boatTier,
      requiredRod: minLevelOfPower(powerReq),
      isEvent: true,
    };
  }),
];

/** 0단계(맨발) ~ 10단계(극지쇄빙선) 배 목록 */
export const DEV_BOATS: readonly DevBoatCatalogItem[] = [
  { tier: 0, name: '맨발', bagCap: WALK_BAG_CAP, price: 0, fameReq: 0 },
  ...BOATS.map(b => ({
    tier: b.tier,
    name: b.name,
    bagCap: b.bagCap,
    price: b.price,
    fameReq: b.fameReq,
  })),
];

/** 마을 포함 전 최상위 구역 목록 */
export const DEV_ZONES: readonly DevZoneCatalogItem[] = ZONE_IDS.map(id => {
  const z = zoneById(id);
  const isBountyZone = (BOUNTY_ZONES as readonly string[]).includes(id);
  return {
    id,
    name: z?.name ?? id,
    shortName: z?.shortName ?? id,
    entryBoat: z?.entryBoat ?? 0,
    isBountyZone,
    portId: isBountyZone ? (portOfZone(id as BountyZone) ?? null) : null,
  };
});

/** 레이아웃 실측 픽스처 전용 대표 어종 3종 */
export const DEV_AUDIT_FISH: readonly Fish[] = FISH.slice(0, 3);

/** 138종 통상 어종 목록 */
export const DEV_FISH_LIST: readonly DevFishCatalogItem[] = FISH.map(f => {
  const zone = topZoneOfSpot(f.spot) ?? 'village';
  return {
    id: f.id,
    name: f.name,
    spot: f.spot,
    zone,
    zoneLabel: zoneById(zone)?.shortName ?? zone,
    rarity: f.rarity,
    rarityLabel: RARITY[f.rarity].name,
    night: f.night === true,
  };
});

/** 10종 네임드 목록 */
export const DEV_NAMED_LIST: readonly DevNamedCatalogItem[] = NAMED.map(n => {
  const zone = n.zones[0];
  const zoneLabel = zoneById(zone)?.shortName ?? zone;
  const quest = BOUNTIES.find(q => q.difficulty === 'named' && q.targetFish === n.id);
  const questId = quest?.id ?? `${zone}-named-${n.id}`;
  const spotName = n.spot ? (spotById(n.spot)?.name ?? n.spot) : `${zoneLabel} 전역`;
  return {
    questId,
    fishId: n.id,
    name: n.name,
    zone,
    zoneLabel,
    spot: n.spot ?? null,
    spotName,
    hp: n.hp,
    maxWounds: duelWoundCapOf(questId),
    portId: portOfZone(zone) ?? 'harbor',
  };
});

const LEVEL_UP_COSTS: readonly number[] = Array.from(
  { length: ARTIFACT_MAX_LEVEL - 1 },
  (_, idx) => artifactLevelCost(idx + 2),
);

/** 10종 유물 목록 */
export const DEV_ARTIFACTS: readonly DevArtifactCatalogItem[] = ARTIFACTS.map(a => {
  const hasLevel = artifactHasLevel(a);
  return {
    id: a.id,
    name: a.name,
    grade: a.grade,
    hasLevel,
    maxLevel: hasLevel ? ARTIFACT_MAX_LEVEL : 1,
    materialId: a.materialId,
    materialName: a.materialName,
    levelCosts: hasLevel ? LEVEL_UP_COSTS : [],
    portId: portOfZone(a.zone) ?? 'harbor',
    zone: a.zone,
    zoneLabel: zoneById(a.zone)?.shortName ?? a.zone,
  };
});

/** 생명의 기운 4종 */
export const DEV_ENERGIES: readonly DevEnergyCatalogItem[] = RARITY_ORDER.map(rarity => ({
  id: ENERGY_ITEM_IDS[rarity],
  rarity,
  name: `${RARITY[rarity].name} 생명의 기운`,
}));

/** 요리 레시피 12종 (도시락 6 + 미끼 6) */
export const DEV_RECIPES: readonly DevRecipeCatalogItem[] = RECIPES.map(r => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  grade: r.grade,
  waitMs: r.waitMs,
}));

/** 비약 카탈로그 */
export const DEV_POTIONS: readonly Potion[] = POTIONS;

const FORTUNE_OPTION_BY_KEY = new Map(
  selectFortuneCatalogOptions().map(opt => [opt.key, opt] as const),
);

/** 21종 운세 카탈로그 + 한국어 라벨 */
export const DEV_FORTUNES: readonly DevFortuneCatalogItem[] = FORTUNE_CATALOG.map(entry => {
  const key = fortuneKeyOf(entry.kind, entry.index);
  const opt = FORTUNE_OPTION_BY_KEY.get(key);
  const name = opt?.name ?? key;
  return {
    key,
    kind: entry.kind,
    index: entry.index,
    tier: entry.tier,
    name,
    label: name,
    summary: opt?.summary ?? '',
  };
});

/** 옷장 치장 카탈로그 */
export const DEV_HATS: readonly Hat[] = HATS;
export const DEV_OUTFITS: readonly Outfit[] = OUTFITS;
export const DEV_COSTUMES: readonly Costume[] = COSTUMES;
export const DEV_BOAT_SKINS: readonly BoatSkin[] = BOAT_SKINS;
export const DEV_LOOK_PRESETS = LOOK_PRESETS;
export const DEV_SHIRT_COLORS = SHIRT_COLORS;
export const DEV_PANTS_COLORS = PANTS_COLORS;

/** 진행·치장 업적 목록 */
export const DEV_ACHIEVEMENTS: readonly DevAchievementCatalogItem[] = ACHIEVEMENTS.map(a => ({
  id: a.id,
  name: a.name,
  tab: a.tab,
  desc: a.desc,
  ...(a.zone !== undefined ? { zone: a.zone } : {}),
  ...(a.spot !== undefined ? { spot: a.spot } : {}),
  ...(a.cosmeticKind !== undefined ? { cosmeticKind: a.cosmeticKind } : {}),
  reward: a.reward,
}));

/** 주요 업적 카운터 키 목록 */
export const DEV_ACHIEVEMENT_COUNTER_KEYS: readonly DevAchievementCounterItem[] = [
  ...ACHIEVEMENT_COUNTER_KEYS.map(key => ({ key, label: `기본 / ${key}` })),
  { key: 'manual.total', label: '수동 / 전체 포획 (manual.total)' },
  { key: 'manual.legendary.total', label: '수동 / 전설 포획 (manual.legendary.total)' },
  { key: 'manual.variant.total', label: '수동 / 돌연변이 포획 (manual.variant.total)' },
  ...ZONE_IDS.flatMap(z => {
    const label = zoneById(z)?.shortName ?? z;
    return [
      { key: `manual.total.${z}`, label: `수동 구역 / ${label} 전체` },
      { key: `manual.variant.${z}`, label: `수동 구역 / ${label} 변이` },
    ];
  }),
];

/** 카운터 기반 누적 보너스 계열 목록 */
export const DEV_BONUS_SERIES: readonly DevBonusSeriesItem[] = CUMULATIVE_BONUS_SERIES
  .filter(
    (s): s is CumulativeBonusSeries & { metric: { kind: 'counter'; key: string } } =>
      s.metric.kind === 'counter',
  )
  .map(s => ({
    id: s.id,
    label: s.name,
    counterKey: s.metric.key,
    tiers: s.steps.map((step, idx) => ({
      step: idx + 1,
      target: step.threshold,
      label: step.label,
    })),
  }));

/** 4종 튜토리얼 목록 */
export const DEV_TUTORIALS: readonly DevTutorialCatalogItem[] = TUTORIAL_IDS.map(id => ({
  id,
  label: TUTORIAL_LABELS[id],
}));

/** 명성 파워 보너스 5단계 (0, 40만 +5, 100만 +10, 200만 +15, 400만 +20) */
export const FAME_BONUS_TIERS: readonly FameBonusTier[] = (() => {
  const tiers: FameBonusTier[] = [{ step: 0, fame: 0, bonus: 0, label: '0 (+0)' }];
  let acc = 0;
  for (let i = 0; i < FAME_ROD_THRESHOLDS.length; i++) {
    acc += FAME_ROD_DELTAS[i];
    const fame = FAME_ROD_THRESHOLDS[i];
    const man = Math.round(fame / 10_000);
    tiers.push({ step: i + 1, fame, bonus: acc, label: `${man}만 (+${acc})` });
  }
  return tiers;
})();

const SPOT_BY_ID = new Map(DEV_SPOTS.map(s => [s.id, s] as const));

function summarizePowerZones(diff: number, zones: PowerZone): string {
  if (diff < 0) return `미달 (${diff}) / 일반 가중치 ×${zones.mult}`;
  if (diff === 0) return '딱렙 / 존 없음 (기준 충족)';
  if (zones.red > 0) return `GOOD ${zones.yellow}% / PERFECT ${zones.red}%`;
  return `GOOD ${zones.yellow}%`;
}

/** 현재 게임 상태와 대상 해역의 파워 충족 여부·존 요약 계산 */
export function spotPowerInfo(game: GameState, spotId: string): SpotPowerInfo {
  const id = spotId as SpotId;
  const currentPower = rodPower(game);
  const fameBonus = famePowerBonusOf(game.fame);
  const basePower = powerOfLevel(game.rod);
  const reqPower = powerReqOf(id);
  const diff = currentPower - reqPower;
  const zones = powerZones(game, id);
  const status: SpotPowerStatus = diff < 0
    ? 'under'
    : diff === 0
      ? 'exact'
      : zones.red > 0
        ? 'perfect'
        : 'good';
  const meta = SPOT_BY_ID.get(id);
  return {
    spotId: id,
    currentPower,
    basePower,
    fameBonus,
    reqPower,
    diff,
    status,
    zones,
    powerZonesSummary: summarizePowerZones(diff, zones),
    requiredBoat: meta?.requiredBoat ?? 0,
    requiredRod: meta?.requiredRod ?? minLevelOfPower(reqPower),
  };
}

const POWER_MODE_OFFSET: Record<SpotPowerMode, number> = {
  under3: -3 * POWER_RULES.shortStep,
  under1: -1 * POWER_RULES.shortStep,
  exact: 0,
  good: 1 * POWER_RULES.shortStep,
  perfect: POWER_RULES.perfectFromLevel * POWER_RULES.shortStep,
};

/** 현재 명성 보너스를 역산해 해역 목표 파워 모드에 정확히 맞는 낚싯대·명성·배 변경안 계산 */
export function spotPowerPlan(
  game: GameState,
  spotId: string,
  mode: SpotPowerMode,
): SpotPowerPlan {
  const id = spotId as SpotId;
  const reqPower = powerReqOf(id);
  const targetPower = reqPower + POWER_MODE_OFFSET[mode];
  const minBase = powerOfLevel(1);
  const curFameBonus = famePowerBonusOf(game.fame);

  let effectiveFameBonus = curFameBonus;
  let resetFame = false;
  if (curFameBonus > 0 && targetPower - curFameBonus < minBase) {
    effectiveFameBonus = 0;
    resetFame = true;
  }

  const neededBase = targetPower - effectiveFameBonus;
  const rawRod = mode === 'under3' || mode === 'under1'
    ? Math.floor((neededBase - minBase) / POWER_RULES.shortStep) + 1
    : minLevelOfPower(neededBase);
  const rod = Math.max(1, rawRod);

  const meta = SPOT_BY_ID.get(id);
  const requiredBoat = meta?.requiredBoat ?? 0;

  const plan: SpotPowerPlan = { rod };
  if (resetFame) plan.fame = 0;
  if (game.boat < requiredBoat) plan.boat = requiredBoat;
  return plan;
}

const GENERAL_DIFFICULTIES: readonly Exclude<BountyDifficulty, 'named'>[] = ['easy', 'normal', 'hard'];

/** 오늘 배정된 구역별 쉬움/보통/어려움 일반 의뢰 3종 */
export function dailyGeneralQuestsFor(
  zone: BountyZone,
  uid: string,
  day: string,
): DevDailyGeneralQuest[] {
  const zoneLabel = zoneById(zone)?.shortName ?? zone;
  const out: DevDailyGeneralQuest[] = [];
  for (const difficulty of GENERAL_DIFFICULTIES) {
    const q = dailyQuestFor(zone, difficulty, uid, day);
    if (!q) continue;
    const difficultyLabel = DIFFICULTY_LABELS[difficulty];
    const gradeLabel = q.grade ? RARITY[q.grade].name : '';
    out.push({
      id: q.id,
      difficulty,
      difficultyLabel,
      title: `${zoneLabel} ${difficultyLabel} (${gradeLabel} ${q.count}마리)`,
      grade: q.grade,
      count: q.count,
      reward: q.reward,
    });
  }
  return out;
}

/** 현재 게임 상태의 위치에서 대표 해역 id 추정 */
export function currentSpotIdOf(game: GameState): SpotId {
  if (game.location.kind === 'region') {
    if (game.location.id === 'championship') return 'championship';
    if (game.location.id === 'village') return 'pond';
    // 병합 바다: 가방 마지막 바다 개체 해역이 있으면 우선, 없으면 현재 배로 열 수 있는 가장 높은 바다 해역
    for (let i = game.bag.length - 1; i >= 0; i--) {
      const bagSpot = game.bag[i].spot;
      if (!bagSpot) continue;
      const spot = spotById(bagSpot);
      if (spot && spot.boatTier >= 1) return spot.id;
    }
    const worldSpots = SPOTS.filter(s => s.boatTier >= 1);
    const unlocked = worldSpots.filter(s => s.boatTier <= game.boat);
    return unlocked.length > 0 ? unlocked[unlocked.length - 1].id : 'sea';
  }
  const zone = zoneOfPort(game.location.id);
  if (!zone) return 'pond';
  const spots = subtreeSpots(zone);
  return spots[0]?.id ?? 'sea';
}

/** 현재 가방 마릿수·유효 상한(배+유물+업적 반영)·잠금 마릿수 요약 */
export function bagCountSummary(game: GameState): BagCountSummary {
  const ctx = createPlayerContext({
    state: game,
    guild: NO_GUILD_EFFECTS,
    now: new Date().toISOString(),
    achievements: achievementBonusesOf(game),
  });
  const cap = bagCapacityOf(ctx, 0).value;
  let lockedCount = 0;
  for (const item of game.bag) {
    if (item.locked) lockedCount += 1;
  }
  return { count: game.bag.length, cap, lockedCount };
}

/** 선택된 네임드의 당일 상처 선택지('keep' 현재 유지 + 0..duelWoundCapOf) */
export function namedWoundOptionsOf(questId: string): readonly DevWoundSelection[] {
  const cap = duelWoundCapOf(questId);
  return ['keep', ...Array.from({ length: cap + 1 }, (_, i) => i)];
}

/** 네임드 전환 시 명시적 숫자 상처가 새 네임드의 상한을 넘으면 클램프('keep'은 유지) */
export function clampNamedWoundSelection(
  selection: DevWoundSelection,
  questId: string,
): DevWoundSelection {
  if (selection === 'keep') return 'keep';
  const cap = duelWoundCapOf(questId);
  return Math.max(0, Math.min(cap, Math.round(selection)));
}

/** UI 상처 선택값을 서버·디버그 명령 인자(undefined = 현재 유지)로 변환한다 */
export function resolveNamedWoundArg(selection: DevWoundSelection): number | undefined {
  return selection === 'keep' ? undefined : selection;
}

/** 현재 게임 날짜 기준 선택 네임드의 누적 상처와 상한을 반환한다 */
export function currentNamedWoundOf(
  game: GameState,
  questId: string,
  nowIso: string = new Date().toISOString(),
): { current: number; max: number } {
  return {
    current: namedWoundOf(game.namedPity, questId, nowIso),
    max: duelWoundCapOf(questId),
  };
}
