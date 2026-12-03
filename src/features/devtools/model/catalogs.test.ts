import { describe, expect, it } from 'vitest';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { powerOfLevel } from '../../../game/rules/stats';
import { ACHIEVEMENTS, CUMULATIVE_BONUS_SERIES } from '../../../game/content/achievements';
import { ARTIFACTS } from '../../../game/content/artifacts';
import { BOATS, WALK_BAG_CAP } from '../../../game/content/boats';
import { FISH } from '../../../game/content/fish';
import { NAMED } from '../../../game/content/named';
import { POTIONS } from '../../../game/content/potions';
import { RECIPES } from '../../../game/content/cooking';
import { EVENT_SPOTS, SPOTS } from '../../../game/content/spots';
import { TUTORIAL_IDS } from '../../../game/content/tutorials';
import { BOAT_SKINS, COSTUMES, HATS, OUTFITS } from '../../../game/content/wardrobe';
import { ZONE_IDS } from '../../../game/content/zones';
import {
  DEV_ACHIEVEMENTS,
  DEV_ACHIEVEMENT_COUNTER_KEYS,
  DEV_ARTIFACTS,
  DEV_BASES,
  DEV_BOATS,
  DEV_BOAT_SKINS,
  DEV_BONUS_SERIES,
  DEV_COSTUMES,
  DEV_ENERGIES,
  DEV_FISH_LIST,
  DEV_FORTUNES,
  DEV_HATS,
  DEV_LOOK_PRESETS,
  DEV_NAMED_LIST,
  DEV_OUTFITS,
  DEV_PANTS_COLORS,
  DEV_POTIONS,
  DEV_RECIPES,
  DEV_SHIRT_COLORS,
  DEV_SPOTS,
  DEV_TUTORIALS,
  DEV_ZONES,
  FAME_BONUS_TIERS,
  bagCountSummary,
  clampNamedWoundSelection,
  currentNamedWoundOf,
  currentSpotIdOf,
  dailyGeneralQuestsFor,
  namedWoundOptionsOf,
  resolveNamedWoundArg,
  spotPowerInfo,
  spotPowerPlan,
} from './catalogs';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

describe('devtools 카탈로그 정합성', () => {
  it('8거점·17해역+대회장·11배단계·전구역·138어종·10네임드·10유물·4기운·12요리·비약·21운세·치장·업적·4튜토리얼이 콘텐츠 정본과 일치한다', () => {
    expect(DEV_BASES).toHaveLength(8);
    expect(DEV_BASES.map(b => b.id)).toEqual([
      'home', 'harbor', 'manila', 'colombo', 'toamasina', 'walvisbay', 'lisbon', 'nyalesund',
    ]);

    expect(DEV_SPOTS).toHaveLength(SPOTS.length + EVENT_SPOTS.length);
    expect(DEV_SPOTS.filter(s => !s.isEvent)).toHaveLength(17);
    expect(DEV_SPOTS.find(s => s.id === 'championship')?.isEvent).toBe(true);

    expect(DEV_BOATS).toHaveLength(BOATS.length + 1);
    expect(DEV_BOATS[0]).toMatchObject({ tier: 0, name: '맨발', bagCap: WALK_BAG_CAP });
    expect(DEV_BOATS[10]).toMatchObject({ tier: 10, name: '극지쇄빙선' });

    expect(DEV_ZONES).toHaveLength(ZONE_IDS.length);
    expect(DEV_ZONES.map(z => z.id)).toEqual(ZONE_IDS);

    expect(DEV_FISH_LIST).toHaveLength(FISH.length);
    expect(DEV_FISH_LIST).toHaveLength(138);

    expect(DEV_NAMED_LIST).toHaveLength(NAMED.length);
    expect(DEV_NAMED_LIST).toHaveLength(10);
    expect(DEV_NAMED_LIST.every(n => n.questId.includes(n.fishId) && n.hp >= 5)).toBe(true);

    expect(DEV_ARTIFACTS).toHaveLength(ARTIFACTS.length);
    expect(DEV_ARTIFACTS).toHaveLength(10);
    const levelable = DEV_ARTIFACTS.find(a => a.id === 'abyss-angler')!;
    expect(levelable.maxLevel).toBe(5);
    expect(levelable.levelCosts).toEqual([1, 2, 4, 8]);
    const legendary = DEV_ARTIFACTS.find(a => a.id === 'mami-wata-mirror')!;
    expect(legendary.maxLevel).toBe(1);
    expect(legendary.levelCosts).toEqual([]);

    expect(DEV_ENERGIES).toHaveLength(4);
    expect(DEV_RECIPES).toHaveLength(RECIPES.length);
    expect(DEV_RECIPES).toHaveLength(12);
    expect(DEV_POTIONS).toEqual(POTIONS);
    expect(DEV_FORTUNES).toHaveLength(21);
    expect(DEV_FORTUNES.every(f => f.name.length > 0 && f.summary.length > 0)).toBe(true);

    expect(DEV_HATS).toHaveLength(HATS.length);
    expect(DEV_HATS).toHaveLength(61);
    expect(DEV_OUTFITS).toHaveLength(OUTFITS.length);
    expect(DEV_OUTFITS).toHaveLength(6);
    expect(DEV_COSTUMES).toHaveLength(COSTUMES.length);
    expect(DEV_COSTUMES).toHaveLength(2);
    expect(DEV_BOAT_SKINS).toHaveLength(BOAT_SKINS.length);
    expect(DEV_BOAT_SKINS).toHaveLength(1);
    expect(DEV_LOOK_PRESETS.length).toBeGreaterThan(0);
    expect(DEV_SHIRT_COLORS.length).toBeGreaterThan(0);
    expect(DEV_PANTS_COLORS.length).toBeGreaterThan(0);

    expect(DEV_ACHIEVEMENTS).toHaveLength(ACHIEVEMENTS.length);
    expect(DEV_ACHIEVEMENT_COUNTER_KEYS.length).toBeGreaterThan(7);

    const expectedCounterBonus = CUMULATIVE_BONUS_SERIES.filter(s => s.metric.kind === 'counter');
    expect(DEV_BONUS_SERIES).toHaveLength(expectedCounterBonus.length);
    expect(DEV_BONUS_SERIES.map(s => s.id)).toEqual(expectedCounterBonus.map(s => s.id));
    for (const item of DEV_BONUS_SERIES) {
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.counterKey.length).toBeGreaterThan(0);
      expect(item.tiers.length).toBeGreaterThanOrEqual(5);
      for (let i = 0; i < item.tiers.length; i++) {
        expect(item.tiers[i].step).toBe(i + 1);
        expect(item.tiers[i].target).toBeGreaterThan(i === 0 ? 0 : item.tiers[i - 1].target);
        expect(item.tiers[i].label.length).toBeGreaterThan(0);
      }
    }

    expect(DEV_TUTORIALS.map(t => t.id)).toEqual([...TUTORIAL_IDS]);

    expect(FAME_BONUS_TIERS.map(t => [t.fame, t.bonus])).toEqual([
      [0, 0],
      [400_000, 5],
      [1_000_000, 10],
      [2_000_000, 15],
      [4_000_000, 20],
    ]);
  });
});

describe('해역 파워 정보·역산 계산기', () => {
  it('spotPowerInfo가 명성 보너스 합산 파워·차이·상태·존 요약을 정확히 계산한다', () => {
    // 스발바르 폴리냐 powerReq = 355. Lv69 (350) + 명성 40만 (+5) = 355 딱렙
    const exactState = seed({ rod: 69, fame: 400_000, boat: 10 });
    const exactInfo = spotPowerInfo(exactState, 'svalbard');
    expect(exactInfo).toMatchObject({
      currentPower: 355,
      basePower: 350,
      fameBonus: 5,
      reqPower: 355,
      diff: 0,
      status: 'exact',
    });
    expect(exactInfo.zones.yellow).toBe(0);
    expect(exactInfo.zones.red).toBe(0);
    expect(exactInfo.zones.mult).toBe(1);

    // Lv68 (345) + 5 = 350 (미달 -5)
    const underInfo = spotPowerInfo(seed({ rod: 68, fame: 400_000 }), 'svalbard');
    expect(underInfo.status).toBe('under');
    expect(underInfo.diff).toBe(-5);
    expect(underInfo.zones.mult).toBe(4);

    // Lv70 (355) + 5 = 360 (초과 +5 → good)
    const goodInfo = spotPowerInfo(seed({ rod: 70, fame: 400_000 }), 'svalbard');
    expect(goodInfo.status).toBe('good');
    expect(goodInfo.diff).toBe(5);
    expect(goodInfo.zones.yellow).toBe(20);
    expect(goodInfo.zones.red).toBe(0);

    // Lv72 (365) + 5 = 370 (초과 +15 → perfect)
    const perfectInfo = spotPowerInfo(seed({ rod: 72, fame: 400_000 }), 'svalbard');
    expect(perfectInfo.status).toBe('perfect');
    expect(perfectInfo.diff).toBe(15);
    expect(perfectInfo.zones.yellow).toBe(60);
    expect(perfectInfo.zones.red).toBe(20);
  });

  it('spotPowerPlan이 명성 +5 상태에서 스발바르 폴리냐 딱렙으로 Lv69를 역산하고 부족한 배 단계를 제안한다', () => {
    const plan = spotPowerPlan(seed({ rod: 10, fame: 400_000, boat: 3 }), 'svalbard', 'exact');
    expect(plan).toEqual({ rod: 69, boat: 10 });
    expect(powerOfLevel(plan.rod) + 5).toBe(355);
  });

  it('spotPowerPlan이 명성 +20 상태의 미달·딱렙·초과 모드를 정확히 역산한다', () => {
    const richFame = seed({ rod: 1, fame: 4_000_000, boat: 10 });

    const u3 = spotPowerPlan(richFame, 'svalbard', 'under3');
    expect(u3).toEqual({ rod: 63 });
    expect(spotPowerInfo(seed({ ...richFame, ...u3 }), 'svalbard')).toMatchObject({ diff: -15, status: 'under' });

    const u1 = spotPowerPlan(richFame, 'svalbard', 'under1');
    expect(u1).toEqual({ rod: 65 });
    expect(spotPowerInfo(seed({ ...richFame, ...u1 }), 'svalbard')).toMatchObject({ diff: -5, status: 'under' });

    const ex = spotPowerPlan(richFame, 'svalbard', 'exact');
    expect(ex).toEqual({ rod: 66 });
    expect(spotPowerInfo(seed({ ...richFame, ...ex }), 'svalbard')).toMatchObject({ diff: 0, status: 'exact' });

    const gd = spotPowerPlan(richFame, 'svalbard', 'good');
    expect(gd).toEqual({ rod: 67 });
    expect(spotPowerInfo(seed({ ...richFame, ...gd }), 'svalbard')).toMatchObject({ diff: 5, status: 'good' });

    const pf = spotPowerPlan(richFame, 'svalbard', 'perfect');
    expect(pf).toEqual({ rod: 69 });
    expect(spotPowerInfo(seed({ ...richFame, ...pf }), 'svalbard')).toMatchObject({ diff: 15, status: 'perfect' });
  });

  it('명성 보너스만으로 목표 파워를 넘겨 낚싯대 레벨만으로 도달 불가능하면 fame: 0을 함께 제안한다', () => {
    // 마을 강 powerReq = 20. 명성 400만(+20)이면 Lv1(10)+20=30 > 20이라 딱렙 도달 불가 → fame: 0 + rod: 3(20)
    const plan = spotPowerPlan(seed({ rod: 50, fame: 4_000_000, boat: 10 }), 'river', 'exact');
    expect(plan).toEqual({ rod: 3, fame: 0 });
    expect(spotPowerInfo(seed({ rod: plan.rod, fame: plan.fame ?? 0 }), 'river')).toMatchObject({
      currentPower: 20,
      diff: 0,
      status: 'exact',
    });
  });
});

describe('일일 일반 의뢰·현재 해역·가방 요약 헬퍼', () => {
  it('dailyGeneralQuestsFor가 쉬움·보통·어려움 3종 의뢰를 반환한다', () => {
    const quests = dailyGeneralQuestsFor('arctic', 'u-test', '2026-12-03');
    expect(quests).toHaveLength(3);
    expect(quests.map(q => q.difficulty)).toEqual(['easy', 'normal', 'hard']);
    expect(quests.every(q => q.id.startsWith('arctic-') && q.count > 0 && q.title.length > 0)).toBe(true);
  });

  it('currentSpotIdOf가 거점·지역 위치에 맞는 해역 id를 반환한다', () => {
    expect(currentSpotIdOf(seed({ location: { kind: 'base', id: 'home' } }))).toBe('pond');
    expect(currentSpotIdOf(seed({ location: { kind: 'base', id: 'nyalesund' } }))).toBe('svalbard');
    expect(currentSpotIdOf(seed({ location: { kind: 'base', id: 'lisbon' } }))).toBe('azores');
    expect(currentSpotIdOf(seed({ location: { kind: 'region', id: 'championship' } }))).toBe('championship');
    expect(currentSpotIdOf(seed({ location: { kind: 'region', id: 'village' } }))).toBe('pond');
    expect(currentSpotIdOf(seed({ location: { kind: 'region', id: 'world' }, boat: 1 }))).toBe('sea');
  });

  it('bagCountSummary가 현재 마릿수·용량·잠금 마릿수를 정확히 집계한다', () => {
    const game = seed({
      boat: 0,
      bag: [
        { uid: '1', fishId: 'crucian', form: 'normal', size: 20, caughtAt: '2026-12-03T00:00:00Z', spot: 'pond', judgment: 'normal', locked: true },
        { uid: '2', fishId: 'minnow', form: 'normal', size: 10, caughtAt: '2026-12-03T00:00:00Z', spot: 'pond', judgment: 'normal', locked: false },
      ],
    });
    expect(bagCountSummary(game)).toEqual({ count: 2, cap: WALK_BAG_CAP, lockedCount: 1 });
  });
});

describe('네임드 상처 동적 옵션·클램프·현재 누적 조회', () => {
  it('DEV_NAMED_LIST가 구역별 maxWounds 상한을 포함하고 동적 옵션이 keep + 0..maxWounds를 반환한다', () => {
    const pacific = DEV_NAMED_LIST.find(n => n.zone === 'pacific')!;
    const northAtlantic = DEV_NAMED_LIST.find(n => n.zone === 'northatlantic')!;
    const arctic = DEV_NAMED_LIST.find(n => n.zone === 'arctic')!;

    expect(pacific.maxWounds).toBe(2);
    expect(northAtlantic.maxWounds).toBe(7);
    expect(arctic.maxWounds).toBe(8);

    expect(namedWoundOptionsOf(pacific.questId)).toEqual(['keep', 0, 1, 2]);
    expect(namedWoundOptionsOf(northAtlantic.questId)).toEqual(['keep', 0, 1, 2, 3, 4, 5, 6, 7]);
    expect(namedWoundOptionsOf(arctic.questId)).toEqual(['keep', 0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('네임드 전환 시 명시적 숫자 상처만 새 상한으로 클램프하고 keep은 유지한다', () => {
    const pacific = DEV_NAMED_LIST.find(n => n.zone === 'pacific')!;
    const northAtlantic = DEV_NAMED_LIST.find(n => n.zone === 'northatlantic')!;
    const arctic = DEV_NAMED_LIST.find(n => n.zone === 'arctic')!;

    expect(clampNamedWoundSelection('keep', pacific.questId)).toBe('keep');
    expect(clampNamedWoundSelection(8, pacific.questId)).toBe(2);
    expect(clampNamedWoundSelection(8, northAtlantic.questId)).toBe(7);
    expect(clampNamedWoundSelection(3, arctic.questId)).toBe(3);

    expect(resolveNamedWoundArg('keep')).toBeUndefined();
    expect(resolveNamedWoundArg(0)).toBe(0);
    expect(resolveNamedWoundArg(7)).toBe(7);
  });

  it('currentNamedWoundOf가 당일 누적 상처와 상한을 반환하고 날짜가 다르면 0으로 처리한다', () => {
    const northAtlantic = DEV_NAMED_LIST.find(n => n.zone === 'northatlantic')!;
    const game = seed({
      namedPity: {
        day: '2026-12-03',
        misses: 10,
        fails: 1,
        wounds: { [northAtlantic.questId]: 5 },
      },
    });

    expect(currentNamedWoundOf(game, northAtlantic.questId, '2026-12-03T12:00:00+09:00')).toEqual({
      current: 5,
      max: 7,
    });
    expect(currentNamedWoundOf(game, northAtlantic.questId, '2026-12-04T12:00:00+09:00')).toEqual({
      current: 0,
      max: 7,
    });
  });
});
