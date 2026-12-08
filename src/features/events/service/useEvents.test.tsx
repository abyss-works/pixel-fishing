import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventRevealResponse, EventsSnapshot } from '../../../platform/api';
import { allowConsentGate, blockConsentGate, resetConsentGate } from '../../account/service/consentGate';
import { sessionKey } from '../../account/service/session';
import { markEventResultRevealed, resetRevealedEventsForTest } from '../model/events';

const apiMock = vi.hoisted(() => ({
  readEvents: vi.fn(),
  revealEventResult: vi.fn(),
  isConfigured: true,
}));

vi.mock('../../../platform/api', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../platform/api')>();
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

import { resetEventLoginNoticeForTest, useEvents, useRevealedEventIds } from './useEvents';

const NOW = '2026-12-01T12:00:00.000Z';

function makeWrapper(uid: string | null = 'u1', sharedClient?: QueryClient) {
  const client = sharedClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionKey, uid);
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const UNREVEALED_SNAP: EventsSnapshot = {
  now: NOW,
  events: [{
    id: 'ev-trio',
    kind: 'trio',
    title: '삼총사를 낚아라',
    description: '목표 어종 3종',
    startsAt: '2026-11-25T00:00:00.000Z',
    endsAt: '2026-11-30T21:00:00.000Z',
    active: false,
    config: {},
  }],
  trioById: {
    'ev-trio': {
      eventId: 'ev-trio',
      slots: [
        { fishId: 'salmon', form: 'normal', completed: true, completedAt: NOW },
      ],
      completedAt: NOW,
      claimedAt: null,
      won: false,
      myDrawReward: null,
      resultReady: true,
      canReveal: true,
      reveal: null,
      legacyPreDrawn: false,
    },
  },
  championshipById: {},
  drawById: {},
  eventDex: { counts: {}, appearances: {} },
};

describe('useEvents', () => {
  beforeEach(() => {
    apiMock.isConfigured = true;
    apiMock.readEvents.mockReset();
    apiMock.revealEventResult.mockReset();
    window.localStorage.removeItem('pf-event-revealed-v1');
    resetRevealedEventsForTest();
    resetEventLoginNoticeForTest();
    resetConsentGate();
  });

  afterEach(() => {
    window.localStorage.removeItem('pf-event-revealed-v1');
    resetRevealedEventsForTest();
    resetEventLoginNoticeForTest();
    cleanup();
  });

  it('세션과 약관 게이트가 열리면 이벤트 스냅샷을 불러온다', async () => {
    const snap: EventsSnapshot = {
      now: NOW,
      events: [],
      trioById: {},
      championshipById: {},
      drawById: {},
      eventDex: { counts: {}, appearances: {} },
    };
    apiMock.readEvents.mockResolvedValue(snap);
    allowConsentGate();

    const { result } = renderHook(() => useEvents(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(apiMock.readEvents).toHaveBeenCalledTimes(1);
    expect(result.current.snap).toEqual(snap);
    expect(result.current.offline).toBe(false);
    expect(result.current.failed).toBe(false);
  });

  it('약관 게이트가 막혀 있거나 disabled면 조회하지 않는다', () => {
    blockConsentGate();
    renderHook(() => useEvents(), { wrapper: makeWrapper() });
    expect(apiMock.readEvents).not.toHaveBeenCalled();
    cleanup();

    allowConsentGate();
    renderHook(() => useEvents({ enabled: false }), { wrapper: makeWrapper() });
    expect(apiMock.readEvents).not.toHaveBeenCalled();
  });

  it('readEvents가 null이면 offline 상태를 표시한다', async () => {
    apiMock.readEvents.mockResolvedValue(null);
    allowConsentGate();

    const { result } = renderHook(() => useEvents(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.snap).toBeNull();
    expect(result.current.offline).toBe(true);
    expect(result.current.failed).toBe(false);
  });

  it('markEventResultRevealed 호출 시 useRevealedEventIds와 useEvents 구독자가 즉시 갱신된다', async () => {
    const snap: EventsSnapshot = {
      now: NOW,
      events: [],
      trioById: {},
      championshipById: {},
      drawById: {},
      eventDex: { counts: {}, appearances: {} },
    };
    apiMock.readEvents.mockResolvedValue(snap);
    allowConsentGate();

    const { result: idsHook } = renderHook(() => useRevealedEventIds());
    const { result: evHook } = renderHook(() => useEvents(), { wrapper: makeWrapper() });
    await waitFor(() => expect(evHook.current.loaded).toBe(true));

    expect(idsHook.current).toEqual([]);
    expect(evHook.current.revealedIds).toEqual([]);

    act(() => {
      markEventResultRevealed('ev-trio');
    });

    expect(idsHook.current).toEqual(['ev-trio']);
    expect(evHook.current.revealedIds).toEqual(['ev-trio']);
  });

  it('reveal 호출 시 서버 revealEventResult 응답 스냅샷으로 React Query 캐시를 즉시 갱신한다', async () => {
    const revealedSnap: EventsSnapshot = {
      ...UNREVEALED_SNAP,
      trioById: {
        'ev-trio': {
          ...UNREVEALED_SNAP.trioById['ev-trio'],
          won: true,
          canReveal: false,
          reveal: {
            outcome: 'won',
            rank: null,
            reward: { kind: 'gold', id: null, qty: 0, gold: 50000 },
            mailId: 77,
            revealedAt: NOW,
          },
        },
      },
    };
    const response: EventRevealResponse = {
      eventId: 'ev-trio',
      reveal: revealedSnap.trioById['ev-trio'].reveal!,
      snapshot: revealedSnap,
    };
    apiMock.readEvents.mockResolvedValue(UNREVEALED_SNAP);
    apiMock.revealEventResult.mockResolvedValue(response);
    allowConsentGate();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useEvents(), { wrapper: makeWrapper('u1', client) });
    await waitFor(() => expect(result.current.snap).toEqual(UNREVEALED_SNAP));

    let res: EventRevealResponse | undefined;
    await act(async () => {
      res = await result.current.reveal('ev-trio');
    });

    expect(apiMock.revealEventResult).toHaveBeenCalledWith('ev-trio');
    expect(res).toEqual(response);
    await waitFor(() => expect(result.current.snap).toEqual(revealedSnap));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['mailbox', 'u1'] });
  });

  it('takeLoginNotice는 정식 계정별로 세션당 1회만 미개봉 종료 이벤트 건수를 반환한다', async () => {
    apiMock.readEvents.mockResolvedValue(UNREVEALED_SNAP);
    allowConsentGate();

    const { result } = renderHook(() => useEvents(), { wrapper: makeWrapper('u1') });
    await waitFor(() => expect(result.current.snap).toEqual(UNREVEALED_SNAP));

    expect(result.current.takeLoginNotice('guest')).toBe(0);
    expect(result.current.takeLoginNotice('unverified')).toBe(0);
    expect(result.current.takeLoginNotice('account')).toBe(1);
    expect(result.current.takeLoginNotice('account')).toBe(0);

    // 다른 계정으로 전환하면 새 계정의 첫 조회에서 다시 1회 반환한다
    const { result: other } = renderHook(() => useEvents(), { wrapper: makeWrapper('u2') });
    await waitFor(() => expect(other.current.snap).toEqual(UNREVEALED_SNAP));
    expect(other.current.takeLoginNotice('account')).toBe(1);
    expect(other.current.takeLoginNotice('account')).toBe(0);
  });
});
