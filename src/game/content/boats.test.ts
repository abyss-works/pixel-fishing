// 배 데이터 계약 — 10단계 극지쇄빙선과 사다리 단조성을 고정한다
import { describe, it, expect } from 'vitest';
import { BOATS, MAX_BOAT, boatAt, boatGateText, boatNameOf, nextBoatText } from './boats';

describe('배 사다리', () => {
  it('BOATS는 10행이고 MAX_BOAT은 10이다', () => {
    expect(BOATS).toHaveLength(10);
    expect(MAX_BOAT).toBe(10);
    expect(BOATS.map(b => b.tier)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('10단계는 극지쇄빙선 125,000,000G / 명성 720,000 / 240px/s / 가방 6,000이다', () => {
    expect(boatAt(10)).toEqual({
      tier: 10, name: '극지쇄빙선', price: 125_000_000, fameReq: 720_000, speed: 240, bagCap: 6_000,
    });
    expect(boatGateText(10)).toBe('극지쇄빙선(10단계)');
    expect(boatNameOf(10)).toBe('극지쇄빙선');
    expect(nextBoatText(MAX_BOAT)).toBe('');
  });

  it('가격·명성·속도·가방이 단계마다 줄지 않는다', () => {
    for (let i = 1; i < BOATS.length; i++) {
      const prev = BOATS[i - 1], cur = BOATS[i];
      expect(cur.price, cur.name).toBeGreaterThan(prev.price);
      expect(cur.fameReq, cur.name).toBeGreaterThanOrEqual(prev.fameReq);
      expect(cur.speed, cur.name).toBeGreaterThan(prev.speed);
      expect(cur.bagCap, cur.name).toBeGreaterThan(prev.bagCap);
    }
  });

  it('8→9단계의 +20px/s·+1,000 가방 흐름을 10단계가 잇는다', () => {
    expect(BOATS[9].speed - BOATS[8].speed).toBe(20);
    expect(BOATS[9].bagCap - BOATS[8].bagCap).toBe(1_000);
    expect(BOATS[9].price).toBe(BOATS[8].price * 10);
  });
});
