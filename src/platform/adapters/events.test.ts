// 라이브 이벤트 어댑터 — /api/events 호출과 실패 전파, 로컬 모드 null 반환을 검증한다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authState = { isCloud: true };
vi.mock('./auth', () => ({
  get isCloud() { return authState.isCloud; },
}));

import { readEvents, revealEventResult } from './events';

describe('readEvents', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    authState.isCloud = true;
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('로컬 모드에서는 요청하지 않고 null을 돌려준다', async () => {
    authState.isCloud = false;
    await expect(readEvents()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('클라우드 모드에서는 /api/events 복수 슬롯 스냅샷 응답을 그대로 돌려준다', async () => {
    const payload = {
      now: '2030-03-04T00:00:00.000Z',
      events: [],
      trioById: {},
      championshipById: {},
      drawById: {},
      eventDex: { counts: {}, appearances: {} },
    };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));
    await expect(readEvents()).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith('/api/events', { headers: { 'x-api-version': '1' } });
  });

  it('실패 응답은 AppError로 던진다', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }));
    await expect(readEvents()).rejects.toMatchObject({ name: 'AppError', kind: 'network' });

    fetchMock.mockResolvedValueOnce(new Response('too many', { status: 429 }));
    await expect(readEvents()).rejects.toMatchObject({ name: 'AppError', kind: 'rate-limited' });
  });
});

describe('revealEventResult', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    authState.isCloud = true;
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('로컬 모드에서는 요청하지 않고 AppError로 거부한다', async () => {
    authState.isCloud = false;
    await expect(revealEventResult('ev-trio-1')).rejects.toMatchObject({ name: 'AppError', kind: 'network' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('클라우드 모드에서는 POST /api/events로 개봉 요청을 보내고 응답을 돌려준다', async () => {
    const payload = {
      eventId: 'ev-trio-1',
      reveal: {
        outcome: 'won' as const,
        rank: null,
        reward: { kind: 'gold' as const, id: null, qty: 0, gold: 5000 },
        mailId: 42,
        revealedAt: '2030-03-10T00:00:00.000Z',
      },
      snapshot: {
        now: '2030-03-10T00:00:00.000Z',
        events: [],
        trioById: {},
        championshipById: {},
        drawById: {},
        eventDex: { counts: {}, appearances: {} },
      },
    };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));
    await expect(revealEventResult('ev-trio-1')).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-version': '1' },
      body: JSON.stringify({ op: 'reveal', eventId: 'ev-trio-1' }),
    });
  });

  it('실패 응답은 상태별 AppError 계약으로 던진다', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }));
    await expect(revealEventResult('ev-trio-1')).rejects.toMatchObject({ name: 'AppError', kind: 'unauthorized' });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'consent-required' }), { status: 403 }));
    await expect(revealEventResult('ev-trio-1')).rejects.toMatchObject({ name: 'ConsentRequiredError', kind: 'consent-required' });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not-ended' }), { status: 409 }));
    await expect(revealEventResult('ev-trio-1')).rejects.toMatchObject({ name: 'AppError', kind: 'network', context: { status: 409 } });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'reveal-expired' }), { status: 410 }));
    await expect(revealEventResult('ev-trio-1')).rejects.toMatchObject({ name: 'AppError', kind: 'network', context: { status: 410 } });

    fetchMock.mockResolvedValueOnce(new Response('too many', { status: 429 }));
    await expect(revealEventResult('ev-trio-1')).rejects.toMatchObject({ name: 'AppError', kind: 'rate-limited', context: { status: 429 } });
  });
});
