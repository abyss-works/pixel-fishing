import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newState } from '../../../../game/rules/logic';
import type {
  EventChampionshipState,
  EventDexSnapshot,
  EventDrawState,
  EventTrioState,
  EventsSnapshot,
} from '../../../../platform/api';
import { allowConsentGate, resetConsentGate } from '../../../../features/account/service/consentGate';
import { sessionKey } from '../../../../features/account/service/session';
import { resetRevealedEventsForTest } from '../../../../features/events/model/events';

const apiMock = vi.hoisted(() => ({
  readEvents: vi.fn(),
  isConfigured: true,
}));

const sfxMock = vi.hoisted(() => ({
  emitEventPullCue: vi.fn((_cue?: string) => true),
}));

const motionMock = vi.hoisted(() => ({
  reduced: false,
}));

vi.mock('../../../../platform/api', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../../platform/api')>();
  return {
    ...mod,
    readEvents: apiMock.readEvents,
    api: {
      ...mod.api,
      auth: {
        ...mod.api.auth,
        get isConfigured() { return apiMock.isConfigured; },
        ensureSession: vi.fn(async () => 'u1'),
      },
    },
  };
});

vi.mock('../../../../features/sound/service/soundEvents', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../../features/sound/service/soundEvents')>();
  return {
    ...mod,
    emitEventPullCue: sfxMock.emitEventPullCue,
  };
});

vi.mock('../../../../features/display/service/reducedMotion', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../../features/display/service/reducedMotion')>();
  return {
    ...mod,
    useReducedMotion: () => motionMock.reduced,
  };
});

import EventsModal from './EventsModal';

const NOW = '2026-12-01T12:00:00.000Z';
const EMPTY_DEX: EventDexSnapshot = { counts: {}, appearances: {} };

const SAMPLE_TRIO: EventTrioState = {
  eventId: 'ev-trio',
  slots: [
    { fishId: 'mackerel', form: 'normal', completed: true, completedAt: NOW },
    { fishId: 'squid', form: 'normal', completed: true, completedAt: NOW },
    { fishId: 'sailfish', form: 'normal', completed: true, completedAt: NOW },
  ],
  completedAt: NOW,
  claimedAt: null,
  won: true,
  rewardPin: '1234567890123456',
  rewardExpiresAt: '2026-12-31T14:59:59.000Z',
  myDrawReward: null,
};

const SAMPLE_CHAMP: EventChampionshipState = {
  eventId: 'ev-champ',
  score: 520,
  bestFishId: 'event-glaaki',
  bestFishScore: 400,
  catches: 4,
  dex: { 'event-glaaki': { normal: 1, variant: 0 } },
  hatsGranted: [],
  pendingGold: 2400,
  pendingFame: 8,
  rank: 4,
  participantCount: 24,
  top: [
    { rank: 1, userId: 'u1', nickname: '금메달', score: 2000, look: { shirt: 0, pants: 0, outfit: 'fisher', hat: null }, me: false },
    { rank: 2, userId: 'u2', nickname: '은메달', score: 1500, look: { shirt: 0, pants: 0, outfit: 'sunset', hat: null }, me: false },
    { rank: 3, userId: 'u3', nickname: '동메달', score: 900, look: { shirt: 0, pants: 0, outfit: 'navy', hat: null }, me: false },
    { rank: 4, userId: 'me', nickname: '내캐릭터', score: 520, look: null, me: true },
  ],
};

const SAMPLE_DRAW: EventDrawState = {
  eventId: 'ev-draw',
  totalScore: 185,
  attendedDays: 2,
  days: [
    { day: '2026-12-01', kind: 'grand-catch', index: 5, score: 97 },
    { day: '2026-12-02', kind: 'fish', index: 5, score: 88 },
    { day: '2026-12-03', kind: null, index: null, score: null },
    { day: '2026-12-04', kind: null, index: null, score: null },
    { day: '2026-12-05', kind: null, index: null, score: null },
  ],
  rank: 2,
  top: [
    { rank: 1, userId: 'u1', nickname: '운빨일등', score: 290, look: null, me: false },
    { rank: 2, userId: 'me', nickname: '내캐릭터', score: 185, look: null, me: true },
    { rank: 3, userId: 'u3', nickname: '삼등왕', score: 170, look: null, me: false },
  ],
  won: false,
  myDrawReward: null,
};

const SAMPLE_SNAP: EventsSnapshot = {
  now: NOW,
  events: [
    {
      id: 'ev-trio',
      kind: 'trio',
      title: '삼총사를 낚아라',
      description: '목표 어종 3마리를 모두 낚아 응모하세요.',
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-06T12:00:00.000Z',
      active: true,
      config: {},
    },
    {
      id: 'ev-champ',
      kind: 'championship',
      title: '강태공 선수권 대회',
      description: '분지 호수에서 실력을 겨루고 보상을 정산하세요.',
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-11T12:00:00.000Z',
      active: true,
      config: {},
    },
    {
      id: 'ev-draw',
      kind: 'draw',
      title: '천하제일 행운왕',
      description: '매일 운세 점수를 쌓아 행운왕에 도전하세요.',
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-06T12:00:00.000Z',
      active: true,
      config: {},
    },
  ],
  trioById: { 'ev-trio': SAMPLE_TRIO },
  championshipById: { 'ev-champ': SAMPLE_CHAMP },
  drawById: { 'ev-draw': SAMPLE_DRAW },
  eventDex: EMPTY_DEX,
};

function renderModal(props: Partial<Parameters<typeof EventsModal>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionKey, 'u1');
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <Wrapper>
      <EventsModal
        accountState="account"
        game={newState()}
        nickname="내캐릭터"
        onEnterEventZone={vi.fn()}
        onLeaveEventZone={vi.fn()}
        onSettleEventReward={vi.fn()}
        onConnectGoogle={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
    </Wrapper>,
  );
}

describe('EventsModal', () => {
  beforeEach(() => {
    apiMock.readEvents.mockReset();
    sfxMock.emitEventPullCue.mockReset();
    motionMock.reduced = false;
    window.localStorage.removeItem('pf-event-revealed-v1');
    resetRevealedEventsForTest();
    allowConsentGate();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.removeItem('pf-event-revealed-v1');
    resetRevealedEventsForTest();
    resetConsentGate();
    cleanup();
  });

  it('게스트는 구글 계정 연결 안내와 연결 버튼을 본다', () => {
    const onConnectGoogle = vi.fn();
    renderModal({ accountState: 'guest', onConnectGoogle });
    expect(screen.getByText('계정 연결 필요')).toBeInTheDocument();
    expect(screen.getByText('구글 계정을 연결하면 이벤트에 참여할 수 있어요.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '구글 계정 연결' }));
    expect(onConnectGoogle).toHaveBeenCalledTimes(1);
    expect(apiMock.readEvents).not.toHaveBeenCalled();
  });

  it('1단계 목록에서 3개 이벤트 카드와 남은 일수, 상세 진입을 제공한다', async () => {
    apiMock.readEvents.mockResolvedValue(SAMPLE_SNAP);
    renderModal();

    await waitFor(() => expect(screen.getByLabelText('진행 중인 이벤트 목록')).toBeInTheDocument());
    expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument();
    expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument();
    expect(screen.getByText('천하제일 행운왕')).toBeInTheDocument();
    expect(screen.getAllByText('5일 남음')).toHaveLength(2);
    expect(screen.getByText('10일 남음')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    const targetList = screen.getByLabelText('목표 어종 목록');
    expect(within(targetList).getByText('태평양 연안')).toBeInTheDocument();
    expect(within(targetList).getByText('태평양 (마리아나 해구)')).toBeInTheDocument();
    expect(within(targetList).getByText('동남아 (드래곤 홀)')).toBeInTheDocument();
    expect(screen.getByText('당첨을 축하해요')).toBeInTheDocument();
    expect(screen.getByText('1234567890123456')).toBeInTheDocument();
    expect(screen.getByLabelText('교환권 바코드')).toBeInTheDocument();
    expect(screen.getByText('유효기간 2026년 12월 31일까지')).toBeInTheDocument();
    expect(screen.getByText('교환권 번호가 유출되지 않도록 다른 사람에게 공유하지 마세요.')).toBeInTheDocument();
    expect(document.querySelectorAll('input')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    expect(screen.getByLabelText('진행 중인 이벤트 목록')).toBeInTheDocument();
  });

  it('동종 2개 트리오와 가변 5슬롯을 독립적으로 렌더링한다', async () => {
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [
        { ...SAMPLE_SNAP.events[0], id: 'trio-1', title: '봄 2종 낚기' },
        { ...SAMPLE_SNAP.events[0], id: 'trio-2', title: '겨울 5종 낚기' },
      ],
      trioById: {
        'trio-1': {
          ...SAMPLE_TRIO,
          eventId: 'trio-1',
          won: false,
          completedAt: null,
          rewardPin: null,
          slots: [
            { fishId: 'salmon', form: 'normal', completed: true, completedAt: NOW },
            { fishId: 'yellowtail', form: 'normal', completed: false, completedAt: null },
          ],
        },
        'trio-2': {
          ...SAMPLE_TRIO,
          eventId: 'trio-2',
          won: false,
          completedAt: null,
          rewardPin: null,
          slots: [
            { fishId: 'mackerel', form: 'normal', completed: true, completedAt: NOW },
            { fishId: 'squid', form: 'normal', completed: false, completedAt: null },
            { fishId: 'sailfish', form: 'normal', completed: false, completedAt: null },
            { fishId: 'salmon', form: 'variant', completed: false, completedAt: null },
            { fishId: 'yellowtail', form: 'normal', completed: false, completedAt: null },
          ],
        },
      },
      championshipById: {},
      drawById: {},
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('봄 2종 낚기')).toBeInTheDocument());
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('1 / 5')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /겨울 5종 낚기/ }));
    expect(screen.getByLabelText('목표 어종 목록').children).toHaveLength(5);
    expect(screen.getByText('목표 어종 5마리를 모두 낚으면 추첨에 자동 응모돼요.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    fireEvent.click(screen.getByRole('button', { name: /봄 2종 낚기/ }));
    expect(screen.getByLabelText('목표 어종 목록').children).toHaveLength(2);
  });

  it('이벤트 2 대회 상세에서 헤더 입장 버튼, 순위 시상대, 정산 단가와 정산 버튼, 도감 9종과 한정 모자 배너를 표시한다', async () => {
    apiMock.readEvents.mockResolvedValue(SAMPLE_SNAP);
    const onEnterEventZone = vi.fn();
    const onSettleEventReward = vi.fn();
    renderModal({ onEnterEventZone, onSettleEventReward });

    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));

    expect(screen.queryByText('순위 집계 중')).toBeNull();
    const enterBtn = screen.getByRole('button', { name: '입장하기' });
    expect(enterBtn.closest('.border-b')).not.toBeNull();

    expect(screen.getByText('모두 같은 표준 장비로 낚은 누적 점수로 순위를 겨뤄요.')).toBeInTheDocument();
    const podium = screen.getByLabelText('순위 시상대');
    const places = [...podium.querySelectorAll('[data-place]')].map(el => el.getAttribute('data-place'));
    expect(places).toEqual(['2', '1', '3']);
    fireEvent.click(enterBtn);
    expect(onEnterEventZone).toHaveBeenCalledWith('ev-champ');

    fireEvent.click(screen.getByRole('button', { name: /정산/ }));
    expect(screen.getByText('2,400G')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '정산하기' }));
    expect(onSettleEventReward).toHaveBeenCalledWith('ev-champ');

    fireEvent.click(screen.getByRole('button', { name: /도감/ }));
    const hatBanner = screen.getByLabelText('대회 한정 모자 보상');
    expect(within(hatBanner).getByText('천지 강태공 삿갓')).toBeInTheDocument();
    expect(within(hatBanner).getByText('천년 비늘 왕관')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '어종 공개' }));
    expect(screen.getAllByText('거북복').length).toBeGreaterThanOrEqual(1);
  });

  it('삼총사 추첨 발표 후 낚싯대 챔질 연출을 거쳐 당첨자 발표, 내 참여 결과(보상·PIN), 연출 다시 보기를 제공한다', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          drawn: true,
          drawnAt: NOW,
          eligibleCount: 25,
          myDrawReward: { kind: 'costume', id: 'angler-champion', qty: 1, gold: 0 },
          winners: [
            { rank: 1, nickname: '내캐릭터', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: true },
            { rank: 2, nickname: '다른당첨자', look: { shirt: 1, pants: 1, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: false },
          ],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    expect(screen.getByText('결과 확인')).toBeInTheDocument();
    expect(document.querySelector('[data-alert="true"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByText('결과 발표')).toBeInTheDocument();
    expect(screen.getByText('추첨 결과가 도착했으니 지금 챔질해 당첨자를 낚아 올려 보세요.')).toBeInTheDocument();

    const pullBtn = screen.getByRole('button', { name: '챔질해서 결과 낚기' });
    fireEvent.click(pullBtn);
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('hook');

    const flush = (ts: number) => {
      const next = rafQueue.splice(0, rafQueue.length);
      for (const cb of next) cb(ts);
    };
    flush(100);
    flush(900);
    flush(1700);
    flush(2800);
    // 5.0초 템포이므로 3.0초 시점에는 아직 연출 진행 중
    expect(screen.queryByLabelText('당첨자 발표')).toBeNull();
    flush(4000);
    flush(5200);

    expect(sfxMock.emitEventPullCue.mock.calls.map(c => c[0])).toEqual([
      'hook',
      'reel1',
      'reel2',
      'reel3',
      'reel4',
      'splash',
      'epic',
      'settle',
    ]);

    await waitFor(() => expect(screen.getByLabelText('당첨자 발표')).toBeInTheDocument());
    const announceBox = screen.getByLabelText('당첨자 발표');
    expect(within(announceBox).getByText('내캐릭터').className).toContain('text-accent');
    expect(within(announceBox).getByText('나')).toBeInTheDocument();
    expect(within(announceBox).getByText('다른당첨자').className).not.toContain('text-accent');

    const myCard = screen.getByLabelText('내 참여 결과');
    expect(within(myCard).getByText('축하해요, 기쁜 결과를 낚았어요!')).toBeInTheDocument();
    expect(within(myCard).getByText('코스튬 강태공 세트')).toBeInTheDocument();
    expect(within(myCard).getByText('1234567890123456')).toBeInTheDocument();
    expect(within(myCard).getByRole('button', { name: '번호 복사' })).toBeInTheDocument();
    expect(within(myCard).getByLabelText('교환권 바코드')).toBeInTheDocument();

    // 연출 다시 보기를 누르면 공용 챔질 연출이 다시 열린다
    fireEvent.click(screen.getByRole('button', { name: '연출 다시 보기' }));
    expect(screen.getByRole('button', { name: '챔질해서 결과 낚기' })).toBeInTheDocument();

    // 목록으로 돌아오면 결과 확인 배지가 당첨 확정으로 즉시 갱신돼 있다
    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    expect(screen.queryByText('결과 확인')).toBeNull();
    expect(screen.getByText('당첨 확정')).toBeInTheDocument();
  });

  it('삼총사 미당첨 참여자와 미참여 관람자에게 각 분기 성적표를 표시한다', async () => {
    window.localStorage.setItem('pf-event-revealed-v1', JSON.stringify(['ev-trio']));
    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          won: false,
          drawn: true,
          drawnAt: NOW,
          completedAt: NOW,
          rewardPin: null,
          winners: [{ rank: 1, nickname: '다른당첨자', look: { shirt: 1, pants: 1, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByText('아쉽게도 이번엔 인연이 닿지 않았어요')).toBeInTheDocument();
    expect(screen.getByText('3 / 3 완주')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '번호 복사' })).toBeNull();
    cleanup();

    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          won: false,
          drawn: true,
          drawnAt: NOW,
          completedAt: null,
          rewardPin: null,
          slots: SAMPLE_TRIO.slots.map(s => ({ ...s, completed: false, completedAt: null })),
          winners: [{ rank: 1, nickname: '다른당첨자', look: { shirt: 1, pants: 1, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByText('참여 기록 없음')).toBeInTheDocument();
    expect(screen.getByText('이번 이벤트에는 참여 기록이 없어 발표된 결과만 볼 수 있어요.')).toBeInTheDocument();
  });

  it('행운왕 Space 키 챔질 연출과 단독 1위 발표, 동점 추첨 선정, 내 참여 기록을 표시한다', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const endedDraw = { ...SAMPLE_SNAP.events[2], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedDraw],
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          drawn: true,
          drawnAt: NOW,
          eligibleCount: 37,
          tieCount: 2,
          won: true,
          myDrawReward: { kind: 'boatSkin', id: 'angler-raft', qty: 1, gold: 0 },
          winners: [
            { rank: 1, nickname: '내캐릭터', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: true, score: 290, attendedDays: 5 },
          ],
          rewardPin: '555566667777',
          rewardExpiresAt: '2026-12-31T14:59:59.000Z',
          claimedAt: null,
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('천하제일 행운왕')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    expect(screen.getByRole('button', { name: '챔질해서 결과 낚기' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('hook');

    const flush = (ts: number) => {
      const next = rafQueue.splice(0, rafQueue.length);
      for (const cb of next) cb(ts);
    };
    flush(100);
    flush(1000);
    flush(1800);
    // 3.6초 템포이므로 2.0초 시점에는 아직 연출 진행 중
    expect(screen.queryByLabelText('최종 1위 발표')).toBeNull();
    flush(2600);
    flush(3800);

    expect(sfxMock.emitEventPullCue.mock.calls.map(c => c[0])).toEqual([
      'hook',
      'reel1',
      'reel2',
      'reel3',
      'reel4',
      'legend',
      'settle',
    ]);

    await waitFor(() => expect(screen.getByLabelText('최종 1위 발표')).toBeInTheDocument());
    expect(screen.getByText('동점 추첨 선정')).toBeInTheDocument();
    expect(screen.getByText('총 37명 참여')).toBeInTheDocument();
    expect(screen.getByText('배 스킨 강태공 뗏목')).toBeInTheDocument();
    expect(screen.getByText('555566667777')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '연출 다시 보기' })).toBeInTheDocument();
  });

  it('강태공 선수권 종료 상태는 Enter 키 챔질 연출로 최종 시상대와 내 기록을 표시하고 정산·도감 탭을 유지한다', async () => {
    motionMock.reduced = true;
    const endedChamp = { ...SAMPLE_SNAP.events[1], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const onSettleEventReward = vi.fn();
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedChamp],
      championshipById: { 'ev-champ': SAMPLE_CHAMP },
    });
    renderModal({ onSettleEventReward });

    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());
    expect(screen.getByText('결과 확인')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
    expect(screen.getByText('대회 종료')).toBeInTheDocument();
    expect(screen.getByText('대회 순위가 확정됐으니 지금 챔질해 결과를 낚아 올려 보세요.')).toBeInTheDocument();

    // 동작 축소 모드에서 Enter 키 챔질 시 즉시 결과를 개봉한다
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('hook');

    await waitFor(() => expect(screen.getByLabelText('최종 시상대')).toBeInTheDocument());
    expect(screen.getByText('총 24명 참가')).toBeInTheDocument();
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    expect(screen.getByText('아쉽게도 이번엔 인연이 닿지 않았어요')).toBeInTheDocument();
    expect(screen.getByText('글라키 (400점)')).toBeInTheDocument();

    // 정산 탭과 도감 탭 전환이 정상 동작한다
    fireEvent.click(screen.getByRole('button', { name: /정산/ }));
    fireEvent.click(screen.getByRole('button', { name: '정산하기' }));
    expect(onSettleEventReward).toHaveBeenCalledWith('ev-champ');
    fireEvent.click(screen.getByRole('button', { name: /도감/ }));
    expect(screen.getByLabelText('대회 한정 모자 보상')).toBeInTheDocument();
  });

  it('챔질 연출 진행 중 결과 바로 보기 버튼으로 즉시 결과 발표로 넘어갈 수 있다', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    const winners = Array.from({ length: 6 }, (_, idx) => ({
      rank: idx + 1,
      nickname: `당첨자${idx + 1}`,
      look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null },
      me: idx === 0,
    }));
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          drawn: true,
          drawnAt: NOW,
          eligibleCount: 50,
          rewardPin: null,
          myDrawReward: { kind: 'gold', id: null, qty: 0, gold: 30000 },
          winners,
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    fireEvent.click(screen.getByRole('button', { name: '챔질해서 결과 낚기' }));

    const skipBtn = screen.getByRole('button', { name: '결과 바로 보기' });
    fireEvent.click(skipBtn);

    await waitFor(() => expect(screen.getByLabelText('당첨자 발표')).toBeInTheDocument());
    expect(screen.getByText('30,000G')).toBeInTheDocument();
    expect(screen.getByText('당첨자6')).toBeInTheDocument();
  });

  it('시상대 모드 연출은 3위·2위 인양 후 1위 직전 뜸 들이기 긴장음과 1위 인양, 팡파르를 중복 없이 재생한다', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const endedChamp = { ...SAMPLE_SNAP.events[1], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedChamp],
      championshipById: { 'ev-champ': SAMPLE_CHAMP },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
    fireEvent.click(screen.getByRole('button', { name: '챔질해서 결과 낚기' }));

    const flush = (ts: number) => {
      const next = rafQueue.splice(0, rafQueue.length);
      for (const cb of next) cb(ts);
    };
    flush(100);
    // 릴링 중 여러 프레임이 돌아도 reel1~reel4는 각 1회씩만 재생된다
    flush(700);
    flush(850);
    flush(1100);
    flush(1350);
    flush(1600);
    // 3위·2위 인양
    flush(1800);
    flush(2400);
    // 1위 직전 뜸 들이기 구간에서 여러 프레임이 돌아도 preCrown은 1회만 재생된다
    flush(2900);
    flush(3100);
    // 1위 인양 및 여운
    flush(3600);
    flush(4400);
    expect(screen.queryByLabelText('최종 시상대')).toBeNull();
    flush(5500);

    await waitFor(() => expect(screen.getByLabelText('최종 시상대')).toBeInTheDocument());
    expect(sfxMock.emitEventPullCue.mock.calls.map(c => c[0])).toEqual([
      'hook',
      'reel1',
      'reel2',
      'reel3',
      'reel4',
      'splash',
      'splash',
      'preCrown',
      'legend',
      'settle',
    ]);
  });
});
