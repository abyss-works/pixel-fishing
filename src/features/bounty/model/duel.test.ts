import { describe, expect, it } from 'vitest';
import { CHALLENGE_YELLOW } from '../../../game/rules/balance';
import { NAMED } from '../../../game/content/named';

const MAX_HP = Math.max(...NAMED.map(n => n.hp));
import {
  DUEL_IDLE_SWEEPS,
  DUEL_LOSS_HOLD_MS,
  DUEL_START_DELAY_MS,
  DUEL_STRIKE_DEBOUNCE_MS,
  duelCursor,
  duelHit,
  duelIdleLimitU,
  duelIdleProgress,
  duelSweepMs,
  duelZoneCenter,
} from './duel';

describe('결투 커서', () => {
  it('끝에서 돌아오며 왕복한다 — 처음으로 순간이동하지 않는다', () => {
    expect(duelCursor(0)).toBe(0);
    expect(duelCursor(0.5)).toBe(0.5);
    expect(duelCursor(1)).toBe(1);
    expect(duelCursor(1.25)).toBe(0.75);
    expect(duelCursor(2)).toBe(0);
    expect(duelCursor(2.5)).toBe(0.5);
  });
});

describe('결투 존', () => {
  it('첫 존은 가운데이고, 맞힐 때마다 다른 자리로 옮긴다', () => {
    expect(duelZoneCenter(0)).toBe(0.5);
    for (let h = 1; h < MAX_HP; h++) {
      expect(duelZoneCenter(h)).not.toBe(duelZoneCenter(h - 1));
    }
  });

  it('존은 양 끝에서 13% 이상 여백을 두고 바 안에 들어간다', () => {
    for (let h = 0; h < MAX_HP + 3; h++) {
      const c = duelZoneCenter(h);
      expect(c).toBeGreaterThanOrEqual(0.28);
      expect(c).toBeLessThanOrEqual(0.72);
      expect(c - CHALLENGE_YELLOW / 2).toBeGreaterThanOrEqual(0.13 - 1e-9);
      expect(1 - (c + CHALLENGE_YELLOW / 2)).toBeGreaterThanOrEqual(0.13 - 1e-9);
    }
  });

  it('커서 위치를 넘기면 0.22 이상 떨어진 첫 중심을 고른다', () => {
    expect(duelZoneCenter(1, 0.28)).toBe(0.72);
    expect(duelZoneCenter(1, 0.49)).toBe(0.72);
    expect(duelZoneCenter(1, 0.5)).toBe(0.28);
    expect(duelZoneCenter(7, 0.5)).toBe(0.28);
    for (let h = 0; h < 10; h++) {
      for (const pos of [0, 0.2, 0.28, 0.45, 0.5, 0.55, 0.72, 1]) {
        expect(Math.abs(duelZoneCenter(h, pos) - pos)).toBeGreaterThanOrEqual(0.22 - 1e-9);
      }
    }
  });

  it('존 안이면 명중, 밖이면 빗나감이다 — 판정 폭은 기존 노란 존과 같다', () => {
    expect(duelHit(0.25, 0.25)).toBe(true);
    expect(duelHit(0.25 + CHALLENGE_YELLOW / 2 - 0.001, 0.25)).toBe(true);
    expect(duelHit(0.25 + CHALLENGE_YELLOW / 2 + 0.01, 0.25)).toBe(false);
  });
});

describe('결투 속도', () => {
  it('바 시간의 80%로 시작해 맞힐 때마다 15%씩, 세 번 줄어 35%에서 멈춘다', () => {
    expect(duelSweepMs(1000, 0)).toBe(800);
    expect(duelSweepMs(1000, 1)).toBe(650);
    expect(duelSweepMs(1000, 2)).toBe(500);
    expect(duelSweepMs(1000, 3)).toBe(350);
    expect(duelSweepMs(1000, 6)).toBe(350);
    expect(duelSweepMs(1000, 3)).toBeLessThan(duelSweepMs(1000, 2));
    expect(duelSweepMs(1000, 100)).toBe(350);
  });

  it('가속 배수만큼 히트당 감소폭이 줄고, 가속은 세 번에서 멈춘다', () => {
    expect(duelSweepMs(1000, 0, 0.9)).toBe(800);
    expect(duelSweepMs(1000, 1, 0.9)).toBe(665);
    expect(duelSweepMs(1000, 3, 0.9)).toBe(395);
    expect(duelSweepMs(1000, 6, 0.9)).toBe(395);
  });

  it('벽 도달 뒤 두 번 왕복하는 동안 치지 않으면 기회를 잃는다', () => {
    expect(DUEL_IDLE_SWEEPS).toBe(4);
    expect(DUEL_START_DELAY_MS).toBe(350);
    expect(DUEL_LOSS_HOLD_MS).toBe(600);
    expect(DUEL_STRIKE_DEBOUNCE_MS).toBe(80);
  });

  it('무입력 한계는 현재 방향 벽 도달 후 4편도다', () => {
    expect(duelIdleLimitU(0)).toBe(4);
    expect(duelIdleLimitU(0.6)).toBe(5);
    expect(duelIdleLimitU(1)).toBe(5);
    expect(duelIdleLimitU(1.01)).toBe(6);
    expect(duelIdleLimitU(4)).toBe(8);
  });

  it('무입력 진행률은 0에서 1 사이로 정규화된다', () => {
    expect(duelIdleProgress(0, 0)).toBe(0);
    expect(duelIdleProgress(2, 0)).toBeCloseTo(0.5);
    expect(duelIdleProgress(4, 0)).toBe(1);
    expect(duelIdleProgress(5, 0)).toBe(1);
    expect(duelIdleProgress(-1, 0)).toBe(0);
    expect(duelIdleProgress(0.6, 0.6)).toBe(0);
    expect(duelIdleProgress(2.8, 0.6)).toBeCloseTo(0.5);
    expect(duelIdleProgress(5, 0.6)).toBe(1);
  });
});
