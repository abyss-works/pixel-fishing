// 구역(zone) 데이터 무결성 — 오픈월드화 구역 데이터의 계약을 강제한다.
// zone은 spot의 집합 메타(조회 뷰)다: spot 소속의 유일성·존재성·게이트 단조가 여기서 깨지면
// 구역 경계 게이트와 지역 탭이 조용히 틀린 값을 보여준다.
import { describe, it, expect } from 'vitest';
import { SPOTS } from './spots';
import { ZONES, ZONE_IDS, zoneById, zoneOfSpot, spotsOfRegion, defaultZoneOfRegion } from './zones';
import { FISH } from './fish';

describe('zones 데이터 계약', () => {
  it('모든 water spot은 정확히 1개 구역에 소속된다', () => {
    const spotIds = SPOTS.map(s => s.id);
    for (const id of spotIds) {
      const owners = ZONES.filter(z => z.spots.includes(id));
      expect(owners, `${id} 소속 구역 수`).toHaveLength(1);
    }
    // 역방향 — zones.spots의 모든 행은 실제 수역이어야 한다
    for (const z of ZONES) {
      for (const sid of z.spots) {
        expect(SPOTS.some(s => s.id === sid), `${z.id}의 알 수 없는 수역 ${sid}`).toBe(true);
      }
    }
  });

  it('zoneOfSpot은 전 수역을 빠짐없이 돌려준다', () => {
    for (const s of SPOTS) expect(zoneOfSpot(s.id), s.id).toBeDefined();
  });

  it('ZONE_IDS는 등록 순서(마을→태평양→동남아→인도양→마다가스카르→남대서양→북대서양→북극해)의 단일 출처이다', () => {
    expect(ZONE_IDS).toEqual(['village', 'pacific', 'seasia', 'indian', 'madagascar', 'southatlantic', 'northatlantic', 'arctic']);
    expect(ZONE_IDS.map(id => zoneById(id)!.id)).toEqual(ZONE_IDS);
  });

  it('진입 게이트는 바다 구역만 가지고 단조 증가한다 (진입 난이도 = 지리적 흐름)', () => {
    // 마을은 문/포구로만 드나든다 — 구역 게이트 대상이 아니다(Q7 거점=문 원칙).
    expect(zoneById('village')!.entryBoat).toBeUndefined();
    const sea = (['pacific', 'seasia', 'indian', 'madagascar', 'southatlantic', 'northatlantic', 'arctic'] as const).map(id => zoneById(id)!.entryBoat ?? 0);
    expect(sea[0]).toBe(0);                    // 태평양 — 포구 게이트(requiredBoat 1)가 관문
    expect(sea[1]).toBeGreaterThanOrEqual(3);  // 동남아 — 구 O_EXIT(boat 3) 계승
    expect(sea[2]).toBeGreaterThanOrEqual(5);  // 인도양 — 구 말라카 게이트(boat 5) 계승
    expect(sea[2]).toBeGreaterThan(sea[1]);
    expect(sea[3]).toBe(7);                    // 마다가스카르 — 원양어선 한 척이 두 수역을 연다
    expect(sea[4]).toBe(8);                    // 남대서양 — 대양 트롤선 한 척이 두 해역을 연다
    expect(sea[5]).toBe(9);                    // 북대서양 — 가공 플랜트선 한 척이 두 해역을 연다
    expect(sea[6]).toBe(10);                   // 북극해 — 극지쇄빙선 한 척이 두 해역을 연다
    for (const id of ['seasia', 'indian', 'madagascar', 'southatlantic', 'northatlantic', 'arctic'] as const) {
      const z = zoneById(id)!;
      expect(z.gateMsg, `${id} 게이트 안내문`).toBeTruthy();
      // 막힌 경계가 보이지 않는 선이라 안내문에 구역 이름이 있어야 어디가 막혔는지 안다 (고도화 A-1)
      expect(z.gateMsg).toContain(z.name);
    }
  });

  it('모든 어종은 소속 수역의 구역에도 속한다 (fish → spot → zone 경로 완결)', () => {
    for (const f of FISH) expect(zoneOfSpot(f.spot), `${f.id}(${f.spot})`).toBeDefined();
  });

  it('씬 지역 소속 수역 집합 — 마을 2개, 병합 바다 15개', () => {
    expect(spotsOfRegion('village').map(s => s.id)).toEqual(['pond', 'river']);
    expect(spotsOfRegion('world')).toHaveLength(15);
  });

  it('남대서양: 최상위 존에는 스팟이 없고 용승대와 세인트헬레나가 하위 존이다 (배8, 요구 파워 235·260)', () => {
    expect(zoneById('southatlantic')!.spots).toEqual([]);
    expect(zoneById('southatlantic')!.group).toBe('world');
    for (const [id, power] of [['benguela', 235], ['sthelena', 260]] as const) {
      const z = zoneById(id)!;
      expect(z.parent, id).toBe('southatlantic');
      expect(z.spots, id).toEqual([id]);
      const spot = SPOTS.find(s => s.id === id)!;
      expect(spot.boatTier, id).toBe(8);
      expect(spot.powerReq, id).toBe(power);
      expect(spot.rarityWeight, `${id} 등급 가중치 덮어쓰기 없음`).toBeUndefined();
    }
  });

  it('북대서양: 최상위 존에는 스팟이 없고 아조레스 해령과 버뮤다 삼각지대가 하위 존이다 (배9, 요구 파워 285·315)', () => {
    expect(zoneById('northatlantic')!.spots).toEqual([]);
    expect(zoneById('northatlantic')!.group).toBe('world');
    for (const [id, power] of [['azores', 285], ['bermuda', 315]] as const) {
      const z = zoneById(id)!;
      expect(z.parent, id).toBe('northatlantic');
      expect(z.spots, id).toEqual([id]);
      const spot = SPOTS.find(s => s.id === id)!;
      expect(spot.boatTier, id).toBe(9);
      expect(spot.powerReq, id).toBe(power);
      expect(spot.rarityWeight, `${id} 등급 가중치 덮어쓰기 없음`).toBeUndefined();
    }
  });

  it('북극해: 최상위 존은 스팟이 없고 스발바르 폴리냐·그린란드 피오르가 하위 존이다 (배10, 요구 파워 345·370)', () => {
    expect(zoneById('arctic')!.spots).toEqual([]);
    expect(zoneById('arctic')!.group).toBe('world');
    expect(zoneById('arctic')!.entryBoat).toBe(10);
    expect(zoneById('arctic')!.gateMsg).toContain('극지쇄빙선(10단계)');
    expect(zoneById('arctic')!.gateMsg).toContain('북극해');
    for (const [id, power] of [['svalbard', 345], ['greenlandfjord', 370]] as const) {
      const z = zoneById(id)!;
      expect(z.parent, id).toBe('arctic');
      expect(z.spots, id).toEqual([id]);
      expect(z.entryBoat, `${id} 하위 존은 진입 게이트 없음`).toBeUndefined();
      const spot = SPOTS.find(s => s.id === id)!;
      expect(spot.boatTier, id).toBe(10);
      expect(spot.powerReq, id).toBe(power);
      expect(spot.rarityWeight, `${id} 등급 가중치 덮어쓰기 없음`).toBeUndefined();
    }
  });

  it('기본 구역 — 마을 씬은 마을, 병합 바다는 태평양(고향 항구 소재)', () => {
    expect(defaultZoneOfRegion('village')).toBe('village');
    expect(defaultZoneOfRegion('world')).toBe('pacific');
  });
});
