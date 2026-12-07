import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryProvider } from '../../../../core/QueryProvider';
import type { AdminEventDrawRow, AdminLiveEventRow } from '../../../../features/admin/model/types';

const mockApi = vi.hoisted(() => ({
  access: 'granted' as 'granted' | 'local',
  events: [] as AdminLiveEventRow[],
  drawsByEvent: {} as Record<string, AdminEventDrawRow[]>,
  readEvents: vi.fn(),
  readEventDraws: vi.fn(),
  writeEvent: vi.fn(),
}));

vi.mock('../../../../features/admin/service/accessContext', () => ({
  useAdminAuth: () => ({ access: mockApi.access }),
}));

vi.mock('../../../../features/admin/service/queries', () => ({
  readAdminEvents: () => mockApi.readEvents(),
  readAdminEventDraws: (eventId: string) => mockApi.readEventDraws(eventId),
  writeAdminEvent: (req: unknown) => mockApi.writeEvent(req),
}));

import EventsTab from './EventsTab';

const renderTab = () => render(<QueryProvider><EventsTab /></QueryProvider>);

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
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...overrides,
});

const sampleDraw = (overrides: Partial<AdminEventDrawRow> = {}): AdminEventDrawRow => ({
  id: 1,
  eventId: 'ev-trio-ended',
  userId: 'u-1',
  nickname: '바다친구',
  rewardKind: 'costume',
  rewardId: 'snowman',
  rewardQty: 1,
  gold: 0,
  rewardExpiresAt: null,
  imageAttachment: null,
  mailId: 10,
  seed: 'seed-abc',
  drawnBy: 'admin-1',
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
    mockApi.drawsByEvent = {};
    mockApi.readEvents.mockImplementation(async () => mockApi.events);
    mockApi.readEventDraws.mockImplementation(async (eventId: string) => mockApi.drawsByEvent[eventId] ?? []);
    mockApi.writeEvent.mockImplementation(async (req: { op: string }) => {
      if (req.op === 'draw') {
        return {
          event: sampleEvent({ id: 'ev-ended' }),
          seed: 'seed-ok',
          eligibleCount: 4,
          draws: [sampleDraw()],
        };
      }
      return { event: sampleEvent() };
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('등록된 이벤트가 없으면 빈 상태를 보이고, 동종 복수 이벤트가 모두 목록에 노출된다', async () => {
    renderTab();
    expect(await screen.findByText('등록된 라이브 이벤트가 없어요.')).toBeInTheDocument();
    cleanup();

    mockApi.events = [
      sampleEvent({ id: 'trio-a', title: '가을 삼총사' }),
      sampleEvent({ id: 'trio-b', title: '겨울 삼총사' }),
    ];
    renderTab();
    expect(await screen.findByText('가을 삼총사')).toBeInTheDocument();
    expect(screen.getByText('겨울 삼총사')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '수정' })).toHaveLength(2);
  });

  it('이벤트 생성 모달에서 중복 어종을 차단하고, 유효한 입력을 확인 창을 거쳐 생성 제출한다', async () => {
    mockApi.events = [
      sampleEvent({
        id: 'champ-live',
        kind: 'championship',
        title: '진행 중 강태공 선수권',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-20T00:00:00.000Z',
        active: true,
        config: {},
      }),
    ];
    renderTab();
    await screen.findByText('진행 중 강태공 선수권');

    fireEvent.click(screen.getByRole('button', { name: '이벤트 생성' }));
    const createModal = screen.getByRole('dialog', { name: '새 이벤트 생성' });

    // 선수권 선택 시 기간 중복 안내가 표시된다
    fireEvent.change(within(createModal).getByLabelText(/^이벤트 종류/), { target: { value: 'championship' } });
    expect(within(createModal).getByText(/진행 기간이 기존 선수권 대회/)).toBeInTheDocument();

    // 다시 포획형으로 전환해 슬롯 편집과 중복 차단을 확인한다
    fireEvent.change(within(createModal).getByLabelText(/^이벤트 종류/), { target: { value: 'trio' } });
    expect(within(createModal).getByText('목표 어종 슬롯 (3 / 5)')).toBeInTheDocument();

    fireEvent.change(within(createModal).getByLabelText(/^이벤트 ID/), { target: { value: 'spring-trio-2026' } });
    fireEvent.change(within(createModal).getByLabelText(/^제목/), { target: { value: '봄맞이 어종 포획' } });
    fireEvent.change(within(createModal).getByLabelText(/^설명/), { target: { value: '연어와 참치를 낚아요.' } });

    // 슬롯 2를 슬롯 1과 동일한 '연어 (일반)'으로 바꿔 중복 차단을 확인한다
    fireEvent.change(within(createModal).getByLabelText('슬롯 2 어종 검색'), { target: { value: '연어' } });
    const list2 = within(createModal).getByRole('listbox', { name: '슬롯 2 어종 검색 결과' });
    fireEvent.click(within(list2).getByRole('option', { name: /\bsalmon$/ }));
    expect(within(createModal).getAllByText('다른 슬롯과 어종 및 형태가 중복돼요.').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(within(createModal).getByRole('button', { name: '이벤트 생성' }));
    expect(within(createModal).getByText('같은 어종과 형태 조합을 중복해서 넣을 수 없어요.')).toBeInTheDocument();
    expect(mockApi.writeEvent).not.toHaveBeenCalled();

    // 슬롯 2 형태를 돌연변이로 바꾸면 중복 해소, 슬롯 3을 삭제해 2슬롯으로 제출한다
    fireEvent.change(within(createModal).getByLabelText('슬롯 2 형태'), { target: { value: 'variant' } });
    fireEvent.click(within(createModal).getByRole('button', { name: '슬롯 3 삭제' }));
    expect(within(createModal).getByText('목표 어종 슬롯 (2 / 5)')).toBeInTheDocument();

    fireEvent.click(within(createModal).getByRole('button', { name: '이벤트 생성' }));
    const confirmDialog = await screen.findByRole('dialog', { name: '이벤트 생성' });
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
    }));
    expect(await screen.findByText("'봄맞이 어종 포획' 이벤트를 생성했어요.")).toBeInTheDocument();
  });

  it('추첨 완료된 이벤트 수정 시 기간과 목표 설정이 잠기고 제목과 설명과 노출 여부만 수정된다', async () => {
    const drawnEvent = sampleEvent({
      id: 'ev-trio-drawn',
      title: '종료된 삼총사',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-11-30T00:00:00.000Z',
      active: true,
    });
    mockApi.events = [drawnEvent];
    mockApi.drawsByEvent = {
      'ev-trio-drawn': [sampleDraw({ eventId: 'ev-trio-drawn' })],
    };

    renderTab();
    await screen.findByText('종료된 삼총사');

    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    const editModal = screen.getByRole('dialog', { name: '이벤트 수정: ev-trio-drawn' });

    expect(await within(editModal).findByText(/이미 추첨이 확정된 이벤트예요/)).toBeInTheDocument();
    expect(within(editModal).getByLabelText(/^이벤트 종류/)).toBeDisabled();
    expect(within(editModal).getByLabelText(/^이벤트 ID/)).toBeDisabled();
    expect(within(editModal).getByLabelText(/^시작 시각 \(KST\)/)).toBeDisabled();
    expect(within(editModal).getByLabelText(/^종료 시각 \(KST\)/)).toBeDisabled();
    expect(within(editModal).getByRole('button', { name: '슬롯 추가' })).toBeDisabled();

    fireEvent.change(within(editModal).getByLabelText(/^제목/), { target: { value: '종료된 삼총사 (안내 보강)' } });
    fireEvent.click(within(editModal).getByRole('checkbox', { name: '목록 노출 (활성)' }));
    fireEvent.click(within(editModal).getByRole('button', { name: '수정 저장' }));

    const confirmDialog = await screen.findByRole('dialog', { name: '이벤트 수정 저장' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '저장' }));

    await waitFor(() => expect(mockApi.writeEvent).toHaveBeenCalledWith({
      op: 'update',
      id: 'ev-trio-drawn',
      title: '종료된 삼총사 (안내 보강)',
      description: drawnEvent.description,
      startsAt: drawnEvent.startsAt,
      endsAt: drawnEvent.endsAt,
      active: false,
      config: drawnEvent.config,
    }));
  });

  it('추첨 실행 모달에서 6종 보상(코스튬, 배 스킨 포함)을 카탈로그 검색으로 선택해 제출하고 확정 내역을 표시한다', async () => {
    const endedEvent = sampleEvent({
      id: 'ev-draw-ended',
      kind: 'draw',
      title: '종료된 행운왕',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      config: {},
    });
    mockApi.events = [endedEvent];
    mockApi.drawsByEvent = {
      'ev-draw-ended': [
        sampleDraw({
          id: 1,
          eventId: 'ev-draw-ended',
          rewardKind: 'costume',
          rewardId: 'snowman',
          nickname: '겨울어부',
          rewardExpiresAt: '2026-12-31T14:59:00.000Z',
        }),
        sampleDraw({ id: 2, eventId: 'ev-draw-ended', rewardKind: 'boatSkin', rewardId: 'angler-raft', nickname: '뗏목어부' }),
      ],
    };

    renderTab();
    await screen.findByText('종료된 행운왕');

    // 추첨 실행 모달에서 코스튬 선택 후 제출
    fireEvent.click(screen.getByRole('button', { name: '추첨 실행' }));
    const drawModal = screen.getByRole('dialog', { name: '추첨 실행: 종료된 행운왕' });

    const kindSelect = within(drawModal).getByLabelText(/^보상 종류/);
    expect(within(kindSelect).getAllByRole('option')).toHaveLength(6);
    expect(within(drawModal).queryByLabelText(/교환권 번호/)).toBeNull();
    expect(within(drawModal).getByLabelText(/^기프티콘 유효기간 \(KST\)/)).toBeInTheDocument();

    fireEvent.change(kindSelect, { target: { value: 'costume' } });
    fireEvent.change(within(drawModal).getByLabelText(/^보상 코스튬 찾기/), { target: { value: '눈사람' } });
    const costumeList = within(drawModal).getByRole('listbox', { name: '보상 코스튬 검색 결과' });
    fireEvent.click(within(costumeList).getByRole('option', { name: /눈사람/ }));
    expect(within(drawModal).getByLabelText('선택된 추첨 보상')).toHaveTextContent('눈사람');

    // 배 스킨으로 변경해 카탈로그 선택과 미리보기를 검증한 뒤 제출
    fireEvent.change(kindSelect, { target: { value: 'boatSkin' } });
    expect(within(drawModal).queryByLabelText('선택된 추첨 보상')).toBeNull();
    fireEvent.change(within(drawModal).getByLabelText(/^보상 배 스킨 찾기/), { target: { value: '뗏목' } });
    const skinList = within(drawModal).getByRole('listbox', { name: '보상 배 스킨 검색 결과' });
    fireEvent.click(within(skinList).getByRole('option', { name: /강태공 뗏목/ }));
    expect(within(drawModal).getByLabelText('선택된 추첨 보상')).toHaveTextContent('강태공 뗏목');

    fireEvent.click(within(drawModal).getByRole('button', { name: '추첨 실행' }));
    const confirmDialog = await screen.findByRole('dialog', { name: '이벤트 추첨 확정' });
    expect(within(confirmDialog).getByText(/배 스킨 강태공 뗏목/)).toBeInTheDocument();
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '추첨 확정' }));

    await waitFor(() => expect(mockApi.writeEvent).toHaveBeenCalledWith({
      op: 'draw',
      eventId: 'ev-draw-ended',
      count: 1,
      rewardKind: 'boatSkin',
      rewardId: 'angler-raft',
    }));

    // 추첨 확정 후 하단 내역 표에 코스튬과 배 스킨 한글 배지, 유효기간이 표시되고 교환권 번호 열은 노출되지 않는다
    expect(await screen.findByText('겨울어부')).toBeInTheDocument();
    expect(screen.getByText('눈사람')).toBeInTheDocument();
    expect(screen.getByText('강태공 뗏목')).toBeInTheDocument();
    expect(screen.getByText('유효기간 2026-12-31 23:59')).toBeInTheDocument();
    expect(screen.queryByText('교환권 번호')).toBeNull();
  });

  it('당첨 인원이 20명을 넘으면 기프티콘 사진 업로드 슬롯을 열지 않고 안내를 표시하며, 첨부 미리보기 모달은 단일 닫기 X만 둔다', async () => {
    const endedEvent = sampleEvent({
      id: 'ev-limit',
      kind: 'trio',
      title: '종료된 사진 추첨',
      startsAt: '2026-11-20T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
    });
    mockApi.events = [endedEvent];
    mockApi.drawsByEvent = {
      'ev-limit': [
        sampleDraw({
          id: 9,
          eventId: 'ev-limit',
          imageAttachment: {
            id: '11111111-1111-4111-8111-111111111111',
            mimeType: 'image/png',
            filename: 'prize.png',
            sizeBytes: 12_345,
          },
        }),
      ],
    };

    renderTab();
    await screen.findByText('종료된 사진 추첨');

    fireEvent.click(screen.getByRole('button', { name: '당첨 내역' }));
    const viewBtn = await screen.findByRole('button', { name: '보기' });
    fireEvent.click(viewBtn);
    const previewDialog = screen.getByRole('dialog', { name: '첨부 사진: prize.png' });
    expect(within(previewDialog).getAllByRole('button', { name: '닫기' })).toHaveLength(1);
    fireEvent.click(within(previewDialog).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog', { name: '첨부 사진: prize.png' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '추첨 실행' }));
    const drawModal = screen.getByRole('dialog', { name: '추첨 실행: 종료된 사진 추첨' });
    const countInput = within(drawModal).getByLabelText(/^당첨 인원/);

    fireEvent.change(countInput, { target: { value: '21' } });
    expect(within(drawModal).getByText('기프티콘 사진 첨부는 당첨 인원 20명 이하일 때만 지원해요.')).toBeInTheDocument();
    expect(within(drawModal).queryByRole('button', { name: '사진 첨부' })).toBeNull();

    fireEvent.change(countInput, { target: { value: '20' } });
    expect(within(drawModal).queryByText('기프티콘 사진 첨부는 당첨 인원 20명 이하일 때만 지원해요.')).toBeNull();
    expect(within(drawModal).getAllByRole('button', { name: '사진 첨부' })).toHaveLength(20);
  });
});
