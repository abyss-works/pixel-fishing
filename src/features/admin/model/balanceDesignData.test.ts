import { describe, expect, it } from 'vitest';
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
import { balanceDesignGameData } from './balanceDesignData.js';

describe('balanceDesignGameData', () => {
  const data = balanceDesignGameData();

  it('설계 데이터의 상위 키 순서를 고정한다', () => {
    expect(Object.keys(data)).toEqual([
      'rarityOrder', 'fame', 'energyPerFish', 'rarityTotal', 'rarityPresets', 'zones', 'rod', 'catchSec',
      'nightFishWeight', 'nightShare', 'variantEv', 'idleBoost', 'walkBag', 'boats', 'spots', 'gameCurve',
    ]);
  });

  it('등급·명성·기운·낚싯대·입질·밤 상수를 소스에서 그대로 옮긴다', () => {
    expect(data.rarityOrder).toEqual(RARITY_ORDER);
    expect(data.fame).toEqual(Object.fromEntries(RARITY_ORDER.map((r) => [r, RARITY[r].fame])));
    expect(data.energyPerFish).toBe(ENERGY_PER_INDIVIDUAL / ENERGY_UNIT);
    expect(data.rarityTotal).toBe(RARITY_TOTAL);
    expect(data.rarityPresets).toEqual(RARITY_PRESETS);
    expect(data.zones).toEqual(ZONE_IDS);
    expect(data.rod).toEqual({ biteMin: ROD.biteMin, biteMax: ROD.biteMax, biteDecay: ROD.biteDecay, sweep: ROD.sweep });
    expect(data.catchSec).toBe(CATCH_MS / 1000);
    expect(data.nightFishWeight).toBe(NIGHT_FISH_WEIGHT);
    expect(data.nightShare).toBe(NIGHT_SHARE);
    expect(data.variantEv).toBe(VARIANT_EV);
    expect(data.idleBoost).toEqual([...IDLE_BOOST_STEPS]);
    expect(data.walkBag).toBe(WALK_BAG_CAP);
    expect(data.gameCurve).toEqual({ base: ROD.costBase, growth: ROD.costGrowth });
  });

  it('배 표를 소스에서 그대로 옮긴다', () => {
    expect(data.boats).toEqual(
      BOATS.map((b) => ({ tier: b.tier, name: b.name, price: b.price, fameReq: b.fameReq, bagCap: b.bagCap })),
    );
  });

  it('해역마다 소속 지역·배·등급 가중치·어종을 빠짐없이 옮긴다', () => {
    expect(data.spots).toHaveLength(SPOTS.length);
    for (const spot of SPOTS) {
      const row = data.spots.find((s) => s.pid === spot.id)!;
      expect(row, spot.id).toBeDefined();
      expect(row.name).toBe(spot.name);
      expect(row.zone).toBe(topZoneOfSpot(spot.id));
      expect(row.zoneName).toBe(row.zone ? zoneById(row.zone)?.name : undefined);
      expect(row.entryLevel).toBe(spot.powerReq !== undefined ? minLevelOfPower(spot.powerReq) : 1);
      expect(row.boatTier).toBe(spot.boatTier);
      expect(row.rarityOverride).toEqual(spot.rarityWeight ? { ...spot.rarityWeight } : null);
      expect(row.rarityWeights).toEqual(rarityWeightsOf(spot.id));
      const fish = FISH.filter((f) => f.spot === spot.id);
      expect(row.fish.map((f) => f.id)).toEqual(fish.map((f) => f.id));
      row.fish.forEach((f, i) => {
        expect(f).toMatchObject({ id: fish[i].id, name: fish[i].name, rarity: fish[i].rarity, price: fish[i].price });
        if (fish[i].night) expect(f.night).toBe(true);
        if (fish[i].weight !== undefined) expect(f.weight).toBe(fish[i].weight);
      });
    }
  });

  it('직렬화에서 빠지는 값이 없다', () => {
    expect(JSON.parse(JSON.stringify(data))).toStrictEqual(data);
    expect(data.spots.filter((s) => s.zone === undefined)).toEqual([]);
  });
});
