// 방치 결과 보고 — 비운 사이의 행동 기록을 요약하고, 보여 줄지와 다음 조언을 판정한다
import { describe, expect, it } from 'vitest';
import { FAME_ROD_THRESHOLDS } from '../content/achievements';
import type { SpotId } from '../content/spots';
import { AWAY_SETTLE_EVENT_TYPE, awayReportDue, awayTips, awayWindow, mergeAwaySummaries, summarizeAway } from './away';
import type { AwayEvent, AwaySummary } from './away';
import { BOATS, FISH, MAX_BOAT, RARITY, newState, powerReqOf } from './logic';
import { powerOfLevel } from './stats';

const T0 = '2026-11-05T00:00:00.000Z';
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const HOUR = 3_600_000;
const W = { from: T0, to: at(120), awayMs: 2 * HOUR };

const catchAt = (min: number, fishId: string, over: Record<string, unknown> = {}): AwayEvent => ({
  type: 'catch', at: at(min),
  payload: { uid: `u${min}`, fishId, form: 'normal', size: 10, judgment: 'auto', spot: 'sea', isNew: false, ...over },
});
const fish = (id: string) => FISH.find(f => f.id === id)!;

describe('awayReportDue', () => {
  it('5분 이상 비웠을 때만 결과 카드를 띄운다', () => {
    expect(awayReportDue(5 * 60_000 - 1)).toBe(false);
    expect(awayReportDue(5 * 60_000)).toBe(true);
  });
});

describe('awayWindow', () => {
  it('지금에서 비운 시간만큼 거슬러 올라간 기간이다', () => {
    expect(awayWindow(2 * HOUR, at(120))).toEqual(W);
  });

  it('기간은 행동 기록 보관 기간(7일)을 넘지 않는다', () => {
    const w = awayWindow(30 * 24 * HOUR, at(120))!;
    expect(w.awayMs).toBe(7 * 24 * HOUR);
    expect(Date.parse(w.to) - Date.parse(w.from)).toBe(7 * 24 * HOUR);
  });

  it('0 이하나 숫자가 아닌 값은 기간이 없다', () => {
    expect(awayWindow(0, T0)).toBeNull();
    expect(awayWindow(-5, T0)).toBeNull();
    expect(awayWindow(Number.NaN, T0)).toBeNull();
  });
});

describe('summarizeAway', () => {
  it('행동 기록이 없으면 모든 값이 0이고 가방은 차지 않았다', () => {
    const s = summarizeAway([], W);
    expect(s).toMatchObject({
      catches: 0, value: 0, fame: 0, perHour: { catches: 0, value: 0, fame: 0 },
      variants: { count: 0, share: 0 }, newFish: [], released: { count: 0, value: 0 },
      bagFullAfterMs: null, spot: null,
    });
    expect(s.grades.every(g => g.count === 0 && g.share === 0)).toBe(true);
  });

  it('잡은 수·판매 가치·명성과 시간당 효율을 센다', () => {
    const events = [
      catchAt(1, 'mackerel'), catchAt(2, 'mackerel'), catchAt(3, 'seabream'),
      catchAt(4, 'mackerel', { form: 'variant' }),
    ];
    const s = summarizeAway(events, W);
    const m = fish('mackerel'), b = fish('seabream');
    expect(s.catches).toBe(4);
    expect(s.value).toBe(m.price * 2 + b.price + m.price * 2);
    expect(s.fame).toBe(RARITY.common.fame * 3 + RARITY.rare.fame);
    expect(s.perHour).toEqual({ catches: 2, value: s.value / 2, fame: s.fame / 2 });
  });

  it('등급별 수와 비율, 돌연변이 수와 비율을 센다', () => {
    const events = [catchAt(1, 'mackerel'), catchAt(2, 'mackerel', { form: 'variant' }), catchAt(3, 'seabream'), catchAt(4, 'hairtail')];
    const s = summarizeAway(events, W);
    expect(s.grades.map(g => g.rarity)).toEqual(['common', 'rare', 'epic', 'legendary']);
    expect(s.grades.find(g => g.rarity === 'common')).toEqual({ rarity: 'common', count: 3, share: 0.75 });
    expect(s.grades.find(g => g.rarity === 'rare')).toEqual({ rarity: 'rare', count: 1, share: 0.25 });
    expect(s.variants).toEqual({ count: 1, share: 0.25 });
  });

  it('새 도감은 폼별 한 줄이고 그 폼의 기간 내 가장 큰 크기를 붙인다', () => {
    const events = [
      catchAt(1, 'seabream', { isNew: true, size: 30 }), catchAt(2, 'seabream', { size: 45 }),
      catchAt(3, 'mackerel', { form: 'variant', isNew: true, size: 20 }), catchAt(4, 'mackerel', { size: 99 }),
    ];
    expect(summarizeAway(events, W).newFish).toEqual([
      { fishId: 'seabream', form: 'normal', rarity: 'rare', maxSize: 45 },
      { fishId: 'mackerel', form: 'variant', rarity: 'common', maxSize: 20 },
    ]);
  });

  it('첫 자동 방생 시각이 가방이 찬 시각이고, 방생한 수와 가치를 센다', () => {
    const events: AwayEvent[] = [
      catchAt(1, 'mackerel'),
      { type: 'autoRelease', at: at(92), payload: { uids: ['x1'], reason: 'bag-full', fish: [{ uid: 'x1', fishId: 'mackerel', form: 'normal' }] } },
      { type: 'autoRelease', at: at(95), payload: { uids: ['x2'], reason: 'bag-full', fish: [{ uid: 'x2', fishId: 'seabream', form: 'variant' }] } },
    ];
    const s = summarizeAway(events, W);
    expect(s.bagFullAfterMs).toBe(92 * 60_000);
    expect(s.released).toEqual({ count: 2, value: fish('mackerel').price + fish('seabream').price * 2 });
  });

  it('어종 정보가 없는 예전 자동 방생은 수만 센다', () => {
    const s = summarizeAway([{ type: 'autoRelease', at: at(5), payload: { uids: ['a', 'b'], reason: 'bag-full' } }], W);
    expect(s.released).toEqual({ count: 2, value: 0 });
    expect(s.bagFullAfterMs).toBe(5 * 60_000);
  });

  it('가장 많이 잡은 수역을 고른다', () => {
    const events = [catchAt(1, 'mackerel'), catchAt(2, 'mackerel', { spot: 'deep' }), catchAt(3, 'mackerel', { spot: 'deep' })];
    expect(summarizeAway(events, W).spot).toBe('deep');
  });

  it('도감에 없는 어종의 캐치는 세지 않는다', () => {
    expect(summarizeAway([catchAt(1, 'no-such-fish')], W).catches).toBe(0);
  });

  it('경품 경쟁 구역(championship)의 이벤트 포획은 방치 결과 보고에서 명시적으로 제외한다', () => {
    const events: AwayEvent[] = [
      catchAt(1, 'mackerel'),
      { type: 'catch', at: at(2), payload: { mode: 'event', spot: 'championship', fishId: 'event-glaaki', form: 'normal', score: 400 } },
      { type: 'eventCatch', at: at(3), payload: { spot: 'championship', fishId: 'event-boxfish', form: 'normal', score: 10 } },
    ];
    const s = summarizeAway(events, W);
    expect(s.catches).toBe(1);
    expect(s.spot).toBe('sea');
  });

  it('압축 요약 이벤트(awaySettle)와 실시간 이벤트를 함께 합산하고 첫 가방 초과 시각을 구한다', () => {
    const m = fish('mackerel');
    const b = fish('seabream');
    const events: AwayEvent[] = [
      catchAt(2, 'mackerel', { isNew: true, size: 15 }),
      {
        type: AWAY_SETTLE_EVENT_TYPE,
        at: at(120),
        payload: {
          spot: 'sea',
          from: at(5),
          to: at(120),
          awayMs: 115 * 60_000,
          catches: 10,
          value: m.price * 8 + b.price * 2,
          fame: RARITY.common.fame * 8 + RARITY.rare.fame * 2,
          grades: { common: 8, rare: 2, epic: 0, legendary: 0 },
          variants: 1,
          newFish: [
            { fishId: 'mackerel', form: 'normal', rarity: 'common', maxSize: 28 },
            { fishId: 'seabream', form: 'normal', rarity: 'rare', maxSize: 33 },
          ],
          released: { count: 4, value: m.price * 4 },
          extracted: { count: 1, energy: { common: 10, rare: 0, epic: 0, legendary: 0 } },
          bagFullAt: at(40),
        },
      },
    ];
    const s = summarizeAway(events, W);
    expect(s.catches).toBe(11);
    expect(s.value).toBe(m.price * 9 + b.price * 2);
    expect(s.fame).toBe(RARITY.common.fame * 9 + RARITY.rare.fame * 2);
    expect(s.variants).toEqual({ count: 1, share: 1 / 11 });
    expect(s.newFish).toEqual([
      { fishId: 'mackerel', form: 'normal', rarity: 'common', maxSize: 28 },
      { fishId: 'seabream', form: 'normal', rarity: 'rare', maxSize: 33 },
    ]);
    expect(s.released).toEqual({ count: 4, value: m.price * 4 });
    expect(s.extracted).toEqual({ count: 1, energy: { common: 10, rare: 0, epic: 0, legendary: 0 } });
    expect(s.bagFullAfterMs).toBe(40 * 60_000);
    expect(s.spot).toBe('sea');
  });
});

describe('awayTips', () => {
  const state = (fame: number, boat: number, rod = 1) => ({ ...newState(), fame, boat, rod });

  it('가방이 찼으면 찬 시각을 담아 판매를 권한다', () => {
    const s = { ...summarizeAway([], W), bagFullAfterMs: 92 * 60_000 };
    expect(awayTips(s, state(0, MAX_BOAT))).toEqual([{ kind: 'sell', fullAfterMs: 92 * 60_000 }]);
  });

  it('다음 배의 명성 조건까지 남은 양과 지금 속도의 예상 시간을 준다', () => {
    const s = { ...summarizeAway([], W), fame: 1000 }; // 2시간에 1000 → 시간당 500
    const next = BOATS[1];
    expect(awayTips(s, state(next.fameReq - 250, 1))).toEqual([
      { kind: 'fame', boat: next.tier, left: 250, etaMs: HOUR / 2 },
    ]);
  });

  it('이번에 명성을 얻지 못했으면 예상 시간 없이 남은 양만 준다', () => {
    const s = summarizeAway([], W);
    expect(awayTips(s, state(0, 1))).toEqual([{ kind: 'fame', boat: BOATS[1].tier, left: BOATS[1].fameReq, etaMs: null }]);
  });

  it('다음 배의 명성을 이미 채웠거나 마지막 배를 가졌으면 명성 조언은 없다', () => {
    const s = { ...summarizeAway([], W), fame: 100 };
    expect(awayTips(s, state(BOATS[1].fameReq, 1))).toEqual([]);
    expect(awayTips(s, state(0, BOATS.length))).toEqual([]);
  });

  it('방치한 해역의 요구 파워에 낚싯대 총 파워가 못 미치면 파워 미달 조언을 넣는다', () => {
    const req = powerReqOf('sea');
    const s = { ...summarizeAway([], W), spot: 'sea' as const };
    expect(awayTips(s, state(0, MAX_BOAT, 5))).toEqual([
      { kind: 'underpowered', power: powerOfLevel(5), req },
    ]);
  });

  it('낚싯대 기본 파워와 명성 가산 합이 해역 요구 파워 이상이면 파워 미달 조언을 넣지 않는다', () => {
    const req = powerReqOf('svalbard');
    const s = { ...summarizeAway([], W), spot: 'svalbard' as const };
    // 69레벨 기본 파워(350)만으로는 스발바르 요구 파워(355)에 미달한다
    expect(awayTips(s, state(0, MAX_BOAT, 69))).toEqual([
      { kind: 'underpowered', power: 350, req },
    ]);
    // 명성 1단계 가산(+5)으로 합산 355가 되어 요구 파워를 충족하면 조언을 뺀다
    expect(awayTips(s, state(FAME_ROD_THRESHOLDS[0], MAX_BOAT, 69))).toEqual([]);
    // 기본 파워만으로 요구 파워를 넘겨도 조언을 뺀다
    expect(awayTips(s, state(0, MAX_BOAT, 71))).toEqual([]);
  });

  it('방치 해역이 없거나 요구 파워가 없는 해역이면 파워 미달 조언을 넣지 않는다', () => {
    const noSpot = { ...summarizeAway([], W), spot: null };
    expect(awayTips(noSpot, state(0, MAX_BOAT, 1))).toEqual([]);

    const noReqSpot = { ...summarizeAway([], W), spot: 'unknown-spot' as SpotId };
    expect(awayTips(noReqSpot, state(0, MAX_BOAT, 1))).toEqual([]);
  });

  it('조언이 여럿이면 판매, 파워 미달, 다음 배 명성 순으로 반환한다', () => {
    const next = BOATS[1];
    const s = {
      ...summarizeAway([], W),
      spot: 'sea' as const,
      bagFullAfterMs: 30 * 60_000,
      fame: 1000,
    };
    expect(awayTips(s, state(next.fameReq - 250, 1, 1))).toEqual([
      { kind: 'sell', fullAfterMs: 30 * 60_000 },
      { kind: 'underpowered', power: powerOfLevel(1), req: powerReqOf('sea') },
      { kind: 'fame', boat: next.tier, left: 250, etaMs: HOUR / 2 },
    ]);
  });
});

describe('mergeAwaySummaries', () => {
  it('한쪽이 비어 있으면 다른 쪽을 반환하고 둘 다 없으면 undefined를 반환한다', () => {
    const base = summarizeAway([catchAt(1, 'mackerel')], W);
    expect(mergeAwaySummaries(undefined, undefined)).toBeUndefined();
    expect(mergeAwaySummaries(null, undefined)).toBeUndefined();
    expect(mergeAwaySummaries(null, base)).toEqual(base);
    expect(mergeAwaySummaries(base, undefined)).toEqual(base);
  });

  it('두 슬라이스를 합산하고 newFish 최대 크기·최초 가방 초과 시각·시간당 효율을 보존한다', () => {
    const s1: AwaySummary = {
      ...summarizeAway(
        [
          catchAt(10, 'mackerel', { isNew: true, size: 18 }),
          catchAt(20, 'seabream', { form: 'variant', isNew: true, size: 30 }),
        ],
        { from: T0, to: at(60), awayMs: HOUR },
      ),
      released: { count: 2, value: 100 },
      extracted: { count: 1, energy: { common: 10, rare: 0, epic: 0, legendary: 0 } },
      bagFullAfterMs: null,
    };
    const s2: AwaySummary = {
      ...summarizeAway(
        [
          catchAt(70, 'mackerel', { isNew: true, size: 25 }),
          catchAt(80, 'hairtail', { isNew: true, size: 60 }),
        ],
        { from: at(60), to: at(120), awayMs: HOUR },
      ),
      released: { count: 3, value: 250 },
      extracted: { count: 2, energy: { common: 5, rare: 20, epic: 0, legendary: 0 } },
      bagFullAfterMs: 15 * 60_000,
    };

    const merged = mergeAwaySummaries(s1, s2)!;
    expect(merged.from).toBe(T0);
    expect(merged.to).toBe(at(120));
    expect(merged.awayMs).toBe(2 * HOUR);
    expect(merged.catches).toBe(4);
    expect(merged.value).toBe(s1.value + s2.value);
    expect(merged.fame).toBe(s1.fame + s2.fame);
    expect(merged.perHour).toEqual({
      catches: 2,
      value: (s1.value + s2.value) / 2,
      fame: (s1.fame + s2.fame) / 2,
    });
    expect(merged.variants).toEqual({ count: 1, share: 0.25 });
    expect(merged.newFish).toEqual([
      { fishId: 'mackerel', form: 'normal', rarity: 'common', maxSize: 25 },
      { fishId: 'seabream', form: 'variant', rarity: 'rare', maxSize: 30 },
      { fishId: 'hairtail', form: 'normal', rarity: 'common', maxSize: 60 },
    ]);
    expect(merged.released).toEqual({ count: 5, value: 350 });
    expect(merged.extracted).toEqual({
      count: 3,
      energy: { common: 15, rare: 20, epic: 0, legendary: 0 },
    });
    // 두 번째 슬라이스 시작(60분) + 15분 = 전체 구간 시작 기준 75분
    expect(merged.bagFullAfterMs).toBe(75 * 60_000);
    expect(merged.spot).toBe('sea');

    // 앞 슬라이스에 이미 가방 초과가 있으면 더 이른 시점을 보존한다
    const earlier = mergeAwaySummaries({ ...s1, bagFullAfterMs: 20 * 60_000 }, s2)!;
    expect(earlier.bagFullAfterMs).toBe(20 * 60_000);
  });

  it('앞 슬라이스에서 새 도감으로 등록된 어종이 뒤 슬라이스에서 더 큰 크기로 잡히면 newFish.maxSize가 갱신된다', () => {
    const s1 = summarizeAway(
      [catchAt(10, 'mackerel', { isNew: true, size: 18 })],
      { from: T0, to: at(60), awayMs: HOUR },
    );
    const s2 = summarizeAway(
      [catchAt(70, 'mackerel', { isNew: false, size: 34 })],
      { from: at(60), to: at(120), awayMs: HOUR },
    );
    const merged = mergeAwaySummaries(s1, s2)!;
    expect(merged.newFish).toEqual([
      { fishId: 'mackerel', form: 'normal', rarity: 'common', maxSize: 34 },
    ]);
    expect(merged.maxSizes).toEqual({ 'mackerel:normal': 34 });
  });
});
