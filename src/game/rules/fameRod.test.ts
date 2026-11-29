// 명성 낚싯대 파워 — 4구간 경계·합산·소급 표적 테스트.
// 정본은 stats.fameRodBonusOf 결과다 — rodPower·powerZones와 화면은 같은 값을 쓴다.
import { describe, expect, it } from 'vitest';
import { CUMULATIVE_BONUS_SERIES } from '../content/achievements';
import { achievementBonusesOf, cumulativeBonusProgress, cumulativeBonusValueOf } from './achievements';
import { newState } from './logic';
import type { GameState } from './logic';
import { famePowerBonusOf, fameRodBonusOf, powerOfLevel, powerZones, rodPower } from './stats';

const s = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });
const fameSeries = CUMULATIVE_BONUS_SERIES.find(v => v.id === 'bonus-fame-rod')!;

describe('명성 낚싯대 4구간 경계', () => {
  it('계열이 전역 12번째로 있고 문턱·증가분이 50만·100만·200만·500만과 +1/+1/+1/+4다', () => {
    expect(fameSeries).toBeTruthy();
    expect(fameSeries.scope).toBe('global');
    expect(fameSeries.bonusKind).toBe('rodPower');
    expect(fameSeries.steps.map(v => v.threshold)).toEqual([500_000, 1_000_000, 2_000_000, 5_000_000]);
    expect(fameSeries.steps.map(v => v.delta)).toEqual([1, 1, 1, 4]);
  });

  it('경계 아래·위에서 가산이 바뀌고 최대 +7이다', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [499_999, 0],
      [500_000, 1],
      [999_999, 1],
      [1_000_000, 2],
      [1_999_999, 2],
      [2_000_000, 3],
      [4_999_999, 3],
      [5_000_000, 7],
      [10_000_000, 7],
    ];
    for (const [fame, bonus] of cases) {
      expect(famePowerBonusOf(fame), `fame=${fame}`).toBe(bonus);
      expect(fameRodBonusOf(s({ fame })).bonus, `fame=${fame}`).toBe(bonus);
      expect(cumulativeBonusValueOf(s({ fame }), { kind: 'fame' }), `fame=${fame}`).toBe(fame);
    }
  });

  it('상위 구간 효과 — 122만대 +2, 221만 +3, 500만 잠금', () => {
    expect(fameRodBonusOf(s({ fame: 1_220_000 })).bonus).toBe(2);
    expect(fameRodBonusOf(s({ fame: 1_229_999 })).bonus).toBe(2);
    expect(fameRodBonusOf(s({ fame: 2_210_000 })).bonus).toBe(3);
    const locked = fameRodBonusOf(s({ fame: 5_000_000 }));
    expect(locked.bonus).toBe(7);
    expect(locked.nextThreshold).toBeNull();
    expect(fameRodBonusOf(s({ fame: 6_000_000 })).bonus).toBe(7);
  });
});

describe('합산 단일 입구와 표시 분리', () => {
  it('rodPower는 기본 + 가산이고 powerZones가 같은 합산값을 쓴다', () => {
    for (const fame of [0, 500_000, 1_220_000, 2_210_000, 5_000_000]) {
      const st = s({ rod: 10, fame });
      const r = fameRodBonusOf(st);
      expect(r.base).toBe(powerOfLevel(10));
      expect(r.value).toBe(r.base + r.bonus);
      expect(rodPower(st)).toBe(r.value);
      expect(powerZones(st, 'sea').power).toBe(r.value);
    }
  });

  it('기본·가산 분리 — 기본은 레벨만, 합계는 가산을 더한다', () => {
    const st = s({ rod: 7, fame: 1_220_000 });
    const r = fameRodBonusOf(st);
    expect(r.base).toBe(powerOfLevel(7));
    expect(r.bonus).toBe(2);
    expect(r.value).toBe(powerOfLevel(7) + 2);
  });
});

describe('소급 즉시 판정', () => {
  it('state.fame 현재값만으로 판정하고 카운터·새 저장 필드를 쓰지 않는다', () => {
    const st = s({ fame: 2_210_000 });
    expect(st.achievementCounters['fame'] ?? 0).toBe(0);
    expect('fameBonus' in st).toBe(false);
    expect('rodBonus' in st).toBe(false);
    const p = cumulativeBonusProgress(st, fameSeries);
    expect(p.current).toBe(2_210_000);
    expect(p.completedSteps).toBe(3);
    expect(p.activeDelta).toBe(3);
    expect(p.nextStep?.threshold).toBe(5_000_000);
    expect(achievementBonusesOf(st).rodPower).toBe(3);
  });

  it('명성이 오르면 다음 확정 없이 바로 파워에 반영된다', () => {
    const before = s({ rod: 1, fame: 499_999 });
    const after = s({ rod: 1, fame: 500_000 });
    expect(rodPower(after) - rodPower(before)).toBe(1);
  });
});
