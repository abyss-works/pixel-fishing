import { describe, expect, it } from 'vitest';
import { balanceDesignGameData } from './balanceDesignData.js';
import { computeDesign } from './balanceDesign.js';
import {
  DEFAULT_GRADES, biteRange, catchesPerHour, fitGrades, fishFloorWarnings, gradePriceWarnings, gradeTable,
  normalizeGrades, roundSig,
} from './balanceDesignGrades.js';
import type { DesignGradePlan } from './balanceDesignGrades.js';

const gd = balanceDesignGameData();

const within = () => ({ mode: 'table' as const, full: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 }, biteOnly: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 } });

function plan(overrides: Partial<DesignGradePlan> = {}): DesignGradePlan {
  return {
    rod: { curve: 'exp', start: 100, g: 2, game: { base: 100, growth: 2 }, power1: 10, perLevel: 5, a: 0.03 },
    regions: [
      { name: 'R1', type: 'normal', spots: [
        { uid: 'pond', pid: 'pond', name: '마을 연못', level: 1, hMin: 60 },
        { uid: 'river', pid: 'river', name: '마을 강', level: 3, hMin: 120 },
      ] },
      { name: 'R2', type: 'normal', spots: [
        { uid: 'sea', pid: 'sea', name: '태평양 연안', level: 6, hMin: 240 },
      ] },
    ],
    h: { useFormula: false, factors: { normalEntry: 1, normalIn: 1, specialEntry: 1, specialIn: 1 }, scale: 1, h0Min: 1, solveH0: false },
    anchor: { on: false, uid: '', ev: 0 },
    boat: { mode: 'ratio', ratio: 0.1, inRegion: { on: false, ratio: 0.15 } },
    tolerance: 0.2,
    idle: { steps: [1], perSpot: false },
    within: within(),
    grades: { mode: 'game' },
    ...overrides,
  };
}

const sum = (values: Record<string, number>): number => Object.values(values).reduce((s, x) => s + x, 0);

describe('balanceDesignGrades', () => {
  it('가격 설정 기본값을 채우고 허용 폭을 범위로 자른다', () => {
    expect(normalizeGrades(undefined)).toEqual(DEFAULT_GRADES);
    const custom = normalizeGrades({ mode: 'share', pinTolerance: 99 });
    expect(custom.mode).toBe('share');
    expect(custom.pinTolerance).toBe(30);
    expect(custom.share.start.common).toBe(70);
  });

  it('입질 대기와 시간당 캐치 수를 계산한다', () => {
    const range = biteRange(gd, 1);
    expect(range.min).toBeLessThanOrEqual(range.max);
    expect(catchesPerHour(gd, 1)).toBeGreaterThan(0);
    expect(catchesPerHour(gd, 2)).toBeGreaterThan(catchesPerHour(gd, 1));
  });

  it('game 모드는 해역 EV를 지키는 어종 가격을 낸다', () => {
    const p = plan();
    const res = computeDesign(p);
    const { rows, warnings } = gradeTable(p, res, gd);

    expect(rows).toHaveLength(3);
    expect(warnings).toEqual([]);
    for (const row of rows) {
      expect(row.prob.common + row.prob.rare + row.prob.epic + row.prob.legendary).toBeCloseTo(1, 12);
      expect(row.evCheck).toBeCloseTo(row.ev, 6);
      expect(row.prices.every((x) => x > 0)).toBe(true);
      expect(row.source).toBe('game');
    }
    expect(rows[0].fish.length).toBeGreaterThan(0);
    expect(rows[0].dayPrice.common).not.toBeNull();
  });

  it('share 모드는 등급 몫 목표를 확률 가중으로 나눈다', () => {
    const p = plan({ grades: { mode: 'share' } });
    const res = computeDesign(p);
    const { rows } = gradeTable(p, res, gd);

    for (const row of rows) {
      expect(row.input?.kind).toBe('share');
      expect(sum(row.share)).toBeCloseTo(1, 9);
      expect(row.evCheck).toBeCloseTo(row.ev, 6);
    }
  });

  it('어종 가격을 고정하면 고정값을 그대로 쓰고 해역 EV를 지킨다', () => {
    const base = plan();
    const fishId = gd.spots.find((s) => s.pid === 'pond')!.fish[0].id;
    const p = plan({
      regions: [
        { name: 'R1', type: 'normal', spots: [
          { uid: 'pond', pid: 'pond', name: '마을 연못', level: 1, hMin: 60, fishPrice: { [fishId]: 0.1 } },
          { uid: 'river', pid: 'river', name: '마을 강', level: 3, hMin: 120 },
        ] },
        { name: 'R2', type: 'normal', spots: [
          { uid: 'sea', pid: 'sea', name: '태평양 연안', level: 6, hMin: 240 },
        ] },
      ],
    });
    const res = computeDesign(p);
    const { rows } = gradeTable(p, res, gd);
    const row = rows[0];

    expect(row.pin.count).toBe(1);
    expect(row.pinned.find((x) => x !== null)).toBe(0.1);
    expect(row.prices[row.pinned.findIndex((x) => x !== null)]).toBe(0.1);
    expect(row.evCheck).toBeCloseTo(row.ev, 6);
    expect(base.grades?.mode).toBe('game');
  });

  it('밤 어종 가격 규칙과 반올림을 적용한다', () => {
    const p = plan({ grades: { mode: 'game', nightRule: { on: true, all: 2, rare: null, epic: null, legendary: null }, round: { on: true, sig: 2 } } });
    const res = computeDesign(p);
    const { rows } = gradeTable(p, res, gd);

    const withRule = rows.find((r) => r.rules.night && r.rules.night.ruled.some(Boolean));
    expect(withRule).toBeDefined();
    expect(withRule!.rules.round).toEqual({ sig: 2 });
    expect(Number.isFinite(withRule!.rules.roundDiff)).toBe(true);
    expect(roundSig(1234, 2)).toBe(1200);
    expect(roundSig(12, 2)).toBe(12);
  });

  it('가격 경고와 현재 게임 맞춤을 낸다', () => {
    const p = plan();
    const res = computeDesign(p);
    const { rows } = gradeTable(p, res, gd);

    expect(Array.isArray(gradePriceWarnings(rows))).toBe(true);
    expect(Array.isArray(fishFloorWarnings(rows))).toBe(true);
    const fit = fitGrades(p, res, gd);
    expect(fit.all.rare?.points).toBeGreaterThan(0);
    expect(fit.all.rare?.m0).toBeGreaterThan(0);
  });
});
