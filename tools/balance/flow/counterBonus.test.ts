import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ARTIFACT_MAX_LEVEL, artifactLevelCost, artifactsOfZone } from '../../../src/game/content/artifacts';
import { CUMULATIVE_BONUS_SERIES } from '../../../src/game/content/achievements';
import { FISH } from '../../../src/game/content/fish';
import { SPOTS } from '../../../src/game/content/spots';
import { ZONE_IDS } from '../../../src/game/content/zones';
import { rng } from '../model';
import { createCounterBonusTracker, isValidCounterKey, loadCounterBonus, parseCounterBonus } from './counterBonus';
import type { CounterBonusConfig } from './counterBonus';

vi.setConfig({ testTimeout: 120_000 });
import { RECIPES, effectPlan } from './cooking';
import { daysReport } from './days';
import { bigMarksDist, transitionDist } from './dist';
import { NO_EFFECT } from './effects';
import { gatesReport } from './gateReport';
import { simulate } from './progress';
import { parseArgs, runCli } from './report';
import { createSampler } from './sample';
import { transitionReport } from './transitions';

const tempDir = mkdtempSync(join(tmpdir(), 'pf-counter-bonus-'));
afterAll(() => { rmSync(tempDir, { recursive: true, force: true }); });

const writeJson = (name: string, data: unknown): string => {
  const path = join(tempDir, name);
  writeFileSync(path, JSON.stringify(data, null, 2), 'utf-8');
  return path;
};

const sampleLegendary = FISH.find(f => f.rarity === 'legendary')!.id;

describe('카운터 보너스 JSON 스키마 검증', () => {
  it('지원하는 모든 카운터 키와 단계별 효과를 정상 파싱한다', () => {
    const raw = {
      artifacts: 'outer-isle-sinker:5,elder-scale:5',
      rules: [
        { counter: 'manual.total', thresholds: [10, 100], effects: [{ bite: 0.02 }, { bite: 0.03 }] },
        { counter: 'manual.legendary.total', thresholds: [1, 5], effects: [{ rare: 0.05 }, { legendary: 0.1 }] },
        { counter: 'manual.variant.total', thresholds: [1], effects: [{ variant: 0.1 }] },
        { counter: 'catch.auto', thresholds: [500, 2000], effects: [{ bite: 0.05 }, { bite: 0.05 }] },
        { counter: 'catch.perfect', thresholds: [100], effects: [{ epic: 0.1 }] },
        { counter: 'catch.bait', thresholds: [10], effects: [{ named: 0.1 }] },
        { counter: 'catch.lunch', thresholds: [100], effects: [{ lunchAmplify: 0.15 }] },
        { counter: 'energy.spent', thresholds: [5000], effects: [{ energyYield: 0.15 }] },
        { counter: 'named.flawless', thresholds: [1, 5], effects: [{ move: 0.05 }, { artifactBoost: 0.1 }] },
        { counter: 'sell.gold', thresholds: [10000, 100000], effects: [{ sell: 0.05 }, { sell: 0.05 }] },
        { counter: 'bigSpecies', thresholds: [10, 30], effects: [{ big: 0.1 }, { big: 0.15 }] },
        { counter: 'maxArtifact', thresholds: [1], effects: [{ artifactBoost: 0.2 }] },
        { counter: 'manual.variant.pacific', thresholds: [1], effects: [{ variant: 0.1, zone: 'pacific' }] },
        { counter: 'manual.legendary.pacific', thresholds: [1], effects: [{ rare: 0.1, nightWeight: 0.05, zone: 'pacific' }] },
        { counter: `manual.legendary.${sampleLegendary}`, thresholds: [1], effects: [{ sell: 0.05, bagCap: 0.1, baitAmplify: 0.2 }] },
        { counter: 'manual.total.village', thresholds: [50], effects: [{ bite: 0.05, zone: 'village' }] },
        { counter: 'dex.legendary.day.pacific', thresholds: [2], effects: [{ rare: 0.003 }] },
        { counter: 'dex.legendary.night.pacific', thresholds: [1], effects: [{ nightWeight: 0.003 }] },
        { counter: 'dex.variant.pacific', thresholds: [50], effects: [{ variant: 0.003 }] },
      ],
    };
    const cfg = parseCounterBonus(raw);
    expect(cfg.rules).toHaveLength(raw.rules.length);
    expect(cfg.artifacts).toEqual({ 'outer-isle-sinker': 5, 'elder-scale': 5 });
  });

  it('바다 7구역 누적 보너스 21종(낮 전설·밤 전설·돌연변이)의 도감 카운터 키를 허용하고 village 및 미등록 구역을 거부한다', () => {
    const seaZoneSeries = CUMULATIVE_BONUS_SERIES.filter(s => s.scope === 'zone');
    expect(seaZoneSeries).toHaveLength(21);
    const rules = seaZoneSeries.map(s => {
      const m = s.metric;
      const counter = m.kind === 'dexZoneLegendarySum'
        ? `dex.legendary.${m.night ? 'night' : 'day'}.${m.zone}`
        : m.kind === 'dexZoneVariantSum'
          ? `dex.variant.${m.zone}`
          : '';
      const effectKey = s.bonusKind === 'rareWeight' ? 'rare' : s.bonusKind === 'nightWeight' ? 'nightWeight' : 'variant';
      return {
        counter,
        thresholds: s.steps.map(st => st.threshold),
        effects: s.steps.map(st => ({ [effectKey]: st.delta })),
      };
    });
    const cfg = parseCounterBonus({ rules });
    expect(cfg.rules).toHaveLength(21);

    for (const zone of ZONE_IDS.filter(z => z !== 'village')) {
      expect(isValidCounterKey(`dex.legendary.day.${zone}`)).toBe(true);
      expect(isValidCounterKey(`dex.legendary.night.${zone}`)).toBe(true);
      expect(isValidCounterKey(`dex.variant.${zone}`)).toBe(true);
    }
    for (const invalid of [
      'dex.legendary.day.village',
      'dex.legendary.night.village',
      'dex.variant.village',
      'dex.legendary.day.mars',
      'dex.legendary.night.mars',
      'dex.variant.mars',
    ]) {
      expect(isValidCounterKey(invalid)).toBe(false);
      expect(() => parseCounterBonus({ rules: [{ counter: invalid, thresholds: [1], effects: [{ rare: 0.01 }] }] }))
        .toThrow(/카운터/);
    }
  });

  it('잘못된 카운터 키, 임계점 순서, 효과 길이·범위를 거부한다', () => {
    expect(isValidCounterKey('catch.lunch')).toBe(true);
    expect(isValidCounterKey('energy.spent')).toBe(true);
    for (const k of ['nightWeight', 'bagCap', 'energyYield', 'baitAmplify', 'lunchAmplify'] as const) {
      expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10], effects: [{ [k]: -0.1 }] }] })).toThrow(/0 이상/);
    }
    expect(() => parseCounterBonus({ rules: [] })).toThrow(/rules/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'unknown.key', thresholds: [10], effects: [{ bite: 0.05 }] }] })).toThrow(/카운터/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'manual.variant.mars', thresholds: [1], effects: [{ variant: 0.1 }] }] })).toThrow(/카운터/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [100, 100], effects: [{ bite: 0.05 }, { bite: 0.05 }] }] })).toThrow(/오름차순/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [0], effects: [{ bite: 0.05 }] }] })).toThrow(/0보다/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10, 20], effects: [{ bite: 0.05 }] }] })).toThrow(/길이/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10], effects: [{ bite: 1 }] }] })).toThrow(/입질/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10], effects: [{ sell: -1 }] }] })).toThrow(/판매가/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10], effects: [{ unknownField: 0.1 }] }] })).toThrow(/알 수 없는 효과/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10], effects: [{ bite: 0.1, zone: 'mars' }] }] })).toThrow(/구역|해역/);
    expect(() => parseCounterBonus({ rules: [{ counter: 'catch.auto', thresholds: [10, 20], effects: [{ bite: 0.6 }, { bite: 0.5 }] }] })).toThrow(/입질/);
  });

  it('JSON 파일에서 로드한다', () => {
    const file = writeJson('valid.json', {
      rules: [{ counter: 'catch.auto', thresholds: [500], effects: [{ bite: 0.1 }] }],
    });
    const cfg = loadCounterBonus(file);
    expect(cfg.rules[0].counter).toBe('catch.auto');
  });

  it('전설 유물은 문자열과 객체 모두 최고 레벨(Lv5) 고정으로 검증·반영한다', () => {
    const rule = [{ counter: 'maxArtifact', thresholds: [1], effects: [{ bite: 0.05 }] }];
    const fromStr = parseCounterBonus({ artifacts: 'mami-wata-mirror', rules: rule });
    expect(fromStr.artifacts).toEqual({ 'mami-wata-mirror': ARTIFACT_MAX_LEVEL });

    const fromObj = parseCounterBonus({ artifacts: { 'mami-wata-mirror': ARTIFACT_MAX_LEVEL }, rules: rule });
    expect(fromObj.artifacts).toEqual({ 'mami-wata-mirror': ARTIFACT_MAX_LEVEL });

    expect(() => parseCounterBonus({ artifacts: 'mami-wata-mirror:1', rules: rule })).toThrow(/Lv5 고정/);
    expect(() => parseCounterBonus({ artifacts: { 'mami-wata-mirror': 1 }, rules: rule })).toThrow(/Lv5 고정/);
    expect(() => parseCounterBonus({ artifacts: { 'mami-wata-mirror': 3 }, rules: rule })).toThrow(/Lv5 고정/);

    const tracker = createCounterBonusTracker(fromObj);
    expect(tracker.evaluate(0, 'sea')).toBe(true);
    expect(tracker.unlocks).toHaveLength(1);
  });
});

describe('시뮬레이션 동적 카운터 누적 및 보너스 반영', () => {
  it('catch.auto와 sell.gold 임계점 통과에 따라 보너스가 누적 합산되어 진행이 빨라진다', () => {
    const cfg: CounterBonusConfig = parseCounterBonus({
      rules: [
        { counter: 'catch.auto', thresholds: [500, 3000], effects: [{ bite: 0.1 }, { bite: 0.1 }] },
        { counter: 'sell.gold', thresholds: [10000, 500000], effects: [{ sell: 0.1 }, { sell: 0.15 }] },
      ],
    });
    const base = simulate({ axis: 'idle', bounty: false, maxDays: 365 });
    const boosted = simulate({ axis: 'idle', bounty: false, maxDays: 365, counterBonus: cfg });

    expect(boosted.counterUnlocks).toBeDefined();
    expect(boosted.counterUnlocks!.length).toBe(4);
    // 해금 시각은 단조 증가하고 마지막 해역 도착이 빨라진다
    for (let i = 1; i < boosted.counterUnlocks!.length; i++) {
      expect(boosted.counterUnlocks![i].hours).toBeGreaterThanOrEqual(boosted.counterUnlocks![i - 1].hours);
    }
    expect(boosted.arrivals.at(-1)!.hours).toBeLessThan(base.arrivals.at(-1)!.hours);
  });

  it('방치 축에서는 manual.* 카운터가 쌓이지 않고 수동 축에서만 누적된다', () => {
    const cfg = parseCounterBonus({
      rules: [{ counter: 'manual.total', thresholds: [50], effects: [{ sell: 0.2 }] }],
    });
    const idleBase = simulate({ axis: 'idle', bounty: false, maxDays: 365 });
    const idleWith = simulate({ axis: 'idle', bounty: false, maxDays: 365, counterBonus: cfg });
    expect(idleWith.counterUnlocks).toEqual([]);
    expect(idleWith.arrivals).toEqual(idleBase.arrivals);

    const manualBase = simulate({ axis: 'manual', bounty: false, maxDays: 365 });
    const manualWith = simulate({ axis: 'manual', bounty: false, maxDays: 365, counterBonus: cfg });
    expect(manualWith.counterUnlocks!.length).toBe(1);
    expect(manualWith.arrivals.at(-1)!.hours).toBeLessThan(manualBase.arrivals.at(-1)!.hours);
  });

  it('바다 구역 도감 누적 키(dex.*)는 방치와 수동 모두에서 쌓이고, 전역·수동 카운터(manual.*)는 수동에서만 쌓인다', () => {
    const pacificDayLeg = FISH.find(f => f.spot === 'sea' && f.rarity === 'legendary' && !f.night)!;
    const pacificNightLeg = FISH.find(f => f.spot === 'sea' && f.rarity === 'legendary' && f.night === true)!;
    const pacificCommon = FISH.find(f => f.spot === 'sea' && f.rarity === 'common')!;
    const villageVariant = FISH.find(f => f.spot === 'pond' && f.rarity === 'common')!;

    // 1. 표본 경로(recordCatch): 방치에서도 dex.legendary.day/night와 dex.variant가 누적되지만 manual.*는 오르지 않는다
    const catchCfg = parseCounterBonus({
      rules: [
        { counter: 'dex.legendary.day.pacific', thresholds: [2], effects: [{ rare: 0.003 }] },
        { counter: 'dex.legendary.night.pacific', thresholds: [1], effects: [{ nightWeight: 0.003 }] },
        { counter: 'dex.variant.pacific', thresholds: [2], effects: [{ variant: 0.003 }] },
        { counter: 'manual.legendary.pacific', thresholds: [1], effects: [{ rare: 0.01 }] },
        { counter: 'manual.variant.pacific', thresholds: [1], effects: [{ variant: 0.01 }] },
        { counter: 'manual.variant.total', thresholds: [1], effects: [{ variant: 0.01 }] },
        { counter: `manual.legendary.${pacificDayLeg.id}`, thresholds: [1], effects: [{ rare: 0.01 }] },
      ],
    });
    const tracker = createCounterBonusTracker(catchCfg);
    // 마을 변이는 바다 구역 dex.*를 올리지 않는다
    tracker.recordCatch('pond', 'idle', { fish: villageVariant, gold: 1, fame: 1, variant: true }, false, false);
    expect(tracker.evaluate(0.1, 'pond')).toBe(false);

    // 방치로 낮 전설(일반 폼 1 + 돌연변이 폼 1)과 밤 전설(일반 폼 1)을 낚으면 dex 3종만 임계점에 도달한다
    tracker.recordCatch('sea', 'idle', { fish: pacificDayLeg, gold: 100, fame: 10, variant: false }, false, false);
    tracker.recordCatch('sea', 'idle', { fish: pacificDayLeg, gold: 200, fame: 10, variant: true }, false, false);
    tracker.recordCatch('sea', 'idle', { fish: pacificNightLeg, gold: 100, fame: 10, variant: false }, false, false);
    tracker.recordCatch('sea', 'idle', { fish: pacificCommon, gold: 10, fame: 1, variant: true }, false, false);
    expect(tracker.evaluate(1, 'sea')).toBe(true);
    expect(tracker.unlocks.map(u => u.counter)).toEqual([
      'dex.legendary.day.pacific',
      'dex.legendary.night.pacific',
      'dex.variant.pacific',
    ]);

    // 수동 캐치 시에는 기존 manual.* 카운터도 함께 해금된다
    tracker.recordCatch('sea', 'good', { fish: pacificDayLeg, gold: 100, fame: 10, variant: true }, false, false);
    expect(tracker.evaluate(2, 'sea')).toBe(true);
    expect(tracker.unlocks.map(u => u.counter)).toContain('manual.legendary.pacific');
    expect(tracker.unlocks.map(u => u.counter)).toContain('manual.variant.pacific');
    expect(tracker.unlocks.map(u => u.counter)).toContain('manual.variant.total');
    expect(tracker.unlocks.map(u => u.counter)).toContain(`manual.legendary.${pacificDayLeg.id}`);

    // 2. 기댓값 경로(recordStep & simulate): 방치에서 바다 구역 dex 3종은 누적·해금되지만 전역 수동 3종·수동 3종은 쌓이지 않는다
    const idleDexCfg = parseCounterBonus({
      rules: [
        { counter: 'dex.legendary.day.pacific', thresholds: [0.01], effects: [{ rare: 0.05 }] },
        { counter: 'dex.legendary.night.pacific', thresholds: [0.01], effects: [{ nightWeight: 0.05 }] },
        { counter: 'dex.variant.pacific', thresholds: [5], effects: [{ variant: 0.05 }] },
        { counter: 'manual.total', thresholds: [1], effects: [{ bite: 0.05 }] },
        { counter: 'catch.perfect', thresholds: [1], effects: [{ rare: 0.05 }] },
        { counter: 'catch.bait', thresholds: [1], effects: [{ baitAmplify: 0.05 }] },
        { counter: 'manual.variant.total', thresholds: [1], effects: [{ variant: 0.05 }] },
        { counter: `manual.legendary.${pacificDayLeg.id}`, thresholds: [1], effects: [{ rare: 0.05 }] },
        { counter: `manual.legendary.${pacificNightLeg.id}`, thresholds: [1], effects: [{ nightWeight: 0.05 }] },
      ],
    });
    const idleRes = simulate({ axis: 'idle', bounty: false, maxDays: 365, counterBonus: idleDexCfg });
    expect(idleRes.counterUnlocks!.map(u => u.counter).sort()).toEqual([
      'dex.legendary.day.pacific',
      'dex.legendary.night.pacific',
      'dex.variant.pacific',
    ]);
  });

  it('bigSpecies와 대어(big) 보너스, 표본 경로 판매가 보너스가 동적으로 작동한다', () => {
    const sellCfg = parseCounterBonus({
      rules: [
        { counter: 'bigSpecies', thresholds: [10, 30], effects: [{ sell: 0.1 }, { sell: 0.15 }] },
      ],
    });
    const baseAnalytic = simulate({ axis: 'idle', bounty: false, maxDays: 365 });
    const withAnalytic = simulate({ axis: 'idle', bounty: false, maxDays: 365, counterBonus: sellCfg });
    expect(withAnalytic.counterUnlocks!.length).toBe(2);
    expect(withAnalytic.arrivals.at(-1)!.hours).toBeLessThan(baseAnalytic.arrivals.at(-1)!.hours);

    const baseMc = simulate({ axis: 'idle', bounty: false, maxDays: 365, sampler: createSampler(rng(17)), bigMarks: [50] });
    const withSellMc = simulate({ axis: 'idle', bounty: false, maxDays: 365, sampler: createSampler(rng(17)), bigMarks: [50], counterBonus: sellCfg });
    expect(withSellMc.counterUnlocks!.length).toBe(2);
    expect(withSellMc.arrivals.at(-1)!.hours).toBeLessThan(baseMc.arrivals.at(-1)!.hours);

    // 대어(big) 보너스만 걸면 전환 시점과 난수 소비가 동일해 월척 달성 시각이 항상 빨라지거나 같다
    const bigOnlyCfg = parseCounterBonus({
      rules: [{ counter: 'bigSpecies', thresholds: [5], effects: [{ big: 0.5 }] }],
    });
    const withBigMc = simulate({ axis: 'idle', bounty: false, maxDays: 365, sampler: createSampler(rng(17)), bigMarks: [50], counterBonus: bigOnlyCfg });
    expect(withBigMc.counterUnlocks!.length).toBe(1);
    expect(withBigMc.bigMarkHours[0]!).toBeLessThan(baseMc.bigMarkHours[0]!);
  });

  it('의뢰 수행 시 named.flawless와 maxArtifact, artifactBoost가 유물 효과와 누적 합산된다', () => {
    const cfg = parseCounterBonus({
      artifacts: 'outer-isle-sinker:5',
      rules: [
        { counter: 'maxArtifact', thresholds: [1], effects: [{ bite: 0.05 }] },
        { counter: 'named.flawless', thresholds: [1], effects: [{ artifactBoost: 0.5 }] },
      ],
    });
    const baseBounty = simulate({ axis: 'idle', bounty: true, maxDays: 365, growTo: 65 });
    const withBounty = simulate({ axis: 'idle', bounty: true, maxDays: 365, growTo: 65, counterBonus: cfg });
    expect(withBounty.counterUnlocks!.some(u => u.counter === 'maxArtifact')).toBe(true);
    expect(withBounty.counterUnlocks!.some(u => u.counter === 'named.flawless')).toBe(true);
    expect(withBounty.marks.at(-1)!.hours).toBeLessThan(baseBounty.marks.at(-1)!.hours);
  });

  it('구역 한정 카운터 보너스는 해당 구역 해역에만 적용된다', () => {
    const cfg = parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1], effects: [{ sell: 0.5, zone: 'pacific' }] }],
    });
    const base = simulate({ axis: 'idle', bounty: false, maxDays: 365 });
    const withZone = simulate({ axis: 'idle', bounty: false, maxDays: 365, counterBonus: cfg });
    // 마을 연못 -> 마을 강 -> 태평양 연안 도착 전까지는 마을이므로 동일하다
    const seaIdx = SPOTS.findIndex(s => s.id === 'sea');
    expect(withZone.arrivals[seaIdx].hours).toBeCloseTo(base.arrivals[seaIdx].hours, 9);
    // 태평양 연안 이후(마리아나 해구 도착)는 빨라진다
    const deepIdx = SPOTS.findIndex(s => s.id === 'deep');
    expect(withZone.arrivals[deepIdx].hours).toBeLessThan(base.arrivals[deepIdx].hours);
  });

  it('catch.lunch 카운터, lunchAmplify 슬롯 증폭, nightWeight 채널이 시뮬레이션에 반영된다', () => {
    const lunch = RECIPES.find(r => r.id === 'cook-lunch-bite')!;
    const plan = effectPlan({ effect: lunch.effect, recipe: lunch, fromBoat: 0 });
    const ampCfg = parseCounterBonus({
      rules: [{ counter: 'catch.lunch', thresholds: [10], effects: [{ lunchAmplify: 1 }] }],
    });
    const baseLunch = simulate({ axis: 'idle', bounty: false, maxDays: 365, plan });
    const ampLunch = simulate({ axis: 'idle', bounty: false, maxDays: 365, plan, counterBonus: ampCfg });
    expect(ampLunch.counterUnlocks?.some(u => u.counter === 'catch.lunch')).toBe(true);
    expect(ampLunch.arrivals.at(-1)!.hours).toBeLessThan(baseLunch.arrivals.at(-1)!.hours);

    const nightCfg = parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1], effects: [{ nightWeight: 0.5 }] }],
    });
    const tracker = createCounterBonusTracker(nightCfg);
    expect(tracker.evaluate(0, 'sea')).toBe(false);
    tracker.recordCatch('sea', 'idle', { fish: FISH[0], gold: 10, fame: 1, variant: false }, false, false);
    expect(tracker.evaluate(0, 'sea')).toBe(true);
    expect(tracker.activeFor('sea').effect.nightWeight).toBeCloseTo(0.5, 12);
  });
});

describe('--counter-bonus CLI 및 보고서 연동', () => {
  const file = writeJson('cli-bonus.json', {
    rules: [
      { counter: 'catch.auto', thresholds: [500, 3000], effects: [{ bite: 0.1 }, { sell: 0.15 }] },
    ],
  });

  it('transition, days, gates, dist에서만 --counter-bonus를 허용한다', () => {
    for (const cmd of ['transition', 'days', 'gates', 'dist'] as const) {
      expect(parseArgs([cmd, '--counter-bonus', file]).counterBonus).toBe(file);
    }
    expect(() => parseArgs(['effects', '--counter-bonus', file])).toThrow(/명령에서만/);
    expect(() => parseArgs(['ev', '--counter-bonus', file])).toThrow(/명령에서만/);
  });

  it('transition, days, gates, dist가 보너스 없음 기준 대비 차이와 해금 시점을 낸다', () => {
    const cfg = loadCounterBonus(file);
    const tr = transitionReport({ axis: 'idle', maxDays: 365, counterBonus: cfg });
    expect(tr.base).toBeDefined();
    expect(tr.counterUnlocks!.length).toBe(2);
    expect(tr.timings.at(-1)!.cumulativeHours).toBeLessThan(tr.base!.at(-1)!.cumulativeHours);

    const dy = daysReport({ axis: 'idle', maxDays: 365, counterBonus: cfg });
    expect(dy.base).toBeDefined();
    expect(dy.arrival[0].spots.at(-1)!.hours!).toBeLessThan(dy.base!.arrival[0].spots.at(-1)!.hours!);

    const gt = gatesReport({ maxDays: 365, legendAts: [15], counterBonus: cfg });
    expect(gt.counterBonus).toBe(true);
    expect(gt.time.at(-1)!.baseHours).toBeDefined();

    const tdBase = transitionDist({ trials: 4, seed: 7, axis: 'idle', maxDays: 365 });
    const tdBonus = transitionDist({ trials: 4, seed: 7, axis: 'idle', maxDays: 365, counterBonus: cfg });
    expect(tdBonus.at(-1)!.cumulative!.p50).toBeLessThan(tdBase.at(-1)!.cumulative!.p50);

    const bm = bigMarksDist({ trials: 4, seed: 7, axis: 'idle', bounty: false, maxDays: 365, marks: [20, 50], counterBonus: cfg });
    expect(bm.rows[0].hours).not.toBeNull();

    // CLI 텍스트 및 JSON 검증
    const trCli = runCli(['transition', '--counter-bonus', file]);
    expect(trCli.exitCode).toBe(0);
    expect(trCli.stdout).toContain('카운터 보너스');
    expect(trCli.stdout).toContain('보너스 없음');

    const dyCli = runCli(['days', '--counter-bonus', file]);
    expect(dyCli.exitCode).toBe(0);
    expect(dyCli.stdout).toContain('카운터 보너스');

    const gtCli = runCli(['gates', '--counter-bonus', file]);
    expect(gtCli.exitCode).toBe(0);
    expect(gtCli.stdout).toContain('카운터 보너스');

    const distJson = JSON.parse(runCli(['dist', '--counter-bonus', file, '--big-marks', '20,50', '--trials', '3', '--seed', '7', '--json']).stdout);
    expect(distJson.options.counterBonus).toBeDefined();
    expect(distJson.dist.bigMarks.rows).toHaveLength(2);
  }, 15_000);

  it('plan과 카운터 보너스 합산 결과가 유효 범위를 벗어나면 오류로 거부한다', () => {
    const overBitePlan = effectPlan({ effect: { ...NO_EFFECT, bite: 0.6 }, fromBoat: 0 });
    const overBiteBonus = parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1], effects: [{ bite: 0.5 }] }],
    });
    expect(() => simulate({ axis: 'idle', bounty: false, maxDays: 5, plan: overBitePlan, counterBonus: overBiteBonus }))
      .toThrow(/입질/);

    const underSellPlan = effectPlan({ effect: { ...NO_EFFECT, sell: -0.6 }, fromBoat: 0 });
    const underSellBonus = parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1], effects: [{ sell: -0.5 }] }],
    });
    expect(() => simulate({ axis: 'idle', bounty: false, maxDays: 5, plan: underSellPlan, counterBonus: underSellBonus }))
      .toThrow(/판매가/);
  });

  it('daysReport에서 counterBonus 사용 시 최대 일수 내 미도달이면 bounty 여부와 관계없이 levelUp이 null이다', () => {
    const cfg = loadCounterBonus(file);
    const short = daysReport({ axis: 'idle', maxDays: 1, counterBonus: cfg });
    const noBountyLevelUps = short.levelUp.filter(r => !r.bounty);
    const withBountyLevelUps = short.levelUp.filter(r => r.bounty);
    expect(noBountyLevelUps.length).toBeGreaterThan(0);
    expect(withBountyLevelUps.length).toBeGreaterThan(0);
    for (const row of [...noBountyLevelUps, ...withBountyLevelUps]) {
      expect(row.dailyGold).toBeNull();
      expect(row.bountyShare).toBeNull();
      expect(row.hours).toBeNull();
      expect(row.days).toBeNull();
    }
  });

  it('사전 누적 검증은 sell·move·size 합산이 -100% 이하일 때 거부하고 구역별 artifactBoost를 분리 합산한다', () => {
    expect(() => parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1, 2], effects: [{ sell: -0.6 }, { sell: -0.5 }] }],
    })).toThrow(/판매가/);
    expect(() => parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1, 2], effects: [{ move: -0.6 }, { move: -0.4 }] }],
    })).toThrow(/이동/);
    expect(() => parseCounterBonus({
      rules: [{ counter: 'catch.auto', thresholds: [1, 2], effects: [{ size: -0.7 }, { size: -0.4 }] }],
    })).toThrow(/크기/);

    // 다른 구역(village)의 artifactBoost가 pacific 해역의 유물 입질 단축 합산에 섞여 100% 이상으로 오판되지 않아야 한다
    const cfg = parseCounterBonus({
      artifacts: 'all:5',
      rules: [
        { counter: 'catch.auto', thresholds: [1], effects: [{ artifactBoost: 1, zone: 'village' }] },
        { counter: 'manual.total', thresholds: [1], effects: [{ bite: 0.7, zone: 'pacific' }] },
      ],
    });
    expect(cfg.rules).toHaveLength(2);
  });

  it('초기 보유 유물 레벨을 반영해 남은 재료만큼만 네임드 토벌 시 maxArtifact에 닿는다', () => {
    const pacificArt = artifactsOfZone('pacific').find(a => a.grade !== 'legendary')!;
    const tracker = createCounterBonusTracker(parseCounterBonus({
      artifacts: { [pacificArt.id]: ARTIFACT_MAX_LEVEL - 1 },
      rules: [{ counter: 'maxArtifact', thresholds: [1], effects: [{ bite: 0.05 }] }],
    }));
    const needed = artifactLevelCost(ARTIFACT_MAX_LEVEL);
    for (let i = 0; i < needed - 1; i++) {
      tracker.recordNamedClear('pacific');
      expect(tracker.evaluate(i + 1, 'sea')).toBe(false);
    }
    tracker.recordNamedClear('pacific');
    expect(tracker.evaluate(needed, 'sea')).toBe(true);
    expect(tracker.unlocks).toHaveLength(1);
    expect(tracker.unlocks[0].counter).toBe('maxArtifact');
  });

  it('named 보너스가 활성화되면 의뢰 시뮬레이션의 네임드 토벌 소요가 줄어든다', () => {
    const base = simulate({ axis: 'idle', bounty: true, maxDays: 40 });
    const withNamed = simulate({
      axis: 'idle',
      bounty: true,
      maxDays: 40,
      counterBonus: parseCounterBonus({
        rules: [{ counter: 'catch.auto', thresholds: [1], effects: [{ named: 1.0 }] }],
      }),
    });
    expect(withNamed.arrivals.at(-1)!.hours).not.toBe(base.arrivals.at(-1)!.hours);
  });
});
