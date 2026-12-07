export const MASH_GAIN_PER_TAP = 14;
export const MASH_DECAY_PER_SEC = 9;
export const MASH_BREAK_HOLD_SEC = 0.28;

export type MashPhase = 'idle' | 'struggle' | 'break' | 'pulling';

export interface MashState {
  readonly phase: MashPhase;
  readonly gauge: number;
  readonly taps: number;
  readonly breakElapsedSec: number;
  readonly lastTapFlash: number;
}

export function createMashState(): MashState {
  return {
    phase: 'idle',
    gauge: 0,
    taps: 0,
    breakElapsedSec: 0,
    lastTapFlash: 0,
  };
}

export function applyMashTap(state: MashState): MashState {
  if (state.phase === 'idle') {
    return {
      phase: 'struggle',
      gauge: MASH_GAIN_PER_TAP,
      taps: 1,
      breakElapsedSec: 0,
      lastTapFlash: 1,
    };
  }
  if (state.phase === 'struggle') {
    const nextGauge = Math.min(100, state.gauge + MASH_GAIN_PER_TAP);
    const broke = nextGauge >= 100;
    return {
      phase: broke ? 'break' : 'struggle',
      gauge: nextGauge,
      taps: state.taps + 1,
      breakElapsedSec: 0,
      lastTapFlash: 1,
    };
  }
  return state;
}

export function stepMashState(state: MashState, dtSec: number): MashState {
  if (!(dtSec > 0)) return state;
  if (state.phase === 'struggle') {
    return {
      ...state,
      gauge: Math.max(0, state.gauge - MASH_DECAY_PER_SEC * dtSec),
      lastTapFlash: Math.max(0, state.lastTapFlash - dtSec * 4.5),
    };
  }
  if (state.phase === 'break') {
    const nextElapsed = state.breakElapsedSec + dtSec;
    return {
      ...state,
      phase: nextElapsed >= MASH_BREAK_HOLD_SEC ? 'pulling' : 'break',
      breakElapsedSec: nextElapsed,
      lastTapFlash: Math.max(0, state.lastTapFlash - dtSec * 4.5),
    };
  }
  return state;
}

export function mashSfxCueForGauge(gauge: number): 'reel1' | 'reel2' | 'reel3' | 'reel4' {
  if (gauge < 25) return 'reel1';
  if (gauge < 50) return 'reel2';
  if (gauge < 75) return 'reel3';
  return 'reel4';
}
