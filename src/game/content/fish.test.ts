// 북극해 어종 18종의 데이터 계약 — 이름·id·등급·낮밤·가격과 밤 가격 규칙을 고정한다.
import { describe, it, expect } from 'vitest';
import { FISH } from './fish';
import type { FishShape } from './fish';
import { SPOTS } from './spots';

const ARCTIC: Record<string, {
  name: string; spot: 'svalbard' | 'greenlandfjord'; rarity: string; night: boolean; price: number; shape: FishShape;
}> = {
  atlanticherring: { name: '대서양청어', spot: 'svalbard', rarity: 'common', night: false, price: 2962, shape: 'tiny' },
  polarcod: { name: '북극대구', spot: 'svalbard', rarity: 'common', night: false, price: 2962, shape: 'slim' },
  greenlandhalibut: { name: '그린란드넙치', spot: 'svalbard', rarity: 'rare', night: false, price: 200000, shape: 'round' },
  starwolffish: { name: '별 늑대고기', spot: 'svalbard', rarity: 'rare', night: true, price: 400000, shape: 'predator' },
  greenlandshark: { name: '그린란드상어', spot: 'svalbard', rarity: 'epic', night: false, price: 1500000, shape: 'shark' },
  nighthalibut: { name: '밤의 대서양넙치', spot: 'svalbard', rarity: 'epic', night: true, price: 3000000, shape: 'round' },
  hafgufa: { name: '하프구파', spot: 'svalbard', rarity: 'legendary', night: false, price: 8500000, shape: 'ancient' },
  aegir: { name: '에기르', spot: 'svalbard', rarity: 'legendary', night: false, price: 8500000, shape: 'ancient' },
  ran: { name: '란', spot: 'svalbard', rarity: 'legendary', night: true, price: 17000000, shape: 'flowing' },
  capelin: { name: '열빙어', spot: 'greenlandfjord', rarity: 'common', night: false, price: 7352, shape: 'tiny' },
  arcticflounder: { name: '북극가자미', spot: 'greenlandfjord', rarity: 'common', night: false, price: 7352, shape: 'round' },
  greenlandcod: { name: '그린란드대구', spot: 'greenlandfjord', rarity: 'rare', night: false, price: 490000, shape: 'slim' },
  nightsquid: { name: '밤의 북극오징어', spot: 'greenlandfjord', rarity: 'rare', night: true, price: 980000, shape: 'cephalopod' },
  arcticchar: { name: '북극곤들매기', spot: 'greenlandfjord', rarity: 'epic', night: false, price: 3800000, shape: 'slim' },
  nightsalmon: { name: '밤의 대서양연어', spot: 'greenlandfjord', rarity: 'epic', night: true, price: 7600000, shape: 'slim' },
  stallo: { name: '스탈로', spot: 'greenlandfjord', rarity: 'legendary', night: false, price: 21000000, shape: 'ancient' },
  tupilaq: { name: '투필락', spot: 'greenlandfjord', rarity: 'legendary', night: false, price: 21000000, shape: 'ancient' },
  draugr: { name: '드라우그', spot: 'greenlandfjord', rarity: 'legendary', night: true, price: 42000000, shape: 'eel' },
};

const arcticFish = FISH.filter(f => ARCTIC[f.id] !== undefined);

describe('북극해 어종', () => {
  it('새 어종은 18종(낮 12, 밤 6)이고 전체는 138종(낮 104, 밤 34)이다', () => {
    expect(arcticFish).toHaveLength(18);
    expect(arcticFish.filter(f => f.night !== true)).toHaveLength(12);
    expect(arcticFish.filter(f => f.night === true)).toHaveLength(6);
    expect(FISH).toHaveLength(138);
    expect(FISH.filter(f => f.night !== true)).toHaveLength(104);
    expect(FISH.filter(f => f.night === true)).toHaveLength(34);
  });

  it('id·이름·등급·낮밤·가격·몸 형태가 확정 값과 같다', () => {
    for (const [id, want] of Object.entries(ARCTIC)) {
      const f = FISH.find(row => row.id === id);
      expect(f, id).toBeDefined();
      expect(f!.name, id).toBe(want.name);
      expect(f!.spot, id).toBe(want.spot);
      expect(f!.rarity, id).toBe(want.rarity);
      expect(f!.night === true, id).toBe(want.night);
      expect(f!.price, id).toBe(want.price);
      expect(f!.shape, id).toBe(want.shape);
    }
  });

  it('밤 어종 가격이 같은 해역 같은 등급 낮 최고가의 정확히 2배다', () => {
    for (const spot of ['svalbard', 'greenlandfjord'] as const) {
      const list = arcticFish.filter(f => f.spot === spot);
      for (const night of list.filter(f => f.night === true)) {
        const dayMax = Math.max(...list.filter(f => f.night !== true && f.rarity === night.rarity).map(f => f.price));
        expect(night.price, `${spot} ${night.id}`).toBe(dayMax * 2);
      }
    }
  });

  it('이름과 id가 기존 어종·네임드와 겹치지 않는다', () => {
    const ids = FISH.map(f => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(FISH.map(f => f.name)).size).toBe(FISH.length);
  });

  it('모든 북극해 어종이 스발바르 폴리냐·그린란드 피오르 수역에 속한다', () => {
    const spots = new Set(SPOTS.map(s => s.id));
    for (const f of arcticFish) {
      expect(spots.has(f.spot), f.id).toBe(true);
      expect(['svalbard', 'greenlandfjord']).toContain(f.spot);
    }
  });
});
