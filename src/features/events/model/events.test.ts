import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVENT2_SETTLEMENT_RATES, EVENT_FISH } from '../../../game/content/eventFish';
import { fishById } from '../../../game/content/fish';
import { newState } from '../../../game/rules/logic';
import type {
  EventChampionshipState,
  EventDexSnapshot,
  EventDrawState,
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
  selectEventChampionshipView,
  selectEventDrawView,
  selectEventList,
  selectEventTrioView,
  subscribeRevealedEvents,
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

  it('hasEventsAlert는 계정 회원의 미수령 당첨, 정산 보상, 미개봉 참여 결과에 반응한다', () => {
    stubMemoryStorage();
    expect(hasEventsAlert(SNAP, 'account')).toBe(true);
    expect(hasEventsAlert(SNAP, 'guest')).toBe(false);
    const settledSnap: EventsSnapshot = {
      ...SNAP,
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 0, pendingFame: 0 } },
    };
    expect(hasEventsAlert(settledSnap, 'account')).toBe(false);
    // 트리오 완주 후 추첨 대기 상태(drawn이 false)는 알림점을 켜지 않는다
    expect(hasEventsAlert({
      ...settledSnap,
      trioById: { 'ev-trio': { ...TRIO_STATE, completedAt: NOW, won: true, claimedAt: null, drawn: false } },
    }, 'account')).toBe(false);
    // 실제 추첨 확정(drawn: true) + 당첨 미수령 상태는 true다
    expect(hasEventsAlert({
      ...settledSnap,
      trioById: { 'ev-trio': { ...TRIO_STATE, won: true, claimedAt: null, drawn: true } },
    }, 'account')).toBe(true);
    // 행운왕 미확인 당첨(won && !claimedAt)은 알림점을 켜고, 수령 완료 시 끈다
    expect(hasEventsAlert({
      ...settledSnap,
      drawById: { 'ev-draw': { ...DRAW_STATE, won: true, claimedAt: null } },
    }, 'account')).toBe(true);
    expect(hasEventsAlert({
      ...settledSnap,
      drawById: { 'ev-draw': { ...DRAW_STATE, won: true, claimedAt: NOW } },
    }, 'account')).toBe(false);
  });

  it('trio 추첨 확정 후 당첨자는 결과 개봉 후에도 미수령 알림 점을 유지하고 수령 후 끈다', () => {
    stubMemoryStorage();
    const endedTrio: LiveEventSummary = { ...EV_TRIO, endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const unclaimedSnap: EventsSnapshot = {
      now: NOW,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          completedAt: NOW,
          drawn: true,
          drawnAt: NOW,
          won: true,
          claimedAt: null,
          myDrawReward: { kind: 'costume', id: 'angler-champion', qty: 1, gold: 0 },
          winners: [
            { rank: 1, nickname: '나야나', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: true },
          ],
        },
      },
      championshipById: {},
      drawById: {},
      eventDex: EMPTY_DEX,
    };

    markEventResultRevealed('ev-trio');
    expect(hasEventsAlert(unclaimedSnap, 'account')).toBe(true);
    expect(selectEventList(unclaimedSnap, 'account')[0]).toMatchObject({
      hasAlert: true,
      badges: [{ label: '당첨 확정', tone: 'gold' }],
    });

    const claimedSnap: EventsSnapshot = {
      ...unclaimedSnap,
      trioById: {
        'ev-trio': {
          ...unclaimedSnap.trioById['ev-trio'],
          claimedAt: NOW,
        },
      },
    };
    expect(hasEventsAlert(claimedSnap, 'account')).toBe(false);
    expect(selectEventList(claimedSnap, 'account')[0].hasAlert).toBe(false);
  });

  it('참여자 미개봉 결과는 3종 모두 결과 확인 배지와 알림점을 켜고, 개봉 후 배지와 알림을 전환한다', () => {
    stubMemoryStorage();
    const endedTrio: LiveEventSummary = { ...EV_TRIO, endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const endedChamp: LiveEventSummary = { ...EV_CHAMP, endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const endedDraw: LiveEventSummary = { ...EV_DRAW, endsAt: '2026-11-30T21:00:00.000Z', active: false };

    const endedSnap: EventsSnapshot = {
      now: NOW,
      events: [endedTrio, endedChamp, endedDraw],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          drawn: true,
          drawnAt: NOW,
          won: false,
          completedAt: NOW,
          winners: [{ rank: 1, nickname: '다른사람', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          pendingGold: 0,
          pendingFame: 0,
          rank: 4,
          catches: 5,
          score: 430,
        },
      },
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          drawn: true,
          drawnAt: NOW,
          won: true,
          claimedAt: NOW,
          winners: [{ rank: 1, nickname: '나야나', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: true }],
        },
      },
      eventDex: EMPTY_DEX,
    };

    const before = selectEventList(endedSnap, 'account');
    expect(before[0]).toMatchObject({ hasAlert: true, badges: [{ label: '결과 확인', tone: 'gold' }] });
    expect(before[1]).toMatchObject({ hasAlert: true, badges: [{ label: '결과 확인', tone: 'gold' }] });
    expect(before[2]).toMatchObject({ hasAlert: true, badges: [{ label: '결과 확인', tone: 'gold' }] });
    expect(hasEventsAlert(endedSnap, 'account')).toBe(true);

    markEventResultRevealed('ev-trio');
    markEventResultRevealed('ev-champ');
    markEventResultRevealed('ev-draw');

    const after = selectEventList(endedSnap, 'account');
    expect(after[0]).toMatchObject({ hasAlert: false, badges: [{ label: '결과 발표', tone: 'gold' }] });
    expect(after[1]).toMatchObject({ hasAlert: false, badges: [] });
    expect(after[2]).toMatchObject({ hasAlert: false, badges: [{ label: '당첨 확정', tone: 'gold' }] });
    expect(hasEventsAlert(endedSnap, 'account')).toBe(false);

    // 대회 1~3위 입상자는 개봉 후 순위 배지를 표시한다
    const podiumSnap: EventsSnapshot = {
      ...endedSnap,
      events: [endedChamp],
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 0, pendingFame: 0, rank: 2 } },
    };
    const podiumAfter = selectEventList(podiumSnap, 'account');
    expect(podiumAfter[0]).toMatchObject({
      hasAlert: false,
      badges: [{ label: '2위', tone: 'gold' }],
    });

    // 미정산 보상이 남은 종료 대회는 정산 가능 배지만 유지한다
    const settleOnlySnap: EventsSnapshot = {
      ...endedSnap,
      events: [endedChamp],
      championshipById: { 'ev-champ': { ...CHAMP_STATE, pendingGold: 500, pendingFame: 0, rank: 4 } },
    };
    expect(selectEventList(settleOnlySnap, 'account')[0]).toMatchObject({
      hasAlert: true,
      badges: [{ label: '정산 가능', tone: 'gold' }],
    });

    // 미참여자는 미개봉이어도 결과 확인 알림점을 켜지 않는다
    const spectatorSnap: EventsSnapshot = {
      now: NOW,
      events: [
        { ...endedTrio, id: 'ev-trio-2' },
        { ...endedChamp, id: 'ev-champ-2' },
        { ...endedDraw, id: 'ev-draw-2' },
      ],
      trioById: {
        'ev-trio-2': {
          ...TRIO_STATE,
          eventId: 'ev-trio-2',
          slots: TRIO_STATE.slots.map(s => ({ ...s, completed: false, completedAt: null })),
          completedAt: null,
          drawn: true,
        },
      },
      championshipById: {
        'ev-champ-2': { ...CHAMP_STATE, eventId: 'ev-champ-2', catches: 0, score: 0, rank: null, pendingGold: 0, pendingFame: 0 },
      },
      drawById: {
        'ev-draw-2': { ...DRAW_STATE, eventId: 'ev-draw-2', attendedDays: 0, totalScore: 0, rank: null, drawn: true },
      },
      eventDex: EMPTY_DEX,
    };
    const spectatorList = selectEventList(spectatorSnap, 'account');
    expect(spectatorList.every(i => !i.hasAlert)).toBe(true);
    expect(spectatorList[0].badges).toEqual([{ label: '결과 발표', tone: 'gold' }]);
    expect(spectatorList[1].badges).toEqual([]);
    expect(spectatorList[2].badges).toEqual([{ label: '결과 발표', tone: 'gold' }]);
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

  it('isEventLiveNow와 hasActiveEvents는 active와 시작·종료 시각 구간을 함께 판정한다', () => {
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
    expect(list[1].badges).toEqual([]);
    expect(list[2].badges).toEqual([]);
  });

  it('selectEventList는 목록 카드 배지와 남은 일수, 알림점을 만든다', () => {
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

    // 순위와 출석이 아직 없는 진행 중 이벤트는 탭 이름과 중복되는 진행 중 배지를 붙이지 않는다
    const freshSnap: EventsSnapshot = {
      now: NOW,
      events: [EV_CHAMP, EV_DRAW],
      trioById: {},
      championshipById: {},
      drawById: {},
      eventDex: EMPTY_DEX,
    };
    const freshItems = selectEventList(freshSnap, 'account');
    expect(freshItems[0].badges).toEqual([]);
    expect(freshItems[1].badges).toEqual([]);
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

  it('selectEventTrioView는 가변 슬롯과 출현 해역, 공용 결과 무대 모델을 조립한다', () => {
    const defaultView = selectEventTrioView({ ...SNAP, trioById: {} }, 'ev-trio')!;
    expect(defaultView.slots.map(s => s.name)).toEqual(['연어', '방어', '참치']);
    expect(defaultView.resultStage).toBeNull();

    const progress = selectEventTrioView(SNAP, 'ev-trio')!;
    expect(progress.statusLabel).toBe('1 / 3');
    expect(progress.slots.map(s => s.name)).toEqual(['고등어', '심해 오징어', '돛새치']);
    expect(progress.slots[0].completed).toBe(true);

    const endedTrio: LiveEventSummary = { ...EV_TRIO, endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const won = selectEventTrioView({
      ...SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          completedAt: NOW,
          won: true,
          drawn: true,
          drawnAt: NOW,
          eligibleCount: 20,
          myDrawReward: { kind: 'costume', id: 'angler-champion', qty: 1, gold: 0 },
          winners: [
            { rank: 1, nickname: '나야나', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: true },
          ],
        },
      },
    }, 'ev-trio')!;

    expect(won.resultStage).not.toBeNull();
    expect(won.resultStage).toMatchObject({
      eventId: 'ev-trio',
      mode: 'multi-winner',
      pullPrompt: '추첨 결과가 도착했으니 지금 챔질해 당첨자를 낚아 올려 보세요.',
      stageTitle: '당첨자 발표',
      participantSummary: '총 20명 응모',
    });
    expect(won.resultStage!.myOutcome).toMatchObject({
      kind: 'won',
      title: '축하해요, 기쁜 결과를 낚았어요!',
      body: '이번 회차 최종 발표에 이름을 올렸어요.',
      inGameRewardLabel: '코스튬 강태공 세트',
      extraHint: '보상은 우편함에서 확인해 주세요.',
    });
  });

  it('selectEventChampionshipView는 2-1-3 시상대, 정산 단가, 도감 및 종료 시 podium 결과 무대를 만든다', () => {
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

    const endedChamp: LiveEventSummary = { ...EV_CHAMP, endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const endedView = selectEventChampionshipView({
      ...SNAP,
      events: [endedChamp],
    }, 'ev-champ', game, undefined, '내닉')!;
    expect(endedView.resultStage).not.toBeNull();
    expect(endedView.resultStage).toMatchObject({
      eventId: 'ev-champ',
      mode: 'podium',
      pullPrompt: '대회 순위가 확정됐으니 지금 챔질해 결과를 낚아 올려 보세요.',
      stageTitle: '최종 시상대',
      participantSummary: '총 18명 참가',
    });
    expect(endedView.resultStage!.catches.map(c => c.rank)).toEqual([1, 2, 3]);
    expect(endedView.resultStage!.myOutcome).toMatchObject({
      kind: 'participated',
      title: '아쉽게도 이번엔 인연이 닿지 않았어요',
      body: '이번에 남긴 기록은 그대로 간직하고 다음 이벤트에서 반가운 입질을 기다려 보세요.',
    });
    expect(endedView.resultStage!.myOutcome.metrics).toEqual([
      { label: '최종 순위', value: '5위' },
      { label: '총점', value: '430점' },
      { label: '포획 수', value: '5마리' },
      { label: '최고 기록 어종', value: '글라키 (400점)' },
    ]);
  });

  it('selectEventDrawView는 단독/복수 당첨 모드와 점괘판, 날짜별 보드를 조립한다', () => {
    const fiveDayEv: LiveEventSummary = {
      ...EV_DRAW,
      startsAt: '2026-11-30T21:00:00.000Z',
      endsAt: '2026-12-05T21:00:00.000Z',
    };
    const midNow = Date.parse('2026-12-03T12:00:00.000Z');
    const view = selectEventDrawView({
      ...SNAP,
      now: '2026-12-03T12:00:00.000Z',
      events: [fiveDayEv],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          days: [
            { day: '2026-12-01', kind: 'grand-catch', index: 5, score: 97 },
            { day: '2026-12-03', kind: 'fish', index: 5, score: 88 },
          ],
        },
      },
    }, 'ev-draw', midNow)!;
    expect(view.days.map(d => [d.day, d.status])).toEqual([
      ['2026-12-01', 'attended'],
      ['2026-12-02', 'missed'],
      ['2026-12-03', 'attended'],
      ['2026-12-04', 'upcoming'],
      ['2026-12-05', 'upcoming'],
    ]);
    expect(view.resultStage).toBeNull();

    const endedDraw: LiveEventSummary = { ...EV_DRAW, endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const baseLook = { shirt: 1, pants: 2, hat: null, outfit: 'base', costume: null, boatSkin: null };
    const soloDrawn = selectEventDrawView({
      ...SNAP,
      events: [endedDraw],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          drawn: true,
          drawnAt: NOW,
          eligibleCount: 38,
          tieCount: 2,
          won: false,
          winners: [{ rank: 1, nickname: '운빨왕', look: baseLook, me: false, score: 290, attendedDays: 5 }],
        },
      },
    }, 'ev-draw')!;
    expect(soloDrawn.resultStage).toMatchObject({
      mode: 'single-winner',
      pullPrompt: '1위 집계가 끝났으니 지금 챔질해 최종 결과를 건져 올려 보세요.',
      stageTitle: '최종 1위 발표',
      participantSummary: '총 38명 참여',
      tieBadge: '동점 추첨 선정',
    });
    expect(soloDrawn.resultStage!.podium).toBeUndefined();
    expect(soloDrawn.podium.map(p => p.place)).toEqual([2, 1, 3]);
    expect(soloDrawn.resultStage!.myOutcome).toMatchObject({
      kind: 'participated',
      metrics: [
        { label: '출석 일수', value: '2일' },
        { label: '행운 점수', value: '185점' },
        { label: '최종 순위', value: '3위' },
      ],
    });

    const multiDrawn = selectEventDrawView({
      ...SNAP,
      events: [endedDraw],
      drawById: {
        'ev-draw': {
          ...DRAW_STATE,
          drawn: true,
          drawnAt: NOW,
          attendedDays: 0,
          totalScore: 0,
          rank: null,
          won: false,
          winners: [
            { rank: 1, nickname: '운빨왕', look: baseLook, me: false, score: 290 },
            { rank: 2, nickname: '행운아', look: baseLook, me: false, score: 240 },
          ],
        },
      },
    }, 'ev-draw')!;
    expect(multiDrawn.resultStage?.mode).toBe('multi-winner');
    expect(multiDrawn.resultStage?.podium).toBeUndefined();
    expect(multiDrawn.podium.map(p => p.place)).toEqual([2, 1, 3]);
    expect(multiDrawn.resultStage?.myOutcome).toMatchObject({
      kind: 'spectator',
      title: '참여 기록 없음',
      body: '이번 이벤트에는 참여 기록이 없어 발표된 결과만 볼 수 있어요.',
      metrics: [],
    });
  });

  it('시상대는 참여자가 0명·1명·2명이어도 항상 [2, 1, 3] 3슬롯을 반환한다', () => {
    const emptyView = selectEventChampionshipView({ ...SNAP, championshipById: {} }, 'ev-champ', newState())!;
    expect(emptyView.podium).toEqual([
      { place: 2, entry: null },
      { place: 1, entry: null },
      { place: 3, entry: null },
    ]);

    const oneView = selectEventChampionshipView({
      ...SNAP,
      championshipById: {
        'ev-champ': {
          ...CHAMP_STATE,
          top: [{ rank: 1, userId: 'u1', nickname: '혼자일등', score: 900, me: true }],
          rank: 1,
        },
      },
    }, 'ev-champ', newState())!;
    expect(oneView.podium[0].entry).toBeNull();
    expect(oneView.podium[1].entry).toMatchObject({ place: 1, nickname: '혼자일등', score: 900, me: true });
    expect(oneView.podium[2].entry).toBeNull();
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

    // 중복 호출은 리스너를 다시 부르지 않는다
    const snapBefore = getRevealedEventIdsSnapshot();
    markEventResultRevealed('ev-trio');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getRevealedEventIdsSnapshot()).toBe(snapBefore);

    markEventResultRevealed('ev-draw');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getRevealedEventIdsSnapshot()).toEqual(['ev-trio', 'ev-draw']);

    unsub();
    markEventResultRevealed('ev-champ');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('localStorage.setItem이 예외를 던져도 메모리 폴백으로 개봉 상태와 참조 안정성을 유지하고 리스너에 알린다', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '{broken-json',
      setItem: () => { throw new Error('quota exceeded'); },
    });
    const listener = vi.fn();
    const unsub = subscribeRevealedEvents(listener);

    expect(isEventResultRevealed('ev-trio')).toBe(false);
    expect(() => markEventResultRevealed('ev-trio')).not.toThrow();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(isEventResultRevealed('ev-trio')).toBe(true);

    const snap1 = getRevealedEventIdsSnapshot();
    const snap2 = getRevealedEventIdsSnapshot();
    expect(snap1).toEqual(['ev-trio']);
    expect(snap2).toBe(snap1);

    // 중복 호출은 리스너를 다시 부르지 않고 같은 참조를 유지한다
    markEventResultRevealed('ev-trio');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getRevealedEventIdsSnapshot()).toBe(snap1);

    // 기존 저장소 값과 메모리 폴백 목록의 합집합을 참조 안정적으로 반환한다
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify(['ev-stored']),
      setItem: () => { throw new Error('quota exceeded'); },
    });
    const unionSnap1 = getRevealedEventIdsSnapshot();
    const unionSnap2 = getRevealedEventIdsSnapshot();
    expect(unionSnap1).toEqual(['ev-stored', 'ev-trio']);
    expect(unionSnap2).toBe(unionSnap1);

    unsub();
  });

  it('localStorage가 null이어도 메모리 폴백으로 개봉 상태와 참조 안정성을 유지하고 리스너에 알린다', () => {
    vi.stubGlobal('localStorage', null);
    const listener = vi.fn();
    const unsub = subscribeRevealedEvents(listener);

    expect(isEventResultRevealed('ev-draw')).toBe(false);
    markEventResultRevealed('ev-draw');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(isEventResultRevealed('ev-draw')).toBe(true);

    const snap1 = getRevealedEventIdsSnapshot();
    const snap2 = getRevealedEventIdsSnapshot();
    expect(snap1).toEqual(['ev-draw']);
    expect(snap2).toBe(snap1);

    resetRevealedEventsForTest();
    expect(getRevealedEventIdsSnapshot()).toEqual([]);

    unsub();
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
          completedAt: NOW,
          drawn: true,
          drawnAt: NOW,
          won: false,
          winners: [{ rank: 1, nickname: '우승자', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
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

    // 진행 중 이벤트가 없고 지난 이벤트만 있으면 기본 탭은 past다
    const pastOnly = partitionEventList(items.filter(i => i.group === 'past'));
    expect(pastOnly.defaultTab).toBe('past');
    expect(pastOnly.pastHasAlert).toBe(true);

    // 둘 다 비어 있으면 기본 탭은 live다
    const empty = partitionEventList([]);
    expect(empty.defaultTab).toBe('live');
    expect(empty.liveHasAlert).toBe(false);
    expect(empty.pastHasAlert).toBe(false);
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
      trioById: {
        'ev-trio': {
          ...TRIO_STATE,
          drawn: true,
          drawnAt: NOW,
          won: true,
          myDrawReward: { kind: 'costume', id: 'angler-champion', qty: 1, gold: 5000 },
          slots: [{ fishId: 'retired-fish-xyz', form: 'normal', completed: false, completedAt: null }],
        },
      },
    };
    const trioView = selectEventTrioView(unknownSlotSnap, 'ev-trio')!;
    expect(trioView.slots[0].name).toBe('알 수 없는 물고기');
    expect(trioView.resultStage?.myOutcome.inGameRewards).toEqual([
      { kind: 'costume', id: 'angler-champion' },
      { kind: 'gold', amount: 5000 },
    ]);
  });
});
