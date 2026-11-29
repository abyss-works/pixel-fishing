import { describe, expect, it, vi } from 'vitest';
import { FISH } from '../../../src/game/content/fish';
import { BOUNTIES } from '../../../src/game/content/bounties';
import { LICENSE_GRADES } from '../../../src/game/rules/logic';
import { NAMED_PITY_CATCHES } from '../../../src/game/rules/pity';
import { entryLevel, rates, zoneOf } from '../model';
import type { Axis } from '../model';
import type { SpotId } from '../../../src/game/content/spots';
import {
  ACHIEVEMENT_GRADES,
  accessibleSpots, dexCompletion, expectedEncounterCatches, licenseHeld, planBounties,
  spotDexCompletion, spotLicenseFish, spotLicenseHeld, zoneAchievementFish, zoneAchievementHeld,
} from './bounty';
import type { DexLog, PlanInput } from './bounty';

vi.setConfig({ testTimeout: 120_000 });

const zoneFish = (zone: string) => FISH.filter(f => zoneOf(f.spot) === zone);
const logOf = (fish: { id: string }[], v: number): DexLog => new Map(fish.map(f => [f.id, v]));

describe('도감 라이선스', () => {
  it('일반 의뢰 라이선스는 도감 조건이 없어 기록이 없어도 해금된다', () => {
    expect(LICENSE_GRADES.basic).toEqual([]);
    expect(dexCompletion(new Map(), 'pacific', 'basic')).toBe(1);
    expect(licenseHeld(new Map(), 'pacific', 'basic')).toBe(true);
    expect(dexCompletion(new Map(), 'pacific', 'named')).toBe(0);
    expect(licenseHeld(new Map(), 'pacific', 'named')).toBe(false);
  });

  it('네임드 토벌 라이선스는 전설을 뺀 일반~영웅 어종만 모두 잡으면 해금된다', () => {
    const rest = zoneFish('pacific').filter(f => f.rarity !== 'legendary');
    const dex = logOf(rest, -50);
    expect(LICENSE_GRADES.named).toEqual(['common', 'rare', 'epic']);
    expect(dexCompletion(dex, 'pacific', 'named')).toBeCloseTo(1, 6);
    expect(licenseHeld(dex, 'pacific', 'named')).toBe(true);
  });

  it('네임드 토벌 대상 어종이 한 종이라도 없으면 라이선스가 없다', () => {
    const fish = zoneFish('pacific').filter(f => LICENSE_GRADES.named.includes(f.rarity));
    const dex = logOf(fish.slice(1), -50);
    expect(licenseHeld(dex, 'pacific', 'named')).toBe(false);
  });

  it('완성 확률이 0.5 이하이면 네임드 토벌 라이선스를 쓰지 못한다', () => {
    const dex = logOf(zoneFish('pacific'), Math.log(0.5));
    expect(licenseHeld(dex, 'pacific', 'named')).toBe(false);
  });
});

describe('해역·구역 진행 업적 등급 표', () => {
  it('진행 업적은 바운티 라이선스와 분리되어 기초·기본은 일반~영웅, 숙련·완결은 전설까지 포함한다', () => {
    expect(ACHIEVEMENT_GRADES).toEqual({
      basic: ['common', 'rare', 'epic'],
      named: ['common', 'rare', 'epic', 'legendary'],
    });
    expect(spotLicenseFish('sea', 'basic').some(f => f.rarity === 'legendary')).toBe(false);
    expect(spotLicenseFish('sea', 'named').some(f => f.rarity === 'legendary')).toBe(true);
    expect(zoneAchievementFish('pacific', 'basic').some(f => f.rarity === 'legendary')).toBe(false);
    expect(zoneAchievementFish('pacific', 'named').some(f => f.rarity === 'legendary')).toBe(true);
  });

  it('기록이 없으면 해역·구역 진행 업적은 미달성이고 전설 제외 수집 시 기초만 달성된다', () => {
    expect(spotDexCompletion(new Map(), 'sea', 'basic')).toBe(0);
    expect(spotLicenseHeld(new Map(), 'sea', 'basic')).toBe(false);
    expect(zoneAchievementHeld(new Map(), 'pacific', 'basic')).toBe(false);

    const noLegendSpot = FISH.filter(f => f.spot === 'sea' && f.rarity !== 'legendary');
    expect(spotLicenseHeld(logOf(noLegendSpot, -50), 'sea', 'basic')).toBe(true);
    expect(spotLicenseHeld(logOf(noLegendSpot, -50), 'sea', 'named')).toBe(false);

    const noLegendZone = zoneFish('pacific').filter(f => f.rarity !== 'legendary');
    expect(zoneAchievementHeld(logOf(noLegendZone, -50), 'pacific', 'basic')).toBe(true);
    expect(zoneAchievementHeld(logOf(noLegendZone, -50), 'pacific', 'named')).toBe(false);
  });
});

describe('네임드 조우 기대 캐치 수', () => {
  it('천장이 없으면 1/p, 천장 1이면 1이다', () => {
    expect(expectedEncounterCatches(0.5, 1000)).toBeCloseTo(2, 6);
    expect(expectedEncounterCatches(0.001, 1)).toBeCloseTo(1, 6);
  });

  it('기본 확률 1/1000과 제품 천장에서 약 800이다', () => {
    const v = expectedEncounterCatches(0.001, NAMED_PITY_CATCHES);
    expect(v).toBeGreaterThan(790);
    expect(v).toBeLessThan(810);
  });
});

describe('낚을 수 있는 구역 해역', () => {
  it('배와 파워가 모두 맞는 해역만 나온다', () => {
    const sea = entryLevel('sea'), deep = entryLevel('deep');
    expect(accessibleSpots('pacific', { boat: 1, level: sea })).toEqual(['sea']);
    expect(accessibleSpots('pacific', { boat: 0, level: deep + 20 })).toEqual([]);
    expect(accessibleSpots('pacific', { boat: 1, level: sea - 1 })).toEqual([]);
    expect(accessibleSpots('pacific', { boat: 2, level: deep })).toEqual(['sea', 'deep']);
    expect(accessibleSpots('pacific', { boat: 2, level: deep - 1 })).toEqual(['sea']);
  });
});

describe('하루 의뢰 계획', () => {
  const player = { boat: 8, level: entryLevel('sthelena') };
  const rateAt = (spot: SpotId) => rates(spot, player.level, 'idle' as Axis);
  const base: PlanInput = { player, current: rateAt('sthelena'), rateAt, licensed: () => true, seconds: 4 * 3600 };

  it('라이선스가 없으면 계획이 없다', () => {
    expect(planBounties({ ...base, licensed: () => false })).toEqual([]);
  });

  it('라이선스가 있으면 네임드 토벌과 일반 의뢰를 하나씩 고르고 합이 시간 안이다', () => {
    const plan = planBounties(base);
    expect(plan.map(a => a.kind)).toEqual(['named', 'general']);
    expect(plan.reduce((s, a) => s + a.seconds, 0)).toBeLessThanOrEqual(base.seconds);
    for (const a of plan) { expect(a.gain).toBeGreaterThan(0); expect(a.spots.length).toBeGreaterThan(0); }
  });

  it('네임드 보상은 의뢰 데이터 그대로이고 소요 시간은 기대 캐치 수를 캐치 속도로 나눈 값이다', () => {
    const named = planBounties(base).find(a => a.kind === 'named')!;
    expect(BOUNTIES.find(q => q.zone === named.zone && q.difficulty === 'named')!.reward).toBe(named.lump);
    expect(named.seconds).toBeGreaterThan(0.5 * 3600);
    expect(named.seconds).toBeLessThan(3 * 3600);
  });

  it('일반 의뢰는 물고기를 건네지 않으므로 보상을 그대로 더한다', () => {
    const general = planBounties({ ...base, seconds: 1e9 }).find(a => a.kind === 'general')!;
    const rewards = BOUNTIES.filter(q => q.zone === general.zone && q.difficulty === general.difficulty).map(q => q.reward);
    expect(new Set(rewards).size).toBe(1);
    expect(general.lump).toBeCloseTo(rewards[0], 6);
  });

  it('끝낼 수 없는 후보는 평균에 0으로 넣지 않고 끝낼 수 있는 후보 중에서 고른다', () => {
    let partial = 0;
    for (const seconds of [600, 1200, 1800, 3600, 7200, 14400]) {
      const general = planBounties({ ...base, seconds }).find(a => a.kind === 'general');
      if (!general) continue;
      const options = BOUNTIES.filter(q => q.zone === general.zone && q.difficulty === general.difficulty);
      expect(general.lump, `${seconds}초 ${general.zone} ${general.difficulty}`).toBeCloseTo(options[0].reward, 6);
      if (general.seconds < 7200) partial++;
    }
    expect(partial).toBeGreaterThan(0);
  });

  it('시간이 모자라면 계획이 없다', () => {
    expect(planBounties({ ...base, seconds: 60 })).toEqual([]);
  });

  it('지금 해역의 수입이 압도적으로 크면 이득이 없어 하지 않는다', () => {
    const current = { ...base.current, goldPerHour: 1e12 };
    expect(planBounties({ ...base, current })).toEqual([]);
  });

  it('배가 모자라 낚을 수 있는 해역이 없는 구역은 건너뛴다', () => {
    const plan = planBounties({ ...base, player: { boat: 0, level: entryLevel('sthelena') } });
    expect(plan).toEqual([]);
  });
});
