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
import { HOTKEY_TIER, resetKeyScopes, useKeyBlocker } from '../../../ui/hotkeys';

const apiMock = vi.hoisted(() => ({
  readEvents: vi.fn(),
  isConfigured: true,
}));

const sfxMock = vi.hoisted(() => ({
  emitEventPullCue: vi.fn(() => true),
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

function setupRafQueue() {
  const rafQueue: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const flush = (ts: number) => {
    const next = rafQueue.splice(0, rafQueue.length);
    for (const cb of next) cb(ts);
  };
  return { flush };
}

describe('EventsModal', () => {
  beforeEach(() => {
    apiMock.readEvents.mockReset();
    sfxMock.emitEventPullCue.mockReset();
    window.localStorage.removeItem('pf-event-revealed-v1');
    resetRevealedEventsForTest();
    resetKeyScopes();
    allowConsentGate();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.removeItem('pf-event-revealed-v1');
    resetRevealedEventsForTest();
    resetKeyScopes();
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

  it('1단계 목록에서 진행 중과 지난 이벤트 서브탭을 전환하고 기본 탭을 선택한다', async () => {
    const endedTrio = {
      ...SAMPLE_SNAP.events[0],
      id: 'ev-trio-past',
      title: '지난 삼총사',
      endsAt: '2026-11-30T21:00:00.000Z',
      active: false,
    };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [SAMPLE_SNAP.events[1], endedTrio],
      trioById: {
        'ev-trio-past': {
          ...SAMPLE_TRIO,
          eventId: 'ev-trio-past',
          drawn: true,
          drawnAt: NOW,
          winners: [{ rank: 1, nickname: '당첨자', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
      championshipById: { 'ev-champ': SAMPLE_CHAMP },
      drawById: {},
    });
    renderModal();

    await waitFor(() => expect(screen.getByLabelText('진행 중인 이벤트 목록')).toBeInTheDocument());
    expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument();
    expect(screen.queryByText('지난 삼총사')).toBeNull();
    expect(screen.queryByText('열어 보기')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /지난 이벤트/ }));
    const pastList = screen.getByLabelText('지난 이벤트 목록');
    expect(pastList).toBeInTheDocument();
    expect(screen.getByText('지난 삼총사')).toBeInTheDocument();
    expect(screen.queryByText('강태공 선수권 대회')).toBeNull();
    expect(within(pastList).queryByText('종료')).toBeNull();
    expect(within(pastList).queryByText('열어 보기')).toBeNull();
  });

  it('진행 중 이벤트가 없고 지난 이벤트만 있으면 지난 이벤트 탭을 기본 선택한다', async () => {
    const endedChamp = { ...SAMPLE_SNAP.events[1], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedChamp],
      trioById: {},
      championshipById: { 'ev-champ': SAMPLE_CHAMP },
      drawById: {},
    });
    renderModal();

    await waitFor(() => expect(screen.getByLabelText('지난 이벤트 목록')).toBeInTheDocument());
    expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /진행 중/ }));
    expect(screen.getByText('진행 중인 이벤트가 없어요.')).toBeInTheDocument();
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
    expect(screen.getByText('당첨을 축하해요! 보상은 우편함에서 확인해 주세요.')).toBeInTheDocument();
    expect(screen.queryByLabelText('첨부 기프티콘 사진')).toBeNull();
    expect(screen.queryByRole('button', { name: /복사/ })).toBeNull();
    expect(document.querySelector('[aria-label*="바코드"]')).toBeNull();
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

    expect(screen.getByText('모두 같은 표준 장비로 누적 점수를 겨루며, 첫 입장 때 눈사람 코스튬을 우편으로 받아요.')).toBeInTheDocument();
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

  it('삼총사 미개봉 첫 진입 시 결과 오버레이가 자동 열리고 버튼 연타 100% 돌파 후 당첨자 발표와 내 참여 결과를 표시한다', async () => {
    const { flush } = setupRafQueue();
    const onClose = vi.fn();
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
    renderModal({ onClose });

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    expect(screen.getByText('결과 확인')).toBeInTheDocument();
    expect(document.querySelector('[data-alert="true"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    // 뒤쪽 원래 상세 화면(목표 어종 목록)과 전용 결과 오버레이가 함께 존재한다
    expect(screen.getByLabelText('목표 어종 목록')).toBeInTheDocument();
    expect(screen.getByText('결과 발표')).toBeInTheDocument();
    expect(screen.getByLabelText('결과 개봉 연출')).toBeInTheDocument();

    // 1타: 챔질해서 결과 낚기 -> 힘겨루기 진입 및 당기는 힘 게이지 표시
    fireEvent.click(screen.getByRole('button', { name: '챔질해서 결과 낚기' }));
    expect(screen.getByRole('progressbar', { name: '당기는 힘' })).toHaveAttribute('aria-valuenow', '14');
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('reel1');

    // 추가 7타(총 8타): 100% 돌파 -> break + hook 효과음
    const mashBtn = screen.getByRole('button', { name: '힘껏 당기기' });
    for (let i = 0; i < 7; i += 1) {
      fireEvent.click(mashBtn);
    }
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('hook');
    expect(screen.getByRole('button', { name: '결과를 낚아 올리는 중' })).toBeDisabled();

    // break 0.28초 경과 후 pulling 타임라인 완료까지 진행
    flush(100);
    flush(500);
    flush(6500);

    await waitFor(() => expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument());
    const overlay = screen.getByRole('dialog', { name: '당첨자 발표' });
    expect(within(overlay).getByText('내캐릭터').className).toContain('text-accent');
    expect(within(overlay).getByText('나')).toBeInTheDocument();
    expect(within(overlay).getByText('다른당첨자').className).not.toContain('text-accent');
    expect(within(overlay).queryByText('1등 당첨')).toBeNull();
    expect(within(overlay).getAllByText('당첨')).toHaveLength(2);
    expect(within(overlay).getAllByText('3종 완주')).toHaveLength(2);

    const myCard = screen.getByLabelText('내 참여 결과');
    expect(within(myCard).getByText('축하해요, 기쁜 결과를 낚았어요!')).toBeInTheDocument();
    expect(myCard.querySelector('[data-reward-chip="costume"]')).toHaveTextContent('강태공 세트');
    expect(within(myCard).getByText('보상은 우편함에서 확인해 주세요.')).toBeInTheDocument();
    expect(within(myCard).queryByLabelText('첨부 기프티콘 사진')).toBeNull();
    expect(within(myCard).queryByRole('button', { name: /복사/ })).toBeNull();
    expect(myCard.querySelector('[aria-label*="바코드"]')).toBeNull();

    // 연출 다시 보기를 누르면 공용 챔질 연출이 다시 열린다
    fireEvent.click(screen.getByRole('button', { name: '연출 다시 보기' }));
    expect(screen.getByRole('button', { name: '챔질해서 결과 낚기' })).toBeInTheDocument();

    // Esc를 누르면 결과 오버레이만 닫히고 뒤쪽 상세 화면(목표 어종 목록)과 EventsModal이 유지된다
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(screen.getByLabelText('목표 어종 목록')).toBeInTheDocument();
    expect(screen.queryByText(/오른쪽 위 결과 확인 버튼/)).toBeNull();
    expect(screen.getByText('총 응모 인원 25명')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // 목록으로 돌아오면 결과 확인 배지가 당첨 확정으로 갱신돼 있고 재진입 시 자동 오픈하지 않는다
    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    expect(screen.queryByText('결과 확인')).toBeNull();
    expect(screen.getByText('당첨 확정')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.queryByRole('dialog', { name: '당첨자 발표' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '결과 확인' }));
    expect(screen.getByRole('dialog', { name: '당첨자 발표' })).toBeInTheDocument();
    expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument();
  });

  it('개봉 완료 전 오버레이를 닫으면 미개봉 상태가 유지되고 재진입 시 다시 자동 오픈한다', async () => {
    setupRafQueue();
    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          drawn: true,
          drawnAt: NOW,
          winners: [{ rank: 1, nickname: '당첨자', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByLabelText('결과 개봉 연출')).toBeInTheDocument();

    // X 버튼으로 결과 오버레이만 닫는다 (마지막 닫기 버튼이 최상단 오버레이의 X)
    const closeBtns = screen.getAllByRole('button', { name: '닫기' });
    fireEvent.click(closeBtns[closeBtns.length - 1]);
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(screen.getByLabelText('목표 어종 목록')).toBeInTheDocument();

    // 목록으로 돌아가면 여전히 미개봉 결과 확인 배지가 유지된다
    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    expect(screen.getByText('결과 확인')).toBeInTheDocument();

    // 재진입 시 여전히 미개봉이므로 오버레이가 다시 자동 오픈된다
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByLabelText('결과 개봉 연출')).toBeInTheDocument();
  });

  it('삼총사 미당첨 참여자와 미참여 관람자는 결과 확인 버튼으로 각 분기 성적표를 본다', async () => {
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
          winners: [{ rank: 1, nickname: '다른당첨자', look: { shirt: 1, pants: 1, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    fireEvent.click(screen.getByRole('button', { name: '결과 확인' }));
    expect(screen.getByText('아쉽게도 이번엔 인연이 닿지 않았어요')).toBeInTheDocument();
    expect(screen.getByText('3 / 3 완주')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /복사/ })).toBeNull();
    expect(screen.queryByLabelText('첨부 기프티콘 사진')).toBeNull();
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
          slots: SAMPLE_TRIO.slots.map(s => ({ ...s, completed: false, completedAt: null })),
          winners: [{ rank: 1, nickname: '다른당첨자', look: { shirt: 1, pants: 1, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    fireEvent.click(screen.getByRole('button', { name: '결과 확인' }));
    expect(screen.getByText('참여 기록 없음')).toBeInTheDocument();
    expect(screen.getByText('이번 이벤트에는 참여 기록이 없어 발표된 결과만 볼 수 있어요.')).toBeInTheDocument();
  });

  it('행운왕 Space 키 연타로 100% 돌파 후 단독 1위 발표, 동점 추첨 선정, 내 참여 기록을 표시하고 오버레이 닫기 후 점괘판을 유지한다', async () => {
    const { flush } = setupRafQueue();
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
          claimedAt: null,
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('천하제일 행운왕')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    expect(screen.getByRole('button', { name: '챔질해서 결과 낚기' })).toBeInTheDocument();

    // e.repeat=true는 무시된다
    fireEvent.keyDown(document, { key: ' ', code: 'Space', repeat: true });
    expect(screen.queryByRole('progressbar', { name: '당기는 힘' })).toBeNull();

    // Space 8회 연타로 100% 돌파
    for (let i = 0; i < 8; i += 1) {
      fireEvent.keyDown(document, { key: ' ', code: 'Space' });
    }
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('hook');

    flush(100);
    flush(500);
    flush(5000);

    await waitFor(() => expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument());
    const drawDialog = screen.getByRole('dialog', { name: '최종 1위 발표' });
    expect(drawDialog).toBeInTheDocument();
    expect(within(drawDialog).queryByLabelText('순위 시상대')).toBeNull();
    expect(screen.getByText('동점 추첨 선정')).toBeInTheDocument();
    expect(screen.getByText('총 37명 참여')).toBeInTheDocument();
    expect(drawDialog.querySelector('[data-reward-chip="boatSkin"]')).toHaveTextContent('강태공 뗏목');
    expect(screen.getByText('보상은 우편함에서 확인해 주세요.')).toBeInTheDocument();
    expect(screen.queryByLabelText('첨부 기프티콘 사진')).toBeNull();
    expect(screen.getByRole('button', { name: '연출 다시 보기' })).toBeInTheDocument();

    // 오버레이 닫기 후 행운왕 순위 탭의 위치 안내 사족이 없고 점괘판 탭 전환이 정상 동작한다
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByText(/오른쪽 위 결과 확인 버튼/)).toBeNull();
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /점괘판/ }));
    expect(screen.getByLabelText('행운 출석 점괘판')).toBeInTheDocument();
  });

  it('강태공 선수권 종료 상태는 Enter 키 연타로 최종 시상대를 표시하고 닫기 후 원래 순위, 정산, 도감 탭을 유지한다', async () => {
    const { flush } = setupRafQueue();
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

    for (let i = 0; i < 8; i += 1) {
      fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' });
    }
    expect(sfxMock.emitEventPullCue).toHaveBeenCalledWith('hook');

    flush(100);
    flush(500);
    flush(6500);

    await waitFor(() => expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: '최종 시상대' })).toBeInTheDocument();
    expect(screen.getByText('총 24명 참가')).toBeInTheDocument();
    expect(screen.getByText('아쉽게도 이번엔 인연이 닿지 않았어요')).toBeInTheDocument();
    expect(screen.getByText('글라키 (400점)')).toBeInTheDocument();

    // 오버레이 닫기 후 원래 순위, 정산, 도감 탭이 그대로 유지되고 위치 안내 사족이 없다
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '최종 시상대' })).toBeNull();
    expect(screen.queryByText(/오른쪽 위 결과 확인 버튼/)).toBeNull();
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /정산/ }));
    fireEvent.click(screen.getByRole('button', { name: '정산하기' }));
    expect(onSettleEventReward).toHaveBeenCalledWith('ev-champ');
    fireEvent.click(screen.getByRole('button', { name: /도감/ }));
    expect(screen.getByLabelText('대회 한정 모자 보상')).toBeInTheDocument();
  });

  it('힘겨루기 진행 중 결과 바로 보기 버튼으로 즉시 결과 발표로 넘어갈 수 있다', async () => {
    setupRafQueue();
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

    await waitFor(() => expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: '당첨자 발표' })).toBeInTheDocument();
    expect(screen.getByText('30,000G')).toBeInTheDocument();
    expect(screen.getByText('당첨자6')).toBeInTheDocument();
    // 사진 없는 골드 단독 당첨 시 기프티콘 사진 카드와 구형 번호/바코드 상자가 렌더되지 않는다
    const myCard = screen.getByLabelText('내 참여 결과');
    expect(within(myCard).queryByLabelText('첨부 기프티콘 사진')).toBeNull();
    expect(within(myCard).queryByRole('button', { name: /복사/ })).toBeNull();
    expect(myCard.querySelector('[aria-label*="바코드"]')).toBeNull();
    expect(within(myCard).getByText('보상은 우편함에서 확인해 주세요.')).toBeInTheDocument();
  });

  it('결과 오버레이는 EventsModal 카드(.pf-frame) 바깥에 렌더되고 백드롭 클릭 시 결과 오버레이만 닫힌다', async () => {
    setupRafQueue();
    const onClose = vi.fn();
    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          drawn: true,
          drawnAt: NOW,
          winners: [{ rank: 1, nickname: '당첨자', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });
    renderModal({ onClose });

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));

    const overlayDialog = screen.getByRole('dialog', { name: '당첨자 발표' });
    expect(overlayDialog.closest('.pf-frame')).toBeNull();

    const backdrop = overlayDialog.parentElement;
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);

    expect(screen.queryByRole('dialog', { name: '당첨자 발표' })).toBeNull();
    expect(screen.getByLabelText('목표 어종 목록')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('상위 APP_MODAL 키 차단기가 활성화되면 결과 개봉 연출의 Space와 Enter 연타가 차단된다', async () => {
    setupRafQueue();
    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          drawn: true,
          drawnAt: NOW,
          winners: [{ rank: 1, nickname: '당첨자', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null } }],
        },
      },
    });

    function AppBlocker() {
      useKeyBlocker(undefined, { tier: HOTKEY_TIER.APP_MODAL });
      return null;
    }

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(sessionKey, 'u1');
    render(
      <QueryClientProvider client={client}>
        <EventsModal
          accountState="account"
          game={newState()}
          nickname="내캐릭터"
          onEnterEventZone={vi.fn()}
          onLeaveEventZone={vi.fn()}
          onSettleEventReward={vi.fn()}
          onConnectGoogle={vi.fn()}
          onClose={vi.fn()}
        />
        <AppBlocker />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByLabelText('결과 개봉 연출')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: ' ', code: 'Space' });
    fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' });
    expect(screen.queryByRole('progressbar', { name: '당기는 힘' })).toBeNull();
    expect(sfxMock.emitEventPullCue).not.toHaveBeenCalled();
  });

  it('당첨자 결과 오버레이는 인게임 보상 요약과 우편함 안내를 표시하고 사진 상자, 번호, 바코드를 렌더하지 않는다', async () => {
    window.localStorage.setItem('pf-event-revealed-v1', JSON.stringify(['ev-trio']));
    const endedTrio = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedTrio],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          drawn: true,
          drawnAt: NOW,
          won: true,
          myDrawReward: { kind: 'costume', id: 'angler-champion', qty: 1, gold: 5000 },
          winners: [
            { rank: 1, nickname: '내캐릭터', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: true },
          ],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    fireEvent.click(screen.getByRole('button', { name: '결과 확인' }));

    const resultDialog = screen.getByRole('dialog', { name: '당첨자 발표' });
    const myCard = within(resultDialog).getByLabelText('내 참여 결과');
    expect(myCard.querySelector('[data-reward-chip="costume"]')).toHaveTextContent('강태공 세트');
    expect(myCard.querySelector('[data-reward-chip="gold"]')).toHaveTextContent('5,000G');
    expect(within(myCard).getByText('보상은 우편함에서 확인해 주세요.')).toBeInTheDocument();
    expect(within(myCard).queryByLabelText('첨부 기프티콘 사진')).toBeNull();
    expect(within(myCard).queryByRole('button', { name: /복사/ })).toBeNull();
    expect(myCard.querySelector('[aria-label*="바코드"]')).toBeNull();
  });

  it('복수 당첨자 행운왕 결과 오버레이는 등수 오표기 없이 당첨자 점수를 표시한다', async () => {
    window.localStorage.setItem('pf-event-revealed-v1', JSON.stringify(['ev-draw']));
    const endedDraw = { ...SAMPLE_SNAP.events[2], endsAt: '2026-11-30T21:00:00.000Z', active: false };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [endedDraw],
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          drawn: true,
          drawnAt: NOW,
          eligibleCount: 40,
          won: false,
          winners: [
            { rank: 1, nickname: '운빨일등', look: { shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: false, score: 290 },
            { rank: 2, nickname: '행운이등', look: { shirt: 1, pants: 1, hat: null, outfit: 'base', costume: null, boatSkin: null }, me: false, score: 240 },
          ],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('천하제일 행운왕')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    fireEvent.click(screen.getByRole('button', { name: '결과 확인' }));

    const resultDialog = screen.getByRole('dialog', { name: '당첨자 발표' });
    expect(within(resultDialog).queryByText('1등 당첨')).toBeNull();
    expect(within(resultDialog).getByText('운빨일등')).toBeInTheDocument();
    expect(within(resultDialog).getByText('290')).toBeInTheDocument();
    expect(within(resultDialog).getByText('행운이등')).toBeInTheDocument();
    expect(within(resultDialog).getByText('240')).toBeInTheDocument();
  });

  it('빈 시상대, 10위 밖 점괘판 내 순위 행, 대회 미발견 도감 카드도 고정 슬롯과 줄 수를 유지한다', async () => {
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      championshipById: {
        'ev-champ': { ...SAMPLE_CHAMP, top: [], rank: null, dex: { 'event-glaaki': { normal: 1, variant: 0 } } },
      },
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          dayBoards: [
            {
              day: '2026-12-01',
              attendedCount: 15,
              upcoming: false,
              rows: [
                { rank: 1, userId: 'u1', nickname: '일등', score: 99, look: null, kind: 'grand-catch', index: 5, me: false },
              ],
              my: { rank: 12, nickname: '내캐릭터', score: 42, kind: 'fish', index: 3 },
            },
          ],
        },
      },
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
    const podium = screen.getByLabelText('순위 시상대');
    expect(podium.querySelectorAll('[data-sprite-slot="rankAvatar"]')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /도감/ }));
    const cards = [...document.querySelectorAll('button[data-rarity]')];
    expect(cards.length).toBeGreaterThanOrEqual(2);
    const shownCard = cards.find(c => c.textContent?.includes('글라키'))!;
    const hiddenCard = cards.find(c => c.textContent?.includes('미확인'))!;
    // 캔버스 1개 + 텍스트 3줄 = 직계 자식 4개로 발견·미발견 카드 높이가 일치한다
    expect(shownCard.children).toHaveLength(4);
    expect(hiddenCard.children).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    fireEvent.click(screen.getByRole('button', { name: /점괘판/ }));
    const dayBoard = screen.getByLabelText('날짜별 순위');
    // 1위 행과 12위 내 순위 행 모두 rankAvatar(w-8 h-11) 슬롯을 가진다
    expect(dayBoard.querySelectorAll('[data-sprite-slot="rankAvatar"]')).toHaveLength(2);
  });
});
