// useAdminEvents 훅 — 라이브 이벤트 목록과 당첨 내역 조회, 조기 종료와 추첨 실행 뒤 캐시 무효화를 확인한다.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminKeys } from './queryKeys';
import { useAdminEventDraws, useAdminEvents } from './useAdminEvents';

const mocks = vi.hoisted(() => ({
  readEvents: vi.fn(),
  readEventDraws: vi.fn(),
  writeEvent: vi.fn(),
}));

vi.mock('./queries', () => ({
  readAdminEvents: mocks.readEvents,
  readAdminEventDraws: mocks.readEventDraws,
  writeAdminEvent: mocks.writeEvent,
}));

function wrapperWith(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useAdminEvents', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('쿼리 키가 이벤트 목록과 이벤트별 추첨 내역을 구분한다', () => {
    expect(adminKeys.events()).toEqual(['admin', 'events']);
    expect(adminKeys.eventDraws('ev-1')).toEqual(['admin', 'eventDraws', 'ev-1']);
    expect(adminKeys.eventDraws('ev-1')).not.toEqual(adminKeys.eventDraws('ev-2'));
  });

  it('granted가 false이면 이벤트와 당첨 내역을 조회하지 않는다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderHook(() => useAdminEvents(false, 'ev-1'), { wrapper: wrapperWith(client) });

    expect(mocks.readEvents).not.toHaveBeenCalled();
    expect(mocks.readEventDraws).not.toHaveBeenCalled();
  });

  it('선택된 이벤트가 없으면 목록만 읽고, 조기 종료와 추첨 실행 뒤 관련 캐시를 무효화한다', async () => {
    let eventCalls = 0;
    let drawCalls = 0;
    mocks.readEvents.mockImplementation(async () => [{
      id: 'ev-1',
      kind: 'trio',
      title: `삼총사 ${++eventCalls}`,
      description: '설명',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-10T00:00:00Z',
      active: true,
      config: {},
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    }]);
    mocks.readEventDraws.mockImplementation(async () => [{
      id: ++drawCalls,
      eventId: 'ev-1',
      userId: 'u-1',
      nickname: '바다친구',
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
      rewardExpiresAt: null,
      imageAttachment: null,
      mailId: null,
      seed: 'seed-1',
      drawnBy: 'admin-1',
      createdAt: '2026-12-11T00:00:00Z',
    }]);
    mocks.writeEvent.mockImplementation(async (req: { op: string }) => {
      if (req.op === 'draw') {
        return {
          event: { id: 'ev-1' },
          seed: 'seed-1',
          eligibleCount: 5,
          draws: [],
        };
      }
      return { ended: true };
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result, rerender } = renderHook(
      ({ selectedId }: { selectedId: string | null }) => useAdminEvents(true, selectedId),
      { initialProps: { selectedId: null as string | null }, wrapper: wrapperWith(client) },
    );

    await waitFor(() => expect(result.current.eventsQuery.data?.[0]?.title).toBe('삼총사 1'));
    expect(mocks.readEventDraws).not.toHaveBeenCalled();

    rerender({ selectedId: 'ev-1' });
    await waitFor(() => expect(result.current.drawsQuery.data?.[0]?.id).toBe(1));
    expect(mocks.readEventDraws).toHaveBeenCalledWith('ev-1');

    await act(async () => {
      await result.current.endEvent('ev-1');
    });
    expect(mocks.writeEvent).toHaveBeenLastCalledWith({ op: 'end', id: 'ev-1' });
    await waitFor(() => expect(result.current.eventsQuery.data?.[0]?.title).toBe('삼총사 2'));
    await waitFor(() => expect(result.current.drawsQuery.data?.[0]?.id).toBe(2));

    await act(async () => {
      const outcome = await result.current.drawEvent({
        eventId: 'ev-1',
        count: 1,
        rewardKind: 'none',
        rewardAttachmentIds: ['00000000-0000-4000-8000-000000000001'],
      });
      expect(outcome.seed).toBe('seed-1');
    });
    expect(mocks.writeEvent).toHaveBeenLastCalledWith({
      op: 'draw',
      eventId: 'ev-1',
      count: 1,
      rewardKind: 'none',
      rewardAttachmentIds: ['00000000-0000-4000-8000-000000000001'],
    });
    await waitFor(() => expect(result.current.eventsQuery.data?.[0]?.title).toBe('삼총사 3'));
    await waitFor(() => expect(result.current.drawsQuery.data?.[0]?.id).toBe(3));
  });

  it('생성 및 수정 요청 뒤 이벤트 목록과 해당 이벤트 추첨 캐시를 무효화하고 단독 추첨 조회 훅이 동작한다', async () => {
    let listVersion = 0;
    let drawVersion = 0;
    mocks.readEvents.mockImplementation(async () => [{
      id: 'ev-new',
      kind: 'trio',
      title: `신규 ${++listVersion}`,
      description: '설명',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-10T00:00:00Z',
      active: true,
      config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    }]);
    mocks.readEventDraws.mockImplementation(async () => [{
      id: ++drawVersion,
      eventId: 'ev-new',
      userId: 'u-1',
      nickname: '바다친구',
      rewardKind: 'costume',
      rewardId: 'snowman',
      rewardQty: 1,
      gold: 0,
      rewardExpiresAt: null,
      imageAttachment: null,
      mailId: 10,
      seed: 'seed-2',
      drawnBy: 'admin-1',
      createdAt: '2026-12-11T00:00:00Z',
    }]);
    mocks.writeEvent.mockResolvedValue({ event: { id: 'ev-new' } });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => ({
      events: useAdminEvents(true, 'ev-new'),
      standaloneDraws: useAdminEventDraws(true, 'ev-new'),
    }), { wrapper: wrapperWith(client) });

    await waitFor(() => expect(result.current.events.eventsQuery.data?.[0]?.title).toBe('신규 1'));
    await waitFor(() => expect(result.current.standaloneDraws.data?.[0]?.id).toBe(1));

    await act(async () => {
      await result.current.events.createEvent({
        id: 'ev-new',
        kind: 'trio',
        title: '생성 제목',
        description: '생성 설명',
        startsAt: '2026-12-01T00:00:00Z',
        endsAt: '2026-12-10T00:00:00Z',
        active: true,
        config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
      });
    });
    expect(mocks.writeEvent).toHaveBeenLastCalledWith({
      op: 'create',
      id: 'ev-new',
      kind: 'trio',
      title: '생성 제목',
      description: '생성 설명',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-10T00:00:00Z',
      active: true,
      config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
    });
    await waitFor(() => expect(result.current.events.eventsQuery.data?.[0]?.title).toBe('신규 2'));
    await waitFor(() => expect(result.current.standaloneDraws.data?.[0]?.id).toBe(2));

    await act(async () => {
      await result.current.events.updateEvent({
        id: 'ev-new',
        title: '수정 제목',
        description: '수정 설명',
        startsAt: '2026-12-01T00:00:00Z',
        endsAt: '2026-12-11T00:00:00Z',
        active: false,
        config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
      });
    });
    expect(mocks.writeEvent).toHaveBeenLastCalledWith({
      op: 'update',
      id: 'ev-new',
      title: '수정 제목',
      description: '수정 설명',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-11T00:00:00Z',
      active: false,
      config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
    });
    await waitFor(() => expect(result.current.events.eventsQuery.data?.[0]?.title).toBe('신규 3'));
    await waitFor(() => expect(result.current.standaloneDraws.data?.[0]?.id).toBe(3));
  });
});
