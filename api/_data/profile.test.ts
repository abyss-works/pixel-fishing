// 공개 프로필 업적 위생 처리 — 폐지된 구 업적 ID와 미수령 상태 노출을 차단한다.
import { describe, expect, it } from 'vitest';
import { ABOLISHED_ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../../src/game/content/achievements.js';
import { sanitizeAchievementCounters, sanitizeClaimedAchievements } from './profile.js';

describe('sanitizeClaimedAchievements', () => {
  it('현행 업적 정의에 등록되고 claimed 상태인 ID만 정렬해 돌려준다', () => {
    const activeIds = ACHIEVEMENTS.slice(0, 2).map(a => a.id).sort();
    const raw = {
      [activeIds[1]]: 'claimed',
      [activeIds[0]]: 'claimed',
      [ACHIEVEMENTS[2].id]: 'claimable',
    };
    expect(sanitizeClaimedAchievements(raw)).toEqual(activeIds);
  });

  it('폐지된 구 업적 ID와 미등록 ID는 claimed 상태여도 제외한다', () => {
    const abolished = [...ABOLISHED_ACHIEVEMENT_IDS].slice(0, 3);
    const raw: Record<string, string> = {
      'spot-basic-sea': 'claimed',
      'unknown-legacy-id': 'claimed',
    };
    for (const id of abolished) raw[id] = 'claimed';
    expect(sanitizeClaimedAchievements(raw)).toEqual(['spot-basic-sea']);
  });

  it('객체가 아닌 입력에는 빈 배열을 돌려준다', () => {
    for (const bad of [null, undefined, [], 'claimed', 123]) {
      expect(sanitizeClaimedAchievements(bad)).toEqual([]);
    }
  });
});

describe('sanitizeAchievementCounters', () => {
  it('알려진 고정 키와 manual 동적 키의 0 이상 정수만 돌려준다', () => {
    expect(sanitizeAchievementCounters({
      'sell.gold': 500,
      'catch.perfect': 12,
      'manual.total': 120,
      'manual.total.pacific': 30,
      'manual.legendary.crucian': 4,
    })).toEqual({
      'sell.gold': 500,
      'catch.perfect': 12,
      'manual.total': 120,
      'manual.total.pacific': 30,
      'manual.legendary.crucian': 4,
    });
  });

  it('등록되지 않은 키는 제외한다', () => {
    expect(sanitizeAchievementCounters({
      'sell.gold': 500,
      'gold': 999,
      'manual': 7,
      'claimable-extra': 1,
    })).toEqual({ 'sell.gold': 500 });
  });

  it('음수·비정수·숫자가 아닌 값은 제외한다', () => {
    expect(sanitizeAchievementCounters({
      'sell.gold': -5,
      'catch.auto': 1.5,
      'catch.bait': '200',
      'energy.spent': Number.NaN,
      'named.flawless': 3,
    })).toEqual({ 'named.flawless': 3 });
  });

  it('객체가 아닌 입력에는 빈 객체를 돌려준다', () => {
    for (const bad of [null, undefined, [], 'counters', 123]) {
      expect(sanitizeAchievementCounters(bad)).toEqual({});
    }
  });
});
