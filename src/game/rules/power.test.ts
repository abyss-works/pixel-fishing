// 방치 기준 — 방치에는 레벨 차에 따른 별도 배수를 두지 않는다.
import { describe, expect, it } from 'vitest';
import { SPOTS } from '../content/spots';
import { newState, rodStats } from './logic';
import { catchDrawOptions } from './actions';
import { powerZones } from './stats';
import { biteWaitOf, createPlayerContext, NO_ACHIEVEMENT_BONUSES } from './effects';
import { NO_GUILD_EFFECTS } from './guild';
import { JUDGMENT_MULT } from './balance';
import { idleDialsOf, relativeIdleBoost } from './power';

describe('방치 기준 — 별도 배수가 없다', () => {
  it('모든 레벨과 해역에서 1이다', () => {
    for (const s of SPOTS) {
      expect(relativeIdleBoost(s.powerReq ?? 0, s.id), s.id).toBe(1);
      expect(relativeIdleBoost((s.powerReq ?? 0) + 500, s.id), s.id).toBe(1);
    }
  });

  it('진입과 플래토 다이얼도 1이다', () => {
    expect(idleDialsOf('sea')).toEqual({ entry: 1, plateau: 1 });
    expect(idleDialsOf('pond')).toEqual({ entry: 1, plateau: 1 });
  });
});

describe('판정 — 수동 이점은 작고, 방치는 기준이다', () => {
  const phase = { phase: 'day' as const };

  it('수동 판정의 희귀 배수는 판정 배수 그대로다 — 파워 초과가 곱해지지 않는다', () => {
    for (const power of [10, 60, 255, 1000]) {
      for (const j of ['perfect', 'good', 'normal'] as const) {
        const o = catchDrawOptions(j, power, 'pond', 1, phase);
        expect(o.rareMult).toBe(JUDGMENT_MULT[j]);
        expect(o.commonMult).toBe(1);
      }
    }
  });

  it('방치 판정은 파워 미달 배수만 쓴다', () => {
    expect(catchDrawOptions('auto', 30, 'sea', 1, phase).commonMult).toBe(1);
    expect(catchDrawOptions('auto', 55, 'sea', 2, phase).commonMult).toBe(2);
    expect(catchDrawOptions('auto', 10, 'pond', 1, phase).commonMult).toBe(1);
  });

  it('파워 초과는 입질 대기를 줄이지 않는다', () => {
    for (const rod of [1, 10, 30, 80]) {
      const st = { ...newState(), rod };
      const b = biteWaitOf(createPlayerContext({ state: st, guild: NO_GUILD_EFFECTS, now: '2026-01-01T00:00:00Z', achievements: NO_ACHIEVEMENT_BONUSES }), 'pond', 'manual');
      expect(b.min.value).toBe(rodStats(rod).biteMin);
      expect(b.max.value).toBe(rodStats(rod).biteMax);
      expect(b.min.mods).toEqual([]);
    }
  });

  it('파워 미달도 입질 대기를 늘리지 않는다', () => {
    const st = newState();
    const b = biteWaitOf(createPlayerContext({ state: st, guild: NO_GUILD_EFFECTS, now: '2026-01-01T00:00:00Z', achievements: NO_ACHIEVEMENT_BONUSES }), 'coron', 'manual');
    expect(powerZones(st, 'coron').mult).toBeGreaterThan(1);
    expect(b.min.value).toBe(rodStats(1).biteMin);
    expect(b.max.value).toBe(rodStats(1).biteMax);
    expect(b.min.mods).toEqual([]);
  });
});
