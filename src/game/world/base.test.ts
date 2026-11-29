// 니올레순항 거점 계약 — 거점 팩·지역·판매 시설·출항 자리·수배판 예외·빠른 이동 표를 고정한다
import { describe, it, expect } from 'vitest';
import { BASE_REGION, SALE_BASES } from '../content/places';
import { BASE_PACKS } from './index';
import { BOUNTIES, BOUNTY_PORT_ZONE, isBountyPort, zoneOfPort } from '../content/bounties';
import { HARBORS } from './regions/world';

describe('니올레순항 거점', () => {
  const pack = BASE_PACKS.nyalesund;

  it('거점 팩이 병합 바다에 속하고 판매 시설이 있다', () => {
    expect(pack.id).toBe('nyalesund');
    expect(pack.name).toBe('니올레순항');
    expect(pack.region).toBe('world');
    expect(BASE_REGION.nyalesund).toBe('world');
    expect(SALE_BASES.nyalesund).toBe(true);
    expect(pack.furniture.some(f => f.id === 'sell')).toBe(true);
  });

  it('출항 자리가 항구 배치의 출항점과 같고 여객선 두 갈래가 있다', () => {
    expect(pack.exitAt).toEqual(HARBORS.nyalesund.departure);
    expect(pack.travel?.to).toBe('village');
    expect(pack.furniture.some(f => f.id === 'travel')).toBe(true);
    expect(pack.furniture.some(f => f.id === 'ferry')).toBe(true);
  });

  it('현상금 행이 없으므로 수배판 가구를 두지 않는다 — 빠른 이동 표에는 남는다', () => {
    expect(pack.furniture.some(f => f.id === 'bounty')).toBe(false);
    expect(isBountyPort('nyalesund')).toBe(true);
    expect(zoneOfPort('nyalesund')).toBe('arctic');
    expect(BOUNTY_PORT_ZONE.nyalesund).toBe('arctic');
    expect(BOUNTIES.filter(q => q.zone === 'arctic')).toHaveLength(0);
  });

  it('거점 시설은 서로 겹치지 않고 화면(320×180) 안에 있다', () => {
    const fs = pack.furniture;
    for (const f of fs) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(320);
      expect(f.y + f.h).toBeLessThanOrEqual(180);
    }
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i], b = fs[j];
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.id}·${b.id}`).toBe(false);
      }
    }
  });
});
