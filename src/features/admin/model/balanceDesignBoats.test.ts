import { describe, expect, it } from 'vitest';
import { balanceDesignGameData } from './balanceDesignData.js';
import { computeDesign } from './balanceDesign.js';
import { gradeTable } from './balanceDesignGrades.js';
import { boatFameWarnings, boatTable, fmtDuration, normalizeBoat } from './balanceDesignBoats.js';
import type { DesignBoatPlan, DesignBoatSettings } from './balanceDesignBoats.js';

const gd = balanceDesignGameData();
const within = () => ({ mode: 'table' as const, full: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 }, biteOnly: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 } });

const boat = (overrides: Partial<DesignBoatSettings> = {}): DesignBoatSettings => ({
  mode: 'ratio', ratio: 0.1, inRegion: { on: false, ratio: 0.15 },
  fameMode: 'current', fameK: 2, fameTarget: 1, fameWarn: 1.3, fameWait: false,
  ...overrides,
});

function plan(settings: DesignBoatSettings): DesignBoatPlan {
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
    boat: settings,
    tolerance: 0.2,
    idle: { steps: [1], perSpot: false },
    within: within(),
    grades: { mode: 'game' },
  };
}

function rowsOf(p: DesignBoatPlan) {
  const res = computeDesign(p, { gameData: gd });
  const grades = gradeTable(p, res, gd);
  return boatTable(p, res, grades.rows, gd);
}

describe('balanceDesignBoats', () => {
  it('배 설정 기본값을 채운다', () => {
    expect(normalizeBoat(undefined)).toEqual({
      mode: 'ratio', ratio: 0, inRegion: { on: false, ratio: 0.15 },
      fameMode: 'current', fameK: 2, fameTarget: 1, fameWarn: 1.3, fameWait: false,
    });
    const fixed = normalizeBoat({ mode: 'fixed', ratio: 0.4, fameMode: 'rule', fameK: 3 });
    expect(fixed.mode).toBe('fixed');
    expect(fixed.ratio).toBe(0.4);
    expect(fixed.fameMode).toBe('rule');
    expect(fixed.fameK).toBe(3);
  });

  it('현재 게임 명성 모드로 배 가격과 명성 하한을 낸다', () => {
    const rows = rowsOf(plan(boat()));
    expect(rows).toHaveLength(1);
    expect(rows[0].toName).toBe('태평양 연안');
    expect(rows[0].price).not.toBeNull();
    expect(rows[0].current.length).toBeGreaterThan(0);
    expect(rows[0].fameReq).not.toBeNull();
    expect(rows[0].goldHours).toBeGreaterThan(0);
    expect(rows[0].fameHours).not.toBeNull();
  });

  it('규칙 명성 모드는 직전 배 가방과 일반 명성과 k로 하한을 정한다', () => {
    const rows = rowsOf(plan(boat({ fameMode: 'rule', fameK: 2 })));
    expect(rows[0].kUsed).toBe(2);
    expect(rows[0].fameReq).toBe(rows[0].prevBag * gd.fame.common * 2);
  });

  it('지역 안 새 배를 켜면 그 해역에도 배 가격을 붙인다', () => {
    const rows = rowsOf(plan(boat({ inRegion: { on: true, ratio: 0.15 } })));
    expect(rows).toHaveLength(2);
    expect(rows[1].inRegion).toBe(true);
    expect(rows[1].price).toBeCloseTo((rows[1].spanCost as number) * 0.15, 10);
    expect(rows[1].ownerUid).toBe('deep');
  });

  it('명성 대기 경고와 시간 표기를 낸다', () => {
    const rows = rowsOf(plan(boat({ fameMode: 'rule', fameK: 20, fameWarn: 0.1 })));
    expect(Array.isArray(boatFameWarnings(rows, boat({ fameWarn: 0.1 })))).toBe(true);
    expect(fmtDuration(1.5)).toBe('1시간 30분');
    expect(fmtDuration(0.5)).toBe('30분');
  });
});
