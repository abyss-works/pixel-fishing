// 액션 리듀서 — 서버와 LocalGameGateway가 공유하는 상태 전이 규칙 (v0.5.0)
import { describe, it, expect } from 'vitest';
import { applyAction, LETTER_MAX } from './actions';
import type { ActionDeps } from './actions';
import { upgradeCost } from './balance';
import { endedFirstCatch, endedFirstCatchSpot, newFirstCatch } from './firstCatch';
import { NO_GUILD_EFFECTS } from './guild';
import { AUTO_ENERGY_BOAT, ENERGY_ITEM_IDS, ENERGY_UNIT } from '../content/cooking';
import { BOATS, COUPONS, FISH, ITEM_CAP, WALK_BAG_CAP, newState } from './logic';
import { REJECT_TEXT } from './rules';
import { gameDayOf } from './time';
import { powerZones, rodAxes } from './stats';
import { redZoneCenter } from './timing';
import type { FishInstance, FormId, GameState } from './logic';

// newUid는 결정적 목 — 개체 uid가 매 실행 달라지면 재현성 검증이 불가능하다
const deps = (over: Partial<ActionDeps> = {}): ActionDeps => {
  let n = 0;
  return {
    rng: () => 0, today: '2026-08-22', now: '2026-08-22T03:00:00.000Z',
    newUid: () => `uid-${++n}`, ...over,
  };
};

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

const mkInst = (uid: string, fishId: string, form: FormId = 'normal', locked = false): FishInstance =>
  ({ uid, fishId, form, size: 20, caughtAt: null, spot: null, judgment: null, locked });

describe('catch — 첫 경험 보장', () => {
  it('보장 캐치는 미보유 어종을 일반 폼으로 확정하고 도감·명성은 일반 캐치와 같다', () => {
    const out = applyAction(
      seed({ firstCatch: { ...newFirstCatch(), pond: { n: 19, active: true } } }),
      { type: 'catch', spot: 'pond', judgment: 'normal' }, deps({ rng: () => 0 }),
    );
    if (!out.ok) throw new Error('catch failed');
    expect(out.result).toMatchObject({ type: 'catch', info: { form: 'normal' } });
    expect(out.state.fame).toBeGreaterThan(0);
    expect(out.state.firstCatch.pond).toEqual(endedFirstCatchSpot());
    expect(out.state.firstCatch.river).toEqual(newFirstCatch().river);
  });

  it('첫 캐치에서 카운트만 올리고, 보장이 끝난 계정은 상태가 변하지 않는다', () => {
    const first = applyAction(seed(), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps({ rng: () => 0.5 }));
    if (!first.ok) throw new Error('catch failed');
    expect(first.state.firstCatch.pond).toEqual({ n: 1, active: true });
    expect(first.state.firstCatch.river).toEqual(newFirstCatch().river);
    const ended = endedFirstCatch();
    const out = applyAction(seed({ firstCatch: ended }), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error('catch failed');
    expect(out.state.firstCatch).toEqual(ended);
  });

  it('연못 20회·강 30회 연속 캐치로 각 해역 6종 일반 폼이 100% 완성되고 보장이 종료된다', () => {
    let st = seed();
    for (let i = 0; i < 20; i++) {
      const out = applyAction(st, { type: 'catch', spot: 'pond', judgment: 'normal' }, deps({ rng: () => 0 }));
      if (!out.ok) throw new Error(out.error);
      st = out.state;
    }
    expect(st.firstCatch.pond).toEqual(endedFirstCatchSpot());
    expect(st.firstCatch.river).toEqual(newFirstCatch().river);
    for (const f of FISH.filter(x => x.spot === 'pond')) {
      expect(st.dex[f.id]?.normal?.count, f.id).toBeGreaterThan(0);
    }

    for (let i = 0; i < 30; i++) {
      const out = applyAction(st, { type: 'catch', spot: 'river', judgment: 'normal' }, deps({ rng: () => 0 }));
      if (!out.ok) throw new Error(out.error);
      st = out.state;
    }
    expect(st.firstCatch.river).toEqual(endedFirstCatchSpot());
    for (const f of FISH.filter(x => x.spot === 'river')) {
      expect(st.dex[f.id]?.normal?.count, f.id).toBeGreaterThan(0);
    }
  });
});

describe('catch', () => {
  it('추첨·기록·이벤트 — rng=0이면 풀 첫 어종 + 변이 확정 (기존 목킹 계약)', () => {
    const out = applyAction(seed(), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error(out.error);
    // rng=0 → 붕어 + 변이 롤 성공. 개체에 문맥이 통째로 새겨진다 (세이브 v8)
    expect(out.state.bag).toEqual([{
      uid: 'uid-1', fishId: 'crucian', form: 'variant',
      size: expect.any(Number), caughtAt: '2026-08-22T03:00:00.000Z',
      spot: 'pond', judgment: 'normal', locked: false,
    }]);
    expect(out.state.dex.crucian.variant).toMatchObject({ count: 1, first: '2026-08-22' });
    expect(out.state.dex.crucian.normal).toBeUndefined(); // 폼별 기록 — 일반은 아직
    expect(out.result).toMatchObject({ type: 'catch', fishId: 'crucian', uid: 'uid-1' });
    if (out.result.type === 'catch') expect(out.result.info.isNew).toBe(true);
    // uid를 남긴다 — 이벤트와 가방 개체를 잇는 연결고리
    expect(out.events[0]).toMatchObject({
      type: 'catch', payload: { uid: 'uid-1', fishId: 'crucian', judgment: 'normal', form: 'variant' },
    });
  });

  it('배 게이트를 서버가 재검증한다 (R5b)', () => {
    const out = applyAction(seed({ boat: 0 }), { type: 'catch', spot: 'sea', judgment: 'auto' }, deps());
    expect(out).toEqual({ ok: false, error: 'spot-locked' });
  });

  it('파워 게이트 — 미달 수역의 상위 판정 주장은 강등된다 (개체·이벤트 모두 확정값)', () => {
    // deep 요구 파워 40 — Lv1(P1)은 미달. 배는 2단계(수역 자체는 열려 있다)
    const out = applyAction(seed({ boat: 2 }), { type: 'catch', spot: 'deep', judgment: 'good' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag[0].judgment).toBe('normal');
    expect(out.events[0]).toMatchObject({ type: 'catch', payload: { judgment: 'normal' } });
  });

  it('파워 게이트 — 빨간 존 없는 수역의 PERFECT 주장은 GOOD으로 강등된다', () => {
    // 마을 연못(요구 10) Lv2(P15): 초과 5 → 빨간 존 미개방, 노란 존 20은 있다
    const out = applyAction(seed({ rod: 2 }), { type: 'catch', spot: 'pond', judgment: 'perfect' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag[0].judgment).toBe('good');
  });

  it('파워 게이트 — 초과 30 이상이면 PERFECT가 살아남는다', () => {
    // 연못 10 + Lv10(P55): 초과 45 → 빨강 20 → PERFECT 유지
    const out = applyAction(seed({ rod: 10 }), { type: 'catch', spot: 'pond', judgment: 'perfect' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag[0].judgment).toBe('perfect');
    expect(out.events[0]).toMatchObject({ type: 'catch', payload: { judgment: 'perfect' } });
  });

  it('파워 게이트 — 요구 이상 수역은 PERFECT가 그대로 살아남는다', () => {
    // 연못 10 + Lv10(P55) => 초과 45 → 빨강 20 → PERFECT 유지
    const out = applyAction(seed({ rod: 10 }), { type: 'catch', spot: 'pond', judgment: 'perfect' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag[0].judgment).toBe('perfect');
    expect(out.events[0]).toMatchObject({ type: 'catch', payload: { judgment: 'perfect' } });
  });

  it('챔질 경과가 있으면 커서 위치를 catch 이벤트에만 싣는다', () => {
    const state = seed({ rod: 10 });
    const biteElapsed = 700;
    const out = applyAction(
      state,
      { type: 'catch', spot: 'pond', judgment: 'perfect', biteElapsed },
      deps(),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.events[0]).toMatchObject({
      type: 'catch',
      payload: { pos: expect.any(Number) },
    });
    const payload = out.events[0].payload as { pos: number };
    expect(payload.pos).toBeCloseTo(biteElapsed / 1000 / rodAxes(state).sweep.value, 8);
    expect(out.result).not.toHaveProperty('pos');
  });

  it('챔질 경과가 없으면 커서 위치를 싣지 않는다', () => {
    const out = applyAction(
      seed({ rod: 10 }),
      { type: 'catch', spot: 'pond', judgment: 'perfect' },
      deps(),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.events[0].payload).not.toHaveProperty('pos');
  });

  it('수동 캐치에 redZoneSeed가 주어지면 redPos와 redWidth를 catch 이벤트에 싣는다', () => {
    const state = seed({ rod: 10 });
    const redZoneSeed = 'user-1:7';
    const pz = powerZones(state, 'pond');
    const out = applyAction(
      state,
      { type: 'catch', spot: 'pond', judgment: 'perfect', biteElapsed: 700 },
      deps({ redZoneSeed }),
    );
    if (!out.ok) throw new Error(out.error);
    const payload = out.events[0].payload as { redPos?: number; redWidth?: number };
    expect(payload.redPos).toBe(redZoneCenter(redZoneSeed, pz.yellow / 100, pz.red / 100));
    expect(payload.redWidth).toBe(pz.red / 100);
    expect(out.result).not.toHaveProperty('redPos');
    expect(out.result).not.toHaveProperty('redWidth');
  });

  it('auto 캐치에는 redZoneSeed가 주어져도 redPos와 redWidth를 싣지 않는다', () => {
    const out = applyAction(
      seed({ rod: 10 }),
      { type: 'catch', spot: 'pond', judgment: 'auto' },
      deps({ redZoneSeed: 'user-1:7' }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.events[0].payload).not.toHaveProperty('redPos');
    expect(out.events[0].payload).not.toHaveProperty('redWidth');
    expect(out.events[0].payload).not.toHaveProperty('claimCheck');
  });

  it('수동 캐치 시 catch 이벤트 payload에만 claimCheck를 기록하고 판정과 응답은 바꾸지 않는다', () => {
    const state = seed({ rod: 10 });
    const redZoneSeed = 'user-1:7';
    const pz = powerZones(state, 'pond');
    const sweepMs = rodAxes(state).sweep.value * 1000;
    const redPos = redZoneCenter(redZoneSeed, pz.yellow / 100, pz.red / 100);

    const okOut = applyAction(
      state,
      { type: 'catch', spot: 'pond', judgment: 'perfect', biteElapsed: redPos * sweepMs },
      deps({ redZoneSeed }),
    );
    if (!okOut.ok) throw new Error(okOut.error);
    expect(okOut.events[0].payload).toMatchObject({ claimCheck: 'ok', judgment: 'perfect' });
    expect(okOut.result).not.toHaveProperty('claimCheck');

    // 위치가 어긋나도 claimCheck만 mismatch로 기록되고 판정/보상은 유지된다
    const mismatchOut = applyAction(
      state,
      { type: 'catch', spot: 'pond', judgment: 'perfect', biteElapsed: 0 },
      deps({ redZoneSeed }),
    );
    if (!mismatchOut.ok) throw new Error(mismatchOut.error);
    expect(mismatchOut.events[0].payload).toMatchObject({ claimCheck: 'mismatch', judgment: 'perfect' });
    expect(mismatchOut.state.bag[0].judgment).toBe('perfect');
    expect(mismatchOut.result).not.toHaveProperty('claimCheck');

    // 커서 위치가 없으면 missing-pos
    const missingOut = applyAction(
      state,
      { type: 'catch', spot: 'pond', judgment: 'good' },
      deps({ redZoneSeed }),
    );
    if (!missingOut.ok) throw new Error(missingOut.error);
    expect(missingOut.events[0].payload).toMatchObject({ claimCheck: 'missing-pos', judgment: 'good' });
    expect(missingOut.result).not.toHaveProperty('claimCheck');
  });

  it('redZoneSeed가 없으면 수동 캐치에도 redPos와 redWidth를 싣지 않는다', () => {
    const out = applyAction(
      seed({ rod: 10 }),
      { type: 'catch', spot: 'pond', judgment: 'normal' },
      deps(),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.events[0].payload).not.toHaveProperty('redPos');
    expect(out.events[0].payload).not.toHaveProperty('redWidth');
  });

  it('NEW 판정은 폼별 — 일반을 잡았어도 변이 첫 캐치는 신규 (v0.3.3)', () => {
    const s = seed({ dex: { crucian: { normal: { count: 3, maxSize: null, first: null } } } });
    const out = applyAction(s, { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok || out.result.type !== 'catch') throw new Error('unexpected');
    expect(out.result.info.form).toBe('variant'); // rng=0 → 변이
    expect(out.result.info.isNew).toBe(true);     // 변이 폼은 처음
  });

  it('catch 이벤트 payload에 월척 여부(isBig) true/false가 보존된다', () => {
    const mkSeq = (values: number[]) => {
      let i = 0;
      return () => values[Math.min(i++, values.length - 1)];
    };
    const baseState = seed({
      firstCatch: endedFirstCatch(),
      fortune: { day: '2026-08-22', kind: 'gold', index: 5 },
    });

    // z = 0 (평균 크기) -> isBig: false
    const normalOut = applyAction(
      baseState,
      { type: 'catch', spot: 'pond', judgment: 'normal' },
      deps({ rng: mkSeq([0.5, 0.5, 0.5, 0.5, 0.5]) }),
    );
    if (!normalOut.ok || normalOut.result.type !== 'catch') throw new Error('unexpected');
    expect(normalOut.result.info.isBig).toBe(false);
    expect(normalOut.events[0]).toMatchObject({
      type: 'catch',
      payload: { isBig: false },
    });

    // u1 = exp(-2^2 / 2), u2 = 0 -> z = 2.0 (상위 약 2.3%) -> isBig: true
    const bigU1 = Math.exp(-2);
    const bigOut = applyAction(
      baseState,
      { type: 'catch', spot: 'pond', judgment: 'normal' },
      deps({ rng: mkSeq([0.5, 0.5, bigU1, 0, 0.5]) }),
    );
    if (!bigOut.ok || bigOut.result.type !== 'catch') throw new Error('unexpected');
    expect(bigOut.result.info.isBig).toBe(true);
    expect(bigOut.events[0]).toMatchObject({
      type: 'catch',
      payload: { isBig: true },
    });
  });
});

describe('sell / upgradeRod / buyBoat / toggleLock', () => {
  it('sell — uid로 개체를 지목한다, 지목 안 된 개체는 가방에 남는다 (v8)', () => {
    const bag = [mkInst('a', 'carp'), mkInst('b', 'carp')];
    const out = applyAction(seed({ bag }), { type: 'sell', uids: ['a'] }, deps());
    if (!out.ok) throw new Error(out.error);
    const carp = FISH.find(f => f.id === 'carp')!.price;
    expect(out.state.gold).toBe(carp);            // 한 마리만
    expect(out.state.bag.map(i => i.uid)).toEqual(['b']);
    expect(out.result).toEqual({ type: 'sell', gold: carp });
    expect(out.events[0]).toMatchObject({ type: 'sell', payload: { gold: carp, uids: ['a'] } });
  });

  it('catch — 가방이 가득 차면 가장 안 특별한 개체를 놓아주고 결과·이벤트·델타에 남긴다', () => {
    // rng=0 → 붕어(일반) 변이가 잡힌다. 가방은 일반 붕어로 꽉 채워 둔다 (돛단배 = boat 2)
    const cap = BOATS[1].bagCap;
    const bag = Array.from({ length: cap }, (_, i) => mkInst(`old-${i}`, 'crucian'));
    const out = applyAction(seed({ boat: 2, bag }), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error(out.error);
    if (out.result.type !== 'catch') throw new Error('catch 결과가 아님');

    expect(out.state.bag).toHaveLength(cap);                // 상한을 넘지 않는다
    expect(out.result.released).toHaveLength(1);
    expect(out.state.bag.some(i => i.uid === 'uid-1')).toBe(true); // 변이는 더 특별해 남는다

    const releasedUid = out.result.released[0].uid;
    expect(releasedUid).toMatch(/^old-/);                   // 기존 일반 개체가 나간다
    expect(out.writes.instancesRemoved).toEqual([releasedUid]);
    expect(out.events.map(e => e.type)).toEqual(['catch', 'autoRelease']);
    expect(out.events[1].payload).toMatchObject({ uids: [releasedUid], reason: 'bag-full' });
    // 놓아준 개체의 어종과 폼을 함께 남긴다 — 방치 결과 보고가 놓친 가치를 센다
    expect(out.events[1].payload).toMatchObject({ fish: [{ uid: releasedUid, fishId: 'crucian', form: 'normal' }] });

    // 명성·도감은 방생해도 남는다 — 잡은 사실이 사라지는 게 아니다
    expect(out.state.fame).toBeGreaterThan(0);
    expect(out.state.dex.crucian?.variant?.count).toBe(1);
  });

  it('catch — 이미 상한을 넘겨 든 가방도 한 번에 한 마리만 나간다 (v0.4.0 이관 방어)', () => {
    // 고정 상한을 그대로 들이대면 2941마리가 첫 캐치에 골드 0원으로 증발한다.
    // 상한은 캐치 전 가방 크기로 재므로(래칫) 새로 담은 만큼만 빠진다.
    const bag = Array.from({ length: 3000 }, (_, i) =>
      ({ ...mkInst(`old-${i}`, 'crucian'), size: null }));
    const out = applyAction(seed({ bag }), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error(out.error);
    if (out.result.type !== 'catch') throw new Error('catch 결과가 아님');
    expect(out.result.released).toHaveLength(1);
    expect(out.state.bag).toHaveLength(3000);
    expect(out.writes.instancesRemoved).toHaveLength(1);
  });

  it('catch — 가방을 전부 잠갔으면 방금 잡은 개체가 그 자리에서 방생된다', () => {
    // 잠금은 "이건 지키라"는 명시적 표시라 후보에서 빠진다. 그래서 유일한 후보는 새 개체다.
    // 캐치를 거부하지 않는 게 요점 — 실패 페널티를 만들지 않고, 명성·도감은 그대로 남는다.
    const cap = BOATS[1].bagCap;
    const bag = Array.from({ length: cap }, (_, i) =>
      ({ ...mkInst(`old-${i}`, 'crucian'), locked: true }));
    const out = applyAction(seed({ boat: 2, bag }), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error(out.error);
    if (out.result.type !== 'catch') throw new Error('catch 결과가 아님');
    expect(out.result.released.map(r => r.uid)).toEqual(['uid-1']); // 방금 잡은 그것
    expect(out.state.bag).toHaveLength(cap);
    expect(out.state.bag.every(i => i.locked)).toBe(true);          // 잠근 것은 하나도 안 나갔다
    expect(out.state.dex.crucian?.variant?.count).toBe(1);          // 도감에는 남는다
  });

  it('sell — 잠근 개체는 uid가 와도 팔리지 않고 이벤트에도 안 남는다 (이중 방어)', () => {
    const bag = [mkInst('a', 'carp', 'normal', true), mkInst('b', 'crucian')];
    const out = applyAction(seed({ bag }), { type: 'sell', uids: ['a', 'b'] }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(FISH.find(f => f.id === 'crucian')!.price); // 붕어만
    expect(out.state.bag.map(i => i.uid)).toEqual(['a']);
    expect(out.events[0]).toMatchObject({ payload: { uids: ['b'] } });
  });

  it('upgradeRod — 골드 부족이면 거부', () => {
    expect(applyAction(seed({ gold: upgradeCost(1) - 1 }), { type: 'upgradeRod' }, deps()))
      .toEqual({ ok: false, error: 'not-enough-gold' });
    const out = applyAction(seed({ gold: upgradeCost(1) }), { type: 'upgradeRod' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.rod).toBe(2);
  });

  it('buyBoat — 명성 하한 검증 포함', () => {
    expect(applyAction(seed({ boat: 1, gold: BOATS[1].price, fame: BOATS[1].fameReq - 1 }),
      { type: 'buyBoat' }, deps())).toEqual({ ok: false, error: 'not-enough-fame' });
    // dev4: 사유가 뭉개지지 않는다 — 골드 부족과 명성 부족이 구분된다
    expect(applyAction(seed({ boat: 1, gold: 0, fame: BOATS[1].fameReq }),
      { type: 'buyBoat' }, deps())).toEqual({ ok: false, error: 'not-enough-gold' });
    const out = applyAction(seed({ gold: BOATS[0].price }), { type: 'buyBoat' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.boat).toBe(1);
  });

  it('sendLetter — 상태는 그대로, 이벤트만 남는다', () => {
    const out = applyAction(seed({ gold: 7 }), { type: 'sendLetter', text: '  가방 늘려주세요  ' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toEqual(seed({ gold: 7 }));            // 게임 상태 무변경
    expect(out.events).toEqual([{ type: 'letter', payload: { text: '가방 늘려주세요' } }]); // 앞뒤 공백 제거
    expect(out.writes.instancesAdded).toEqual([]);
  });

  it('sendLetter — 빈 글과 상한 초과는 거부', () => {
    const bad = (text: string) =>
      applyAction(seed(), { type: 'sendLetter', text }, deps());
    expect(bad('')).toEqual({ ok: false, error: 'bad-request' });
    expect(bad('   ')).toEqual({ ok: false, error: 'bad-request' });
    expect(bad('가'.repeat(LETTER_MAX + 1))).toEqual({ ok: false, error: 'bad-request' });
    expect(bad('가'.repeat(LETTER_MAX)).ok).toBe(true);       // 경계는 통과
  });

  it('travel — 위치를 남기고, 첫 방문만 이벤트로 기록한다', () => {
    const first = applyAction(seed({ boat: 1 }), { type: 'travel', to: { kind: 'region', id: 'world' } }, deps());
    if (!first.ok) throw new Error(first.error);
    expect(first.state.location).toEqual({ kind: 'region', id: 'world' });
    expect(first.state.visited).toEqual(['world']);
    expect(first.events).toEqual([{ type: 'visit', payload: { region: 'world' } }]);

    // 두 번째 방문은 이벤트를 안 남긴다 — 오갈 때마다 남기면 스트림이 이동 로그가 된다
    const again = applyAction(first.state, { type: 'travel', to: { kind: 'region', id: 'world' } }, deps());
    if (!again.ok) throw new Error(again.error);
    expect(again.state.visited).toEqual(['world']);
    expect(again.events).toEqual([]);
  });

  it('travel — 거점은 방문 목록에 넣지 않는다 (지역 단위 업적이라)', () => {
    const out = applyAction(seed({ boat: 1 }), { type: 'travel', to: { kind: 'base', id: 'harbor' } }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.location).toEqual({ kind: 'base', id: 'harbor' });
    expect(out.state.visited).toEqual([]);
  });

  it('travel — 배가 그 바다의 진입 단계에 못 미치는 항구로는 옮기지 않는다', () => {
    expect(applyAction(seed({ boat: 2 }), { type: 'travel', to: { kind: 'base', id: 'manila' } }, deps()))
      .toEqual({ ok: false, error: 'zone-locked' });
    const ok = applyAction(seed({ boat: 3 }), { type: 'travel', to: { kind: 'base', id: 'manila' } }, deps());
    if (!ok.ok) throw new Error(ok.error);
    expect(ok.state.location).toEqual({ kind: 'base', id: 'manila' });
  });

  it('travel — 집·마을은 배 없이 옮기고, 부산항·바다(world)는 배 1단계부터 허용한다', () => {
    for (const to of [{ kind: 'base', id: 'home' }, { kind: 'region', id: 'village' }] as const) {
      expect(applyAction(seed({ boat: 0 }), { type: 'travel', to }, deps()).ok, `${to.kind}:${to.id}`).toBe(true);
    }
    for (const to of [{ kind: 'base', id: 'harbor' }, { kind: 'region', id: 'world' }] as const) {
      expect(applyAction(seed({ boat: 0 }), { type: 'travel', to }, deps()), `boat0 ${to.kind}:${to.id}`)
        .toEqual({ ok: false, error: 'zone-locked' });
      expect(applyAction(seed({ boat: 1 }), { type: 'travel', to }, deps()).ok, `boat1 ${to.kind}:${to.id}`)
        .toBe(true);
    }
  });

  it('travel — 형태가 깨진 목적지는 거부', () => {
    expect(applyAction(seed(), { type: 'travel', to: { kind: 'nowhere', id: 'x' } } as never, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
  });

  it('travel — 없는 지역·거점 id는 거부하고 상태를 바꾸지 않는다', () => {
    const ids = ['nowhere', '', 'toString', '__proto__', 'constructor'];
    for (const kind of ['region', 'base'] as const) {
      for (const id of ids) {
        expect(applyAction(seed(), { type: 'travel', to: { kind, id } } as never, deps()), `${kind}:${id}`)
          .toEqual({ ok: false, error: 'bad-request' });
      }
    }
    // 지역 id를 거점 자리에, 거점 id를 지역 자리에 쓰는 것도 없는 id다
    expect(applyAction(seed(), { type: 'travel', to: { kind: 'base', id: 'world' } } as never, deps()).ok).toBe(false);
    expect(applyAction(seed(), { type: 'travel', to: { kind: 'region', id: 'harbor' } } as never, deps()).ok).toBe(false);
  });

  it('setLocked — 이벤트 없이 개체 잠금, 델타에는 잡힌다', () => {
    const bag = [mkInst('a', 'carp'), mkInst('b', 'carp')];
    const out = applyAction(seed({ bag }), { type: 'setLocked', uids: ['a'], locked: true }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag.map(i => i.locked)).toEqual([true, false]);
    expect(out.writes.instancesLocked).toEqual([{ uid: 'a', locked: true }]);
    expect(out.events).toEqual([]);
  });

  it('autoLock — 서버 상태 기준 계획을 한 액션으로 적용한다 (이벤트 없음)', () => {
    const bag = [
      { ...mkInst('a', 'carp'), size: 10, locked: true },
      { ...mkInst('b', 'carp'), size: 30 },
    ];
    const out = applyAction(seed({ bag }), { type: 'autoLock' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag.map(i => i.locked)).toEqual([false, true]);
    expect(out.writes.instancesLocked.map(w => w.uid).sort()).toEqual(['a', 'b']);
    expect(out.events).toEqual([]);
  });

  it('boot — 그날 첫 접속이면 서버 시각으로 오늘의 운세를 고정하고, 나머지 상태는 유지한다', () => {
    const s = seed({ gold: 42 });
    const out = applyAction(s, { type: 'boot', buildId: 'a'.repeat(100) }, deps({ rng: () => 0.5 }));
    if (!out.ok) throw new Error(out.error);
    expect(out.state.fortune).toMatchObject({ day: '2026-08-22', kind: 'bite', index: 5 });
    expect(out.state.fortune?.score).toBeGreaterThanOrEqual(85);
    expect(out.state.fortune?.score).toBeLessThanOrEqual(88);
    expect({ ...out.state, fortune: null }).toEqual({ ...s, fortune: null });
    // 결과에는 어군 배치 날짜가 실린다 — deps.now(KST 12:00) 기준 당일
    expect(out.result).toEqual({ type: 'boot', schoolDay: '2026-08-22' });
    expect(out.events).toEqual([{ type: 'boot', payload: { buildId: 'a'.repeat(64) } }]);
    // writes도 비어 있다 — 접속은 상태가 아니니 DB 쓰기 대상이 없다
    expect(out.writes).toEqual({
      instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [],
    });
  });

  it('boot — 같은 게임 날짜 재접속에서는 이미 고정된 운세를 유지하고 상태를 바꾸지 않는다', () => {
    const fixed = { day: '2026-08-22', kind: 'shadow' as const, index: 3 as const };
    const s = seed({ gold: 42, fortune: fixed });
    const out = applyAction(s, { type: 'boot' }, deps({
      now: '2026-08-22T20:59:59.000Z', // KST 2026-08-23 05:59:59 (아직 2026-08-22 게임 날짜)
      rng: () => { throw new Error('같은 날 재접속 rng 호출 금지'); },
    }));
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toEqual(s);
  });

  it('boot — 게임 날짜(KST 06:00 경계)가 지나면 새 운세를 굴려 고정한다', () => {
    const prev = { day: '2026-08-21', kind: 'fish' as const, index: 3 as const };
    const s = seed({ fortune: prev });
    // 2026-08-22 05:59:59 KST → 전날 게임 날짜(2026-08-21)라 기존 운세 유지
    const before = applyAction(s, { type: 'boot' }, deps({
      now: '2026-08-21T20:59:59.000Z',
      rng: () => { throw new Error('경계 전 rng 호출 금지'); },
    }));
    if (!before.ok) throw new Error(before.error);
    expect(before.state.fortune).toEqual(prev);
    // 2026-08-22 06:00:00 KST → 새 게임 날짜(2026-08-22)라 새 운세 고정
    const after = applyAction(s, { type: 'boot' }, deps({
      now: '2026-08-21T21:00:00.000Z',
      rng: () => 0.9,
    }));
    if (!after.ok) throw new Error(after.error);
    expect(after.state.fortune).toMatchObject({ day: '2026-08-22', kind: 'grand-catch', index: 5 });
    expect(after.state.fortune?.score).toBeGreaterThanOrEqual(97);
    expect(after.state.fortune?.score).toBeLessThanOrEqual(100);
    // 같은 날 재접속에서는 방금 고정한 운세를 유지한다
    const revisit = applyAction(after.state, { type: 'boot' }, deps({
      now: '2026-08-22T03:00:00.000Z',
      rng: () => { throw new Error('재접속 rng 호출 금지'); },
    }));
    if (!revisit.ok) throw new Error(revisit.error);
    expect(revisit.state).toEqual(after.state);
  });

  it('boot — buildId 없음/형식 깨짐은 빈 payload로 수용한다 (텔레메트리가 게임을 막지 않게)', () => {
    for (const action of [
      { type: 'boot' } as const,
      { type: 'boot', buildId: 123 } as unknown as { type: 'boot'; buildId?: string },
      { type: 'boot', buildId: '   ' } as const,
    ]) {
      const out = applyAction(seed(), action, deps());
      if (!out.ok) throw new Error(out.error);
      expect(out.events).toEqual([{ type: 'boot', payload: {} }]);
    }
  });

  it('boot — 어군 배치 날짜는 deps.now의 KST 06:00 경계로 정한다 (서버 시계가 정본)', () => {
    // 2026-08-22 05:30 KST = 전날 배치
    const early = applyAction(seed(), { type: 'boot' }, deps({ now: '2026-08-21T20:30:00.000Z' }));
    if (!early.ok) throw new Error(early.error);
    expect(early.result).toEqual({ type: 'boot', schoolDay: '2026-08-21' });
    // 2026-08-22 06:00 KST = 당일 배치
    const reset = applyAction(seed(), { type: 'boot' }, deps({ now: '2026-08-21T21:00:00.000Z' }));
    if (!reset.ok) throw new Error(reset.error);
    expect(reset.result).toEqual({ type: 'boot', schoolDay: '2026-08-22' });
  });
});

describe('redeemCoupon', () => {
  const staticCode = Object.keys(COUPONS)[0];

  it('정적 쿠폰 — 골드·아이템 지급 + 결과·이벤트 포함 + 재사용 거부', () => {
    const out = applyAction(seed(), { type: 'redeemCoupon', code: ` ${staticCode} ` }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(300);
    expect(out.state.items['luck-small']).toBe(1);
    expect(out.result).toEqual({
      type: 'coupon',
      gold: 300,
      items: [{ id: 'luck-small', qty: 1 }],
      desc: COUPONS[staticCode].desc,
    });
    expect(out.events).toEqual([{
      type: 'coupon',
      payload: { code: staticCode, gold: 300, items: [{ id: 'luck-small', qty: 1 }] },
    }]);
    const again = applyAction(out.state, { type: 'redeemCoupon', code: staticCode }, deps());
    expect(again).toEqual({ ok: false, error: 'coupon-used' });
  });

  it('동적 쿠폰 — 주입되면 지급, 없으면 invalid', () => {
    const dyn = { gold: 77, desc: '이벤트' };
    const out = applyAction(seed(), { type: 'redeemCoupon', code: '이벤트코드' },
      deps({ dynamicCoupon: dyn }));
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(77);
    expect(out.result).toEqual({ type: 'coupon', gold: 77, desc: '이벤트' });
    expect(out.events).toEqual([{ type: 'coupon', payload: { code: '이벤트코드', gold: 77 } }]);
    expect(applyAction(seed(), { type: 'redeemCoupon', code: '이벤트코드' }, deps()))
      .toEqual({ ok: false, error: 'coupon-invalid' });
  });
});

describe('import', () => {
  it('구버전 세이브를 마이그레이션해 통째로 수입 + 흔적 이벤트', () => {
    const out = applyAction(seed({ gold: 999 }),
      { type: 'import', save: { gold: 500, xp: 200, rod: 4, caught: { tuna: 2 } } }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(500);          // 기존 상태를 덮는다
    expect(out.state.rod).toBe(4);
    expect(out.state.v).toBe(10);              // 마이그레이션 체인 통과
    expect(out.state.fame).toBeGreaterThan(0); // v3→v4 명성 소급
    expect(out.events[0].type).toBe('import');
  });
});

describe('무결성', () => {
  it('rng 소비 순서가 구 클라이언트(Field)와 동일 — 추첨 → 크기 → 변이', () => {
    // 같은 rng 시퀀스로 두 번 실행하면 같은 결과 (재현성 = 서버/로컬 동등성의 기반)
    const mkRng = () => { const seq = [0.5, 0.3, 0.1]; let i = 0; return () => seq[i++ % seq.length]; };
    const a = applyAction(seed(), { type: 'catch', spot: 'pond', judgment: 'perfect' }, deps({ rng: mkRng() }));
    const b = applyAction(seed(), { type: 'catch', spot: 'pond', judgment: 'perfect' }, deps({ rng: mkRng() }));
    if (!a.ok || !b.ok) throw new Error('unexpected');
    // uid만 다르고 추첨 결과(종·폼·크기)는 동일해야 한다
    const strip = (s: typeof a) => s.ok ? s.state.bag.map(({ uid: _uid, ...rest }) => rest) : null;
    expect(strip(a)).toEqual(strip(b));
    expect(FISH.some(f => f.id === a.state.bag[0].fishId)).toBe(true);
  });

  it('알 수 없는 액션은 거부', () => {
    const out = applyAction(seed(), { type: 'hack' } as never, deps());
    expect(out).toEqual({ ok: false, error: 'bad-request' });
  });
});

// 정규화 저장(0006)의 정합성 — 리듀서가 전후 비교로 뽑는 변경분.
// 케이스마다 손으로 채우지 않으므로, 새 액션이 생겨도 여기 계약이 유지돼야 한다.
describe('writes (변경분)', () => {
  it('catch — 개체 1건 추가 + 그 종×폼 도감 1행', () => {
    const out = applyAction(seed(), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.writes.instancesAdded).toHaveLength(1);
    expect(out.writes.instancesAdded[0].slot).toBeNull();          // 가방행
    expect(out.writes.instancesAdded[0].inst.uid).toBe('uid-1');
    expect(out.writes.instancesRemoved).toEqual([]);
    expect(out.writes.records).toHaveLength(1);
    expect(out.writes.records[0]).toMatchObject({ fishId: 'crucian', form: 'variant' });
  });

  it('sell — 판매한 개체만 제거, 도감은 안 건드린다', () => {
    const bag = [mkInst('a', 'carp'), mkInst('b', 'carp')];
    const out = applyAction(seed({ bag }), { type: 'sell', uids: ['a'] }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.writes.instancesRemoved).toEqual(['a']);
    expect(out.writes.instancesAdded).toEqual([]);
    expect(out.writes.records).toEqual([]);   // 판매는 기록을 바꾸지 않는다
  });

  it('잠긴 개체는 판매 요청이 와도 제거 목록에 안 들어간다', () => {
    const bag = [mkInst('a', 'carp', 'normal', true)];
    const out = applyAction(seed({ bag }), { type: 'sell', uids: ['a'] }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.writes.instancesRemoved).toEqual([]);
  });

  it('상태를 안 바꾸는 액션은 빈 변경분', () => {
    const out = applyAction(seed(), { type: 'setLocked', uids: [], locked: true }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.writes).toEqual({
      instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [],
    });
  });

  it('가방 ↔ 전시 이동은 add/remove가 아니라 move다 (uid 보존)', () => {
    const inst = mkInst('x', 'carp');
    const before = seed({ bag: [inst] });
    const after = { ...before, bag: [], exhibit: [inst] };
    // import로 상태를 통째 갈아끼워도 diff가 이동으로 분류하는지를 본다 (exhibit 액션과 독립)
    const out = applyAction(before, { type: 'import', save: after }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.writes.instancesMoved).toEqual([{ uid: 'x', slot: 0 }]);
    expect(out.writes.instancesAdded).toEqual([]);
    expect(out.writes.instancesRemoved).toEqual([]);
  });
});

describe('exhibit — 전시대 진열·회수', () => {
  const a = mkInst('a', 'carp'), b = mkInst('b', 'carp'), c = mkInst('c', 'carp'), d = mkInst('d', 'carp');

  it('진열 — 가방에서 빠지고 지정 칸에 놓이며 델타는 move 한 건, 이벤트는 없다', () => {
    const out = applyAction(seed({ bag: [a, b] }), { type: 'exhibit', uid: 'b', slot: 2 }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag).toEqual([a]);
    expect(out.state.exhibit[2]).toEqual(b);
    expect(out.writes.instancesMoved).toEqual([{ uid: 'b', slot: 2 }]);
    expect(out.writes.instancesAdded).toEqual([]);
    expect(out.writes.instancesRemoved).toEqual([]);
    expect(out.events).toEqual([]);
  });

  it('회수 — 칸이 비고 가방 뒤에 붙으며 델타는 slot null 이동이다', () => {
    const st = seed({ bag: [a] });
    st.exhibit[1] = b;
    const out = applyAction(st, { type: 'exhibit', uid: 'b', slot: null }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag).toEqual([a, b]);
    expect(out.state.exhibit[1]).toBeUndefined();
    expect(out.writes.instancesMoved).toEqual([{ uid: 'b', slot: null }]);
  });

  it('찬 칸·범위 밖 칸·가방에 없는 개체는 거부한다', () => {
    const st = seed({ bag: [a] });
    st.exhibit[0] = b;
    expect(applyAction(st, { type: 'exhibit', uid: 'a', slot: 0 }, deps()))
      .toEqual({ ok: false, error: 'slot-taken' });
    expect(applyAction(st, { type: 'exhibit', uid: 'a', slot: 3 }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(st, { type: 'exhibit', uid: 'a', slot: -1 }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(st, { type: 'exhibit', uid: 'zzz', slot: 1 }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    // 전시 중인 개체를 다른 칸으로 옮기는 것은 지원하지 않는다 — 회수 후 다시 진열한다
    expect(applyAction(st, { type: 'exhibit', uid: 'b', slot: 1 }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
  });

  it('회수 — 가방이 상한이면 거부하고, 전시 중이 아닌 개체도 거부한다', () => {
    const full = Array.from({ length: BOATS[0].bagCap }, (_, i) => mkInst(`f${i}`, 'carp'));
    const st = seed({ boat: 0, bag: full });
    st.exhibit[0] = c;
    expect(applyAction(st, { type: 'exhibit', uid: 'c', slot: null }, deps()))
      .toEqual({ ok: false, error: 'bag-full' });
    expect(applyAction(seed({ bag: [d] }), { type: 'exhibit', uid: 'd', slot: null }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
  });

  it('회수 — 길드 가방 용량 보너스까지 허용하고 그 상한이 차면 거부한다', () => {
    const guild = { ...NO_GUILD_EFFECTS, bag: 0.1 };
    const boosted = seed({ boat: 0, bag: Array.from({ length: 65 }, (_, i) => mkInst(`f${i}`, 'carp')) });
    boosted.exhibit[0] = c;
    // 60 + 10%(6) = 66칸 -> 65마리일 때 회수 가능
    const ok = applyAction(boosted, { type: 'exhibit', uid: 'c', slot: null }, deps({ guild }));
    expect(ok.ok).toBe(true);

    // 66마리가 차면 거부
    if (!ok.ok) throw new Error(ok.error);
    const full = { ...ok.state, exhibit: [d] };
    expect(applyAction(full, { type: 'exhibit', uid: 'd', slot: null }, deps({ guild })))
      .toEqual({ ok: false, error: 'bag-full' });
  });
});

describe('claimMail — 우편 골드 받기', () => {
  it('deps.mail이 없거나 다른 우편이면 거부한다', () => {
    expect(applyAction(seed(), { type: 'claimMail', id: 7 }, deps())).toEqual({ ok: false, error: 'mail-unavailable' });
    expect(applyAction(seed(), { type: 'claimMail', id: 7 }, deps({ mail: { id: 8, gold: 100 } })))
      .toEqual({ ok: false, error: 'mail-unavailable' });
  });

  it('주입된 골드를 더하고 결과와 이벤트에 금액을 남긴다', () => {
    const out = applyAction(seed({ gold: 1_000 }), { type: 'claimMail', id: 7 }, deps({ mail: { id: 7, gold: 6_309_483 } }));
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(6_310_483);
    expect(out.result).toEqual({ type: 'mail', gold: 6_309_483 });
    expect(out.events).toEqual([{ type: 'claimMail', payload: { mailId: 7, gold: 6_309_483 } }]);
  });

  it('골드 0에 아이템만 첨부된 우편도 정상 수령하고 생명의 기운(1개=10단위) 및 ITEM_CAP을 지킨다', () => {
    const attachments = [
      { id: 'luck-small', qty: 2 },
      { id: ENERGY_ITEM_IDS.rare, qty: 3 },
      { id: 'mat-abyss-lantern', qty: 1 },
    ];
    const out = applyAction(
      seed({ gold: 500 }),
      { type: 'claimMail', id: 9 },
      deps({ mail: { id: 9, gold: 0, items: attachments } }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(500);
    expect(out.state.items['luck-small']).toBe(2);
    expect(out.state.items[ENERGY_ITEM_IDS.rare]).toBe(3 * ENERGY_UNIT);
    expect(out.state.items['mat-abyss-lantern']).toBe(1);
    expect(out.result).toEqual({ type: 'mail', gold: 0, items: attachments });
    expect(out.events).toEqual([{ type: 'claimMail', payload: { mailId: 9, gold: 0, items: attachments } }]);

    // 상한(ITEM_CAP, 기운은 ITEM_CAP * ENERGY_UNIT)을 넘지 않도록 클램프한다
    const nearCap = seed({
      items: { 'luck-small': ITEM_CAP - 1, [ENERGY_ITEM_IDS.common]: ITEM_CAP * ENERGY_UNIT - 5 },
    });
    const capped = applyAction(nearCap, { type: 'claimMail', id: 10 }, deps({
      mail: {
        id: 10,
        gold: 0,
        items: [{ id: 'luck-small', qty: 5 }, { id: ENERGY_ITEM_IDS.common, qty: 2 }],
      },
    }));
    if (!capped.ok) throw new Error(capped.error);
    expect(capped.state.items['luck-small']).toBe(ITEM_CAP);
    expect(capped.state.items[ENERGY_ITEM_IDS.common]).toBe(ITEM_CAP * ENERGY_UNIT);
  });

  it('골드 0·아이템 없음에 모자만 첨부된 우편도 가방 용량과 무관하게 멱등 수령한다', () => {
    const bag = Array.from({ length: 50 }, (_, i) => mkInst(`b${i}`, 'crucian'));
    const out = applyAction(
      seed({ gold: 250, hats: ['cap-red'], bag }),
      { type: 'claimMail', id: 11 },
      deps({ mail: { id: 11, gold: 0, hats: ['santa-hat', 'santa-hat', 'unknown-hat'] } }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(250);
    expect(out.state.bag).toHaveLength(50);
    expect(out.state.hats).toEqual(['cap-red', 'santa-hat']);
    expect(out.result).toEqual({ type: 'mail', gold: 0, hats: ['santa-hat'] });
    expect(out.events).toEqual([{ type: 'claimMail', payload: { mailId: 11, gold: 0, hats: ['santa-hat'] } }]);

    // 이미 보유한 모자가 우편에 다시 오면 중복 없이 기존 순서를 유지한다
    const again = applyAction(
      seed({ hats: ['cap-blue', 'santa-hat'] }),
      { type: 'claimMail', id: 12 },
      deps({ mail: { id: 12, gold: 0, hats: ['santa-hat'] } }),
    );
    if (!again.ok) throw new Error(again.error);
    expect(again.state.hats).toEqual(['cap-blue', 'santa-hat']);
    expect(again.result).toEqual({ type: 'mail', gold: 0 });
    expect(again.events).toEqual([{ type: 'claimMail', payload: { mailId: 12, gold: 0 } }]);
  });

  it('코스튬 첨부 우편은 보유 목록에 한 번 더하고 결과·사건에 싣는다', () => {
    const out = applyAction(
      seed(),
      { type: 'claimMail', id: 13 },
      deps({ mail: { id: 13, gold: 0, costumes: ['snowman', 'snowman', 'nope'] } }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.costumes).toEqual(['snowman']);
    expect(out.state.look.costume).toBeNull();
    expect(out.result).toEqual({ type: 'mail', gold: 0, costumes: ['snowman'] });
    expect(out.events).toEqual([{ type: 'claimMail', payload: { mailId: 13, gold: 0, costumes: ['snowman'] } }]);

    const again = applyAction(out.state, { type: 'claimMail', id: 14 }, deps({ mail: { id: 14, gold: 0, costumes: ['snowman'] } }));
    if (!again.ok) throw new Error(again.error);
    expect(again.state.costumes).toEqual(['snowman']);
    expect(again.result).toEqual({ type: 'mail', gold: 0 });
  });

  it('은퇴한 눈사람 머리·몸 첨부는 snowman 코스튬으로 매핑해 받는다', () => {
    const out = applyAction(
      seed(),
      { type: 'claimMail', id: 15 },
      deps({ mail: { id: 15, gold: 0, hats: ['snowman-head'], outfits: ['snowman-body'] } }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.hats).toEqual([]);
    expect(out.state.outfits).toEqual([]);
    expect(out.state.costumes).toEqual(['snowman']);
    expect(out.result).toEqual({ type: 'mail', gold: 0, costumes: ['snowman'] });
  });

  it('배 스킨 첨부 우편은 배 0단계여도 수령·보유하고 중복·미등록 id는 걸러낸다', () => {
    const out = applyAction(
      seed({ boat: 0 }),
      { type: 'claimMail', id: 16 },
      deps({ mail: { id: 16, gold: 0, boatSkins: ['angler-raft', 'angler-raft', 'nope'] } }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.boat).toBe(0);
    expect(out.state.boatSkins).toEqual(['angler-raft']);
    expect(out.state.look.boatSkin).toBeNull();
    expect(out.result).toEqual({ type: 'mail', gold: 0, boatSkins: ['angler-raft'] });
    expect(out.events).toEqual([{ type: 'claimMail', payload: { mailId: 16, gold: 0, boatSkins: ['angler-raft'] } }]);

    // 이미 보유한 배 스킨은 중복 없이 무시하고 result·event에 싣지 않는다
    const again = applyAction(
      out.state,
      { type: 'claimMail', id: 17 },
      deps({ mail: { id: 17, gold: 0, boatSkins: ['angler-raft'] } }),
    );
    if (!again.ok) throw new Error(again.error);
    expect(again.state.boatSkins).toEqual(['angler-raft']);
    expect(again.result).toEqual({ type: 'mail', gold: 0 });
    expect(again.events).toEqual([{ type: 'claimMail', payload: { mailId: 17, gold: 0 } }]);
  });
});

describe('usePotion — 비약 사용', () => {
  const now = '2026-08-22T03:00:00.000Z';
  const day = gameDayOf(now);
  const nextNow = '2026-08-22T21:00:00.000Z'; // KST 다음날 06:00
  const nextDay = gameDayOf(nextNow);

  it('모르는 id, 미보유, 오늘 이미 적용 중이면 거부한다', () => {
    expect(applyAction(seed({ items: { 'luck-small': 1 } }), { type: 'usePotion', id: 'nope' }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'usePotion', id: 'luck-small' }, deps()))
      .toEqual({ ok: false, error: 'potion-not-owned' });
    expect(applyAction(seed(), { type: 'usePotion', id: 'luck-small' }, deps({ guest: true })))
      .toEqual({ ok: false, error: 'potion-not-owned' });
    expect(applyAction(
      seed({ items: { 'luck-small': 2 }, potions: { 'luck-small': day } }),
      { type: 'usePotion', id: 'luck-small' },
      deps({ now }),
    )).toEqual({ ok: false, error: 'potion-already-active' });
    expect(REJECT_TEXT['potion-not-owned']).toMatch(/비약/);
    expect(REJECT_TEXT['potion-already-active']).toMatch(/이미.*비약/);
  });

  it('게스트와 배 0~4단계도 보유한 비약을 사용하면 1개 차감하고 오늘 게임 날짜를 기록한다', () => {
    for (const guest of [false, true]) {
      for (const boat of [0, 4]) {
        const out = applyAction(
          seed({ boat, items: { 'luck-small': 1 } }),
          { type: 'usePotion', id: 'luck-small' },
          deps({ now, guest }),
        );
        if (!out.ok) throw new Error(out.error);
        expect(out.state.items['luck-small']).toBeUndefined();
        expect(out.state.potions).toEqual({ 'luck-small': day });
      }
    }
  });

  it('보유한 비약을 사용하면 1개 차감하고 오늘 게임 날짜를 기록한다', () => {
    const out = applyAction(
      seed({ items: { 'luck-small': 2 } }),
      { type: 'usePotion', id: 'luck-small' },
      deps({ now }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.items['luck-small']).toBe(1);
    expect(out.state.potions).toEqual({ 'luck-small': day });
    expect(out.result).toEqual({ type: 'none' });
    expect(out.events).toEqual([{ type: 'usePotion', payload: { id: 'luck-small', day } }]);

    // 마지막 1개를 쓰고, KST 06:00 이후 다음 게임 날짜에는 다시 사용할 수 있다
    const nextDayOut = applyAction(
      out.state,
      { type: 'usePotion', id: 'luck-small' },
      deps({ now: nextNow }),
    );
    if (!nextDayOut.ok) throw new Error(nextDayOut.error);
    expect(nextDayOut.state.items['luck-small']).toBeUndefined();
    expect(nextDayOut.state.potions).toEqual({ 'luck-small': nextDay });
  });
});

describe('claimRelief — 지원 코드 (제재 소프트 랜딩, incidents/2026-08-24)', () => {
  const grant = {
    gold: 83_662, fame: 6_535, rod: 14, boat: 3,
    dex: {
      shark: { normal: { count: 7, maxSize: 269.027, first: '2026-08-21' },
               variant: { count: 1, maxSize: null, first: null } },
    },
  };

  it('deps.relief 없으면 거부 — 로컬 dev(오프라인)에선 발급 자체가 없다', () => {
    const out = applyAction(seed(), { type: 'claimRelief', code: 'X' }, deps());
    expect(out).toEqual({ ok: false, error: 'relief-invalid' });
  });

  it('자산 병합 — 골드·명성 가산, 낚싯대·배는 둘 중 큰 값, 이벤트를 남긴다', () => {
    const s = seed({ gold: 1_000, fame: 100, rod: 3, boat: 2 });
    const out = applyAction(s, { type: 'claimRelief', code: 'RELIEF-1' }, deps({ relief: grant }));
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(84_662);
    expect(out.state.fame).toBe(6_635);
    expect(out.state.rod).toBe(14);
    expect(out.state.boat).toBe(3);           // max(2, 3)
    expect(out.events[0]).toMatchObject({
      type: 'claimRelief', payload: { code: 'RELIEF-1' },
    });
    // 도감 기록이 그대로 얹힌다 — 개체(bag)는 아니므로 instances 변경분은 없다
    expect(out.state.dex.shark?.normal).toMatchObject({ count: 7, maxSize: 269.027, first: '2026-08-21' });
    expect(out.state.dex.shark?.variant).toMatchObject({ count: 1, maxSize: null, first: null });
    expect(out.writes.instancesAdded).toEqual([]);
    expect(out.writes.records.map(r => `${r.fishId}:${r.form}`).sort()).toEqual(['shark:normal', 'shark:variant']);
  });

  it('도감 병합 — 합산이 아니라 최대값·더 이른 첫조우일을 유지한다 (기록 정합)', () => {
    const s = seed({
      dex: {
        crucian: { normal: { count: 5, maxSize: 30, first: '2026-08-01' } },
        shark: { normal: { count: 9, maxSize: null, first: null },
                 variant: { count: 2, maxSize: 280, first: '2026-08-20' } },
      },
    });
    const out = applyAction(s, { type: 'claimRelief', code: 'R' }, deps({ relief: grant }));
    if (!out.ok) throw new Error(out.error);
    // 양쪽에 있던 폼 — 큰 count, 큰 maxSize, 이른 first
    expect(out.state.dex.shark?.normal).toMatchObject({ count: 9, maxSize: 269.027, first: '2026-08-21' });
    expect(out.state.dex.shark?.variant).toMatchObject({ count: 2, maxSize: 280, first: '2026-08-20' });
    // 지원금에 없던 폼은 보존
    expect(out.state.dex.crucian?.normal).toMatchObject({ count: 5, maxSize: 30, first: '2026-08-01' });
  });

  it('배 상한 클램프 — 지원 배가 MAX_BOAT를 넘지 않는다', () => {
    const out = applyAction(seed(), { type: 'claimRelief', code: 'R' },
      deps({ relief: { ...grant, boat: 99 } }));
    if (!out.ok) throw new Error(out.error);
    expect(out.state.boat).toBe(BOATS.length);
  });
});

describe('setNickname', () => {
  it('형태가 맞으면 상태 그대로 + 이벤트만 남긴다', () => {
    const s = seed();
    const out = applyAction(s, { type: 'setNickname', nickname: '날치' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toBe(s);
    expect(out.events).toEqual([{ type: 'setNickname', payload: { nickname: '날치' } }]);
  });

  it('형태가 틀리면 bad-request — 중복 검사는 서버(DB) 몫이라 리듀서는 모른다', () => {
    expect(applyAction(seed(), { type: 'setNickname', nickname: '__' }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'setNickname', nickname: 'a' }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('dismissBaitRefund', () => {
  const receipt = { gold: 1600, items: { 'bait-rare': 3, 'bait-epic': 1 } };

  it('환불 영수증을 지운다 — 골드와 그 밖의 상태는 건드리지 않는다', () => {
    const before = seed({ gold: 1610, items: { x: 5 }, baitRefund: receipt });
    const out = applyAction(before, { type: 'dismissBaitRefund' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toEqual({ ...before, baitRefund: null });
    expect(out.events).toEqual([]);
    expect(out.result).toEqual({ type: 'none' });
  });

  it('영수증이 없으면 같은 상태를 그대로 돌려준다 (멱등)', () => {
    const before = seed();
    const out = applyAction(before, { type: 'dismissBaitRefund' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toBe(before);
    const first = applyAction(seed({ baitRefund: receipt }), { type: 'dismissBaitRefund' }, deps());
    if (!first.ok) throw new Error(first.error);
    const again = applyAction(first.state, { type: 'dismissBaitRefund' }, deps());
    if (!again.ok) throw new Error(again.error);
    expect(again.state).toBe(first.state);
  });
});

describe('catch × 아이템', () => {
  it('캐치는 아이템을 소모하지 않는다 — 수동도 방치도 보유량이 그대로다', () => {
    const items = { 'bait-rare': 3, x: 2 };
    for (const judgment of ['normal', 'perfect', 'auto'] as const) {
      const out = applyAction(seed({ items }), { type: 'catch', spot: 'pond', judgment }, deps());
      if (!out.ok) throw new Error(out.error);
      expect(out.state.items, judgment).toEqual(items);
      expect('bait' in out.events[0].payload, judgment).toBe(false);
    }
  });
});

describe('seeTutorial', () => {
  it('본 튜토리얼을 상태에 남긴다', () => {
    const out = applyAction(seed(), { type: 'seeTutorial', id: 'village' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.tutorials).toEqual(['village']);
  });

  it('이미 본 튜토리얼은 상태를 바꾸지 않는다', () => {
    const before = seed({ tutorials: ['village'] });
    const out = applyAction(before, { type: 'seeTutorial', id: 'village' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toBe(before);
  });

  it('모르는 튜토리얼은 거부한다', () => {
    expect(applyAction(seed(), { type: 'seeTutorial', id: 'nope' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'seeTutorial', id: 3 }, deps())).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('옷장 액션', () => {
  it('wearOutfit: 의상만 바꾸고 색·모자·코스튬·배 스킨은 유지한다', () => {
    const before = seed({ hats: ['cap-red'], outfits: ['vest'], look: { shirt: 2, pants: 7, outfit: 'base', hat: 'cap-red', costume: null, boatSkin: null } });
    const out = applyAction(before, { type: 'wearOutfit', outfit: 'vest' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.look).toEqual({ shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: null, boatSkin: null });
    expect(out.state.gold).toBe(before.gold);
  });

  it('wearOutfit: 기본 의상은 언제나 입고, 미보유 의상은 거부한다', () => {
    expect(applyAction(seed(), { type: 'wearOutfit', outfit: 'base' }, deps()).ok).toBe(true);
    expect(applyAction(seed(), { type: 'wearOutfit', outfit: 'nope' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'wearOutfit', outfit: 3 }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'wearOutfit', outfit: 'snowman-body' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed({ gold: 500_000 }), { type: 'wearOutfit', outfit: 'raincoat' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    const owned = applyAction(seed({ outfits: ['raincoat'] }), { type: 'wearOutfit', outfit: 'raincoat' }, deps());
    if (!owned.ok) throw new Error(owned.error);
    expect(owned.state.look.outfit).toBe('raincoat');
  });

  it('wearCostume: 코스튬만 바꾸고 색·모자·의상·배 스킨은 유지한다', () => {
    const before = seed({
      costumes: ['snowman', 'angler-champion'],
      hats: ['cap-red'], outfits: ['coat'],
      look: { shirt: 2, pants: 7, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null },
    });
    const out = applyAction(before, { type: 'wearCostume', costume: 'snowman' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.look).toEqual({ shirt: 2, pants: 7, outfit: 'coat', hat: 'cap-red', costume: 'snowman', boatSkin: null });
    expect(out.events).toEqual([{ type: 'wearCostume', payload: { costume: 'snowman' } }]);
    const champ = applyAction(out.state, { type: 'wearCostume', costume: 'angler-champion' }, deps());
    if (!champ.ok) throw new Error(champ.error);
    expect(champ.state.look.costume).toBe('angler-champion');
  });

  it('wearCostume: null로 벗으면 저장해 둔 밑모습이 그대로 돌아온다', () => {
    const before = seed({
      costumes: ['snowman'],
      look: { shirt: 6, pants: 1, outfit: 'coat', hat: 'cap-red', costume: 'snowman', boatSkin: null },
    });
    const out = applyAction(before, { type: 'wearCostume', costume: null }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.look).toEqual({ shirt: 6, pants: 1, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null });
    expect(out.events).toEqual([{ type: 'wearCostume', payload: { costume: null } }]);
  });

  it('wearCostume: 같은 코스튬 재착용은 상태 변경과 사건이 없다', () => {
    const before = seed({ costumes: ['snowman'], look: { ...newState().look, costume: 'snowman' } });
    const out = applyAction(before, { type: 'wearCostume', costume: 'snowman' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toBe(before);
    expect(out.events).toEqual([]);
  });

  it('wearCostume: 모르는 id는 bad-request, 미보유 코스튬은 costume-not-owned다', () => {
    expect(applyAction(seed(), { type: 'wearCostume', costume: 'nope' }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'wearCostume', costume: 3 }, deps())).toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed(), { type: 'wearCostume', costume: 'snowman' }, deps())).toEqual({ ok: false, error: 'costume-not-owned' });
    expect(applyAction(seed({ costumes: ['snowman'] }), { type: 'wearCostume', costume: 'snowman' }, deps()).ok).toBe(true);
  });

  it('wearBoatSkin: 보유 배 스킨 적용·해제·동일값 멱등·거부 사유를 처리한다', () => {
    const before = seed({
      boat: 3,
      boatSkins: ['angler-raft'],
      look: { shirt: 2, pants: 7, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null },
    });
    const equipped = applyAction(before, { type: 'wearBoatSkin', boatSkin: 'angler-raft' }, deps());
    if (!equipped.ok) throw new Error(equipped.error);
    expect(equipped.state.look).toEqual({
      shirt: 2, pants: 7, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: 'angler-raft',
    });
    expect(equipped.events).toEqual([{ type: 'wearBoatSkin', payload: { boatSkin: 'angler-raft' } }]);

    // 동일 값 재적용 시 무변경·무이벤트
    const same = applyAction(equipped.state, { type: 'wearBoatSkin', boatSkin: 'angler-raft' }, deps());
    if (!same.ok) throw new Error(same.error);
    expect(same.state).toBe(equipped.state);
    expect(same.events).toEqual([]);

    // null 해제
    const unequipped = applyAction(equipped.state, { type: 'wearBoatSkin', boatSkin: null }, deps());
    if (!unequipped.ok) throw new Error(unequipped.error);
    expect(unequipped.state.look.boatSkin).toBeNull();
    expect(unequipped.events).toEqual([{ type: 'wearBoatSkin', payload: { boatSkin: null } }]);

    // 거부 사유
    expect(applyAction(seed({ boat: 1 }), { type: 'wearBoatSkin', boatSkin: 'nope' }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed({ boat: 1 }), { type: 'wearBoatSkin', boatSkin: 'angler-raft' }, deps()))
      .toEqual({ ok: false, error: 'boat-skin-not-owned' });
    expect(applyAction(seed({ boat: 0, boatSkins: ['angler-raft'] }), { type: 'wearBoatSkin', boatSkin: 'angler-raft' }, deps()))
      .toEqual({ ok: false, error: 'boat-skin-requires-boat' });
  });

  it('코스튬을 입은 동안 옷·색·모자 변경은 밑값만 바꾼다', () => {
    const before = seed({ costumes: ['snowman'], hats: ['cap-red'], outfits: ['vest'], look: { ...newState().look, costume: 'snowman' } });
    const changed = applyAction(before, { type: 'changeClothes', shirt: 6, pants: 1 }, deps());
    if (!changed.ok) throw new Error(changed.error);
    expect(changed.state.look).toEqual({ shirt: 6, pants: 1, outfit: 'base', hat: null, costume: 'snowman', boatSkin: null });
    const outfitted = applyAction(changed.state, { type: 'wearOutfit', outfit: 'vest' }, deps());
    if (!outfitted.ok) throw new Error(outfitted.error);
    const hatted = applyAction(outfitted.state, { type: 'wearHat', hat: 'cap-red' }, deps());
    if (!hatted.ok) throw new Error(hatted.error);
    expect(hatted.state.look).toEqual({ shirt: 6, pants: 1, outfit: 'vest', hat: 'cap-red', costume: 'snowman', boatSkin: null });
  });

  it('buyOutfit: 골드를 가격만큼 빼고 보유 의상에 더한다 (입지는 않는다)', () => {
    const out = applyAction(seed({ gold: 120_000 }), { type: 'buyOutfit', outfit: 'vest' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(20_000);
    expect(out.state.outfits).toEqual(['vest']);
    expect(out.state.look.outfit).toBe('base');
    expect(out.events).toEqual([{ type: 'buyOutfit', payload: { outfit: 'vest', cost: 100_000 } }]);
  });

  it('buyOutfit: 골드 부족·이미 보유·이벤트 의상·없는 의상은 거부한다', () => {
    expect(applyAction(seed({ gold: 49_999 }), { type: 'buyOutfit', outfit: 'raincoat' }, deps()))
      .toEqual({ ok: false, error: 'not-enough-gold' });
    expect(applyAction(seed({ gold: 1e9, outfits: ['raincoat'] }), { type: 'buyOutfit', outfit: 'raincoat' }, deps()))
      .toEqual({ ok: false, error: 'outfit-owned' });
    expect(applyAction(seed({ gold: 1e9 }), { type: 'buyOutfit', outfit: 'snowman' }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(applyAction(seed({ gold: 1e9 }), { type: 'buyOutfit', outfit: 'base' }, deps()))
      .toEqual({ ok: false, error: 'outfit-event-only' });
    expect(applyAction(seed({ gold: 1e9 }), { type: 'buyOutfit', outfit: 'x' }, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
  });

  it('changeClothes: 팔레트 번호를 바꾸고 의상·모자는 유지한다', () => {
    const before = seed({ hats: ['cap-red'], outfits: ['coat'], look: { shirt: 0, pants: 0, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null } });
    const out = applyAction(before, { type: 'changeClothes', shirt: 6, pants: 1 }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.look).toEqual({ shirt: 6, pants: 1, outfit: 'coat', hat: 'cap-red', costume: null, boatSkin: null });
    expect(out.events).toEqual([]);
  });

  it('changeClothes: 팔레트 범위 밖이거나 정수가 아니면 거부한다', () => {
    for (const [shirt, pants] of [[12, 0], [0, 12], [-1, 0], [0, 1.5], ['1', 0]] as const) {
      expect(applyAction(seed(), { type: 'changeClothes', shirt, pants }, deps())).toEqual({ ok: false, error: 'bad-request' });
    }
  });

  it('buyHat: 골드를 가격만큼 빼고 가진 모자에 더한다 (쓰지는 않는다)', () => {
    const out = applyAction(seed({ gold: 120_000 }), { type: 'buyHat', hat: 'cap-yellow' }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(20_000);
    expect(out.state.hats).toEqual(['cap-yellow']);
    expect(out.state.look.hat).toBeNull();
    expect(out.events).toEqual([{ type: 'buyHat', payload: { hat: 'cap-yellow', cost: 100_000 } }]);
  });

  it('buyHat: 골드 부족·이미 보유·없는 모자는 거부한다', () => {
    expect(applyAction(seed({ gold: 49_999 }), { type: 'buyHat', hat: 'cap-red' }, deps())).toEqual({ ok: false, error: 'not-enough-gold' });
    expect(applyAction(seed({ gold: 1e9, hats: ['cap-red'] }), { type: 'buyHat', hat: 'cap-red' }, deps())).toEqual({ ok: false, error: 'hat-owned' });
    expect(applyAction(seed({ gold: 1e9 }), { type: 'buyHat', hat: 'x' }, deps())).toEqual({ ok: false, error: 'bad-request' });
  });

  it('wearHat: 가진 모자를 쓰고 null이면 벗는다', () => {
    const owned = seed({ hats: ['cap-black'] });
    const worn = applyAction(owned, { type: 'wearHat', hat: 'cap-black' }, deps());
    if (!worn.ok) throw new Error(worn.error);
    expect(worn.state.look.hat).toBe('cap-black');
    const off = applyAction(worn.state, { type: 'wearHat', hat: null }, deps());
    if (!off.ok) throw new Error(off.error);
    expect(off.state.look.hat).toBeNull();
  });

  it('wearHat: 갖지 않은 모자와 없는 id는 거부한다', () => {
    expect(applyAction(seed(), { type: 'wearHat', hat: 'cap-black' }, deps())).toEqual({ ok: false, error: 'hat-not-owned' });
    expect(applyAction(seed(), { type: 'wearHat', hat: 'nope' }, deps())).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('catch — 슬롯 효과 기록', () => {
  const now = '2026-08-22T03:00:00.000Z';
  const later = '2026-08-22T04:00:00.000Z';
  const slots = (endsAt: string): GameState['slots'] => ({
    lunch: { id: 'cook-lunch-bite', endsAt }, bait: { id: 'cook-bait-mutation', endsAt },
  });

  it('방치 캐치 이벤트에는 도시락, 수동 캐치 이벤트에는 미끼 id를 남긴다', () => {
    const auto = applyAction(seed({ boat: 5, slots: slots(later) }), { type: 'catch', spot: 'pond', judgment: 'auto' }, deps());
    if (!auto.ok) throw new Error(auto.error);
    expect(auto.events[0].payload).toMatchObject({ lunch: 'cook-lunch-bite' });
    expect(auto.events[0].payload).not.toHaveProperty('bait');
    const manual = applyAction(seed({ boat: 5, slots: slots(later) }), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!manual.ok) throw new Error(manual.error);
    expect(manual.events[0].payload).toMatchObject({ bait: 'cook-bait-mutation' });
    expect(manual.events[0].payload).not.toHaveProperty('lunch');
  });
  it('슬롯이 비었거나 끝났으면 키를 넣지 않는다', () => {
    for (const s of [seed(), seed({ slots: slots(now) })]) {
      const out = applyAction(s, { type: 'catch', spot: 'pond', judgment: 'auto' }, deps());
      if (!out.ok) throw new Error(out.error);
      expect(out.events[0].payload).not.toHaveProperty('lunch');
      expect(out.events[0].payload).not.toHaveProperty('bait');
    }
  });
});

describe('토글식 자동 잠금 — 액션·포획·가방 초과 연동', () => {
  it('setAutoLockOnCatch — 토글만 바꾸고 이벤트 없음, 기존 가방에는 즉시 적용하지 않는다', () => {
    const bag = [mkInst('a', 'carp')];
    const on = applyAction(seed({ bag }), { type: 'setAutoLockOnCatch', on: true }, deps());
    if (!on.ok) throw new Error(on.error);
    expect(on.state.autoLockOnCatch).toBe(true);
    expect(on.state.bag[0].locked).toBe(false);
    expect(on.state.autoLockedIds).toEqual({});
    expect(on.events).toEqual([]);
    expect(on.writes.instancesLocked).toEqual([]);

    const off = applyAction(on.state, { type: 'setAutoLockOnCatch', on: false }, deps());
    if (!off.ok) throw new Error(off.error);
    expect(off.state.autoLockOnCatch).toBe(false);
    expect(off.events).toEqual([]);

    expect(applyAction(seed(), { type: 'setAutoLockOnCatch', on: 'yes' } as never, deps()))
      .toEqual({ ok: false, error: 'bad-request' });
  });

  it('catch — autoLockOnCatch 켜짐이면 더 큰 개체 포획 시 자동 잠금 교체, 수동 잠금은 보호한다', () => {
    const d = deps();
    // 첫 캐치: rng()=0 으로 결정적 추첨
    const first = applyAction(seed({ autoLockOnCatch: true }), { type: 'catch', spot: 'pond', judgment: 'normal' }, d);
    if (!first.ok) throw new Error(first.error);
    const firstFish = first.state.bag[0];
    expect(firstFish.locked).toBe(true);
    expect(first.writes.instancesAdded[0].inst.locked).toBe(true);
    expect(first.state.autoLockedIds[`${firstFish.fishId}|${firstFish.form}`]).toBe(firstFish.uid);

    // 기존 자동 잠금 개체를 아주 작게(1cm) 두고 다시 같은 어종·폼을 잡으면 교체된다
    const tiny = { ...firstFish, size: 1 };
    const withTiny = { ...first.state, bag: [tiny] };
    const second = applyAction(withTiny, { type: 'catch', spot: 'pond', judgment: 'normal' }, d);
    if (!second.ok) throw new Error(second.error);
    const newInst = second.state.bag.find(i => i.uid !== tiny.uid)!;
    expect(newInst.locked).toBe(true);
    expect(second.state.bag.find(i => i.uid === tiny.uid)?.locked).toBe(false);
    expect(second.writes.instancesLocked).toEqual([{ uid: tiny.uid, locked: false }]);
    expect(second.state.autoLockedIds[`${newInst.fishId}|${newInst.form}`]).toBe(newInst.uid);

    // 수동 승격(setLocked true) 후에는 더 큰 개체가 와도 기존 수동 잠금이 유지된다
    const promoted = applyAction(withTiny, { type: 'setLocked', uids: [tiny.uid], locked: true }, d);
    if (!promoted.ok) throw new Error(promoted.error);
    expect(promoted.state.autoLockedIds).toEqual({});
    const third = applyAction(promoted.state, { type: 'catch', spot: 'pond', judgment: 'normal' }, d);
    if (!third.ok) throw new Error(third.error);
    expect(third.state.bag.find(i => i.uid === tiny.uid)?.locked).toBe(true);
    expect(third.state.bag.find(i => i.uid !== tiny.uid)?.locked).toBe(true);
    expect(third.writes.instancesLocked).toEqual([]);
  });

  it('catch — 가방 초과 시 토글식 자동 잠금이 먼저 적용되어 새 개체는 보호되고 해제된 기존 자동 잠금 개체가 초과 후보가 된다', () => {
    // 첫 캐치가 잡을 어종/폼을 미리 확인
    const probe = applyAction(seed(), { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!probe.ok) throw new Error(probe.error);
    const target = probe.state.bag[0];

    // 가방 60칸을 모두 잠긴 고등급(carp) 59마리 + 자동 잠금된 target(크기 1cm) 1마리로 채운다
    const prevAuto = { ...mkInst('prev-auto', target.fishId, target.form), size: 1, locked: true };
    const fillers = Array.from({ length: WALK_BAG_CAP - 1 }, (_, i) => ({ ...mkInst(`f${i}`, 'carp'), size: 50, locked: true }));
    const full = seed({
      autoLockOnCatch: true,
      bag: [prevAuto, ...fillers],
      autoLockedIds: { [`${target.fishId}|${target.form}`]: prevAuto.uid },
    });

    const out = applyAction(full, { type: 'catch', spot: 'pond', judgment: 'normal' }, deps());
    if (!out.ok) throw new Error(out.error);
    // 새 개체는 자동 잠금으로 가방에 남고, 방금 해제된 prevAuto가 초과 방생된다
    const added = out.state.bag.find(i => i.uid === (out.result.type === 'catch' ? out.result.uid : ''))!;
    expect(added).toBeDefined();
    expect(added.locked).toBe(true);
    expect(out.state.bag.some(i => i.uid === prevAuto.uid)).toBe(false);
    expect(out.writes.instancesRemoved).toEqual([prevAuto.uid]);
    // 초과 제거된 개체는 instancesLocked에 중복 포함되지 않는다
    expect(out.writes.instancesLocked).toEqual([]);
    expect(out.result.type === 'catch' && out.result.released.map(r => r.uid)).toEqual([prevAuto.uid]);
  });

  it('extractEnergy — 기운 추출로 가방에서 빠진 개체는 autoLockedIds에서 정리된다', () => {
    const inst = { ...mkInst('ex-1', 'carp'), locked: false };
    const st = seed({
      boat: 5,
      location: { kind: 'base', id: 'home' },
      bag: [inst],
      autoLockedIds: { 'carp|normal': inst.uid },
    });
    const out = applyAction(st, { type: 'extractEnergy', uids: [inst.uid] }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.autoLockedIds).toEqual({});
  });

  it('extractEnergy — 가공 플랜트선이면 바다에서도 추출되고 비플랜트선 바다와 게스트는 거부한다', () => {
    const commonFish = FISH.find(f => f.rarity === 'common')!;
    const inst = { ...mkInst('ex-sea', commonFish.id), locked: false };
    const sea = { kind: 'region', id: 'world' } as const;
    expect(applyAction(seed({ boat: AUTO_ENERGY_BOAT - 1, location: sea, bag: [inst] }), { type: 'extractEnergy', uids: [inst.uid] }, deps()))
      .toEqual({ ok: false, error: 'not-at-sale-base' });
    expect(applyAction(seed({ boat: AUTO_ENERGY_BOAT, location: sea, bag: [inst] }), { type: 'extractEnergy', uids: [inst.uid] }, deps({ guest: true })))
      .toEqual({ ok: false, error: 'account-only' });
    const out = applyAction(seed({ boat: AUTO_ENERGY_BOAT, location: sea, bag: [inst] }), { type: 'extractEnergy', uids: [inst.uid] }, deps());
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag).toEqual([]);
    expect(out.state.items[ENERGY_ITEM_IDS.common]).toBe(10);
  });
});

describe('라이브 이벤트 구역 전환 및 정산 액션', () => {
  it('enterEventZone은 게스트와 비활성 이벤트를 거부하고 활성 시 championship 구역으로 이동한다', () => {
    expect(applyAction(seed(), { type: 'enterEventZone' }, deps({ guest: true })))
      .toEqual({ ok: false, error: 'account-only' });
    expect(applyAction(seed(), { type: 'enterEventZone' }, deps()))
      .toEqual({ ok: false, error: 'event-inactive' });

    const entered = applyAction(
      seed({ boat: 0 }),
      { type: 'enterEventZone', eventId: 'evt-2' },
      deps({ event: { championshipActive: true } }),
    );
    if (!entered.ok) throw new Error(entered.error);
    expect(entered.state.location).toEqual({ kind: 'region', id: 'championship' });
    expect(entered.state.eventReturn).toEqual({ kind: 'region', id: 'village' });
    expect(entered.events).toEqual([{ type: 'enterEventZone', payload: { eventId: 'evt-2' } }]);

    const left = applyAction(entered.state, { type: 'leaveEventZone' }, deps());
    if (!left.ok) throw new Error(left.error);
    expect(left.state.location).toEqual({ kind: 'region', id: 'village' });
    expect(left.state.eventReturn).toBeNull();
  });

  it('이벤트 구역 입장 전 장소를 기억했다가 퇴장 시 그 장소로 돌아가고 기억을 비운다', () => {
    const entered = applyAction(
      seed({ boat: 3, location: { kind: 'region', id: 'world' } }),
      { type: 'enterEventZone' },
      deps({ event: { championshipActive: true } }),
    );
    if (!entered.ok) throw new Error(entered.error);
    expect(entered.state.eventReturn).toEqual({ kind: 'region', id: 'world' });

    // 이미 이벤트 구역이면 다시 눌러도 입장 전 장소를 덮어쓰지 않는다
    const again = applyAction(
      entered.state,
      { type: 'enterEventZone' },
      deps({ event: { championshipActive: true } }),
    );
    if (!again.ok) throw new Error(again.error);
    expect(again.state.eventReturn).toEqual({ kind: 'region', id: 'world' });

    const left = applyAction(again.state, { type: 'leaveEventZone' }, deps());
    if (!left.ok) throw new Error(left.error);
    expect(left.state.location).toEqual({ kind: 'region', id: 'world' });
    expect(left.state.eventReturn).toBeNull();
    expect(left.events).toEqual([{ type: 'leaveEventZone', payload: { to: 'world' } }]);
  });

  it('거점에서 들어갔으면 그 거점으로 돌아온다', () => {
    const entered = applyAction(
      seed({ boat: 3, location: { kind: 'base', id: 'manila' } }),
      { type: 'enterEventZone' },
      deps({ event: { championshipActive: true } }),
    );
    if (!entered.ok) throw new Error(entered.error);
    const left = applyAction(entered.state, { type: 'leaveEventZone' }, deps());
    if (!left.ok) throw new Error(left.error);
    expect(left.state.location).toEqual({ kind: 'base', id: 'manila' });
    expect(left.state.eventReturn).toBeNull();
  });

  it('기억한 장소가 없거나 쓸 수 없으면 배 단계에 따라 고향 항구·집으로 돌아간다', () => {
    const harbor = applyAction(
      seed({ boat: 1, location: { kind: 'region', id: 'championship' } }),
      { type: 'leaveEventZone' }, deps(),
    );
    if (!harbor.ok) throw new Error(harbor.error);
    expect(harbor.state.location).toEqual({ kind: 'base', id: 'harbor' });

    const home = applyAction(
      seed({ boat: 0, location: { kind: 'region', id: 'championship' } }),
      { type: 'leaveEventZone' }, deps(),
    );
    if (!home.ok) throw new Error(home.error);
    expect(home.state.location).toEqual({ kind: 'base', id: 'home' });

    const bad = applyAction(
      seed({
        boat: 1,
        location: { kind: 'region', id: 'championship' },
        eventReturn: { kind: 'region', id: 'championship' },
      }),
      { type: 'leaveEventZone' }, deps(),
    );
    if (!bad.ok) throw new Error(bad.error);
    expect(bad.state.location).toEqual({ kind: 'base', id: 'harbor' });
    expect(bad.state.eventReturn).toBeNull();
  });

  it('settleEventReward는 미정산 보상이 없으면 거부하고, 주입된 골드·명성을 더한다', () => {
    expect(applyAction(seed(), { type: 'settleEventReward' }, deps({ guest: true })))
      .toEqual({ ok: false, error: 'account-only' });
    expect(applyAction(seed(), { type: 'settleEventReward' }, deps()))
      .toEqual({ ok: false, error: 'event-nothing-to-settle' });

    const out = applyAction(
      seed({ gold: 100, fame: 10 }),
      { type: 'settleEventReward', eventId: 'evt-2' },
      deps({ event: { championshipActive: true, settle: { eventId: 'evt-2', gold: 250, fame: 12 } } }),
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(350);
    expect(out.state.fame).toBe(22);
    expect(out.result).toEqual({ type: 'eventSettle', eventId: 'evt-2', gold: 250, fame: 12 });
  });
});
