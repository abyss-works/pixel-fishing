// 라이브 이벤트 목록과 실시간 배출 현황 조회, 생성·수정·조기 종료 뒤 캐시 무효화를 확인한다.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminKeys } from './queryKeys';
import { useAdminEventEmission, useAdminEvents } from './useAdminEvents';

const mocks = vi.hoisted(() => ({
  readEvents: vi.fn(),
  readEventEmission: vi.fn(),
  writeEvent: vi.fn(),
}));

vi.mock('./queries', () => ({
  readAdminEvents: mocks.readEvents,
  readAdminEventEmission: mocks.readEventEmission,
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

  it('쿼리 키가 이벤트 목록과 이벤트별 배출 현황을 구분한다', () => {
    expect(adminKeys.events()).toEqual(['admin', 'events']);
    expect(adminKeys.eventEmission('ev-1')).toEqual(['admin', 'eventEmission', 'ev-1']);
    expect(adminKeys.eventEmission('ev-1')).not.toEqual(adminKeys.eventEmission('ev-2'));
  });

  it('granted가 false이면 이벤트와 배출 현황을 조회하지 않는다', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderHook(() => useAdminEvents(false, 'ev-1'), { wrapper: wrapperWith(client) });

    expect(mocks.readEvents).not.toHaveBeenCalled();
    expect(mocks.readEventEmission).not.toHaveBeenCalled();
  });

  it('선택된 이벤트가 없으면 목록만 읽고, 조기 종료 뒤 관련 캐시를 무효화한다', async () => {
    let eventCalls = 0;
    let emissionCalls = 0;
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
    mocks.readEventEmission.mockImplementation(async () => ({
      draws: [{
        id: ++emissionCalls,
        eventId: 'ev-1',
        userId: 'u-1',
        nickname: '바다친구',
        rewardKind: 'none',
        rewardId: null,
        rewardQty: 0,
        gold: 0,
        mailId: null,
        seed: '',
        drawnBy: 'direct-pull',
        createdAt: '2026-12-11T00:00:00Z',
      }],
      emission: {
        emittedCount: emissionCalls,
        targetCount: 3,
        revealedCount: 5,
        eligibleCount: 12,
        expired: false,
        legacyPreDrawn: false,
      },
    }));
    mocks.writeEvent.mockResolvedValue({ ended: true });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result, rerender } = renderHook(
      ({ selectedId }: { selectedId: string | null }) => useAdminEvents(true, selectedId),
      { initialProps: { selectedId: null as string | null }, wrapper: wrapperWith(client) },
    );

    await waitFor(() => expect(result.current.eventsQuery.data?.[0]?.title).toBe('삼총사 1'));
    expect(mocks.readEventEmission).not.toHaveBeenCalled();

    rerender({ selectedId: 'ev-1' });
    await waitFor(() => expect(result.current.emissionQuery.data?.draws[0]?.id).toBe(1));
    expect(mocks.readEventEmission).toHaveBeenCalledWith('ev-1');

    await act(async () => {
      await result.current.endEvent('ev-1');
    });
    expect(mocks.writeEvent).toHaveBeenLastCalledWith({ op: 'end', id: 'ev-1' });
    await waitFor(() => expect(result.current.eventsQuery.data?.[0]?.title).toBe('삼총사 2'));
    await waitFor(() => expect(result.current.emissionQuery.data?.draws[0]?.id).toBe(2));
  });

  it('생성 및 수정 요청 뒤 이벤트 목록과 해당 이벤트 배출 현황 캐시를 무효화하고 단독 조회 훅이 동작한다', async () => {
    let listVersion = 0;
    let emissionVersion = 0;
    const drawPool = {
      winnerCount: 3,
      rewardKind: 'costume' as const,
      rewardId: 'snowman',
      rewardQty: 1,
      gold: 0,
      mailTitle: null,
      mailBody: null,
    };
    mocks.readEvents.mockImplementation(async () => [{
      id: 'ev-new',
      kind: 'trio',
      title: `신규 ${++listVersion}`,
      description: '설명',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-10T00:00:00Z',
      active: true,
      config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
      drawPool,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    }]);
    mocks.readEventEmission.mockImplementation(async () => ({
      draws: [{
        id: ++emissionVersion,
        eventId: 'ev-new',
        userId: 'u-1',
        nickname: '바다친구',
        rewardKind: 'costume',
        rewardId: 'snowman',
        rewardQty: 1,
        gold: 0,
        mailId: 10,
        seed: '',
        drawnBy: 'direct-pull',
        createdAt: '2026-12-11T00:00:00Z',
      }],
      emission: {
        emittedCount: 1,
        targetCount: 3,
        revealedCount: 2,
        eligibleCount: 10,
        expired: false,
        legacyPreDrawn: false,
      },
    }));
    mocks.writeEvent.mockResolvedValue({ event: { id: 'ev-new' } });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => ({
      events: useAdminEvents(true, 'ev-new'),
      standaloneEmission: useAdminEventEmission(true, 'ev-new'),
    }), { wrapper: wrapperWith(client) });

    await waitFor(() => expect(result.current.events.eventsQuery.data?.[0]?.title).toBe('신규 1'));
    await waitFor(() => expect(result.current.standaloneEmission.data?.draws[0]?.id).toBe(1));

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
        drawPool,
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
      drawPool,
    });
    await waitFor(() => expect(result.current.events.eventsQuery.data?.[0]?.title).toBe('신규 2'));
    await waitFor(() => expect(result.current.standaloneEmission.data?.draws[0]?.id).toBe(2));

    await act(async () => {
      await result.current.events.updateEvent({
        id: 'ev-new',
        title: '수정 제목',
        description: '수정 설명',
        startsAt: '2026-12-01T00:00:00Z',
        endsAt: '2026-12-11T00:00:00Z',
        active: false,
        config: { targets: [{ fishId: 'salmon', form: 'normal' }] },
        drawPool,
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
      drawPool,
    });
    await waitFor(() => expect(result.current.events.eventsQuery.data?.[0]?.title).toBe('신규 3'));
    await waitFor(() => expect(result.current.standaloneEmission.data?.draws[0]?.id).toBe(3));
  });
});
