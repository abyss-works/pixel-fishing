// 관리자 밸런스 설계 도구가 쓰는 게임 데이터 — 게임 콘텐츠·규칙에서 직접 만든다.
// 설계 계획용 지역 이름, 진입 레벨, 게임 강화비 곡선을 포함한다.
import { FISH } from '../../../game/content/fish.js';
import { SPOTS } from '../../../game/content/spots.js';
import { BOATS, WALK_BAG_CAP } from '../../../game/content/boats.js';
import { RARITY, RARITY_ORDER } from '../../../game/content/rarity.js';
import { RARITY_PRESETS, RARITY_TOTAL, rarityWeightsOf } from '../../../game/content/rarityWeights.js';
import { ZONE_IDS, topZoneOfSpot, zoneById } from '../../../game/content/zones.js';
import { ENERGY_PER_INDIVIDUAL, ENERGY_UNIT } from '../../../game/content/cooking.js';
import { CATCH_MS, NIGHT_FISH_WEIGHT, ROD } from '../../../game/rules/balance.js';
import { IDLE_BOOST_STEPS } from '../../../game/rules/power.js';
import { NIGHT_SHARE, VARIANT_EV } from '../../../game/rules/balanceEv.js';
import { minLevelOfPower } from '../../../game/rules/stats.js';
import type { RarityId } from '../../../game/content/rarity.js';
import type { RarityPermyriad } from '../../../game/content/rarityWeights.js';
import type { ZoneId } from '../../../game/content/zones.js';

export interface BalanceDesignFish {
  id: string;
  name: string;
  rarity: RarityId;
  price: number;
  night?: true;
  weight?: number;
}

export interface BalanceDesignSpot {
  pid: string;
  name: string;
  zone: ZoneId | undefined;
  zoneName?: string;
  entryLevel: number;
  boatTier: number;
  rarityOverride: RarityPermyriad | null;
  rarityWeights: Record<RarityId, number>;
  fish: BalanceDesignFish[];
}

export interface BalanceDesignBoat {
  tier: number;
  name: string;
  price: number;
  fameReq: number;
  bagCap: number;
}

export interface BalanceDesignGameData {
  rarityOrder: RarityId[];
  fame: Record<RarityId, number>;
  energyPerFish: number;
  rarityTotal: number;
  rarityPresets: typeof RARITY_PRESETS;
  zones: ZoneId[];
  rod: { biteMin: number; biteMax: number; biteDecay: number; sweep: number };
  catchSec: number;
  nightFishWeight: number;
  nightShare: number;
  variantEv: number;
  idleBoost: number[];
  walkBag: number;
  boats: BalanceDesignBoat[];
  spots: BalanceDesignSpot[];
  gameCurve: { base: number; growth: number };
}

/** 게임 콘텐츠·규칙에서 밸런스 설계 도구의 게임 데이터를 직접 만든다 */
export function balanceDesignGameData(): BalanceDesignGameData {
  return {
    rarityOrder: [...RARITY_ORDER],
    fame: Object.fromEntries(RARITY_ORDER.map((r) => [r, RARITY[r].fame])) as Record<RarityId, number>,
    energyPerFish: ENERGY_PER_INDIVIDUAL / ENERGY_UNIT,
    rarityTotal: RARITY_TOTAL,
    rarityPresets: RARITY_PRESETS,
    zones: [...ZONE_IDS],
    rod: { biteMin: ROD.biteMin, biteMax: ROD.biteMax, biteDecay: ROD.biteDecay, sweep: ROD.sweep },
    catchSec: CATCH_MS / 1000,
    nightFishWeight: NIGHT_FISH_WEIGHT,
    nightShare: NIGHT_SHARE,
    variantEv: VARIANT_EV,
    idleBoost: [...IDLE_BOOST_STEPS],
    walkBag: WALK_BAG_CAP,
    boats: BOATS.map((b) => ({ tier: b.tier, name: b.name, price: b.price, fameReq: b.fameReq, bagCap: b.bagCap })),
    spots: SPOTS.map((s) => {
      const zone = topZoneOfSpot(s.id);
      return {
      pid: s.id,
      name: s.name,
      zone,
      zoneName: zone ? zoneById(zone)?.name : undefined,
      entryLevel: s.powerReq !== undefined ? minLevelOfPower(s.powerReq) : 1,
      boatTier: s.boatTier,
      rarityOverride: s.rarityWeight ? { ...s.rarityWeight } : null,
      rarityWeights: rarityWeightsOf(s.id),
      fish: FISH.filter((f) => f.spot === s.id).map((f) => {
        const row: BalanceDesignFish = { id: f.id, name: f.name, rarity: f.rarity, price: f.price };
        if (f.night) row.night = true;
        if (f.weight !== undefined) row.weight = f.weight;
        return row;
      }),
      };
    }),
    gameCurve: { base: ROD.costBase, growth: ROD.costGrowth },
  };
}
