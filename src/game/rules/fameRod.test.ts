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
  it('계열이 특수 분류로 있고 문턱·증가분이 40만·100만·200만·400만과 +5씩이다', () => {
    expect(fameSeries).toBeTruthy();
    expect(fameSeries.scope).toBe('special');
    expect(fameSeries.bonusKind).toBe('rodPower');
    expect(fameSeries.steps.map(v => v.threshold)).toEqual([400_000, 1_000_000, 2_000_000, 4_000_000]);
    expect(fameSeries.steps.map(v => v.delta)).toEqual([5, 5, 5, 5]);
  });

  it('경계 아래·위에서 가산이 바뀌고 최대 +20이다', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [399_999, 0],
      [400_000, 5],
      [999_999, 5],
      [1_000_000, 10],
      [1_999_999, 10],
      [2_000_000, 15],
      [3_999_999, 15],
      [4_000_000, 20],
      [10_000_000, 20],
    ];
    for (const [fame, bonus] of cases) {
      expect(famePowerBonusOf(fame), `fame=${fame}`).toBe(bonus);
      expect(fameRodBonusOf(s({ fame })).bonus, `fame=${fame}`).toBe(bonus);
      expect(cumulativeBonusValueOf(s({ fame }), { kind: 'fame' }), `fame=${fame}`).toBe(fame);
    }
  });

  it('상위 구간 효과 — 122만대 +10, 221만 +15, 400만 잠금', () => {
    expect(fameRodBonusOf(s({ fame: 1_220_000 })).bonus).toBe(10);
    expect(fameRodBonusOf(s({ fame: 1_229_999 })).bonus).toBe(10);
    expect(fameRodBonusOf(s({ fame: 2_210_000 })).bonus).toBe(15);
    const locked = fameRodBonusOf(s({ fame: 4_000_000 }));
    expect(locked.bonus).toBe(20);
    expect(locked.nextThreshold).toBeNull();
    expect(fameRodBonusOf(s({ fame: 6_000_000 })).bonus).toBe(20);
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
    expect(r.bonus).toBe(10);
    expect(r.value).toBe(powerOfLevel(7) + 10);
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
    expect(p.activeDelta).toBe(15);
    expect(p.nextStep?.threshold).toBe(4_000_000);
    expect(achievementBonusesOf(st).rodPower).toBe(15);
  });

  it('명성이 오르면 다음 확정 없이 바로 파워에 반영된다', () => {
    const before = s({ rod: 1, fame: 399_999 });
    const after = s({ rod: 1, fame: 400_000 });
    expect(rodPower(after) - rodPower(before)).toBe(5);
  });
});
