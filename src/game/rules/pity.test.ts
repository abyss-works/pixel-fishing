// 천장 규칙 — 어종 일반 폼 최초 획득 천장(확률 질량)과 네임드 조우 천장(하루 단위 횟수).
import { describe, it, expect } from 'vitest';
import {
  SPECIES_PITY_K, PITY_DONE, NAMED_PITY_CATCHES,
  speciesPityCandidates, resolveSpeciesPity, accrueSpeciesPity, settleSpeciesPity,
  namedPityCeiling, newNamedPity, drawNamedEncounter, recordDuelFailure, clearDuelWound, namedWoundOf, duelWoundCapOf,
} from './pity';
import { NAMED_DUEL_MIN_HP, NAMED_DUEL_WOUND_CAP } from './balance';
import { challengeHpOf, duelHpOf } from './challenge';
import { NAMED } from '../content/named';
import { drawRows, fishDrawShares, migrate, newState } from './logic';
import { applyAction } from './actions';
import type { ActionDeps } from './actions';
import type { BountyCtx } from './rules';
import { BOUNTIES } from '../content/bounties';

const DAY = '2026-12-31T23:40:00Z';   // 낮(분 40), 게임 날짜 2027-01-01
const NIGHT = '2026-12-31T23:55:00Z'; // 밤(분 55), 같은 게임 날짜
const NEXT_DAY = '2027-01-01T21:30:00Z'; // KST 06:30 → 게임 날짜 2027-01-02

describe('천장 기준 — 운 나쁜 하위 20% 구제', () => {
  it('어종 천장 전 미획득 확률 e^-K가 20%다', () => {
    expect(Math.exp(-SPECIES_PITY_K)).toBeCloseTo(0.2, 10);
  });
  it('네임드 조우 천장은 기본 조우 확률 1/1000에서 1,609캐치다', () => {
    expect(NAMED_PITY_CATCHES).toBe(1609);
  });
});

describe('어종 천장 — 누적', () => {
  it('이번 캐치에서 각 어종 일반 폼이 나올 확률을 더한다', () => {
    const p = accrueSpeciesPity({}, 'pond', { phase: 'day' }, 0.75);
    const rows = drawRows('pond', { phase: 'day' });
    for (const r of rows) expect(p[r.fish.id]).toBeCloseTo(r.fishPct / 100 * 0.75, 12);
  });

  it('다이얼을 반영한 어종 확률의 합은 1이다', () => {
    const shares = fishDrawShares('pond', { phase: 'day', commonMult: 10 });
    expect(shares.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 12);
  });

  it('끝난 어종은 더하지 않고, 판정 다이얼이 확률에 반영된다', () => {
    const auto = accrueSpeciesPity({ goldcarp: PITY_DONE }, 'pond', { phase: 'day', commonMult: 10 }, 1);
    expect(auto.goldcarp).toBe(PITY_DONE);
    const manual = accrueSpeciesPity({}, 'pond', { phase: 'day' }, 1);
    expect(auto.carp).toBeLessThan(manual.carp);
  });

  it('밤 전용 어종은 낮 캐치와 nightDepth=0 경계에서 쌓이지 않는다', () => {
    const day = accrueSpeciesPity({}, 'sea', { phase: 'day' }, 1);
    const edge = accrueSpeciesPity({}, 'sea', { phase: 'night', nightDepth: 0 }, 1);
    const night = accrueSpeciesPity({}, 'sea', { phase: 'night' }, 1);
    expect(day.moonveil ?? 0).toBe(0);
    expect(edge.moonveil ?? 0).toBe(0);
    expect(night.moonveil).toBeGreaterThan(0);
  });
});

describe('어종 천장 — 확정', () => {
  it('지금 풀에 있고 누적이 K 이상인 미완료 어종만 후보다(누적 큰 순)', () => {
    const pity = { goldcarp: SPECIES_PITY_K + 1, goldfish: SPECIES_PITY_K, carp: SPECIES_PITY_K - 0.01, crucian: PITY_DONE };
    expect(speciesPityCandidates(pity, 'pond', 'day')).toEqual(['goldcarp', 'goldfish']);
    expect(speciesPityCandidates({ moonveil: 9 }, 'sea', 'day')).toEqual([]);
    expect(speciesPityCandidates({ moonveil: 9 }, 'sea', { phase: 'night', nightDepth: 0 })).toEqual([]);
    expect(speciesPityCandidates({ moonveil: 9 }, 'sea', { phase: 'night', nightDepth: 0.5 })).toEqual(['moonveil']);
    expect(speciesPityCandidates({ moonveil: 9 }, 'sea', 'night')).toEqual(['moonveil']);
    expect(speciesPityCandidates({ toothfish: 9, darktoothfish: 9 }, 'benguela', 'day')).toEqual([]);
    expect(speciesPityCandidates({ toothfish: 9, darktoothfish: 9 }, 'benguela', 'night')).toEqual([]);
  });

  it('이미 일반 폼을 가진 후보는 끝 표시하고, 남은 첫 후보를 확정한다', () => {
    const pity = { goldcarp: 5, goldfish: 4 };
    const out = resolveSpeciesPity(pity, ['goldcarp', 'goldfish'], id => id === 'goldcarp');
    expect(out.target).toBe('goldfish');
    expect(out.pity.goldcarp).toBe(PITY_DONE);
    expect(out.pity.goldfish).toBe(4);
  });

  it('후보가 모두 이미 가진 어종이면 확정하지 않는다', () => {
    const out = resolveSpeciesPity({ carp: 5 }, ['carp'], () => true);
    expect(out.target).toBeNull();
    expect(out.pity.carp).toBe(PITY_DONE);
  });

  it('일반 폼을 잡으면 그 어종은 끝나고, 돌연변이는 진척을 바꾸지 않는다', () => {
    expect(settleSpeciesPity({ carp: 2 }, 'carp', 'normal').carp).toBe(PITY_DONE);
    expect(settleSpeciesPity({ carp: 2 }, 'carp', 'variant').carp).toBe(2);
  });
});

describe('네임드 조우 천장', () => {
  const named = BOUNTIES.find(q => q.difficulty === 'named' && q.zone === 'pacific')!;
  const never = () => 0.9999; // 조우 게이트 빗나감
  const spot = 'sea';

  it('천장은 결투 실패마다 절반으로 줄고, 두 번까지만 준다', () => {
    expect(namedPityCeiling(0)).toBe(NAMED_PITY_CATCHES);
    expect(namedPityCeiling(1)).toBe(Math.round(NAMED_PITY_CATCHES / 2));
    expect(namedPityCeiling(2)).toBe(Math.round(NAMED_PITY_CATCHES / 4));
    expect(namedPityCeiling(3)).toBe(Math.round(NAMED_PITY_CATCHES / 4));
  });

  it('후보가 있는 캐치의 빗나감을 세고, 천장 번째 캐치에서 조우를 확정한다', () => {
    let p = newNamedPity();
    for (let i = 0; i < NAMED_PITY_CATCHES - 1; i++) {
      const r = drawNamedEncounter(p, [named.id], spot, DAY, never);
      expect(r.quest).toBeNull();
      p = r.pity;
    }
    expect(p.misses).toBe(NAMED_PITY_CATCHES - 1);
    const hit = drawNamedEncounter(p, [named.id], spot, DAY, never);
    expect(hit.quest?.id).toBe(named.id);
    expect(hit.byCeiling).toBe(true);
    expect(hit.pity.misses).toBe(0);
  });

  it('수주한 네임드가 없으면 세지 않는다', () => {
    const r = drawNamedEncounter(newNamedPity(), [], spot, DAY, never);
    expect(r.quest).toBeNull();
    expect(r.pity.misses).toBe(0);
  });

  it('자연 조우도 빗나감 수를 0으로 되돌린다', () => {
    const r = drawNamedEncounter({ day: '2027-01-01', misses: 10, fails: 0, wounds: {} }, [named.id], spot, NIGHT, () => 0);
    expect(r.quest?.id).toBe(named.id);
    expect(r.byCeiling).toBe(false);
    expect(r.pity.misses).toBe(0);
  });

  it('결투 실패는 그날의 실패 수를 올리고, 게임 날짜가 바뀌면 모두 초기화된다', () => {
    const failed = recordDuelFailure(newNamedPity(), DAY, named.id, 1);
    expect(failed).toEqual({ day: '2027-01-01', misses: 0, fails: 1, wounds: { [named.id]: 1 } });
    const again = recordDuelFailure({ ...failed, misses: 7 }, NIGHT, named.id, 1);
    expect(again).toEqual({ day: '2027-01-01', misses: 7, fails: 2, wounds: { [named.id]: 2 } });
    const next = drawNamedEncounter(again, [named.id], spot, NEXT_DAY, never);
    expect(next.pity).toEqual({ day: '2027-01-02', misses: 1, fails: 0, wounds: {} });
  });

  it('실패 뒤에는 줄어든 천장에서 조우를 확정한다', () => {
    const ceiling = namedPityCeiling(1);
    const r = drawNamedEncounter({ day: '2027-01-01', misses: ceiling - 1, fails: 1, wounds: {} }, [named.id], spot, DAY, never);
    expect(r.quest?.id).toBe(named.id);
    expect(r.byCeiling).toBe(true);
  });
});

describe('네임드 상처 — 그날 실패한 결투의 히트가 다음 조우 체력을 깎는다', () => {
  const named = BOUNTIES.find(q => q.id === 'pacific-named-megalodon')!;
  const other = BOUNTIES.find(q => q.difficulty === 'named' && q.zone === 'seasia')!;
  const general = BOUNTIES.find(q => q.difficulty !== 'named')!;
  const serpent = 'northatlantic-named-gloucester-serpent';
  const kalupiruk = 'arctic-named-kalupiruk';
  const hp = challengeHpOf(named.id)!;

  it('실패한 결투의 히트를 네임드별로 쌓고, 최저 결투 체력에 맞는 최대 상처에서 멈춘다', () => {
    let p = recordDuelFailure(newNamedPity(), DAY, named.id, 1);
    expect(namedWoundOf(p, named.id, DAY)).toBe(1);
    expect(namedWoundOf(p, other.id, DAY)).toBe(0);
    p = recordDuelFailure(p, NIGHT, named.id, 4);
    expect(namedWoundOf(p, named.id, NIGHT)).toBe(2);
    expect(duelHpOf(named.id, p, NIGHT)).toBe(NAMED_DUEL_MIN_HP);
  });

  it('태평양 네임드(체력 5)는 1회 4히트 실패 시 상처가 2로 클램프되고 결투 체력은 3이다', () => {
    const p = recordDuelFailure(newNamedPity(), DAY, named.id, 4);
    expect(namedWoundOf(p, named.id, DAY)).toBe(2);
    expect(duelHpOf(named.id, p, DAY)).toBe(3);
    expect(duelHpOf(named.id, p, NEXT_DAY)).toBe(hp);
    expect(duelHpOf(named.id, newNamedPity(), DAY)).toBe(hp);
  });

  it('고체력 네임드는 회당 상한만큼씩 여러 실패에 걸쳐 누적되어 최저 결투 체력 3에서 멈춘다', () => {
    // 글로스터 바다뱀 (hp 10, 최대 상처 7)
    let p = recordDuelFailure(newNamedPity(), DAY, serpent, 5);
    expect(namedWoundOf(p, serpent, DAY)).toBe(NAMED_DUEL_WOUND_CAP);
    expect(duelHpOf(serpent, p, DAY)).toBe(7);

    p = recordDuelFailure(p, DAY, serpent, 5);
    expect(namedWoundOf(p, serpent, DAY)).toBe(6);
    expect(duelHpOf(serpent, p, DAY)).toBe(4);

    p = recordDuelFailure(p, DAY, serpent, 5);
    expect(namedWoundOf(p, serpent, DAY)).toBe(7);
    expect(duelHpOf(serpent, p, DAY)).toBe(3);

    p = recordDuelFailure(p, DAY, serpent, 5);
    expect(namedWoundOf(p, serpent, DAY)).toBe(7);
    expect(duelHpOf(serpent, p, DAY)).toBe(3);

    // 칼루피룩 (hp 11, 최대 상처 8)
    let k = recordDuelFailure(newNamedPity(), DAY, kalupiruk, 5);
    expect(namedWoundOf(k, kalupiruk, DAY)).toBe(NAMED_DUEL_WOUND_CAP);
    expect(duelHpOf(kalupiruk, k, DAY)).toBe(8);

    k = recordDuelFailure(k, DAY, kalupiruk, 5);
    expect(namedWoundOf(k, kalupiruk, DAY)).toBe(6);
    expect(duelHpOf(kalupiruk, k, DAY)).toBe(5);

    k = recordDuelFailure(k, DAY, kalupiruk, 5);
    expect(namedWoundOf(k, kalupiruk, DAY)).toBe(8);
    expect(duelHpOf(kalupiruk, k, DAY)).toBe(3);
  });

  it('0히트 실패 시에도 해당 의뢰 키의 상처 0이 유지된다', () => {
    const p = recordDuelFailure(newNamedPity(), DAY, serpent, 0);
    expect(p.wounds).toEqual({ [serpent]: 0 });
    expect(namedWoundOf(p, serpent, DAY)).toBe(0);
  });

  it('토벌에 성공하면 그 네임드의 상처를 지운다', () => {
    const p = recordDuelFailure(recordDuelFailure(newNamedPity(), DAY, named.id, 2), DAY, other.id, 1);
    const cleared = clearDuelWound(p, named.id);
    expect(namedWoundOf(cleared, named.id, DAY)).toBe(0);
    expect(namedWoundOf(cleared, other.id, DAY)).toBe(1);
  });

  it('모든 네임드는 기본 체력이 최저 결투 체력보다 크고 충분히 실패하면 최저 결투 체력 3에서 멈춘다', () => {
    expect(NAMED.length).toBeGreaterThan(0);
    for (const n of NAMED) {
      expect(n.hp, n.id).toBeGreaterThan(NAMED_DUEL_MIN_HP);
      const quest = BOUNTIES.find(q => q.difficulty === 'named' && q.targetFish === n.id)!;
      expect(duelWoundCapOf(quest.id), n.id).toBe(n.hp - NAMED_DUEL_MIN_HP);
      let p = newNamedPity();
      for (let i = 0; i < 5; i++) p = recordDuelFailure(p, DAY, quest.id, 5);
      expect(duelHpOf(quest.id, p, DAY), n.id).toBe(NAMED_DUEL_MIN_HP);
    }
  });

  it('세이브 정규화는 네임드별 최대 상처를 적용하고 음수·비정수·미등록·비네임드 입력은 탈락시킨다', () => {
    const migrated = migrate({
      ...newState(),
      namedPity: {
        day: '2027-01-01',
        misses: 0,
        fails: 3,
        wounds: {
          [serpent]: 7,
          [named.id]: 3,
          [kalupiruk]: -2,
          [other.id]: 1.5,
          [general.id]: 2,
          'unknown-quest': 2,
        },
      },
    });
    expect(migrated.namedPity.wounds[serpent]).toBe(7);
    expect(migrated.namedPity.wounds[named.id]).toBe(2);
    expect(migrated.namedPity.wounds[kalupiruk]).toBeUndefined();
    expect(migrated.namedPity.wounds[other.id]).toBeUndefined();
    expect(migrated.namedPity.wounds[general.id]).toBeUndefined();
    expect(migrated.namedPity.wounds['unknown-quest']).toBeUndefined();
    expect(duelHpOf(serpent, migrated.namedPity, DAY)).toBe(3);
    expect(duelHpOf(named.id, migrated.namedPity, DAY)).toBe(3);
  });

  it('결투 실패 기록은 음수·비정수·비유한 hits와 오염된 누적 상처를 정수로 정규화한다', () => {
    let p = recordDuelFailure(newNamedPity(), DAY, serpent, -2);
    expect(p.wounds[serpent]).toBe(0);

    p = recordDuelFailure(p, DAY, serpent, 1.9);
    expect(p.wounds[serpent]).toBe(1);
    expect(Number.isInteger(p.wounds[serpent])).toBe(true);

    p = recordDuelFailure(p, DAY, serpent, Number.NaN);
    expect(p.wounds[serpent]).toBe(1);

    p = recordDuelFailure(p, DAY, serpent, Number.POSITIVE_INFINITY);
    expect(p.wounds[serpent]).toBe(1);

    const corrupted = { day: '2027-01-01', misses: 0, fails: 1, wounds: { [serpent]: Number.NaN, [other.id]: -3 } };
    expect(recordDuelFailure(corrupted, DAY, serpent, 2).wounds[serpent]).toBe(2);
    expect(recordDuelFailure(corrupted, DAY, other.id, 1).wounds[other.id]).toBe(1);
  });

  it('상처 조회는 음수·비유한 오염 입력에 0을 반환하고 미등록·비네임드 의뢰 상한은 0이다', () => {
    const poisoned = {
      day: '2027-01-01',
      misses: 0,
      fails: 0,
      wounds: {
        [serpent]: -4,
        [named.id]: Number.NaN,
        [kalupiruk]: Number.POSITIVE_INFINITY,
        [general.id]: 2,
        'unknown-quest': 2,
      },
    };
    expect(namedWoundOf(poisoned, serpent, DAY)).toBe(0);
    expect(namedWoundOf(poisoned, named.id, DAY)).toBe(0);
    expect(namedWoundOf(poisoned, kalupiruk, DAY)).toBe(0);
    expect(namedWoundOf(poisoned, general.id, DAY)).toBe(0);
    expect(namedWoundOf(poisoned, 'unknown-quest', DAY)).toBe(0);
    expect(duelWoundCapOf(general.id)).toBe(0);
    expect(duelWoundCapOf('unknown-quest')).toBe(0);
  });
});

describe('리듀서 resolveChallenge — 상처 반영', () => {
  const named = BOUNTIES.find(q => q.difficulty === 'named' && q.zone === 'pacific')!;
  const hp = challengeHpOf(named.id)!;
  const bounty = {
    active: [named.id], complete: [], tickets: [{ questId: named.id, issuedAt: DAY }],
    clearsToday: { general: 0, named: 0 },
  } satisfies BountyCtx;
  const deps = (): ActionDeps => ({ rng: () => 0, today: '2027-01-01', now: DAY, newUid: () => 'uid', bounty });
  const resolve = (success: boolean, hits: number, misses: number) =>
    ({ type: 'resolveChallenge', questId: named.id, success, hits, misses }) as const;

  it('실패하면 그 결투의 히트를 상처로 남긴다', () => {
    const out = applyAction(newState(), resolve(false, 2, 3), deps());
    if (!out.ok) throw new Error(out.error);
    expect(namedWoundOf(out.state.namedPity, named.id, DAY)).toBe(2);
    expect(out.state.namedPity.fails).toBe(1);
  });

  it('상처가 있으면 깎인 체력만큼만 맞혀도 성공이고, 성공하면 상처를 지운다', () => {
    const st = { ...newState(), namedPity: recordDuelFailure(newNamedPity(), DAY, named.id, 2) };
    const out = applyAction(st, resolve(true, hp - 2, 0), deps());
    if (!out.ok) throw new Error(out.error);
    expect(namedWoundOf(out.state.namedPity, named.id, DAY)).toBe(0);
  });

  it('상처가 없으면 깎인 만큼의 히트로는 성공할 수 없다', () => {
    const out = applyAction(newState(), resolve(true, hp - 2, 0), deps());
    expect(out.ok).toBe(false);
  });
});

describe('리듀서 catch — 천장 적용', () => {
  const deps = (over: Partial<ActionDeps> = {}): ActionDeps => {
    let n = 0;
    return { rng: () => 0, today: '2027-01-01', now: DAY, newUid: () => `uid-${++n}`, ...over };
  };
  const catchPond = { type: 'catch', spot: 'pond', judgment: 'auto' } as const;

  it('천장에 닿은 미보유 어종을 일반 폼으로 확정하고, 그 어종의 천장을 끝낸다', () => {
    const out = applyAction({ ...newState(), pity: { goldcarp: SPECIES_PITY_K } }, catchPond, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.result).toMatchObject({ type: 'catch', fishId: 'goldcarp', info: { form: 'normal' } });
    expect(out.events[0].payload).toMatchObject({ fishId: 'goldcarp', pity: true });
    expect(out.state.pity.goldcarp).toBe(PITY_DONE);
    expect(out.state.pity.crucian).toBeGreaterThan(0);
  });

  it('이미 일반 폼을 가진 어종은 확정하지 않고 끝 표시만 한다', () => {
    const owned = { ...newState(), pity: { goldcarp: SPECIES_PITY_K },
      dex: { goldcarp: { normal: { count: 1, maxSize: null, first: null } } } };
    const out = applyAction(owned, catchPond, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.result).not.toMatchObject({ fishId: 'goldcarp' });
    expect(out.events[0].payload.pity).toBeUndefined();
    expect(out.state.pity.goldcarp).toBe(PITY_DONE);
  });

  it('네임드 천장에 닿으면 도전권을 발급하고 빗나감 수를 되돌린다', () => {
    const named = BOUNTIES.find(q => q.difficulty === 'named' && q.zone === 'pacific')!;
    const st = { ...newState(), boat: 2, location: { kind: 'base', id: 'harbor' } as const,
      namedPity: { day: '2027-01-01', misses: NAMED_PITY_CATCHES - 1, fails: 0, wounds: {} } };
    const out = applyAction(st, { type: 'catch', spot: 'sea', judgment: 'auto' }, deps({
      rng: () => 0.9999,
      bounty: { active: [named.id], complete: [], tickets: [], clearsToday: { general: 0, named: 0 } } satisfies BountyCtx,
    }));
    if (!out.ok) throw new Error(out.error);
    expect(out.events.find(e => e.type === 'ticket')?.payload).toEqual({ questId: named.id, pity: true });
    expect(out.state.namedPity.misses).toBe(0);
  });
});
