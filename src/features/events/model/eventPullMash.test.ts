import { describe, expect, it } from 'vitest';
import {
  MASH_BREAK_HOLD_SEC,
  MASH_DECAY_PER_SEC,
  MASH_GAIN_PER_TAP,
  applyMashTap,
  createMashState,
  mashSfxCueForGauge,
  stepMashState,
} from './eventPullMash';

describe('eventPullMash 상태 머신', () => {
  it('표준 9타 프리셋 상수를 정의한다', () => {
    expect(MASH_GAIN_PER_TAP).toBe(14);
    expect(MASH_DECAY_PER_SEC).toBe(9);
    expect(MASH_BREAK_HOLD_SEC).toBe(0.28);
  });

  it('초기 상태는 idle이며 첫 연타로 struggle로 전이한다', () => {
    const initial = createMashState();
    expect(initial).toEqual({
      phase: 'idle',
      gauge: 0,
      taps: 0,
      breakElapsedSec: 0,
      lastTapFlash: 0,
    });

    const tapped = applyMashTap(initial);
    expect(tapped).toEqual({
      phase: 'struggle',
      gauge: MASH_GAIN_PER_TAP,
      taps: 1,
      breakElapsedSec: 0,
      lastTapFlash: 1,
    });
  });

  it('연타로 게이지가 100 이상이 되면 100으로 고정되고 break 단계로 전이한다', () => {
    let state = createMashState();
    for (let i = 0; i < 7; i += 1) {
      state = applyMashTap(state);
      expect(state.phase).toBe('struggle');
    }
    expect(state.gauge).toBe(98);
    expect(state.taps).toBe(7);

    state = applyMashTap(state);
    expect(state.phase).toBe('break');
    expect(state.gauge).toBe(100);
    expect(state.taps).toBe(8);
    expect(state.breakElapsedSec).toBe(0);
    expect(state.lastTapFlash).toBe(1);

    // break 단계의 추가 연타는 무시하고 그대로 반환한다
    const ignored = applyMashTap(state);
    expect(ignored).toBe(state);
  });

  it('struggle 중 시간 경과에 따라 게이지가 초당 9씩 감쇠하되 최소 0에서 멈추고 실패하지 않는다', () => {
    const tapped = applyMashTap(createMashState());
    const afterHalfSec = stepMashState(tapped, 0.5);
    expect(afterHalfSec.phase).toBe('struggle');
    expect(afterHalfSec.gauge).toBeCloseTo(14 - 4.5, 5);
    expect(afterHalfSec.lastTapFlash).toBe(0);

    const afterLongWait = stepMashState(afterHalfSec, 10);
    expect(afterLongWait.phase).toBe('struggle');
    expect(afterLongWait.gauge).toBe(0);
    expect(afterLongWait.lastTapFlash).toBe(0);

    // 0 이하의 dtSec는 상태를 바꾸지 않는다
    expect(stepMashState(tapped, 0)).toBe(tapped);
    expect(stepMashState(tapped, -0.1)).toBe(tapped);
  });

  it('break 단계에서 0.28초 경과 시 pulling으로 전이하고 pulling 중 연타와 스텝은 상태를 유지한다', () => {
    let state = createMashState();
    for (let i = 0; i < 8; i += 1) state = applyMashTap(state);
    expect(state.phase).toBe('break');

    const mid = stepMashState(state, 0.14);
    expect(mid.phase).toBe('break');
    expect(mid.breakElapsedSec).toBeCloseTo(0.14, 5);

    const pulling = stepMashState(mid, 0.14);
    expect(pulling.phase).toBe('pulling');
    expect(pulling.breakElapsedSec).toBeCloseTo(0.28, 5);

    expect(applyMashTap(pulling)).toBe(pulling);
    expect(stepMashState(pulling, 0.5)).toBe(pulling);
  });

  it('게이지 구간에 맞는 효과음 큐를 반환한다', () => {
    expect(mashSfxCueForGauge(0)).toBe('reel1');
    expect(mashSfxCueForGauge(24.9)).toBe('reel1');
    expect(mashSfxCueForGauge(25)).toBe('reel2');
    expect(mashSfxCueForGauge(49.9)).toBe('reel2');
    expect(mashSfxCueForGauge(50)).toBe('reel3');
    expect(mashSfxCueForGauge(74.9)).toBe('reel3');
    expect(mashSfxCueForGauge(75)).toBe('reel4');
    expect(mashSfxCueForGauge(100)).toBe('reel4');
  });
});
