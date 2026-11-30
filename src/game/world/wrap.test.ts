// 동서 원통 좌표의 순수 함수 — 경계 판정을 한 곳에 모은 계약을 검증한다.
import { describe, expect, it } from 'vitest';
import { inRectWrapped, nearestCopyX, visibleWorldCopies, wrapDelta, wrapX, wrappedDx } from './wrap';

const W = 11520;
const bounds = { x: 0, y: 0, w: W, h: 3861 };

describe('wrapX', () => {
  it('음수·주기·부동소수를 [b.x, b.x + b.w)로 접는다', () => {
    expect(wrapX(0, bounds)).toBe(0);
    expect(wrapX(-1, bounds)).toBe(W - 1);
    expect(wrapX(-0.5, bounds)).toBe(W - 0.5);
    expect(wrapX(W, bounds)).toBe(0);
    expect(wrapX(W + 1, bounds)).toBe(1);
    expect(wrapX(W + 0.25, bounds)).toBeCloseTo(0.25);
  });

  it('원점이 아닌 영역에서도 그 영역 기준으로 접는다', () => {
    const b = { x: 100, y: 0, w: 1000, h: 500 };
    expect(wrapX(100, b)).toBe(100);
    expect(wrapX(99, b)).toBe(1099);
    expect(wrapX(1101, b)).toBe(101);
  });
});

describe('wrapDelta / wrappedDx', () => {
  it('최단 동서 차이는 [-period/2, period/2)다', () => {
    expect(wrappedDx(5, W - 5, W)).toBe(10);
    expect(wrappedDx(W - 5, 5, W)).toBe(-10);
    expect(wrapDelta(W / 2, W)).toBe(-W / 2); // 정확히 반 주기는 음의 쪽으로
    expect(wrapDelta(-W / 2, W)).toBe(-W / 2);
  });

  it('경계를 넘는 이동 거리를 최단 경로로 준다 (11,510px이 아니라 10px)', () => {
    expect(Math.abs(wrappedDx(5, 11515, W))).toBe(10);
  });
});

describe('nearestCopyX', () => {
  it('마커 사본 선택 — 어군 5, 기준 11515면 11525다', () => {
    expect(nearestCopyX(5, 11515, W)).toBe(W + 5);
    expect(nearestCopyX(W + 5, 5, W)).toBe(5);
  });

  it('정확히 반 주기 동률이면 결정적으로 +주기 쪽을 고른다 (Math.round 반올림)', () => {
    // 기준점과 반 주기 차이 — 두 사본이 똑같이 가깝다. 반올림 규칙으로 한쪽만 고른다.
    expect(nearestCopyX(0, W / 2, W)).toBe(W);
    expect(nearestCopyX(W / 2, 0, W)).toBe(W / 2); // 음의 반 주기는 -0으로 반올림돼 사본 그대로다
    // 동률 쪽 사본과 반대 사본의 거리는 같다 — 마커는 한 번만 그린다
    expect(Math.abs(nearestCopyX(0, W / 2, W) - W / 2)).toBe(W / 2);
  });
});

describe('inRectWrapped', () => {
  it('경계를 걸친 rect를 양쪽에서 판정한다', () => {
    const straddle = { x: W - 10, y: 0, w: 20, h: 20 }; // x=W-10..W-10+20 = 반대편 10px까지
    expect(inRectWrapped(W - 5, 5, straddle, bounds)).toBe(true);
    expect(inRectWrapped(5, 5, straddle, bounds)).toBe(true); // 반대편 끝으로 접힌 자리
    expect(inRectWrapped(50, 5, straddle, bounds)).toBe(false);
    expect(inRectWrapped(5, 25, straddle, bounds)).toBe(false); // 세로는 그대로
  });
});

describe('visibleWorldCopies', () => {
  it('경계를 걸치지 않으면 사본 하나다', () => {
    expect(visibleWorldCopies({ x: 5000, y: 0, w: 448, h: 252 }, bounds)).toEqual([0]);
  });

  it('카메라가 경계를 걸치면 사본 두 개다 (11301 → 사본 0과 +1)', () => {
    expect(visibleWorldCopies({ x: 11301, y: 0, w: 448, h: 252 }, bounds)).toEqual([0, 1]);
  });

  it('시야가 정확히 세계 끝에서 끝나면 접점은 사본 하나다 (11072 → [0], 11072.5 → [0,1])', () => {
    expect(visibleWorldCopies({ x: 11072, y: 0, w: 448, h: 252 }, bounds)).toEqual([0]);
    expect(visibleWorldCopies({ x: 11072.5, y: 0, w: 448, h: 252 }, bounds)).toEqual([0, 1]);
  });

  it('시야가 세계보다 넓으면 주기마다 겹치는 사본을 모두 고른다', () => {
    const small = { x: 0, y: 0, w: 100, h: 50 };
    expect(visibleWorldCopies({ x: 0, y: 0, w: 448, h: 50 }, small)).toEqual([0, 1, 2, 3, 4]);
  });

  it('동쪽 끝 카메라도 두 사본을 고른다', () => {
    const copies = visibleWorldCopies({ x: 11291, y: 0, w: 448, h: 252 }, bounds);
    expect(copies).toContain(0);
    expect(copies.length).toBe(2);
  });
});
