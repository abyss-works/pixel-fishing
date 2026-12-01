import { describe, expect, it } from 'vitest';
import { balanceDesignGameData } from './balanceDesignData.js';
import { computeDesign } from './balanceDesign.js';
import type { DesignIdle, DesignPlan, DesignRegion, DesignRod, DesignWithin } from './balanceDesign.js';

const within = (): DesignWithin => ({
  mode: 'table',
  full: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 },
  biteOnly: { steps: [1, 1.1, 1.2, 1.3], after: 1.3 },
});

const idle = (): DesignIdle => ({ steps: [1], perSpot: false });

const rod = (): DesignRod => ({ curve: 'exp', start: 100, g: 2, game: { base: 100, growth: 2 }, power1: 10, perLevel: 5, a: 0.03 });

function plan(regions: DesignRegion[], overrides: Partial<DesignPlan> = {}): DesignPlan {
  return {
    rod: rod(),
    regions,
    h: { useFormula: false, factors: { normalEntry: 1, normalIn: 1, specialEntry: 1, specialIn: 1 }, scale: 1, h0Min: 1, solveH0: false },
    anchor: { on: false, uid: '', ev: 0 },
    boat: { mode: 'ratio', ratio: 0, inRegion: { on: false, ratio: 0.15 } },
    tolerance: 0.2,
    idle: idle(),
    within: within(),
    ...overrides,
  };
}

const threeRegions = (hOfB: number): DesignRegion[] => [
  { name: 'R1', type: 'normal', spots: [{ uid: 'a', name: 'A', level: 1, hMin: 60 }, { uid: 'b', name: 'B', level: 5, hMin: hOfB }] },
  { name: 'R2', type: 'normal', spots: [{ uid: 'c', name: 'C', level: 9, hMin: 240 }] },
];

describe('computeDesign', () => {
  it('직접 입력한 h로 EV·전환 시간·역전을 계산한다', () => {
    const r = computeDesign(plan(threeRegions(120), { boat: { mode: 'ratio', ratio: 0.1, inRegion: { on: false, ratio: 0.15 } } }));

    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ level: 1, power: 10, cost: 100, ev: 100, gap: 4, boat: null, verdict: 'normal' });
    expect(r.rows[0].spanCost).toBe(1500);
    expect(r.rows[0].upgradeHours).toBeCloseTo(12.3053613, 6);
    expect(r.rows[0].transHours).toBeCloseTo(12.3053613, 6);
    expect(r.rows[0].ratio).toBeCloseTo(0.1625, 10);
    expect(r.rows[0].capOut).toBeCloseTo(12.3076923, 6);

    expect(r.rows[1]).toMatchObject({ level: 5, power: 30, cost: 1600, ev: 800, boat: 2400, boatSource: 'ratio', boatInRegion: false });
    expect(r.rows[1].spanCost).toBe(24000);
    expect(r.rows[1].upgradeHours).toBeCloseTo(24.6107226, 6);
    expect(r.rows[1].boatHours).toBeCloseTo(3, 10);
    expect(r.rows[1].transHours).toBeCloseTo(27.6107226, 6);

    expect(r.rows[2]).toMatchObject({ level: 9, cost: 25600, ev: 6400, spanCost: null, transHours: null });
    expect(r.totalHours).toBeCloseTo(39.9160839, 6);
    expect(r.warnings).toEqual([]);
  });

  it('다음 해역 EV가 낮아지면 역전으로 판정하고 경고를 낸다', () => {
    const r = computeDesign(plan(threeRegions(1200), { boat: { mode: 'ratio', ratio: 0.1, inRegion: { on: false, ratio: 0.15 } } }));

    expect(r.rows[0].ev).toBe(100);
    expect(r.rows[1].ev).toBe(80);
    expect(r.rows[0].ratio).toBeCloseTo(1.625, 10);
    expect(r.rows[0].verdict).toBe('reversed');
    expect(r.warnings.some((w) => w.kind === 'reversal')).toBe(true);
    expect(r.totalHours).toBeCloseTo(12.3053613 + 276.1072261, 4);
  });

  it('기준점에서 h₀를 풀고 공식 사슬로 각 해역 h를 잇는다', () => {
    const r = computeDesign(plan(
      [{ name: 'R1', type: 'normal', spots: [{ uid: 'a', name: 'A', level: 1, hMin: null }, { uid: 'b', name: 'B', level: 5, hMin: null }] }],
      {
        h: { useFormula: true, factors: { normalEntry: 1, normalIn: 2, specialEntry: 1, specialIn: 1 }, scale: 1, h0Min: 1, solveH0: true },
        anchor: { on: true, uid: 'a', ev: 100 },
      },
    ));

    expect(r.h0Solved).toBe(true);
    expect(r.h0).toBeCloseTo(1, 10);
    expect(r.rows[0].h).toBeCloseTo(1, 10);
    expect(r.rows[0].hSource).toBe('formula');
    expect(r.rows[1].h).toBeCloseTo(2, 10);
    expect(r.rows[1].ev).toBeCloseTo(800, 10);
  });

  it('게임 데이터에서 지역 안 새 배를 찾아 배 가격을 넣는다', () => {
    const gameData = balanceDesignGameData();
    const regions: DesignRegion[] = [{
      name: 'R1', type: 'normal',
      spots: [{ uid: 'sea', pid: 'sea', name: '태평양 연안', level: 1, hMin: 60 }, { uid: 'deep', pid: 'deep', name: '마리아나 해구', level: 5, hMin: 120 }],
    }];
    const r = computeDesign(plan(regions, { boat: { mode: 'ratio', ratio: 0, inRegion: { on: true, ratio: 0.15 } } }), { gameData });

    expect(r.rows[0].boatInRegion).toBe(true);
    expect(r.rows[0].boat).toBe(225);
    expect(r.rows[0].boatHours).toBeCloseTo(2.25, 10);
    expect(r.rows[0].transHours).toBeCloseTo(14.5553613, 6);

    const off = computeDesign(plan(
      [{ name: 'R1', type: 'normal', spots: [{ uid: 'sea', pid: 'sea', name: '태평양 연안', level: 1, hMin: 60 }, { uid: 'deep', pid: 'deep', name: '마리아나 해구', level: 5, hMin: 120, newBoat: false }] }],
      { boat: { mode: 'ratio', ratio: 0, inRegion: { on: true, ratio: 0.15 } } },
    ), { gameData });
    expect(off.rows[0].boatInRegion).toBe(false);
    expect(off.rows[0].boat).toBe(null);
  });

  it('진입 레벨이 1 미만이거나 앞 해역보다 크지 않으면 입력 경고를 낸다', () => {
    const invalid = computeDesign(plan([
      { name: 'R1', type: 'normal', spots: [{ uid: 'a', name: 'A', level: 0, hMin: 60 }, { uid: 'b', name: 'B', level: 5, hMin: 120 }] },
    ]));
    expect(invalid.warnings.some((w) => w.kind === 'input' && w.text.includes('1 이상의 정수'))).toBe(true);

    const flat = computeDesign(plan([
      { name: 'R1', type: 'normal', spots: [{ uid: 'a', name: 'A', level: 5, hMin: 60 }, { uid: 'b', name: 'B', level: 5, hMin: 120 }] },
    ]));
    expect(flat.warnings.some((w) => w.kind === 'input' && w.text.includes('앞 해역보다 커야'))).toBe(true);
  });
});
