import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newState } from '../../../../game/rules/logic';
import type {
  EventChampionshipState,
  EventDexSnapshot,
  EventDrawState,
  EventRevealResponse,
  EventTrioState,
  EventsSnapshot,
} from '../../../../platform/api';
import { allowConsentGate, resetConsentGate } from '../../../../features/account/service/consentGate';
import { sessionKey } from '../../../../features/account/service/session';
import { resetRevealedEventsForTest } from '../../../../features/events/model/events';
import { HOTKEY_TIER, resetKeyScopes, useKeyBlocker } from '../../../ui/hotkeys';

const apiMock = vi.hoisted(() => ({
  readEvents: vi.fn(),
  revealEventResult: vi.fn(),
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
    revealEventResult: apiMock.revealEventResult,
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
  won: false,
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

const ENDED_TRIO_EV = { ...SAMPLE_SNAP.events[0], endsAt: '2026-11-30T21:00:00.000Z', active: false };
const ENDED_CHAMP_EV = { ...SAMPLE_SNAP.events[1], endsAt: '2026-11-30T21:00:00.000Z', active: false };
const ENDED_DRAW_EV = { ...SAMPLE_SNAP.events[2], endsAt: '2026-11-30T21:00:00.000Z', active: false };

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
    apiMock.revealEventResult.mockReset();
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
    const endedTrio = { ...ENDED_TRIO_EV, id: 'ev-trio-past', title: '지난 삼총사' };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [SAMPLE_SNAP.events[1], endedTrio],
      trioById: {
        'ev-trio-past': {
          ...SAMPLE_TRIO,
          eventId: 'ev-trio-past',
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: { 'ev-champ': SAMPLE_CHAMP },
      drawById: {},
    });
    renderModal();

    await waitFor(() => expect(screen.getByLabelText('진행 중인 이벤트 목록')).toBeInTheDocument());
    expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument();
    expect(screen.queryByText('지난 삼총사')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /지난 이벤트/ }));
    const pastList = screen.getByLabelText('지난 이벤트 목록');
    expect(pastList).toBeInTheDocument();
    expect(screen.getByText('지난 삼총사')).toBeInTheDocument();
    expect(within(pastList).getByText('결과 확인')).toBeInTheDocument();
  });

  it('진행 중 이벤트가 없고 지난 이벤트만 있으면 지난 이벤트 탭을 기본 선택한다', async () => {
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [ENDED_CHAMP_EV],
      trioById: {},
      championshipById: { 'ev-champ': { ...SAMPLE_CHAMP, resultReady: true, canReveal: true, reveal: null } },
      drawById: {},
    });
    renderModal();

    await waitFor(() => expect(screen.getByLabelText('지난 이벤트 목록')).toBeInTheDocument());
    expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument();
  });

  it('1단계 목록에서 3개 이벤트 카드와 남은 일수, 상세 진입을 제공한다', async () => {
    apiMock.readEvents.mockResolvedValue(SAMPLE_SNAP);
    renderModal();

    await waitFor(() => expect(screen.getByLabelText('진행 중인 이벤트 목록')).toBeInTheDocument());
    expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument();
    expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument();
    expect(screen.getByText('천하제일 행운왕')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    const targetList = screen.getByLabelText('목표 어종 목록');
    expect(within(targetList).getByText('태평양 연안')).toBeInTheDocument();
    expect(within(targetList).getByText('태평양 (마리아나 해구)')).toBeInTheDocument();
    expect(within(targetList).getByText('동남아 (드래곤 홀)')).toBeInTheDocument();
    expect(screen.getByText('목표 어종 3종을 모두 낚아 자동 응모가 완료됐어요.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    expect(screen.getByLabelText('진행 중인 이벤트 목록')).toBeInTheDocument();
  });

  it('이벤트 2 대회 상세에서 헤더 입장 버튼, 순위 시상대, 정산, 도감 9종과 한정 모자 배너를 표시한다', async () => {
    apiMock.readEvents.mockResolvedValue(SAMPLE_SNAP);
    const onEnterEventZone = vi.fn();
    const onSettleEventReward = vi.fn();
    renderModal({ onEnterEventZone, onSettleEventReward });

    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));

    const enterBtn = screen.getByRole('button', { name: '입장하기' });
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
  });

  it('삼총사 미개봉 첫 진입 시 연타 100% 돌파 시점에 서버 개봉을 호출하고 본인 결과 카드만 표시하며 연출 다시 보기는 API를 재호출하지 않는다', async () => {
    const { flush } = setupRafQueue();
    const onClose = vi.fn();
    const initialSnap: EventsSnapshot = {
      ...SAMPLE_SNAP,
      events: [ENDED_TRIO_EV],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          eligibleCount: 25,
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: {},
      drawById: {},
    };
    const revealedSnap: EventsSnapshot = {
      ...initialSnap,
      trioById: {
        'ev-trio': {
          ...initialSnap.trioById['ev-trio'],
          won: true,
          canReveal: false,
          reveal: {
            outcome: 'won',
            rank: null,
            reward: null,
            mailId: null,
            revealedAt: NOW,
          },
        },
      },
    };
    const revealRes: EventRevealResponse = {
      eventId: 'ev-trio',
      reveal: revealedSnap.trioById['ev-trio'].reveal!,
      snapshot: revealedSnap,
    };
    apiMock.readEvents.mockResolvedValue(initialSnap);
    apiMock.revealEventResult.mockResolvedValue(revealRes);

    renderModal({ onClose });

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    expect(document.querySelector('[data-mark="gold"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByLabelText('목표 어종 목록')).toBeInTheDocument();
    expect(screen.getByText('내 결과에 입질이 왔어요.')).toBeInTheDocument();

    // 1타: 힘겨루기 진입
    fireEvent.click(screen.getByRole('button', { name: '챔질해서 결과 낚기' }));
    expect(screen.getByText('줄이 팽팽해요.')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: '당기는 힘' })).toHaveAttribute('aria-valuenow', '14');
    expect(apiMock.revealEventResult).not.toHaveBeenCalled();

    // 추가 7타: 100% 돌파 시 서버 개봉 API 1회 호출
    const mashBtn = screen.getByRole('button', { name: '힘껏 당기기' });
    for (let i = 0; i < 7; i += 1) {
      fireEvent.click(mashBtn);
    }
    expect(screen.getByText('내 결과가 올라와요.')).toBeInTheDocument();
    await waitFor(() => expect(apiMock.revealEventResult).toHaveBeenCalledWith('ev-trio'));
    expect(apiMock.revealEventResult).toHaveBeenCalledTimes(1);

    // 돌파 홀드 경과 -> 인양 완료 문구 표시 -> 인양 완료 후 본인 결과 카드로 전환
    await act(async () => {
      flush(100);
      flush(500);
    });
    await waitFor(() => expect(screen.getByText('내 결과를 낚아 올렸어요.')).toBeInTheDocument());
    await act(async () => {
      flush(3000);
    });

    await waitFor(() => expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument());
    const overlay = screen.getByRole('dialog', { name: '삼총사를 낚아라 결과' });
    // 타인 당첨자 명단, 시상대, 참여 기록 표, 타 이벤트 점프 버튼이 결과 오버레이에 없다
    expect(within(overlay).queryByLabelText('순위 시상대')).toBeNull();
    expect(within(overlay).queryByLabelText('내 참여 기록')).toBeNull();
    expect(within(overlay).queryByText('본인 확인 전용 결과')).toBeNull();
    expect(within(overlay).getByText('당첨')).toBeInTheDocument();
    expect(within(overlay).queryByText('지급 보상')).toBeNull();
    expect(within(overlay).getByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeInTheDocument();
    expect(within(overlay).queryByRole('button', { name: /다음 결과/ })).toBeNull();
    expect(within(overlay).queryByRole('button', { name: '이벤트 목록으로' })).toBeNull();
    expect(within(overlay).queryByRole('button', { name: '남은 보상 정산하기' })).toBeNull();
    expect(within(overlay).queryByRole('button', { name: '이벤트 상세 보기' })).toBeNull();

    // 연출 다시 보기에서는 API를 다시 호출하지 않는다
    fireEvent.click(within(overlay).getByRole('button', { name: '연출 다시 보기' }));
    expect(screen.getByText('내 결과에 입질이 왔어요.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '결과 바로 보기' }));
    await waitFor(() => expect(screen.getByLabelText('내 참여 결과')).toBeInTheDocument());
    expect(apiMock.revealEventResult).toHaveBeenCalledTimes(1);

    // Esc로 오버레이만 닫고 상세 화면은 유지된다
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '삼총사를 낚아라 결과' })).toBeNull();
    expect(screen.getByLabelText('목표 어종 목록')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('결과 바로 보기에서 개봉 API가 실패하면 오류 문구와 다시 시도 버튼으로 복구할 수 있다', async () => {
    setupRafQueue();
    const initialSnap: EventsSnapshot = {
      ...SAMPLE_SNAP,
      events: [ENDED_TRIO_EV],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: {},
      drawById: {},
    };
    const revealedSnap: EventsSnapshot = {
      ...initialSnap,
      trioById: {
        'ev-trio': {
          ...initialSnap.trioById['ev-trio'],
          won: false,
          canReveal: false,
          reveal: { outcome: 'missed', rank: null, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    };
    apiMock.readEvents.mockResolvedValue(initialSnap);
    apiMock.revealEventResult
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({
        eventId: 'ev-trio',
        reveal: revealedSnap.trioById['ev-trio'].reveal!,
        snapshot: revealedSnap,
      });

    renderModal({ initialEventId: 'ev-trio' });

    await waitFor(() => expect(screen.getByRole('button', { name: '결과 바로 보기' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '결과 바로 보기' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('결과를 불러오지 못했어요. 다시 시도해 주세요.'));
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(screen.getByText('완주')).toBeInTheDocument());
    expect(screen.queryByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeNull();
    expect(apiMock.revealEventResult).toHaveBeenCalledTimes(2);
  });

  it('행운왕 공동 1위 추첨 당첨 시 1위 히어로를 보이고 오버레이를 닫으면 1위·2위 분리 시상대로 직귀한다', async () => {
    setupRafQueue();
    const snap0: EventsSnapshot = {
      now: NOW,
      events: [ENDED_DRAW_EV],
      trioById: {},
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          rank: 1,
          tieCount: 2,
          top: [
            { rank: 1, userId: 'u2', nickname: '동점자', score: 486, me: false },
            { rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true },
          ],
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: {},
      eventDex: EMPTY_DEX,
    };
    const snap1: EventsSnapshot = {
      ...snap0,
      drawById: {
        'ev-draw': {
          ...snap0.drawById['ev-draw'],
          won: true,
          canReveal: false,
          reveal: { outcome: 'won', rank: 1, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    };

    apiMock.readEvents.mockResolvedValue(snap0);
    apiMock.revealEventResult.mockResolvedValueOnce({
      eventId: 'ev-draw',
      reveal: snap1.drawById['ev-draw'].reveal!,
      snapshot: snap1,
    });

    renderModal({ initialEventId: 'ev-draw' });

    await waitFor(() => expect(screen.getByRole('dialog', { name: '천하제일 행운왕 결과' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '결과 바로 보기' }));

    const overlay = screen.getByRole('dialog', { name: '천하제일 행운왕 결과' });
    await waitFor(() => expect(within(overlay).getByText('1위')).toBeInTheDocument());
    expect(within(overlay).getByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeInTheDocument();
    expect(within(overlay).queryByRole('button', { name: /다음 결과/ })).toBeNull();
    expect(within(overlay).queryByRole('button', { name: '이벤트 목록으로' })).toBeNull();
    expect(within(overlay).queryByRole('button', { name: '남은 보상 정산하기' })).toBeNull();
    expect(within(overlay).queryByRole('button', { name: '이벤트 상세 보기' })).toBeNull();

    // X 닫기 시 상위 2단계 상세 화면으로 복귀하고 1위·2위가 분리된 시상대를 표시한다
    fireEvent.click(within(overlay).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog', { name: '천하제일 행운왕 결과' })).toBeNull();
    const podium = screen.getByLabelText('순위 시상대');
    const place1 = podium.querySelector('[data-place="1"]') as HTMLElement;
    const place2 = podium.querySelector('[data-place="2"]') as HTMLElement;
    expect(within(place1).getByText('1위')).toBeInTheDocument();
    expect(within(place1).getByText('내캐릭터')).toBeInTheDocument();
    expect(within(place2).getByText('2위')).toBeInTheDocument();
    expect(within(place2).getByText('동점자')).toBeInTheDocument();
    expect(screen.getByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeInTheDocument();
  });

  it('행운왕 공동 1위 추첨 미당첨 시 2위 히어로를 보이고 닫으면 1위 점선 미공개 슬롯과 2위 내 단상을 표시한다', async () => {
    setupRafQueue();
    const snap0: EventsSnapshot = {
      now: NOW,
      events: [ENDED_DRAW_EV],
      trioById: {},
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          rank: 1,
          tieCount: 2,
          top: [
            { rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true },
            { rank: 1, userId: 'u2', nickname: '동점자', score: 486, me: false },
          ],
          resultReady: true,
          canReveal: true,
          reveal: null,
        },
      },
      championshipById: {},
      eventDex: EMPTY_DEX,
    };
    const snap1: EventsSnapshot = {
      ...snap0,
      drawById: {
        'ev-draw': {
          ...snap0.drawById['ev-draw'],
          won: false,
          canReveal: false,
          reveal: { outcome: 'missed', rank: 1, reward: null, mailId: null, revealedAt: NOW },
        },
      },
    };

    apiMock.readEvents.mockResolvedValue(snap0);
    apiMock.revealEventResult.mockResolvedValueOnce({
      eventId: 'ev-draw',
      reveal: snap1.drawById['ev-draw'].reveal!,
      snapshot: snap1,
    });

    renderModal({ initialEventId: 'ev-draw' });

    await waitFor(() => expect(screen.getByRole('dialog', { name: '천하제일 행운왕 결과' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '결과 바로 보기' }));

    const overlay = screen.getByRole('dialog', { name: '천하제일 행운왕 결과' });
    await waitFor(() => expect(within(overlay).getByText('2위')).toBeInTheDocument());
    expect(within(overlay).queryByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeNull();

    fireEvent.click(within(overlay).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog', { name: '천하제일 행운왕 결과' })).toBeNull();
    const podium = screen.getByLabelText('순위 시상대');
    const place1 = podium.querySelector('[data-place="1"]') as HTMLElement;
    const place2 = podium.querySelector('[data-place="2"]') as HTMLElement;
    expect(place1).toHaveAttribute('data-mystery', 'true');
    expect(within(place1).getByText('1위')).toBeInTheDocument();
    expect(within(place1).getByText('추첨 중')).toBeInTheDocument();
    expect(within(place2).getByText('2위')).toBeInTheDocument();
    expect(within(place2).getByText('내캐릭터')).toBeInTheDocument();
    expect(screen.queryByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeNull();
  });

  it('확정형(종료 선수권, 행운왕 단독 1위)은 상단 결과 카드와 오버레이 없이 시상대를 최상단에 표시하고 당첨자에게만 우편 지급 안내를 보인다', async () => {
    apiMock.readEvents.mockResolvedValue({
      now: NOW,
      events: [ENDED_CHAMP_EV, ENDED_DRAW_EV],
      trioById: {},
      championshipById: {
        'ev-champ': {
          ...SAMPLE_CHAMP,
          rank: 1,
          top: [
            { rank: 1, userId: 'me', nickname: '내캐릭터', score: 2500, look: { shirt: 0, pants: 0, outfit: 'fisher', hat: null }, me: true },
            { rank: 2, userId: 'u2', nickname: '은메달', score: 1500, look: { shirt: 0, pants: 0, outfit: 'sunset', hat: null }, me: false },
          ],
          pendingGold: 0,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          rank: 1,
          tieCount: 1,
          won: true,
          top: [{ rank: 1, userId: 'me', nickname: '내캐릭터', score: 486, me: true }],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      eventDex: EMPTY_DEX,
    });

    renderModal();
    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());

    // 1) 선수권 1위 확정 -> 오버레이·정적 카드 없음, 시상대 + 우편 지급 안내 표시
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(screen.queryByLabelText('확정 결과 안내')).toBeNull();
    expect(screen.queryByRole('button', { name: /결과 확인/ })).toBeNull();
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    expect(screen.getByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeInTheDocument();

    // 2) 행운왕 단독 1위 확정 -> 오버레이·정적 카드 없음, 시상대 + 우편 지급 안내 표시
    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(screen.queryByLabelText('확정 결과 안내')).toBeNull();
    expect(screen.queryByRole('button', { name: /결과 확인/ })).toBeNull();
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    expect(screen.getByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeInTheDocument();
  });

  it('시작 전 예정 이벤트는 입장 버튼을 숨기고 예정 안내 문구를 표시한다', async () => {
    const upcomingChamp = {
      ...SAMPLE_SNAP.events[1],
      startsAt: '2026-12-03T00:00:00.000Z',
      endsAt: '2026-12-10T00:00:00.000Z',
      active: true,
    };
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [upcomingChamp],
      trioById: {},
      championshipById: {},
      drawById: {},
    });

    renderModal();
    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));

    expect(screen.queryByRole('button', { name: '입장하기' })).toBeNull();
    expect(screen.getByText('아직 시작하지 않은 이벤트예요. 시작 시각이 되면 참여할 수 있어요.')).toBeInTheDocument();
  });

  it('입상하지 못한 확정형 종료 이벤트는 우편 지급 안내를 표시하지 않는다', async () => {
    apiMock.readEvents.mockResolvedValue({
      now: NOW,
      events: [ENDED_CHAMP_EV, ENDED_DRAW_EV],
      trioById: {},
      championshipById: {
        'ev-champ': {
          ...SAMPLE_CHAMP,
          rank: 4,
          pendingGold: 0,
          pendingFame: 0,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          rank: 2,
          tieCount: 1,
          won: false,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      eventDex: EMPTY_DEX,
    });

    renderModal();
    await waitFor(() => expect(screen.getByText('강태공 선수권 대회')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /강태공 선수권 대회/ }));
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    expect(screen.queryByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    expect(screen.queryByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeNull();
  });

  it('삼총사 미완주와 미참여 계정은 연타 오버레이를 자동 오픈하지 않고 안전하게 상세 화면을 표시한다', async () => {
    apiMock.readEvents.mockResolvedValue({
      now: NOW,
      events: [ENDED_TRIO_EV, ENDED_DRAW_EV],
      trioById: {
        'ev-trio': {
          ...SAMPLE_TRIO,
          completedAt: null,
          slots: [
            { fishId: 'mackerel', form: 'normal', completed: true, completedAt: NOW },
            { fishId: 'squid', form: 'normal', completed: false, completedAt: null },
            { fishId: 'sailfish', form: 'normal', completed: false, completedAt: null },
          ],
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      championshipById: {},
      drawById: {
        'ev-draw': {
          ...SAMPLE_DRAW,
          attendedDays: 0,
          totalScore: 0,
          rank: null,
          resultReady: true,
          canReveal: false,
          reveal: null,
        },
      },
      eventDex: EMPTY_DEX,
    });

    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(screen.getByText('응모 미완료')).toBeInTheDocument();
    expect(screen.getByText('기간 안에 목표 어종을 다 낚지 못해 응모되지 않았어요.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    fireEvent.click(screen.getByRole('button', { name: /천하제일 행운왕/ }));
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(screen.queryByLabelText('확정 결과 안내')).toBeNull();
    expect(screen.getByLabelText('순위 시상대')).toBeInTheDocument();
    expect(screen.queryByText('운영자가 확인한 뒤 우편함으로 보상을 보내 드려요.')).toBeNull();
  });

  it('개봉 완료 전 오버레이를 닫으면 서버 개봉을 호출하지 않고 재진입 시 다시 자동 오픈한다', async () => {
    setupRafQueue();
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [ENDED_TRIO_EV],
      trioById: {
        'ev-trio': { ...SAMPLE_TRIO, resultReady: true, canReveal: true, reveal: null },
      },
      championshipById: {},
      drawById: {},
    });
    renderModal();

    await waitFor(() => expect(screen.getByText('삼총사를 낚아라')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByLabelText('결과 개봉 연출')).toBeInTheDocument();

    const closeBtns = screen.getAllByRole('button', { name: '닫기' });
    fireEvent.click(closeBtns[closeBtns.length - 1]);
    expect(screen.queryByLabelText('결과 개봉 연출')).toBeNull();
    expect(apiMock.revealEventResult).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '목록' }));
    fireEvent.click(screen.getByRole('button', { name: /삼총사를 낚아라/ }));
    expect(screen.getByLabelText('결과 개봉 연출')).toBeInTheDocument();
  });

  it('상위 APP_MODAL 키 차단기가 활성화되면 결과 개봉 연출의 Space와 Enter 연타가 차단된다', async () => {
    setupRafQueue();
    apiMock.readEvents.mockResolvedValue({
      ...SAMPLE_SNAP,
      events: [ENDED_TRIO_EV],
      trioById: {
        'ev-trio': { ...SAMPLE_TRIO, resultReady: true, canReveal: true, reveal: null },
      },
      championshipById: {},
      drawById: {},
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
    expect(screen.queryByRole('meter', { name: '당기는 힘' })).toBeNull();
    expect(sfxMock.emitEventPullCue).not.toHaveBeenCalled();
  });
});
