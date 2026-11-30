import { describe, expect, it } from 'vitest';
import { balanceDesignGameData } from './balanceDesignData.js';
import { computeDesign } from './balanceDesign.js';
import { gradeTable } from './balanceDesignGrades.js';
import { boatTable } from './balanceDesignBoats.js';
import { stageCompare } from './balanceDesignStages.js';
import type { DesignBoatPlan, DesignBoatSettings } from './balanceDesignBoats.js';

const gd = balanceDesignGameData();
const within = () => ({ mode: 'table' as const, full: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 }, biteOnly: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 } });

const boat = (overrides: Partial<DesignBoatSettings> = {}): DesignBoatSettings => ({
  mode: 'ratio', ratio: 0.1, inRegion: { on: false, ratio: 0.15 },
  fameMode: 'current', fameK: 2, fameTarget: 1, fameWarn: 1.3, fameWait: false,
  ...overrides,
});

function plan(overrides: Partial<DesignBoatPlan> = {}): DesignBoatPlan {
  return {
    rod: { curve: 'exp', start: 100, g: 2, game: { base: 100, growth: 2 }, power1: 10, perLevel: 5, a: 0.03 },
    regions: [
      { name: 'R1', type: 'normal', spots: [
        { uid: 'pond', pid: 'pond', name: '마을 연못', level: 1, hMin: 60 },
        { uid: 'river', pid: 'river', name: '마을 강', level: 3, hMin: 120 },
      ] },
      { name: 'R2', type: 'normal', spots: [
        { uid: 'sea', pid: 'sea', name: '태평양 연안', level: 6, hMin: 240 },
        { uid: 'deep', pid: 'deep', name: '마리아나 해구', level: 10, hMin: 480 },
      ] },
    ],
    h: { useFormula: false, factors: { normalEntry: 1, normalIn: 1, specialEntry: 1, specialIn: 1 }, scale: 1, h0Min: 1, solveH0: false },
    anchor: { on: false, uid: '', ev: 0 },
    boat: boat(),
    tolerance: 0.2,
    idle: { steps: [1], perSpot: false },
    within: within(),
    grades: { mode: 'game', stageState: { ahead: 1, basis: 'now' } },
    ...overrides,
  };
}

function compare(p: DesignBoatPlan) {
  const res = computeDesign(p, { gameData: gd });
  const grades = gradeTable(p, res, gd);
  const boats = boatTable(p, res, grades.rows, gd);
  return stageCompare(p, res, grades.rows, boats, gd);
}

describe('balanceDesignStages', () => {
  it('이동이 0이면 비교 상태를 만들지 않는다', () => {
    const s = compare(plan({ grades: { mode: 'game', stageState: { ahead: 0, basis: 'now' } } }));
    expect(s.same).toBe(true);
    expect(s.other).toBeNull();
    expect(s.states).toHaveLength(1);
    expect(s.design.rows).toHaveLength(4);
  });

  it('지금을 기준으로 앞 지역이 더 나온 상태를 비교한다', () => {
    const s = compare(plan());
    expect(s.same).toBe(false);
    expect(s.design.shift).toBe(0);
    expect(s.other?.shift).toBe(1);
    expect(s.other?.totalHours).toBeGreaterThan(0);
    expect(s.other?.rows[0].ev).not.toBeNull();
    expect(s.states[0].design).toBe(true);
    expect(Array.isArray(s.warnings)).toBe(true);
  });

  it('고른 상태를 설계 기준으로 두면 비교 순서가 뒤집힌다', () => {
    const s = compare(plan({ grades: { mode: 'game', stageState: { ahead: 1, basis: 'ahead' } } }));
    expect(s.design.shift).toBe(1);
    expect(s.other?.shift).toBe(0);
    expect(s.states[0].design).toBe(false);
    expect(s.states[1].design).toBe(true);
  });

  it('명성 대기를 비교 상태 시간에 넣을 수 있다', () => {
    const s = compare(plan({ boat: boat({ fameMode: 'rule', fameK: 2, fameWait: true }) }));
    expect(s.other).not.toBeNull();
    expect(s.other!.rows.every((r) => r.fameWaitHours >= 0)).toBe(true);
  });
});
