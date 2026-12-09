import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryProvider } from '../../../../core/QueryProvider';
import type {
  AdminEventDrawRow,
  AdminLiveEventDrawsResponse,
  AdminLiveEventRow,
} from '../../../../features/admin/model/types';

const mockApi = vi.hoisted(() => ({
  access: 'granted' as 'granted' | 'local',
  events: [] as AdminLiveEventRow[],
  emissionByEvent: {} as Record<string, AdminLiveEventDrawsResponse>,
  readEvents: vi.fn(),
  readEventEmission: vi.fn(),
  writeEvent: vi.fn(),
}));

vi.mock('../../../../features/admin/service/accessContext', () => ({
  useAdminAuth: () => ({ access: mockApi.access }),
}));

vi.mock('../../../../features/admin/service/queries', () => ({
  readAdminEvents: () => mockApi.readEvents(),
  readAdminEventEmission: (eventId: string) => mockApi.readEventEmission(eventId),
  writeAdminEvent: (req: unknown) => mockApi.writeEvent(req),
}));

import EventsTab from './EventsTab';

const renderTab = (onCompose?: (userId: string) => void) =>
  render(<QueryProvider><EventsTab onCompose={onCompose} /></QueryProvider>);

const sampleEvent = (overrides: Partial<AdminLiveEventRow> = {}): AdminLiveEventRow => ({
  id: 'ev-trio-1',
  kind: 'trio',
  title: '1회 삼총사 이벤트',
  description: '목표 어종을 낚아 응모하세요.',
  startsAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2026-12-10T00:00:00.000Z',
  active: true,
  config: {
    targets: [
      { fishId: 'salmon', form: 'normal' },
      { fishId: 'yellowtail', form: 'normal' },
    ],
    extra: 'preserve',
  },
  drawPool: { winnerCount: 3 },
  emission: {
    emittedCount: 0,
    targetCount: 3,
    revealedCount: 0,
    eligibleCount: 12,
    expired: false,
    legacyPreDrawn: false,
  },
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...overrides,
});

const sampleDraw = (overrides: Partial<AdminEventDrawRow> = {}): AdminEventDrawRow => ({
  id: 1,
  eventId: 'ev-trio-ended',
  userId: 'u-1',
  nickname: '바다친구',
  rewardKind: 'none',
  rewardId: null,
  rewardQty: 0,
  gold: 0,
  mailId: null,
  seed: '',
  drawnBy: 'direct-pull',
  createdAt: '2026-12-05T03:00:00.000Z',
  ...overrides,
});

describe('EventsTab', () => {
  const now = Date.parse('2026-12-05T00:00:00.000Z');

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(now);
    mockApi.access = 'granted';
    mockApi.events = [];
    mockApi.emissionByEvent = {};
    mockApi.readEvents.mockImplementation(async () => mockApi.events);
    mockApi.readEventEmission.mockImplementation(async (eventId: string) => (
      mockApi.emissionByEvent[eventId] ?? { draws: [] }
    ));
    mockApi.writeEvent.mockImplementation(async () => ({ event: sampleEvent() }));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('빈 상태와 목록의 배출 현황 및 확정형 배지를 표시하며 구형 추첨 실행 버튼은 노출하지 않는다', async () => {
    renderTab();
    expect(await screen.findByText('등록된 라이브 이벤트가 없어요.')).toBeInTheDocument();
    cleanup();

    mockApi.events = [
      sampleEvent({
        id: 'trio-ended-wait',
        title: '종료 배출 대기 삼총사',
        startsAt: '2026-11-20T00:00:00.000Z',
        endsAt: '2026-12-01T00:00:00.000Z',
        emission: { emittedCount: 0, targetCount: 3, revealedCount: 4, eligibleCount: 10, expired: false, legacyPreDrawn: false },
      }),
      sampleEvent({
        id: 'trio-unconfigured',
        kind: 'trio',
        title: '당첨 인원 미설정 삼총사',
        startsAt: '2026-11-20T00:00:00.000Z',
        endsAt: '2026-12-01T00:00:00.000Z',
        config: {},
        drawPool: null,
        emission: { emittedCount: 0, targetCount: null, revealedCount: 0, eligibleCount: 8, expired: false, legacyPreDrawn: false },
      }),
      sampleEvent({
        id: 'draw-solo-ended',
        kind: 'draw',
        title: '단독 1위 행운왕',
        startsAt: '2026-11-20T00:00:00.000Z',
        endsAt: '2026-12-01T00:00:00.000Z',
        config: {},
        drawPool: { winnerCount: 1 },
        emission: {
          emittedCount: 0,
          targetCount: 1,
          revealedCount: 0,
          eligibleCount: 10,
          expired: false,
          legacyPreDrawn: false,
          isTieDraw: false,
          tieCount: 1,
        },
      }),
      sampleEvent({
        id: 'draw-tie-ended',
        kind: 'draw',
        title: '공동 1위 행운왕',
        startsAt: '2026-11-20T00:00:00.000Z',
        endsAt: '2026-12-01T00:00:00.000Z',
        config: {},
        drawPool: { winnerCount: 1 },
        emission: {
          emittedCount: 0,
          targetCount: 1,
          revealedCount: 0,
          eligibleCount: 2,
          expired: false,
          legacyPreDrawn: false,
          isTieDraw: true,
          tieCount: 2,
        },
      }),
      sampleEvent({
        id: 'champ-ended',
        kind: 'championship',
        title: '종료 강태공 선수권',
        startsAt: '2026-11-20T00:00:00.000Z',
        endsAt: '2026-12-01T00:00:00.000Z',
        config: {},
        drawPool: null,
        emission: { emittedCount: 0, targetCount: null, revealedCount: 0, eligibleCount: 20, expired: false, legacyPreDrawn: false },
      }),
    ];
    renderTab();

    expect(await screen.findByText('종료 배출 대기 삼총사')).toBeInTheDocument();
    expect(screen.getByText('0 / 3명 배출')).toBeInTheDocument();
    expect(screen.getByText('배출 대기')).toBeInTheDocument();
    expect(screen.getByText('당첨 인원 미설정')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '당첨 인원 설정' })).toBeInTheDocument();
    expect(screen.getByText('단독 1위 확정')).toBeInTheDocument();
    expect(screen.getByText('공동 1위 추첨')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '추첨 현황' })).toBeInTheDocument();
    expect(screen.getByText('1위 자동 확정')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '입상 내역' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '추첨 실행' })).toBeNull();
  });

  it('생성 모달에서 자동 보상 폼 없이 당첨 인원만 입력해 drawPool을 저장한다', async () => {
    mockApi.events = [
      sampleEvent({
        id: 'champ-live',
        kind: 'championship',
        title: '진행 중 강태공 선수권',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-20T00:00:00.000Z',
        active: true,
        config: {},
        drawPool: null,
      }),
    ];
    renderTab();
    await screen.findByText('진행 중 강태공 선수권');

    fireEvent.click(screen.getByRole('button', { name: '이벤트 생성' }));
    const createModal = screen.getByRole('dialog', { name: '새 이벤트 생성' });

    // 기본 trio는 당첨 인원 3명, 자동 보상·우편 입력 없음
    expect(within(createModal).getByLabelText('당첨 인원')).toHaveValue('3');
    expect(within(createModal).queryByLabelText(/^인게임 보상 종류/)).toBeNull();
    expect(within(createModal).queryByLabelText(/^당첨 우편 제목/)).toBeNull();
    expect(within(createModal).getByText('당첨 및 입상 보상은 결과 화면의 우편 보내기로 직접 지급합니다.')).toBeInTheDocument();

    // draw 전환 시 당첨 인원 기본 1명으로 변경
    fireEvent.change(within(createModal).getByLabelText(/^이벤트 종류/), { target: { value: 'draw' } });
    expect(within(createModal).getByLabelText('당첨 인원')).toHaveValue('1');

    // championship 전환 시 기간 중복 경고 표시 및 추첨 당첨 인원 설정 숨김
    fireEvent.change(within(createModal).getByLabelText(/^이벤트 종류/), { target: { value: 'championship' } });
    expect(within(createModal).getByText(/진행 기간이 기존 선수권 대회/)).toBeInTheDocument();
    expect(within(createModal).queryByText('추첨 당첨 인원 설정')).toBeNull();

    // 다시 trio로 전환해 슬롯 편집 및 당첨 인원 입력 확인
    fireEvent.change(within(createModal).getByLabelText(/^이벤트 종류/), { target: { value: 'trio' } });
    expect(within(createModal).getByText('목표 어종 슬롯 (3 / 5)')).toBeInTheDocument();
    expect(within(createModal).getByLabelText('당첨 인원')).toHaveValue('3');

    fireEvent.change(within(createModal).getByLabelText(/^이벤트 ID/), { target: { value: 'spring-trio-2026' } });
    fireEvent.change(within(createModal).getByLabelText(/^제목/), { target: { value: '봄맞이 어종 포획' } });
    fireEvent.change(within(createModal).getByLabelText(/^설명/), { target: { value: '연어와 참치를 낚아요.' } });

    // 중복 슬롯 차단 확인
    fireEvent.change(within(createModal).getByLabelText('슬롯 2 어종 검색'), { target: { value: '연어' } });
    const list2 = within(createModal).getByRole('listbox', { name: '슬롯 2 어종 검색 결과' });
    fireEvent.click(within(list2).getByRole('option', { name: /\bsalmon$/ }));
    expect(within(createModal).getAllByText('다른 슬롯과 어종 및 형태가 중복돼요.').length).toBeGreaterThanOrEqual(2);

    fireEvent.change(within(createModal).getByLabelText('슬롯 2 형태'), { target: { value: 'variant' } });
    fireEvent.click(within(createModal).getByRole('button', { name: '슬롯 3 삭제' }));
    fireEvent.change(within(createModal).getByLabelText('당첨 인원'), { target: { value: '5' } });

    fireEvent.click(within(createModal).getByRole('button', { name: '이벤트 생성' }));
    const confirmDialog = await screen.findByRole('dialog', { name: '이벤트 생성' });
    expect(within(confirmDialog).getByText(/당첨 인원 5명/)).toBeInTheDocument();
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '생성' }));

    await waitFor(() => expect(mockApi.writeEvent).toHaveBeenCalledWith({
      op: 'create',
      id: 'spring-trio-2026',
      kind: 'trio',
      title: '봄맞이 어종 포획',
      description: '연어와 참치를 낚아요.',
      startsAt: '2026-12-05T00:00:00.000Z',
      endsAt: '2026-12-12T00:00:00.000Z',
      active: true,
      config: {
        targets: [
          { fishId: 'salmon', form: 'normal' },
          { fishId: 'salmon', form: 'variant' },
        ],
      },
      drawPool: { winnerCount: 5 },
    }));
    expect(await screen.findByText("'봄맞이 어종 포획' 이벤트를 생성했어요.")).toBeInTheDocument();
  });

  it('개봉이 시작된 이벤트는 기간·목표·당첨 인원이 잠기고, 미개봉 종료 삼총사는 당첨 인원 설정으로 drawPool을 저장한다', async () => {
    const lockedEvent = sampleEvent({
      id: 'ev-locked',
      title: '개봉 시작 삼총사',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      emission: { emittedCount: 0, targetCount: 3, revealedCount: 1, eligibleCount: 10, expired: false, legacyPreDrawn: false },
    });
    const unconfiguredEvent = sampleEvent({
      id: 'ev-trio-setup',
      kind: 'trio',
      title: '미개봉 당첨 인원 미설정 삼총사',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
      drawPool: null,
      emission: { emittedCount: 0, targetCount: null, revealedCount: 0, eligibleCount: 5, expired: false, legacyPreDrawn: false },
    });
    mockApi.events = [lockedEvent, unconfiguredEvent];
    mockApi.emissionByEvent = {
      'ev-locked': { draws: [], emission: lockedEvent.emission },
      'ev-trio-setup': { draws: [], emission: unconfiguredEvent.emission },
    };

    renderTab();
    await screen.findByText('개봉 시작 삼총사');

    // 1) 개봉이 시작된 이벤트 수정 -> 기간, 목표, 당첨 인원 모두 잠금
    const editButtons = screen.getAllByRole('button', { name: '수정' });
    fireEvent.click(editButtons[0]);
    const editModal = screen.getByRole('dialog', { name: '이벤트 수정: ev-locked' });
    expect(within(editModal).getByText(/이미 개봉 또는 당첨 배출이 시작된 이벤트예요/)).toBeInTheDocument();
    expect(within(editModal).getByLabelText(/^시작 시각 \(KST\)/)).toBeDisabled();
    expect(within(editModal).getByLabelText(/^종료 시각 \(KST\)/)).toBeDisabled();
    expect(within(editModal).getByRole('button', { name: '슬롯 추가' })).toBeDisabled();
    expect(within(editModal).getByLabelText('당첨 인원')).toBeDisabled();

    fireEvent.change(within(editModal).getByLabelText(/^제목/), { target: { value: '개봉 시작 삼총사 (문구 수정)' } });
    fireEvent.click(within(editModal).getByRole('checkbox', { name: '목록 노출 (활성)' }));
    fireEvent.click(within(editModal).getByRole('button', { name: '수정 저장' }));

    const confirmLock = await screen.findByRole('dialog', { name: '이벤트 수정 저장' });
    fireEvent.click(within(confirmLock).getByRole('button', { name: '저장' }));

    await waitFor(() => expect(mockApi.writeEvent).toHaveBeenCalledWith({
      op: 'update',
      id: 'ev-locked',
      title: '개봉 시작 삼총사 (문구 수정)',
      description: lockedEvent.description,
      startsAt: lockedEvent.startsAt,
      endsAt: lockedEvent.endsAt,
      active: false,
      config: lockedEvent.config,
      drawPool: lockedEvent.drawPool,
    }));

    // 2) 미개봉 종료 이벤트의 '당첨 인원 설정' 버튼 -> 당첨 인원 입력 활성화 및 저장
    fireEvent.click(screen.getByRole('button', { name: '당첨 인원 설정' }));
    const rewardModal = screen.getByRole('dialog', { name: '당첨 인원 설정: ev-trio-setup' });
    await waitFor(() => expect(within(rewardModal).getByLabelText('당첨 인원')).not.toBeDisabled());

    fireEvent.change(within(rewardModal).getByLabelText('당첨 인원'), { target: { value: '4' } });
    fireEvent.click(within(rewardModal).getByRole('button', { name: '당첨 인원 저장' }));
    const confirmReward = await screen.findByRole('dialog', { name: '이벤트 당첨 인원 저장' });
    fireEvent.click(within(confirmReward).getByRole('button', { name: '저장' }));

    await waitFor(() => expect(mockApi.writeEvent).toHaveBeenLastCalledWith({
      op: 'update',
      id: 'ev-trio-setup',
      title: unconfiguredEvent.title,
      description: unconfiguredEvent.description,
      startsAt: unconfiguredEvent.startsAt,
      endsAt: unconfiguredEvent.endsAt,
      active: true,
      config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
      drawPool: { winnerCount: 4 },
    }));
  });

  it('하단 결과 패널에서 추첨형 배출 현황과 확정형(선수권·행운왕 단독 1위) 입상 표 및 우편 보내기를 연동한다', async () => {
    const privateEvent = sampleEvent({
      id: 'ev-private',
      title: '미배출 삼총사',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      emission: { emittedCount: 0, targetCount: 3, revealedCount: 18, eligibleCount: 48, expired: false, legacyPreDrawn: false },
    });
    const emittedEvent = sampleEvent({
      id: 'ev-emitted',
      title: '배출 진행 삼총사',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      emission: { emittedCount: 2, targetCount: 3, revealedCount: 22, eligibleCount: 48, expired: false, legacyPreDrawn: false },
    });
    const soloDrawEvent = sampleEvent({
      id: 'ev-draw-solo',
      kind: 'draw',
      title: '종료 단독 1위 행운왕',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      config: {},
      drawPool: { winnerCount: 1 },
      emission: {
        emittedCount: 0,
        targetCount: 1,
        revealedCount: 0,
        eligibleCount: 12,
        expired: false,
        legacyPreDrawn: false,
        isTieDraw: false,
        tieCount: 1,
      },
    });
    const champEvent = sampleEvent({
      id: 'ev-champ-ended',
      kind: 'championship',
      title: '종료 강태공 선수권',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      config: {},
      drawPool: null,
      emission: { emittedCount: 0, targetCount: null, revealedCount: 0, eligibleCount: 30, expired: true, legacyPreDrawn: false },
    });

    mockApi.events = [privateEvent, emittedEvent, soloDrawEvent, champEvent];
    mockApi.emissionByEvent = {
      'ev-private': {
        draws: [],
        emission: privateEvent.emission,
      },
      'ev-emitted': {
        draws: [
          sampleDraw({ id: 11, eventId: 'ev-emitted', userId: 'winner-a', nickname: '당첨어부A' }),
          sampleDraw({ id: 12, eventId: 'ev-emitted', userId: 'winner-b', nickname: '당첨어부B' }),
        ],
        emission: emittedEvent.emission,
      },
      'ev-draw-solo': {
        draws: [],
        emission: soloDrawEvent.emission,
        isTieDraw: false,
        tieCount: 1,
        podiumWinners: [
          { rank: 1, userId: 'luck-1', nickname: '행운1위', score: 492, attendedDays: 5 },
          { rank: 2, userId: 'luck-2', nickname: '행운2위', score: 470, attendedDays: 5 },
        ],
      },
      'ev-champ-ended': {
        draws: [],
        emission: champEvent.emission,
        podiumWinners: [
          { rank: 1, userId: 'podium-1', nickname: '강태공1위', score: 12400 },
          { rank: 2, userId: 'podium-2', nickname: '강태공2위', score: 9800 },
          { rank: 3, userId: 'podium-3', nickname: '강태공3위', score: 7500 },
        ],
      },
    };

    const onCompose = vi.fn();
    renderTab(onCompose);
    await screen.findByText('미배출 삼총사');

    // 1) 0명 배출 이벤트 선택 -> 비공개 안내 EmptyState + 요약 배지
    const emitButtons = screen.getAllByRole('button', { name: '배출 현황' });
    fireEvent.click(emitButtons[0]);
    expect(
      await screen.findByText('아직 배출된 당첨자가 없으며, 참여자가 직접 결과를 낚기 전까지 추첨 결과는 비공개로 유지돼요.'),
    ).toBeInTheDocument();
    expect(screen.getByText('확인 참여자 18 / 48명')).toBeInTheDocument();

    // 2) 신규 배출 당첨자 선택 -> 빈 보상 열 없이 당첨자·시각·우편 보내기 연동
    fireEvent.click(emitButtons[1]);
    expect(await screen.findByText('1번째 당첨')).toBeInTheDocument();
    expect(screen.getByText('2번째 당첨')).toBeInTheDocument();
    expect(screen.getByText('당첨어부A')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '보상' })).toBeNull();

    const drawMailButtons = screen.getAllByRole('button', { name: '우편 보내기' });
    expect(drawMailButtons).toHaveLength(2);
    fireEvent.click(drawMailButtons[0]);
    expect(onCompose).toHaveBeenCalledWith('winner-a');

    // 3) 단독 1위 확정 행운왕 -> 최종 입상 현황 표(출석 일수 포함), 확인 참여자·만료 배지 없음
    const podiumButtons = screen.getAllByRole('button', { name: '입상 내역' });
    fireEvent.click(podiumButtons[0]);
    expect(await screen.findByText('최종 입상 현황: 종료 단독 1위 행운왕')).toBeInTheDocument();
    expect(screen.getByText('행운1위')).toBeInTheDocument();
    expect(screen.getByText('492점')).toBeInTheDocument();
    expect(screen.getAllByText('5일')).toHaveLength(2);
    expect(screen.queryByText(/확인 참여자/)).toBeNull();
    expect(screen.queryByText('기간 만료 소멸')).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: '우편 보내기' })[0]);
    expect(onCompose).toHaveBeenCalledWith('luck-1');

    // 4) 종료된 선수권 대회 입상 내역 -> 1~3위 표 및 확인 참여자·만료 배지 없음
    fireEvent.click(podiumButtons[1]);
    expect(await screen.findByText('최종 입상 현황: 종료 강태공 선수권')).toBeInTheDocument();
    expect(screen.getByText('강태공1위')).toBeInTheDocument();
    expect(screen.getByText('12,400점')).toBeInTheDocument();
    expect(screen.queryByText(/확인 참여자/)).toBeNull();
    expect(screen.queryByText('기간 만료 소멸')).toBeNull();

    const podiumMailButtons = screen.getAllByRole('button', { name: '우편 보내기' });
    expect(podiumMailButtons).toHaveLength(3);
    fireEvent.click(podiumMailButtons[0]);
    expect(onCompose).toHaveBeenCalledWith('podium-1');
  });

  it('진행 중이거나 참여자 0명인 행운왕 이벤트는 단독 1위 확정이나 최종 입상 현황으로 잘못 분류하지 않는다', async () => {
    const activeDraw = sampleEvent({
      id: 'ev-draw-active',
      kind: 'draw',
      title: '진행 중 행운왕',
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-10T00:00:00.000Z',
      config: {},
      drawPool: { winnerCount: 1 },
      emission: {
        emittedCount: 0,
        targetCount: 1,
        revealedCount: 0,
        eligibleCount: 5,
        expired: false,
        legacyPreDrawn: false,
        isTieDraw: false,
        tieCount: 1,
      },
    });
    const emptyEndedDraw = sampleEvent({
      id: 'ev-draw-empty',
      kind: 'draw',
      title: '참여자 0명 행운왕',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      config: {},
      drawPool: { winnerCount: 1 },
      emission: {
        emittedCount: 0,
        targetCount: 1,
        revealedCount: 0,
        eligibleCount: 0,
        expired: false,
        legacyPreDrawn: false,
        isTieDraw: false,
        tieCount: 0,
      },
    });
    mockApi.events = [activeDraw, emptyEndedDraw];
    mockApi.emissionByEvent = {
      'ev-draw-active': { draws: [], emission: activeDraw.emission, isTieDraw: false, tieCount: 1, podiumWinners: [] },
      'ev-draw-empty': { draws: [], emission: emptyEndedDraw.emission, isTieDraw: false, tieCount: 0, podiumWinners: [] },
    };

    renderTab();
    await screen.findByText('진행 중 행운왕');

    fireEvent.click(screen.getByRole('button', { name: '추첨 현황' }));
    expect(await screen.findByText('당첨 배출 현황: 진행 중 행운왕')).toBeInTheDocument();
    expect(screen.queryByText('최종 입상 현황: 진행 중 행운왕')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '입상 내역' }));
    expect(await screen.findByText('당첨 배출 현황: 참여자 0명 행운왕')).toBeInTheDocument();
    expect(screen.queryByText('최종 입상 현황: 참여자 0명 행운왕')).toBeNull();
  });
});
