import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { newState } from '../../../game/rules/logic';
import { slotPollIntervalMs } from '../../kitchen/model/slots';
import { useGameTime, useNow } from './useGameTime';
import { setPhaseOverride } from './timeOverride';

afterEach(() => {
  setPhaseOverride(null);
  cleanup();
  vi.useRealTimers();
});

describe('useNow 조건부 폴링', () => {
  it('1분 미만 활성 슬롯이 없으면 5초마다, 1분 미만 활성 슬롯이 있으면 1초마다 갱신한다', () => {
    vi.useFakeTimers();
    const t0 = new Date('2026-11-12T00:00:00.000Z');
    vi.setSystemTime(t0);

    const longGame = {
      ...newState(),
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: new Date(t0.getTime() + 120_000).toISOString() }, bait: null },
    };
    const { result, rerender } = renderHook(
      ({ g }) => useNow(now => slotPollIntervalMs(g, now)),
      { initialProps: { g: longGame } },
    );

    expect(result.current).toBe('2026-11-12T00:00:00.000Z');
    act(() => { vi.advanceTimersByTime(1_000); });
    // 5초 폴링이라 1초에는 갱신되지 않는다
    expect(result.current).toBe('2026-11-12T00:00:00.000Z');
    act(() => { vi.advanceTimersByTime(4_000); });
    expect(result.current).toBe('2026-11-12T00:00:05.000Z');

    const shortGame = {
      ...newState(),
      slots: { lunch: { id: 'cook-lunch-bite', endsAt: new Date(t0.getTime() + 40_000).toISOString() }, bait: null },
    };
    rerender({ g: shortGame });
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(result.current).toBe('2026-11-12T00:00:06.000Z');
  });
});

describe('useGameTime 게임 시각(hour) 노출', () => {
  it('시계·낮밤·어둠과 함께 0~24시 소수 hour를 돌려주고 낮/밤 강제 전환을 반영한다', () => {
    vi.useFakeTimers();
    // 00:30:00 UTC -> 주기 30분 = 게임 12:00 (낮)
    vi.setSystemTime(new Date('2026-11-12T00:30:00.000Z'));
    const { result, rerender } = renderHook(() => useGameTime());
    expect(result.current.phase).toBe('day');
    expect(result.current.hour).toBeCloseTo(12, 5);

    act(() => { setPhaseOverride('night'); });
    rerender();
    expect(result.current.phase).toBe('night');
    expect(result.current.hour).toBe(2);

    act(() => { setPhaseOverride('day'); });
    rerender();
    expect(result.current.phase).toBe('day');
    expect(result.current.hour).toBe(12);
  });
});
