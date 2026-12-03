// 방치 결과 보고 훅 — 5분 이상 비웠다 돌아오면 요약을 읽어 잡은 물고기가 있을 때 한 줄을 남기고 결과 카드를 띄운다.
// 카드 기준 미만의 부재는 보고를 읽지도 알리지도 않는다.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const readAwayReport = vi.hoisted(() => vi.fn());
const watchAway = vi.hoisted(() => vi.fn());
vi.mock('../../../platform/api', () => ({ liveAvailable: true, readAwayReport, watchAway }));

import { useAwayReport } from './useAwayReport';

let back: (awayMs: number) => void = () => {};
const stop = vi.fn();

beforeEach(() => {
  readAwayReport.mockReset();
  watchAway.mockReset().mockImplementation((cb: (ms: number) => void) => { back = cb; return stop; });
});
afterEach(cleanup);

describe('useAwayReport', () => {
  it('5분 이상 비웠고 잡은 물고기가 있으면 한 줄을 남기고 카드를 띄운다. 닫으면 내린다', async () => {
    const summary = { catches: 3 };
    readAwayReport.mockResolvedValue(summary);
    const onLine = vi.fn();
    const { result } = renderHook(() => useAwayReport(onLine));
    act(() => back(5 * 60_000));
    await waitFor(() => expect(result.current.report).toBe(summary));
    expect(readAwayReport).toHaveBeenCalledWith(5 * 60_000);
    expect(onLine).toHaveBeenCalledWith(summary, true);
    act(() => result.current.dismiss());
    expect(result.current.report).toBeNull();
  });

  it('5분 미만이면 보고를 읽지도 한 줄도 남기지 않는다', async () => {
    const onLine = vi.fn();
    const { result } = renderHook(() => useAwayReport(onLine));
    act(() => back(5 * 60_000 - 1));
    expect(readAwayReport).not.toHaveBeenCalled();
    expect(onLine).not.toHaveBeenCalled();
    expect(result.current.report).toBeNull();
  });

  it('잡은 물고기가 없거나 요약이 없으면(로컬) 아무것도 하지 않는다', async () => {
    readAwayReport.mockResolvedValueOnce({ catches: 0 }).mockResolvedValueOnce(null);
    const onLine = vi.fn();
    const { result } = renderHook(() => useAwayReport(onLine));
    await act(async () => { back(60 * 60_000); });
    await act(async () => { back(60 * 60_000); });
    expect(readAwayReport).toHaveBeenCalledTimes(2);
    expect(onLine).not.toHaveBeenCalled();
    expect(result.current.report).toBeNull();
  });

  it('읽기 실패는 보고 없이 넘어간다', async () => {
    readAwayReport.mockRejectedValue(new Error('network'));
    const onLine = vi.fn();
    const { result } = renderHook(() => useAwayReport(onLine));
    await act(async () => { back(60 * 60_000); });
    expect(onLine).not.toHaveBeenCalled();
    expect(result.current.report).toBeNull();
  });

  it('사라지면 지켜보기를 멈춘다', () => {
    const { unmount } = renderHook(() => useAwayReport(vi.fn()));
    unmount();
    expect(stop).toHaveBeenCalled();
  });

  it('숨김 복귀 시 서버 방치 큐를 선행 소모하고 이벤트 조회가 0건이어도 정산 요약으로 카드를 띄운다', async () => {
    const settled = { catches: 12, awayMs: 10 * 60_000 } as never;
    const settleIdle = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 12, summary: settled });
    readAwayReport.mockResolvedValue({ catches: 0 });
    const onLine = vi.fn();

    const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: false }));
    act(() => back(10 * 60_000));
    await waitFor(() => expect(result.current.report).toBe(settled));
    expect(settleIdle).toHaveBeenCalledWith(true);
    expect(readAwayReport).toHaveBeenCalledWith(10 * 60_000);
    expect(onLine).toHaveBeenCalledWith(settled, true);
  });

  it('모바일 브라우저 재접속(초기 로드) 시 미소모 큐를 자동 소모해 5분 이상 방치 결과를 띄운다', async () => {
    const settled = { catches: 25, awayMs: 30 * 60_000 } as never;
    const settleIdle = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 25, summary: settled });
    const onLine = vi.fn();

    const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: true }));
    await waitFor(() => expect(result.current.report).toBe(settled));
    expect(settleIdle).toHaveBeenCalledWith(false);
    expect(onLine).toHaveBeenCalledWith(settled, true);
  });

  it('hasMore 분할 응답이 3슬라이스로 오면 끝까지 연속 호출하고 최종 합산 보고서만 1회 표시한다', async () => {
    const partial1 = { catches: 4000, awayMs: 20 * 60_000 } as never;
    const partial2 = { catches: 8000, awayMs: 40 * 60_000 } as never;
    const finalSummary = { catches: 9500, awayMs: 60 * 60_000 } as never;
    const settleIdle = vi.fn()
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 4000, hasMore: true, summary: partial1 })
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 4000, hasMore: true, summary: partial2 })
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 1500, hasMore: false, summary: finalSummary });
    readAwayReport.mockResolvedValue({ catches: 0 });
    const onLine = vi.fn();

    const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: false }));
    act(() => back(60 * 60_000));

    await waitFor(() => expect(result.current.report).toBe(finalSummary));
    expect(settleIdle).toHaveBeenCalledTimes(3);
    expect(settleIdle).toHaveBeenNthCalledWith(1, true);
    expect(settleIdle).toHaveBeenNthCalledWith(2, true);
    expect(settleIdle).toHaveBeenNthCalledWith(3, true);
    expect(readAwayReport).toHaveBeenCalledTimes(1);
    expect(onLine).toHaveBeenCalledTimes(1);
    expect(onLine).toHaveBeenCalledWith(finalSummary, true);
  });

  it('hasMore가 슬라이스 상한(24회)까지 계속되면 추가 호출 없이 안전 종료한다', async () => {
    const settleIdle = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 4000, hasMore: true });
    readAwayReport.mockResolvedValue({ catches: 0 });
    const onLine = vi.fn();

    const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: true }));

    await waitFor(() => expect(settleIdle).toHaveBeenCalledTimes(24));
    expect(onLine).not.toHaveBeenCalled();
    expect(result.current.report).toBeNull();
  });

  it('locked 응답 뒤 300ms 대기 후 재시도에서 완료 응답이 오면 복귀 보고서를 정상 표시한다', async () => {
    vi.useFakeTimers();
    try {
      const settled = { catches: 18, awayMs: 15 * 60_000 } as never;
      const settleIdle = vi.fn()
        .mockResolvedValueOnce({ type: 'idleSettled', catches: 0, locked: true })
        .mockResolvedValueOnce({ type: 'idleSettled', catches: 18, summary: settled });
      const onLine = vi.fn();

      const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: true }));

      await act(async () => {
        await Promise.resolve();
      });
      expect(settleIdle).toHaveBeenCalledTimes(1);
      expect(result.current.report).toBeNull();
      expect(onLine).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(299);
      });
      expect(settleIdle).toHaveBeenCalledTimes(1);
      expect(result.current.report).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(settleIdle).toHaveBeenCalledTimes(2);
      expect(result.current.report).toBe(settled);
      expect(onLine).toHaveBeenCalledTimes(1);
      expect(onLine).toHaveBeenCalledWith(settled, true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('locked 응답이 재시도 상한(5회)을 초과하면 추가 호출 없이 안전 종료한다', async () => {
    vi.useFakeTimers();
    try {
      const settleIdle = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 0, locked: true });
      readAwayReport.mockResolvedValue({ catches: 0 });
      const onLine = vi.fn();

      const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: false }));
      act(() => back(10 * 60_000));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(300 * 10);
      });

      expect(settleIdle).toHaveBeenCalledTimes(6);
      expect(readAwayReport).not.toHaveBeenCalled();
      expect(onLine).not.toHaveBeenCalled();
      expect(result.current.report).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('분할 정산 루프 도중 언마운트되면 후속 슬라이스 호출과 상태 갱신을 즉시 중단한다', async () => {
    vi.useFakeTimers();
    try {
      let resolveFirst!: (v: unknown) => void;
      const firstPromise = new Promise(resolve => { resolveFirst = resolve; });
      const settleIdle = vi.fn()
        .mockReturnValueOnce(firstPromise)
        .mockResolvedValue({ type: 'idleSettled', catches: 50, summary: { catches: 50, awayMs: 20 * 60_000 } });
      readAwayReport.mockResolvedValue({ catches: 50, awayMs: 20 * 60_000 });
      const onLine = vi.fn();

      const { unmount } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: false }));
      act(() => back(20 * 60_000));
      expect(settleIdle).toHaveBeenCalledTimes(1);

      unmount();

      await act(async () => {
        resolveFirst({ type: 'idleSettled', catches: 4000, hasMore: true });
        await Promise.resolve();
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(settleIdle).toHaveBeenCalledTimes(1);
      expect(readAwayReport).not.toHaveBeenCalled();
      expect(onLine).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('잠금 대기 중 언마운트되면 대기 타이머를 취소하고 재시도하지 않는다', async () => {
    vi.useFakeTimers();
    try {
      const settleIdle = vi.fn().mockResolvedValue({ type: 'idleSettled', catches: 0, locked: true });
      const onLine = vi.fn();

      const { unmount } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: true }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(settleIdle).toHaveBeenCalledTimes(1);

      unmount();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(settleIdle).toHaveBeenCalledTimes(1);
      expect(onLine).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('정산 루프 진행 중 새 복귀 호출이 오면 이전 루프를 취소해 중복 요청과 스테일 갱신을 막는다', async () => {
    let resolveStale!: (v: unknown) => void;
    const stalePromise = new Promise(resolve => { resolveStale = resolve; });
    const freshSummary = { catches: 30, awayMs: 15 * 60_000 } as never;
    const settleIdle = vi.fn()
      .mockReturnValueOnce(stalePromise)
      .mockResolvedValueOnce({ type: 'idleSettled', catches: 30, summary: freshSummary });
    readAwayReport.mockResolvedValue({ catches: 0 });
    const onLine = vi.fn();

    const { result } = renderHook(() => useAwayReport(onLine, { settleIdle, ready: false }));
    act(() => back(10 * 60_000));
    expect(settleIdle).toHaveBeenCalledTimes(1);

    // 이전 요청이 끝나기 전에 새 복귀 이벤트 발생
    act(() => back(15 * 60_000));
    await waitFor(() => expect(result.current.report).toBe(freshSummary));

    // 뒤늦게 도착한 이전 슬라이스는 후속 호출이나 상태 덮어쓰기를 일으키지 않는다
    await act(async () => {
      resolveStale({ type: 'idleSettled', catches: 4000, hasMore: true });
      await Promise.resolve();
    });

    expect(settleIdle).toHaveBeenCalledTimes(2);
    expect(result.current.report).toBe(freshSummary);
    expect(onLine).toHaveBeenCalledTimes(1);
    expect(onLine).toHaveBeenCalledWith(freshSummary, true);
  });
});
