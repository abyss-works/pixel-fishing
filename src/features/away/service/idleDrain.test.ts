import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DispatchResult } from '../../gameplay/service/types';
import {
  LOCK_RETRY_DELAY_MS,
  MAX_LOCK_RETRIES,
  MAX_SETTLE_SLICES,
  createRunToken,
  createStopIdleDrainer,
  drainIdleAction,
} from './idleDrain';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const okStop = (extra: { catches?: number; settledMs?: number; hasMore?: boolean; locked?: boolean } = {}): DispatchResult => ({
  status: 'ok',
  state: {} as never,
  result: {
    type: 'idleSettled',
    catches: extra.catches ?? 0,
    settledMs: extra.settledMs ?? 0,
    ...(extra.hasMore !== undefined ? { hasMore: extra.hasMore } : {}),
    ...(extra.locked !== undefined ? { locked: extra.locked } : {}),
  },
});

describe('drainIdleAction', () => {
  it('hasMore가 true인 동안 연속 호출하고 완료 요약을 반환한다', async () => {
    const finalSummary = { catches: 8500, awayMs: 50 * 60_000 } as never;
    const invoke = vi.fn()
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 4000, settledMs: 600_000, hasMore: true })
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 4000, settledMs: 600_000, hasMore: true })
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 500, settledMs: 120_000, hasMore: false, summary: finalSummary });

    const outcome = await drainIdleAction(invoke);
    expect(outcome).toEqual({ status: 'done', summary: finalSummary });
    expect(invoke).toHaveBeenCalledTimes(3);
  });

  it('hasMore가 MAX_SETTLE_SLICES 상한까지 이어지면 incomplete로 종료한다', async () => {
    const invoke = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 4000, settledMs: 600_000, hasMore: true });
    const outcome = await drainIdleAction(invoke);
    expect(outcome).toEqual({ status: 'incomplete' });
    expect(invoke).toHaveBeenCalledTimes(MAX_SETTLE_SLICES);
  });

  it('locked 경합 시 기본 대기 창으로 재시도하며 서버 단일 슬라이스 예산(2,000ms)을 덮는다', async () => {
    expect(MAX_LOCK_RETRIES * LOCK_RETRY_DELAY_MS).toBeGreaterThanOrEqual(2_000);

    vi.useFakeTimers();
    const invoke = vi.fn()
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 0, settledMs: 0, locked: true })
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 0, settledMs: 0, locked: true })
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 12, settledMs: 60_000, hasMore: false });

    const promise = drainIdleAction(invoke);
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(LOCK_RETRY_DELAY_MS);
    expect(invoke).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(LOCK_RETRY_DELAY_MS);
    const outcome = await promise;
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(outcome).toEqual({ status: 'done', summary: null });
  });

  it('locked가 MAX_LOCK_RETRIES를 초과하면 incomplete로 안전 종료한다', async () => {
    vi.useFakeTimers();
    const invoke = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 0, settledMs: 0, locked: true });

    const promise = drainIdleAction(invoke);
    await vi.advanceTimersByTimeAsync(LOCK_RETRY_DELAY_MS * (MAX_LOCK_RETRIES + 5));
    const outcome = await promise;

    expect(invoke).toHaveBeenCalledTimes(MAX_LOCK_RETRIES + 1);
    expect(outcome).toEqual({ status: 'incomplete' });
  });

  it('토큰이 취소되면 잠금 대기 타이머를 정리하고 cancelled를 반환한다', async () => {
    vi.useFakeTimers();
    const token = createRunToken();
    const invoke = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 0, settledMs: 0, locked: true });

    const promise = drainIdleAction(invoke, { token });
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledTimes(1);

    token.cancel();
    await vi.advanceTimersByTimeAsync(LOCK_RETRY_DELAY_MS * 3);
    const outcome = await promise;

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ status: 'cancelled' });
  });

  it('invoke가 예외를 던지거나 null을 반환하면 incomplete를 반환한다', async () => {
    const threw = vi.fn().mockRejectedValue(new Error('network'));
    expect(await drainIdleAction(threw)).toEqual({ status: 'incomplete' });
    expect(threw).toHaveBeenCalledTimes(1);

    const nullish = vi.fn().mockResolvedValue(null);
    expect(await drainIdleAction(nullish)).toEqual({ status: 'incomplete' });
    expect(nullish).toHaveBeenCalledTimes(1);
  });

  it('1차 슬라이스 hasMore 이후 2차 슬라이스가 네트워크 오류나 null로 실패하면 incomplete를 반환한다', async () => {
    const failWithError = vi.fn()
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 4000, settledMs: 600_000, hasMore: true })
      .mockRejectedValueOnce(new Error('network'));
    expect(await drainIdleAction(failWithError)).toEqual({ status: 'incomplete' });
    expect(failWithError).toHaveBeenCalledTimes(2);

    const failWithNull = vi.fn()
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 4000, settledMs: 600_000, hasMore: true })
      .mockResolvedValueOnce(null);
    expect(await drainIdleAction(failWithNull)).toEqual({ status: 'incomplete' });
    expect(failWithNull).toHaveBeenCalledTimes(2);
  });
});

describe('createStopIdleDrainer', () => {
  it('stopIdle이 hasMore 다중 슬라이스와 locked 경합을 거쳐 완료될 때까지 반복 소모한다', async () => {
    vi.useFakeTimers();
    const drainer = createStopIdleDrainer();
    const dispatch = vi.fn()
      .mockResolvedValueOnce(okStop({ locked: true }))
      .mockResolvedValueOnce(okStop({ catches: 4000, hasMore: true }))
      .mockResolvedValueOnce(okStop({ locked: true }))
      .mockResolvedValueOnce(okStop({ catches: 1200, hasMore: false }));

    const run = drainer.trigger(dispatch);
    expect(drainer.active).toBe(true);

    await vi.advanceTimersByTimeAsync(LOCK_RETRY_DELAY_MS * 4);
    const outcome = await run;

    expect(outcome).toEqual({ status: 'done', summary: null });
    expect(drainer.active).toBe(false);
    expect(dispatch).toHaveBeenCalledTimes(4);
    for (const [action] of dispatch.mock.calls) {
      expect(action).toEqual({ type: 'stopIdle', supportsSlice: true });
    }
  });

  it('진행 중인 stopIdle 드레인이 있으면 중복 호출을 무시하고 완료 뒤 새 호출은 다시 받는다', async () => {
    let resolveFirst!: (res: DispatchResult) => void;
    const drainer = createStopIdleDrainer();
    const dispatch = vi.fn()
      .mockImplementationOnce(() => new Promise<DispatchResult>(resolve => { resolveFirst = resolve; }))
      .mockResolvedValue(okStop({ catches: 10, hasMore: false }));

    const first = drainer.trigger(dispatch);
    const duplicate = await drainer.trigger(dispatch);
    expect(duplicate).toBeNull();
    expect(dispatch).toHaveBeenCalledTimes(1);

    resolveFirst(okStop({ catches: 4000, hasMore: true }));
    await first;
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(drainer.active).toBe(false);

    // 완료 뒤 새 stopIdle 호출은 정상 실행된다
    await drainer.trigger(dispatch);
    expect(dispatch).toHaveBeenCalledTimes(3);
  });

  it('cancel 호출 시 진행 중인 stopIdle 슬라이스와 잠금 대기를 중단하고 이후 호출을 다시 받을 수 있다', async () => {
    vi.useFakeTimers();
    const drainer = createStopIdleDrainer();
    const dispatch = vi.fn()
      .mockResolvedValueOnce(okStop({ locked: true }))
      .mockResolvedValueOnce(okStop({ catches: 5, hasMore: false }));

    const first = drainer.trigger(dispatch);
    await Promise.resolve();
    expect(dispatch).toHaveBeenCalledTimes(1);

    drainer.cancel();
    expect(drainer.active).toBe(false);
    await vi.advanceTimersByTimeAsync(LOCK_RETRY_DELAY_MS * 3);
    expect(await first).toEqual({ status: 'cancelled' });
    expect(dispatch).toHaveBeenCalledTimes(1);

    const second = await drainer.trigger(dispatch);
    expect(second).toEqual({ status: 'done', summary: null });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('dispatch가 거부 응답이나 예외를 내면 incomplete로 종료하고 활성 상태를 해제해 다음 호출이 막히지 않는다', async () => {
    const drainer = createStopIdleDrainer();
    const rejectedDispatch = vi.fn().mockRejectedValue(new Error('network'));
    const failedOutcome = await drainer.trigger(rejectedDispatch);
    expect(failedOutcome).toEqual({ status: 'incomplete' });
    expect(drainer.active).toBe(false);

    const errorResultDispatch = vi.fn().mockResolvedValue({ status: 'error', error: 'rejected' } as unknown as DispatchResult);
    const errorOutcome = await drainer.trigger(errorResultDispatch);
    expect(errorOutcome).toEqual({ status: 'incomplete' });
    expect(drainer.active).toBe(false);

    const okDispatch = vi.fn().mockResolvedValue(okStop({ catches: 3 }));
    const okOutcome = await drainer.trigger(okDispatch);
    expect(okOutcome).toEqual({ status: 'done', summary: null });
    expect(okDispatch).toHaveBeenCalledTimes(1);
  });

  it('waitUntilIdle은 진행 중인 다중 슬라이스 소모가 끝난 뒤 resolve되고 유휴 상태에서는 즉시 resolve된다', async () => {
    let resolveFirst!: (res: DispatchResult) => void;
    let resolveSecond!: (res: DispatchResult) => void;
    const drainer = createStopIdleDrainer();

    // 유휴 상태에서는 즉시 resolve
    await expect(drainer.waitUntilIdle()).resolves.toBeUndefined();

    const dispatch = vi.fn()
      .mockImplementationOnce(() => new Promise<DispatchResult>(resolve => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise<DispatchResult>(resolve => { resolveSecond = resolve; }));

    void drainer.trigger(dispatch);
    expect(drainer.active).toBe(true);

    let done = false;
    const waiting = drainer.waitUntilIdle().then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);

    resolveFirst(okStop({ catches: 4000, hasMore: true }));
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2));
    expect(done).toBe(false);

    resolveSecond(okStop({ catches: 500, hasMore: false }));
    await waiting;
    expect(done).toBe(true);
    expect(drainer.active).toBe(false);
  });
});
