import { describe, expect, it } from 'vitest';
import { balanceDesignGameData } from './balanceDesignData.js';
import { designCostFn } from './balanceDesign.js';
import {
  currentGamePlan, defaultPlan, defaultWithin, designCliArgs, hasVillageIdle, normalizeIdle, normalizeWithin,
  regionDefs,
} from './balanceDesignPlan.js';
import type { DesignMeasurements } from './balanceDesignPlan.js';

const gd = balanceDesignGameData();

describe('balanceDesignPlan', () => {
  it('수입 배수와 방치 이득 기본값을 복사해 채운다', () => {
    const a = defaultWithin();
    const b = defaultWithin();
    a.full.steps[0] = 99;
    expect(b.full.steps[0]).toBe(1);
    expect(normalizeWithin(undefined).mode).toBe('table');
    expect(normalizeWithin({ mode: 'rate' }).mode).toBe('rate');
    const legacy = normalizeWithin({ full: { world: { steps: [1, 2], after: 1 } } as never });
    expect(legacy.full.steps).toEqual([1, 2]);
    expect(normalizeIdle(undefined)).toEqual({ steps: [1], perSpot: false });
    expect(normalizeIdle({ steps: [1, 1.1], perSpot: true })).toEqual({ steps: [1, 1.1], perSpot: true });
    expect(hasVillageIdle({ regions: [{ idle: 'village' }] })).toBe(true);
    expect(hasVillageIdle({ regions: [] })).toBe(false);
  });

  it('현재 게임 데이터에서 지역과 진입 레벨을 만든다', () => {
    const regions = regionDefs(gd);
    expect(regions.flatMap((r) => r.spots).length).toBe(gd.spots.length);
    expect(regions.every((r) => r.spots.length > 0)).toBe(true);
    expect(regions.every((r) => r.type === 'normal')).toBe(true);
  });

  it('기본 안은 현재 게임 강화비 곡선에서 시작한다', () => {
    const p = defaultPlan(gd);
    expect(p.rod.start).toBe(gd.gameCurve.base);
    expect(p.rod.g).toBe(gd.gameCurve.growth);
    expect(p.rod.curve).toBe('exp');
    expect(p.regions.flatMap((r) => r.spots).length).toBe(gd.spots.length);
    expect(p.regions[0].spots[0].level).toBeGreaterThanOrEqual(1);
  });

  it('현재 게임 안은 측정한 진입 EV로 h를 역산하고 현재 배 설정을 쓴다', () => {
    const measurements: DesignMeasurements = {
      spots: gd.spots.map((s) => ({ pid: s.pid, entryLevel: 10, entryEv: 100, boatGold: 0 })),
      gameCurve: { base: 100, growth: 1.25 },
      gameData: gd,
    };
    const p = currentGamePlan(measurements);
    expect(p.rod.curve).toBe('game');
    expect(p.h.useFormula).toBe(false);
    expect(p.anchor.on).toBe(false);
    expect(p.boat.mode).toBe('fixed');
    expect(p.idle.perSpot).toBe(true);
    const first = p.regions[0].spots[0];
    expect(first.hMin).toBeCloseTo(designCostFn(p.rod)(10) / 100 * 60, 6);
  });

  it('현재 입력을 design 명령 인자로 만든다', () => {
    const p = defaultPlan(gd);
    const measurements: DesignMeasurements = {
      spots: gd.spots.map((s) => ({ pid: s.pid, entryLevel: s.pid ? 10 : 1, entryEv: 100, boatGold: 0 })),
      gameCurve: { base: 100, growth: 1.25 },
      gameData: gd,
    };
    const { text, notes } = designCliArgs(currentGamePlan(measurements), { rows: [], warnings: [], h0: 0, h0Solved: false, totalHours: 0 }, gd.spots.map((s) => s.pid));
    expect(text.startsWith('pnpm balance:flow design')).toBe(true);
    expect(notes.length).toBeGreaterThan(0);
    expect(p.rod.curve).toBe('exp');
  });
});
