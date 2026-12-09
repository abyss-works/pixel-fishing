import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVENT2_SETTLEMENT_RATES, EVENT_FISH } from '../../../game/content/eventFish';
import { fishById } from '../../../game/content/fish';
import { DEFAULT_LOOK } from '../../../game/content/wardrobe';
import { newState } from '../../../game/rules/logic';
import type {
  EventChampionshipState,
  EventDexSnapshot,
  EventDrawState,
  EventPersonalReveal,
  EventTrioState,
  EventsSnapshot,
  LiveEventSummary,
} from '../../../platform/api';
import {
  eventLifecycleStatus,
  formatDrawRewardLabel,
  formatFishHabitat,
  getRevealedEventIdsSnapshot,
  hasActiveEvents,
  hasEventsAlert,
  isEventLiveNow,
  isEventResultRevealed,
  markEventResultRevealed,
  partitionEventList,
  remainingDaysText,
  resetRevealedEventsForTest,
  selectEndedSettleableChampionshipId,
  selectEventChampionshipView,
  selectEventDrawView,
  selectEventList,
  selectEventTrioView,
  selectUnrevealedEventIds,
  subscribeRevealedEvents,
  summarizePersonalReveal,
  toDrawRewardSpecs,
} from './events';

const NOW = '2026-12-01T12:00:00.000Z';

const EMPTY_DEX: EventDexSnapshot = { counts: {}, appearances: {} };

const EV_TRIO: LiveEventSummary = {
  id: 'ev-trio',
  kind: 'trio',
  title: '삼총사를 낚아라',
  description: '세 마리를 모두 낚으면 자동 응모돼요.',
  startsAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2026-12-06T12:00:00.000Z',
  active: true,
  config: {},
};

const EV_CHAMP: LiveEventSummary = {
  id: 'ev-champ',
  kind: 'championship',
  title: '강태공 선수권 대회',
  description: '분지 호수에서 실력을 겨루세요.',
  startsAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2026-12-10T12:00:00.000Z',
  active: true,
  config: {},
};

const EV_DRAW: LiveEventSummary = {
  id: 'ev-draw',
  kind: 'draw',
  title: '천하제일 행운왕',
  description: '매일 운세 점수를 모아요.',
  startsAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2026-12-06T12:00:00.000Z',
  active: true,
  config: {},
};

const ENDED_TRIO: LiveEventSummary = { ...EV_TRIO, endsAt: '2026-11-30T21:00:00.000Z', active: false };
const ENDED_CHAMP: LiveEventSummary = { ...EV_CHAMP, endsAt: '2026-11-30T21:00:00.000Z', active: false };
const ENDED_DRAW: LiveEventSummary = { ...EV_DRAW, endsAt: '2026-11-30T21:00:00.000Z', active: false };

const TRIO_STATE: EventTrioState = {
  eventId: 'ev-trio',
  slots: [
    { fishId: 'mackerel', form: 'normal', completed: true, completedAt: NOW },
    { fishId: 'squid', form: 'normal', completed: false, completedAt: null },
    { fishId: 'sailfish', form: 'normal', completed: false, completedAt: null },
  ],
  completedAt: null,
  claimedAt: null,
  won: false,
  myDrawReward: null,
};

const CHAMP_STATE: EventChampionshipState = {
  eventId: 'ev-champ',
  score: 430,
  bestFishId: 'event-glaaki',
  bestFishScore: 400,
  catches: 5,
  dex: { 'event-glaaki': { normal: 1, variant: 0 } },
  hatsGranted: [],
  pendingGold: 1200,
  pendingFame: 8,
  rank: 5,
  participantCount: 18,
  top: [
    { rank: 1, userId: 'u1', nickname: '일등', score: 2000, me: false },
    { rank: 2, userId: 'u2', nickname: '이등', score: 1500, me: false },
    { rank: 3, userId: 'u3', nickname: '삼등', score: 1000, me: false },
    { rank: 4, userId: 'u4', nickname: '사등', score: 700, me: false },
  ],
};

const DRAW_STATE: EventDrawState = {
  eventId: 'ev-draw',
  totalScore: 185,
  attendedDays: 2,
  days: [
    { day: '2026-12-01', kind: 'grand-catch', index: 5, score: 97 },
    { day: '2026-12-02', kind: 'fish', index: 5, score: 88 },
    { day: '2026-12-03', kind: null, index: null, score: null },
  ],
  rank: 3,
  top: [
    { rank: 1, userId: 'u1', nickname: '운빨왕', score: 290, me: false },
    { rank: 2, userId: 'u2', nickname: '행운아', score: 240, me: false },
    { rank: 3, userId: 'me', nickname: '나야나', score: 185, me: true },
  ],
  won: false,
  myDrawReward: null,
};

const SNAP: EventsSnapshot = {
  now: NOW,
  events: [EV_TRIO, EV_CHAMP, EV_DRAW],
  trioById: { 'ev-trio': TRIO_STATE },
  championshipById: { 'ev-champ': CHAMP_STATE },
  drawById: { 'ev-draw': DRAW_STATE },
  eventDex: EMPTY_DEX,
};

function stubMemoryStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  return store;
}

describe('events 모델 셀렉터', () => {
  afterEach(() => {
    resetRevealedEventsForTest();
    vi.unstubAllGlobals();
  });

  it('남은 일수 문구를 올바르게 만든다', () => {
    expect(remainingDaysText('2026-12-06T12:00:00.000Z', NOW)).toBe('5일 남음');
    expect(remainingDaysText('2026-12-01T10:00:00.000Z', NOW)).toBe('오늘 마감');
  });

  it('formatDrawRewardLabel은 보상 6종을 한글 이름으로 변환한다', () => {
    expect(formatDrawRewardLabel(null)).toBeNull();
    expect(formatDrawRewardLabel({ kind: 'none', id: null, qty: 0, gold: 0 })).toBeNull();
    expect(formatDrawRewardLabel({ kind: 'none', id: null, qty: 0, gold: -100 })).toBeNull();
    expect(formatDrawRewardLabel({ kind: 'none', id: null, qty: 0, gold: 5000 })).toBe('5,000G');
    expect(formatDrawRewardLabel({ kind: 'gold', id: null, qty: 0, gold: 50000 })).toBe('50,000G');
    expect(formatDrawRewardLabel({ kind: 'item', id: 'luck-small', qty: 3, gold: 0 })).toBe('작은 바다 영약 3개');
    expect(formatDrawRewardLabel({ kind: 'item', id: 'luck-small', qty: 1, gold: 0 })).toBe('작은 바다 영약');
    expect(formatDrawRewardLabel({ kind: 'hat', id: 'cap-red', qty: 1, gold: 0 })).toBe('모자 빨간 모자');
    expect(formatDrawRewardLabel({ kind: 'costume', id: 'angler-champion', qty: 1, gold: 0 })).toBe('코스튬 강태공 세트');
    expect(formatDrawRewardLabel({ kind: 'boatSkin', id: 'angler-raft', qty: 1, gold: 0 })).toBe('배 스킨 강태공 뗏목');
    expect(formatDrawRewardLabel({ kind: 'costume', id: 'snowman', qty: 1, gold: 10000 })).toBe('코스튬 눈사람, 10,000G');
  });

  it('추첨형(삼총사 완주, 행운왕 공동 1위 동점)만 미개봉 큐와 알림 대상이며 확정형(선수권, 행운왕 단독 1위·하위권)은 제외한다', () => {
    stubMemoryStorage();
    // 다른 계정이 같은 브라우저에 남긴 localStorage 기록이 있어도 신규 추첨형 회차는 서버 reveal === null이면 미개봉이다
    markEventResultRevealed('ev-trio');
    markEventResultRevealed('ev-champ');
    markEventResultRevealed('ev-draw');

    const unrevealedSnap: EventsSnapshot = {
      now: NOW,
      events: [ENDED_TRIO, ENDED_CHAMP, ENDED_DRAW],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: true, completedAt: NOW })),
          completedAt: NOW,
          resultReady: true,
          canReveal: true,
          reveal: null,
          legacyPreDrawn: false,
        },
      },
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          rank: 2,
          pendingGold: 0,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
          legacyPreDrawn: false,
        },
      },
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 2,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 250, me: true }],
          resultReady: true,
          canReveal: true,
          reveal: null,
          legacyPreDrawn: false,
        },
      },
      eventDex: EMPTY_DEX,
    };

    expect(selectUnrevealedEventIds(unrevealedSnap, 'account')).toEqual(['ev-trio', 'ev-draw']);
    expect(selectUnrevealedEventIds(unrevealedSnap, 'guest')).toEqual([]);
    expect(selectUnrevealedEventIds(unrevealedSnap, 'unverified')).toEqual([]);
    expect(hasEventsAlert(unrevealedSnap, 'account')).toBe(true);
    expect(hasEventsAlert(unrevealedSnap, 'guest')).toBe(false);

    const beforeList = selectEventList(unrevealedSnap, 'account');
    expect(beforeList.map(i => [i.id, i.unrevealedResult, i.hasAlert])).toEqual([
      ['ev-trio', true, true],
      ['ev-champ', false, false],
      ['ev-draw', true, true],
    ]);
    expect(beforeList.map(i => i.badges)).toEqual([
      [{ label: '결과 확인', tone: 'gold' }],
      [{ label: '2위 입상', tone: 'gold' }],
      [{ label: '결과 확인', tone: 'gold' }],
    ]);

    // 서버 reveal이 기록되면 즉시 개봉 완료로 전환하고 알림을 해제한다
    const revealedSnap: EventsSnapshot = {
      ...unrevealedSnap,
      trioById: {
        'ev-trio': {
          ...unrevealedSnap.trioById['ev-trio'],
          won: true,
          canReveal: false,
          reveal: { outcome: 'won', rank: null, reward: null, mailId: null, revealedAt: NOW },
        },
      },
      drawById: {
        'ev-draw': {
          ...unrevealedSnap.drawById['ev-draw'],
          won: false,
          canReveal: false,
          reveal: { outcome: 'missed', rank: 1, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    };

    expect(selectUnrevealedEventIds(revealedSnap, 'account')).toEqual([]);
    expect(hasEventsAlert(revealedSnap, 'account')).toBe(false);
    const afterList = selectEventList(revealedSnap, 'account');
    expect(afterList.every(i => !i.unrevealedResult && !i.hasAlert)).toBe(true);
    expect(afterList[0].badges).toEqual([{ label: '당첨 확정', tone: 'gold' }]);
    expect(afterList[1].badges).toEqual([{ label: '2위 입상', tone: 'gold' }]);
    expect(afterList[2].badges).toEqual([{ label: '미당첨', tone: 'dim' }]);
  });

  it('행운왕 단독 1위 확정자와 2위 이하 비동점자는 확정형으로 배지와 정적 카드를 만들고 알림 대상에서 제외한다', () => {
    stubMemoryStorage();
    const soloSnap: EventsSnapshot = {
      now: NOW,
      events: [ENDED_DRAW, { ...ENDED_DRAW, id: 'ev-draw-2nd' }],
      trioById: {},
      championshipById: {},
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 1,
          won: true,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true }],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
        'ev-draw-2nd': {
          ...DRAW_STATE,
          eventId: 'ev-draw-2nd',
          rank: 3,
          tieCount: 2,
          won: false,
          top: [
            { rank: 1, userId: 'u1', nickname: '동점1', score: 490, me: false },
            { rank: 1, userId: 'u2', nickname: '동점2', score: 490, me: false },
            { rank: 3, userId: 'me', nickname: '내캐릭터', score: 400, me: true },
          ],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      eventDex: EMPTY_DEX,
    };

    expect(selectUnrevealedEventIds(soloSnap, 'account')).toEqual([]);
    expect(hasEventsAlert(soloSnap, 'account')).toBe(false);
    const list = selectEventList(soloSnap, 'account');
    expect(list[0]).toMatchObject({
      unrevealedResult: false,
      hasAlert: false,
      badges: [{ label: '1위 확정', tone: 'gold' }],
    });
    expect(list[1]).toMatchObject({
      unrevealedResult: false,
      hasAlert: false,
      badges: [{ label: '3위', tone: 'dim' }],
    });

    const soloView = selectEventDrawView(soloSnap, 'ev-draw')!;
    expect(soloView.resultStage).toBeNull();
    expect(soloView.decidedResult).toMatchObject({
      tone: 'win',
      title: '단독 1위 확정',
      body: '최종 1위를 축하해요. 운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.',
    });

    const thirdView = selectEventDrawView(soloSnap, 'ev-draw-2nd')!;
    expect(thirdView.resultStage).toBeNull();
    expect(thirdView.decidedResult).toMatchObject({
      tone: 'neutral',
      title: '최종 순위 확정',
      body: '이번 이벤트의 순위 집계가 끝났어요.',
    });
  });

  it('14일 만료된 공동 1위 동점 그룹의 2번째 이후 순번(rank: 2..tieCount)도 비동점자가 아닌 확인 마감으로 판정한다', () => {
    stubMemoryStorage();
    const expiredTieSnap: EventsSnapshot = {
      now: NOW,
      events: [ENDED_DRAW],
      trioById: {},
      championshipById: {},
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 2,
          tieCount: 4,
          won: false,
          top: [
            { rank: 1, userId: 'u1', nickname: '동점1', score: 490, me: false },
            { rank: 2, userId: 'me', nickname: '내캐릭터', score: 490, me: true },
            { rank: 3, userId: 'u3', nickname: '동점3', score: 490, me: false },
            { rank: 4, userId: 'u4', nickname: '동점4', score: 490, me: false },
          ],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      eventDex: EMPTY_DEX,
    };

    expect(selectUnrevealedEventIds(expiredTieSnap, 'account')).toEqual([]);
    expect(hasEventsAlert(expiredTieSnap, 'account')).toBe(false);
    const list = selectEventList(expiredTieSnap, 'account');
    expect(list[0]).toMatchObject({
      unrevealedResult: false,
      hasAlert: false,
      badges: [{ label: '확인 마감', tone: 'dim' }],
    });

    const view = selectEventDrawView(expiredTieSnap, 'ev-draw')!;
    expect(view.statusLabel).toBe('확인 마감');
    expect(view.resultStage).toBeNull();
    expect(view.decidedResult).toMatchObject({
      tone: 'dim',
      title: '확인 마감',
      body: '결과 확인 기한이 지나 더는 결과를 확인할 수 없어요.',
      metrics: expect.arrayContaining([{ label: '최종 순위', value: '공동 1위 (4명)' }]),
    });
  });

  it('레거시 사전 추첨 이벤트(legacyPreDrawn)는 localStorage 기개봉 또는 claimedAt이 있으면 알림 재점등을 억제한다', () => {
    stubMemoryStorage();
    markEventResultRevealed('ev-trio');

    const legacySnap: EventsSnapshot = {
      now: NOW,
      events: [ENDED_TRIO, ENDED_DRAW],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: true, completedAt: NOW })),
          completedAt: NOW,
          drawn: true,
          resultReady: true,
          canReveal: true,
          reveal: null,
          legacyPreDrawn: true,
          won: false,
          claimedAt: null,
        },
      },
      championshipById: {},
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 2,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 250, me: true }],
          drawn: true,
          resultReady: true,
          canReveal: true,
          reveal: null,
          legacyPreDrawn: true,
          won: true,
          claimedAt: NOW,
        },
      },
      eventDex: EMPTY_DEX,
    };

    expect(selectUnrevealedEventIds(legacySnap, 'account')).toEqual([]);
    expect(hasEventsAlert(legacySnap, 'account')).toBe(false);
    const list = selectEventList(legacySnap, 'account');
    expect(list.every(i => !i.unrevealedResult && !i.hasAlert)).toBe(true);

    const trioView = selectEventTrioView(legacySnap, 'ev-trio')!;
    expect(trioView.resultStage?.revealed).toBe(true);
    expect(trioView.resultStage?.autoOpen).toBe(false);
    const drawView = selectEventDrawView(legacySnap, 'ev-draw')!;
    expect(drawView.resultStage?.revealed).toBe(true);
    expect(drawView.resultStage?.autoOpen).toBe(false);
  });

  it('미참여자와 삼총사 미완주자는 알림과 연타 자동 오픈 대상에서 제외하고 정적 안내를 반환한다', () => {
    stubMemoryStorage();
    const snap: EventsSnapshot = {
      now: NOW,
      events: [ENDED_TRIO, { ...ENDED_TRIO, id: 'ev-trio-none' }, ENDED_CHAMP, ENDED_DRAW],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          // 1종만 낚아 미완주
          completedAt: null,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
        'ev-trio-none': {
          ...TRIO_STATE,
          eventId: 'ev-trio-none',
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: false, completedAt: null })),
          completedAt: null,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          catches: 0,
          score: 0,
          rank: null,
          pendingGold: 0,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          attendedDays: 0,
          totalScore: 0,
          rank: null,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      eventDex: EMPTY_DEX,
    };

    expect(selectUnrevealedEventIds(snap, 'account')).toEqual([]);
    expect(hasEventsAlert(snap, 'account')).toBe(false);

    const incomplete = selectEventTrioView(snap, 'ev-trio')!;
    expect(incomplete.resultStage).toMatchObject({
      autoOpen: false,
      canPull: false,
      title: '응모 미완료',
      body: '기간 안에 목표 어종을 다 낚지 못해 응모되지 않았어요.',
      staticNotice: {
        title: '응모 미완료',
        body: '기간 안에 목표 어종을 다 낚지 못해 응모되지 않았어요.',
      },
    });

    const trioNone = selectEventTrioView(snap, 'ev-trio-none')!;
    expect(trioNone.resultStage).toMatchObject({
      autoOpen: false,
      canPull: false,
      title: '미참여',
      body: '이번 이벤트에는 참여한 기록이 없어요.',
    });

    const champNone = selectEventChampionshipView(snap, 'ev-champ', newState())!;
    expect(champNone.resultStage).toBeNull();
    expect(champNone.decidedResult).toMatchObject({
      tone: 'dim',
      title: '미참여',
      body: '이번 대회에는 참여하지 않았어요.',
    });

    const drawNone = selectEventDrawView(snap, 'ev-draw')!;
    expect(drawNone.resultStage).toBeNull();
    expect(drawNone.decidedResult).toMatchObject({
      tone: 'dim',
      title: '미참여',
      body: '이번 이벤트에는 참여한 기록이 없어요.',
    });
  });

  it('selectEndedSettleableChampionshipId는 종료된 선수권의 미정산 저금통만 골라낸다', () => {
    const activeChampSnap: EventsSnapshot = {
      ...SNAP,
      events: [EV_CHAMP],
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 500, pendingFame: 4 } },
    };
    expect(selectEndedSettleableChampionshipId(activeChampSnap, 'account')).toBeNull();

    const endedChampSnap: EventsSnapshot = {
      ...SNAP,
      events: [ENDED_CHAMP],
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 500, pendingFame: 0 } },
    };
    expect(selectEndedSettleableChampionshipId(endedChampSnap, 'account')).toBe('ev-champ');
    expect(selectEndedSettleableChampionshipId(endedChampSnap, 'guest')).toBeNull();

    const settledEndedSnap: EventsSnapshot = {
      ...endedChampSnap,
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 0, pendingFame: 0 } },
    };
    expect(selectEndedSettleableChampionshipId(settledEndedSnap, 'account')).toBeNull();
  });

  it('종료된 선수권 미정산 잔액이 있으면 3종 이벤트 결과 모델 모두 canSettleChampionship을 true로 설정한다', () => {
    const withPendingSnap: EventsSnapshot = {
      ...SNAP,
      events: [ENDED_TRIO, ENDED_CHAMP, ENDED_DRAW],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: true, completedAt: NOW })),
          completedAt: NOW,
          resultReady: true,
          canReveal: false,
          reveal: { outcome: 'missed', rank: null, reward: null, mailId: null, revealedAt: NOW },
        },
      },
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          pendingGold: 500,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: { outcome: 'ranked', rank: 4, reward: null, mailId: null, revealedAt: NOW },
        },
      },
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 2,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 250, me: true }],
          resultReady: true,
          canReveal: false,
          reveal: { outcome: 'missed', rank: 1, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    };
    expect(selectEventTrioView(withPendingSnap, 'ev-trio')?.resultStage?.canSettleChampionship).toBe(true);
    expect(selectEventDrawView(withPendingSnap, 'ev-draw')?.resultStage?.canSettleChampionship).toBe(true);
    expect(selectEventChampionshipView(withPendingSnap, 'ev-champ', newState())?.canSettle).toBe(true);

    const settledSnap: EventsSnapshot = {
      ...withPendingSnap,
      championshipById: {
        'ev-champ': { ...withPendingSnap.championshipById['ev-champ'], pendingGold: 0, pendingFame: 0 },
      },
    };
    expect(selectEventTrioView(settledSnap, 'ev-trio')?.resultStage?.canSettleChampionship).toBe(false);
    expect(selectEventDrawView(settledSnap, 'ev-draw')?.resultStage?.canSettleChampionship).toBe(false);
    expect(selectEventChampionshipView(settledSnap, 'ev-champ', newState())?.canSettle).toBe(false);
  });

  it('3종 이벤트 모든 확정 결과 카드와 추첨형 본인 결과 문구, 단일 운영자 우편 안내를 정확히 생성한다', () => {
    const myLook = { ...DEFAULT_LOOK, hat: 'cap-red' };

    // 1. 삼총사 당첨 (신규 직접 지급 -> 자동 보상 칩 없음, 단일 운영자 지급 문구)
    const trioWon = selectEventTrioView({
      ...SNAP,
      events: [ENDED_TRIO],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: true, completedAt: NOW })),
          completedAt: NOW,
          resultReady: true,
          canReveal: false,
          won: true,
          reveal: {
            outcome: 'won',
            rank: null,
            reward: null,
            mailId: null,
            revealedAt: NOW,
          },
        },
      },
    }, 'ev-trio', undefined, myLook, '내캐릭터')!;
    expect(trioWon.statusLabel).toBe('결과 발표');
    expect(trioWon.resultStage).toMatchObject({
      celebrated: true,
      tone: 'win',
      myLook,
      myNickname: '내캐릭터',
      title: '이벤트 당첨',
      body: '목표 어종을 모두 낚아 이번 추첨에 당첨됐어요!',
      inGameRewards: [],
      noticeLines: ['운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.'],
    });

    // 2. 삼총사 완주 미당첨
    const trioMissed = selectEventTrioView({
      ...SNAP,
      events: [ENDED_TRIO],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: true, completedAt: NOW })),
          completedAt: NOW,
          resultReady: true,
          canReveal: false,
          won: false,
          reveal: { outcome: 'missed', rank: null, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    }, 'ev-trio')!;
    expect(trioMissed.resultStage).toMatchObject({
      celebrated: false,
      tone: 'neutral',
      title: '아쉬운 추첨 결과',
      body: '목표 어종은 모두 채웠지만 이번 추첨에서는 아쉽게 빗나갔어요.',
      inGameRewards: [],
      noticeLines: [],
    });

    // 3. 선수권 1위, 3위, 4위 이하 (확정형 정적 카드)
    const champ1 = selectEventChampionshipView({
      ...SNAP,
      events: [ENDED_CHAMP],
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          rank: 1,
          pendingGold: 500,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
    }, 'ev-champ', newState(), undefined, '내캐릭터')!;
    expect(champ1.statusLabel).toBe('대회 종료');
    expect(champ1.resultStage).toBeNull();
    expect(champ1.decidedResult).toMatchObject({
      tone: 'win',
      title: '1위 입상 확정',
      body: '대회 입상을 축하해요. 운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.',
      noticeLines: ['남은 미정산 골드와 명성은 정산 탭에서 언제든 받을 수 있어요.'],
    });

    const champ3 = selectEventChampionshipView({
      ...SNAP,
      events: [ENDED_CHAMP],
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          rank: 3,
          pendingGold: 0,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
    }, 'ev-champ', newState())!;
    expect(champ3.resultStage).toBeNull();
    expect(champ3.decidedResult).toMatchObject({
      tone: 'win',
      title: '3위 입상 확정',
      body: '대회 입상을 축하해요. 운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.',
    });

    const champ14 = selectEventChampionshipView({
      ...SNAP,
      events: [ENDED_CHAMP],
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          rank: 14,
          pendingGold: 0,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
    }, 'ev-champ', newState())!;
    expect(champ14.resultStage).toBeNull();
    expect(champ14.decidedResult).toMatchObject({
      tone: 'neutral',
      title: '대회 참여 완료',
      body: '최종 14위로 대회를 끝까지 마쳤어요.',
    });

    // 4. 행운왕 단독 1위 / 공동 1위 미개봉·당첨·미당첨 / 2위 이하 비동점자
    const drawSolo1 = selectEventDrawView({
      ...SNAP,
      events: [ENDED_DRAW],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 1,
          won: true,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true }],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
    }, 'ev-draw')!;
    expect(drawSolo1.statusLabel).toBe('결과 발표');
    expect(drawSolo1.resultStage).toBeNull();
    expect(drawSolo1.decidedResult).toMatchObject({
      tone: 'win',
      title: '단독 1위 확정',
      body: '최종 1위를 축하해요. 운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.',
    });

    const drawTieUnrevealed = selectEventDrawView({
      ...SNAP,
      events: [ENDED_DRAW],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 2,
          won: false,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true }],
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
    }, 'ev-draw')!;
    expect(drawTieUnrevealed.resultStage).toMatchObject({
      canPull: true,
      autoOpen: true,
      revealed: false,
    });
    expect(drawTieUnrevealed.decidedResult).toMatchObject({
      tone: 'win',
      body: '공동 1위 동점으로 추첨 대상이에요. 결과 확인 버튼을 눌러 직접 뽑아 보세요.',
    });

    const drawTieWon = selectEventDrawView({
      ...SNAP,
      events: [ENDED_DRAW],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 2,
          won: true,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true }],
          resultReady: true,
          canReveal: false,
          reveal: { outcome: 'won', rank: 1, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    }, 'ev-draw')!;
    expect(drawTieWon.decidedResult).toMatchObject({
      tone: 'win',
      body: '공동 1위 추첨에서 당첨됐어요. 운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.',
    });
    expect(drawTieWon.resultStage).toMatchObject({
      celebrated: true,
      tone: 'win',
      title: '공동 1위 당첨',
      noticeLines: ['운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.'],
    });

    const drawTieMissed = selectEventDrawView({
      ...SNAP,
      events: [ENDED_DRAW],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 1,
          tieCount: 2,
          won: false,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true }],
          resultReady: true,
          canReveal: false,
          reveal: { outcome: 'missed', rank: 1, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    }, 'ev-draw')!;
    expect(drawTieMissed.decidedResult).toMatchObject({
      tone: 'neutral',
      body: '공동 1위 추첨에서 당첨되지 않았어요.',
    });
    expect(drawTieMissed.resultStage).toMatchObject({
      celebrated: false,
      tone: 'neutral',
      title: '공동 1위 추첨 미당첨',
      body: '공동 1위 추첨에서 당첨되지 않았어요.',
    });

    const drawRank7 = selectEventDrawView({
      ...SNAP,
      events: [ENDED_DRAW],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          rank: 7,
          tieCount: 0,
          won: false,
          top: [],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
    }, 'ev-draw')!;
    expect(drawRank7.resultStage).toBeNull();
    expect(drawRank7.decidedResult).toMatchObject({
      tone: 'neutral',
      title: '최종 순위 확정',
      body: '이번 이벤트의 순위 집계가 끝났어요.',
    });
  });

  it('summarizePersonalReveal은 개봉 응답으로 캔버스 인양 축하 여부와 배지 문구를 계산한다', () => {
    const won: EventPersonalReveal = { outcome: 'won', rank: null, reward: null, mailId: null, revealedAt: NOW };
    const missed: EventPersonalReveal = { outcome: 'missed', rank: null, reward: null, mailId: null, revealedAt: NOW };
    const rank2: EventPersonalReveal = { outcome: 'ranked', rank: 2, reward: null, mailId: null, revealedAt: NOW };
    const rank14: EventPersonalReveal = { outcome: 'ranked', rank: 14, reward: null, mailId: null, revealedAt: NOW };

    expect(summarizePersonalReveal('trio', won)).toEqual({ celebrated: true, badgeLabel: '이벤트 당첨' });
    expect(summarizePersonalReveal('trio', missed)).toEqual({ celebrated: false, badgeLabel: '완주 기록 패' });
    expect(summarizePersonalReveal('championship', rank2)).toEqual({ celebrated: true, badgeLabel: '선수권 2위' });
    expect(summarizePersonalReveal('championship', rank14)).toEqual({ celebrated: false, badgeLabel: '완주 기록 패' });
    expect(summarizePersonalReveal('draw', { ...won, rank: 1 })).toEqual({ celebrated: true, badgeLabel: '행운왕 1위' });
    expect(summarizePersonalReveal('draw', { ...missed, rank: 1 })).toEqual({ celebrated: false, badgeLabel: '완주 기록 패' });
  });

  it('동종 복수 이벤트가 열려 있어도 eventId별 맵에서 독립적으로 조회된다', () => {
    stubMemoryStorage();
    const trioA: LiveEventSummary = { ...EV_TRIO, id: 'trio-a', title: '가을 삼총사' };
    const trioB: LiveEventSummary = { ...EV_TRIO, id: 'trio-b', title: '겨울 5종 챌린지' };
    const multiSnap: EventsSnapshot = {
      now: NOW,
      events: [trioA, trioB],
      trioById: {
        'trio-a': {
          ...TRIO_STATE,
          eventId: 'trio-a',
          slots: [{ fishId: 'salmon', form: 'normal', completed: true, completedAt: NOW }],
          completedAt: NOW,
        },
        'trio-b': {
          ...TRIO_STATE,
          eventId: 'trio-b',
          slots: [
            { fishId: 'mackerel', form: 'normal', completed: true, completedAt: NOW },
            { fishId: 'squid', form: 'normal', completed: true, completedAt: NOW },
            { fishId: 'sailfish', form: 'normal', completed: false, completedAt: null },
            { fishId: 'salmon', form: 'variant', completed: false, completedAt: null },
            { fishId: 'yellowtail', form: 'normal', completed: false, completedAt: null },
          ],
          completedAt: null,
        },
      },
      championshipById: {},
      drawById: {},
      eventDex: EMPTY_DEX,
    };

    const list = selectEventList(multiSnap, 'account');
    expect(list[0]).toMatchObject({ id: 'trio-a', badges: [{ label: '응모 완료', tone: 'accent' }] });
    expect(list[1]).toMatchObject({ id: 'trio-b', badges: [{ label: '2 / 5', tone: 'gold' }] });

    const viewA = selectEventTrioView(multiSnap, 'trio-a');
    const viewB = selectEventTrioView(multiSnap, 'trio-b');
    expect(viewA?.slots).toHaveLength(1);
    expect(viewA?.completed).toBe(true);
    expect(viewB?.slots).toHaveLength(5);
    expect(viewB?.doneCount).toBe(2);
    expect(viewB?.totalCount).toBe(5);
    expect(selectEventTrioView(multiSnap, 'missing-id')).toBeNull();
  });

  it('isEventLiveNow와 hasActiveEvents는 active와 시작, 종료 시각 구간을 함께 판정한다', () => {
    const nowMs = Date.parse(NOW);
    const upcoming: LiveEventSummary = {
      ...EV_TRIO,
      id: 'ev-upcoming',
      startsAt: '2026-12-02T00:00:00.000Z',
      endsAt: '2026-12-08T00:00:00.000Z',
      active: true,
    };
    const endedByTime: LiveEventSummary = {
      ...EV_CHAMP,
      id: 'ev-ended',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: NOW,
      active: true,
    };
    const inactive: LiveEventSummary = { ...EV_DRAW, id: 'ev-inactive', active: false };

    expect(isEventLiveNow(EV_TRIO, nowMs)).toBe(true);
    expect(isEventLiveNow(upcoming, nowMs)).toBe(false);
    expect(isEventLiveNow(endedByTime, nowMs)).toBe(false);
    expect(isEventLiveNow(inactive, nowMs)).toBe(false);

    expect(eventLifecycleStatus(upcoming, nowMs)).toBe('upcoming');
    expect(eventLifecycleStatus(EV_TRIO, nowMs)).toBe('active');
    expect(eventLifecycleStatus(endedByTime, nowMs)).toBe('ended');
    expect(eventLifecycleStatus(inactive, nowMs)).toBe('ended');

    const nonLiveSnap: EventsSnapshot = {
      now: NOW,
      events: [upcoming, endedByTime, inactive],
      trioById: {},
      championshipById: {},
      drawById: {},
      eventDex: EMPTY_DEX,
    };
    expect(hasActiveEvents(null)).toBe(false);
    expect(hasActiveEvents(nonLiveSnap)).toBe(false);
    expect(hasActiveEvents(SNAP)).toBe(true);

    const list = selectEventList(nonLiveSnap, 'account');
    expect(list[0].badges).toEqual([{ label: '진행 예정', tone: 'dim' }]);

    // 시작 시각 전 이벤트는 active=false여도 upcoming으로 분류하고 상세 뷰에서도 upcoming 상태를 보존한다
    const upcomingInactive: LiveEventSummary = { ...upcoming, active: false };
    expect(eventLifecycleStatus(upcomingInactive, nowMs)).toBe('upcoming');
    expect(selectEventTrioView(nonLiveSnap, 'ev-upcoming')?.status).toBe('upcoming');
    expect(selectEventTrioView(nonLiveSnap, 'ev-upcoming')?.statusLabel).toBe('진행 예정');
  });

  it('selectEventList는 진행 중 목록 카드 배지와 남은 일수, 알림점을 만든다', () => {
    stubMemoryStorage();
    const items = selectEventList(SNAP, 'account');
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      kind: 'trio',
      remainingText: '5일 남음',
      hasAlert: false,
      badges: [{ label: '1 / 3', tone: 'gold' }],
    });
    expect(items[1]).toMatchObject({
      kind: 'championship',
      hasAlert: true,
      badges: [{ label: '5위', tone: 'accent' }, { label: '정산 가능', tone: 'gold' }],
    });
    expect(items[2]).toMatchObject({
      kind: 'draw',
      hasAlert: false,
      badges: [{ label: '3위', tone: 'accent' }, { label: '2일 출석', tone: 'gold' }],
    });
  });

  it('formatFishHabitat는 가운뎃점 없이 구역과 수역, 밤 조건을 조합한다', () => {
    expect(formatFishHabitat(fishById('salmon') ?? null)).toBe('마을 강');
    expect(formatFishHabitat(fishById('yellowtail') ?? null)).toBe('태평양 연안');
    expect(formatFishHabitat(fishById('squid') ?? null)).toBe('태평양 (마리아나 해구)');
    expect(formatFishHabitat(fishById('sailfish') ?? null)).toBe('동남아 (드래곤 홀)');
    expect(formatFishHabitat(fishById('frostnight') ?? null)).toBe('남인도양 (밤)');
    expect(formatFishHabitat(fishById('moonglow') ?? null)).toBe('동남아 (드래곤 홀, 밤)');
    expect(formatFishHabitat(null)).toBe('');
  });

  it('selectEventChampionshipView는 2-1-3 시상대, 정산 단가, 도감을 조립하고 순위 탭 시상대를 유지한다', () => {
    const game = { ...newState(), boat: 3, location: { kind: 'region' as const, id: 'championship' as const } };
    const view = selectEventChampionshipView(SNAP, 'ev-champ', game, undefined, '내닉')!;
    expect(view.inEventZone).toBe(true);
    expect(view.participantCount).toBe(18);
    expect(view.resultStage).toBeNull();
    expect(view.podium.map(p => p.place)).toEqual([2, 1, 3]);
    expect(view.podium.map(p => p.entry?.nickname)).toEqual(['이등', '일등', '삼등']);
    expect(view.rows.map(r => r.rank)).toEqual([4]);
    expect(view.myRow).toEqual({ rank: 5, nickname: '내닉', score: 430 });
    expect(view.idleRate).toBe(EVENT2_SETTLEMENT_RATES.idle[3]);
    expect(view.manualRate).toBe(EVENT2_SETTLEMENT_RATES.manual[3]);
    expect(view.fameRate).toBe(EVENT2_SETTLEMENT_RATES.fame);
    expect(view.dex).toHaveLength(EVENT_FISH.length);
  });

  it('시상대는 참여자가 0명, 1명, 2명이어도 항상 [2, 1, 3] 3슬롯을 반환한다', () => {
    const emptyView = selectEventChampionshipView({ ...SNAP, championshipById: {} }, 'ev-champ', newState())!;
    expect(emptyView.podium).toEqual([
      { place: 2, entry: null },
      { place: 1, entry: null },
      { place: 3, entry: null },
    ]);
  });

  it('selectEventList는 group과 unrevealedResult를 채우고 partitionEventList가 진행 중과 지난 이벤트를 나눈다', () => {
    stubMemoryStorage();
    const endedTrio: LiveEventSummary = { ...EV_TRIO, id: 'ev-trio-ended', endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const upcomingDraw: LiveEventSummary = {
      ...EV_DRAW,
      id: 'ev-draw-up',
      startsAt: '2026-12-03T00:00:00.000Z',
      endsAt: '2026-12-10T00:00:00.000Z',
    };
    const mixedSnap: EventsSnapshot = {
      now: NOW,
      events: [EV_CHAMP, upcomingDraw, endedTrio],
      trioById: {
        'ev-trio-ended': {
          ...TRIO_STATE,
          eventId: 'ev-trio-ended',
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: true, completedAt: NOW })),
          completedAt: NOW,
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 0, pendingFame: 0 } },
      drawById: {},
      eventDex: EMPTY_DEX,
    };

    const items = selectEventList(mixedSnap, 'account');
    expect(items.map(i => [i.id, i.group, i.unrevealedResult])).toEqual([
      ['ev-champ', 'live', false],
      ['ev-draw-up', 'live', false],
      ['ev-trio-ended', 'past', true],
    ]);

    const part = partitionEventList(items);
    expect(part.live.map(i => i.id)).toEqual(['ev-champ', 'ev-draw-up']);
    expect(part.past.map(i => i.id)).toEqual(['ev-trio-ended']);
    expect(part.liveHasAlert).toBe(false);
    expect(part.pastHasAlert).toBe(true);
    expect(part.defaultTab).toBe('live');

    const pastOnly = partitionEventList(items.filter(i => i.group === 'past'));
    expect(pastOnly.defaultTab).toBe('past');
    expect(pastOnly.pastHasAlert).toBe(true);
  });

  it('미등록 추첨 보상과 목표 어종은 원시 ID 대신 안전 한글 폴백과 구조화 보상 목록을 반환한다', () => {
    expect(formatDrawRewardLabel({ kind: 'item', id: 'unknown-item-id', qty: 2, gold: 0 })).toBe('알 수 없는 아이템 2개');
    expect(formatDrawRewardLabel({ kind: 'hat', id: 'snowman-head', qty: 1, gold: 0 })).toBe('모자 눈사람 머리');
    expect(formatDrawRewardLabel({ kind: 'hat', id: 'unknown-hat-id', qty: 1, gold: 0 })).toBe('모자 알 수 없는 모자');
    expect(formatDrawRewardLabel({ kind: 'costume', id: 'unknown-costume-id', qty: 1, gold: 0 })).toBe('코스튬 알 수 없는 코스튬');
    expect(formatDrawRewardLabel({ kind: 'boatSkin', id: 'unknown-skin-id', qty: 1, gold: 0 })).toBe('배 스킨 알 수 없는 배 스킨');

    expect(toDrawRewardSpecs(null)).toEqual([]);
    expect(toDrawRewardSpecs({ kind: 'none', id: null, qty: 0, gold: 0 })).toEqual([]);
    expect(toDrawRewardSpecs({ kind: 'gold', id: null, qty: 0, gold: 5000 })).toEqual([{ kind: 'gold', amount: 5000 }]);
    expect(toDrawRewardSpecs({ kind: 'item', id: 'luck-small', qty: 3, gold: 0 })).toEqual([{ kind: 'item', id: 'luck-small', qty: 3 }]);
    expect(toDrawRewardSpecs({ kind: 'costume', id: 'angler-champion', qty: 1, gold: 5000 })).toEqual([
      { kind: 'costume', id: 'angler-champion' },
      { kind: 'gold', amount: 5000 },
    ]);

    const unknownSlotSnap: EventsSnapshot = {
      ...SNAP,
      events: [ENDED_TRIO],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          completedAt: NOW,
          resultReady: true,
          canReveal: false,
          won: true,
          reveal: {
            outcome: 'won',
            rank: null,
            reward: { kind: 'costume', id: 'angler-champion', qty: 1, gold: 5000 },
            mailId: 1,
            revealedAt: NOW,
          },
          slots: [{ fishId: 'retired-fish-xyz', form: 'normal', completed: true, completedAt: NOW }],
        },
      },
    };
    const trioView = selectEventTrioView(unknownSlotSnap, 'ev-trio')!;
    expect(trioView.slots[0].name).toBe('알 수 없는 물고기');
    expect(trioView.resultStage?.inGameRewards).toEqual([
      { kind: 'costume', id: 'angler-champion' },
      { kind: 'gold', amount: 5000 },
    ]);
  });
});

describe('로컬 이벤트 결과 개봉 저장 및 리액티브 구독 헬퍼', () => {
  afterEach(() => {
    resetRevealedEventsForTest();
    vi.unstubAllGlobals();
  });

  it('pf-event-revealed-v1 키에 저장하고 subscribeRevealedEvents 리스너에 즉시 통지한다', () => {
    const store = stubMemoryStorage();
    const listener = vi.fn();
    const unsub = subscribeRevealedEvents(listener);

    expect(isEventResultRevealed('ev-trio')).toBe(false);
    expect(getRevealedEventIdsSnapshot()).toEqual([]);

    markEventResultRevealed('ev-trio');
    expect(isEventResultRevealed('ev-trio')).toBe(true);
    expect(getRevealedEventIdsSnapshot()).toEqual(['ev-trio']);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(store.get('pf-event-revealed-v1') ?? '[]')).toEqual(['ev-trio']);

    unsub();
  });
});
