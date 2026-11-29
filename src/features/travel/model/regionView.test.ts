import { describe, expect, it } from 'vitest';
import type { School } from '../../../game/world/types';
import { SPOTS, powerReqOf } from '../../../game/content/spots';
import { rarityRank } from '../../../game/content/rarity';
import { MAX_BOAT, newState, priceOf } from '../../../game/rules/logic';
import { powerOfLevel } from '../../../game/rules/stats';
import { rankNearbySpots, selectFishAtSpot, selectGradeLevel, selectRegionViewData, selectSpotStatus } from './regionView';

describe('지역 탭 파생 데이터', () => {
  it('위치가 있으면 가장 가까운 어군을 앞에 두고 제한 수만 반환한다', () => {
    const [near, middle, far] = SPOTS;
    const schools: School[] = [
      { id: 'near-school', spot: near.id, x: 2, y: 0 },
      { id: 'middle-school', spot: middle.id, x: 5, y: 0 },
      { id: 'far-school', spot: far.id, x: 10, y: 0 },
    ];

    const result = rankNearbySpots([far, near, middle], schools, { x: 0, y: 0 }, 2);

    expect(result.map(row => row.spot.id)).toEqual([near.id, middle.id]);
    expect(result.map(row => row.distancePx)).toEqual([2, 5]);
  });

  it('좌표가 없으면 기존 어군 순서를 유지한다', () => {
    const spots = SPOTS.slice(0, 3);
    expect(rankNearbySpots(spots, [], null).map(row => row.spot.id))
      .toEqual(spots.map(spot => spot.id));
  });

  it('수역 어종을 등급 순으로 반환한다', () => {
    const spot = SPOTS[0];
    const fishes = selectFishAtSpot(spot.id, newState());
    expect(fishes.every(row => row.fish.spot === spot.id)).toBe(true);
    const ranks = fishes.map(row => rarityRank(row.fish.rarity));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('돌연변이만 발견한 어종은 돌연변이 이름과 폼으로 보인다', () => {
    const game = newState();
    const target = selectFishAtSpot(SPOTS[0].id, game)[0].fish;
    game.dex[target.id] = { variant: { count: 1, maxSize: 20, first: null } };

    const row = selectFishAtSpot(SPOTS[0].id, game).find(r => r.fish.id === target.id);

    expect(row).toMatchObject({ discovered: true, name: target.variant.name, shown: { form: 'variant', index: 1 } });
  });

  it('이벤트 어종은 이벤트 도감의 발견 기록으로 기본형 이름과 점수를 표시한다', () => {
    const game = newState();
    const eventDex = {
      counts: { 'event-boxfish': { normal: 2, variant: 0 }, 'event-gurnard': { normal: 0, variant: 1 } },
      appearances: {},
    };

    const rows = selectFishAtSpot('championship', game, eventDex);
    const normal = rows.find(row => row.fish.id === 'event-boxfish');
    const variantOnly = rows.find(row => row.fish.id === 'event-gurnard');
    const missing = rows.find(row => row.fish.id === 'event-glaaki');

    expect(normal).toMatchObject({
      discovered: true, name: '거북복', price: 10, valueKind: 'score', shown: { form: 'normal', index: 0 },
    });
    expect(variantOnly).toMatchObject({
      discovered: true, name: '성대', price: 30, valueKind: 'score', shown: { form: 'normal', index: 0 },
    });
    expect(missing).toMatchObject({ discovered: false, price: 400, valueKind: 'score' });
    expect(normal?.eventFish?.id).toBe('event-boxfish');
  });

  it('이벤트 도감이 없으면 이벤트 어종은 전부 미발견으로 보인다', () => {
    const rows = selectFishAtSpot('championship', newState());
    expect(rows).toHaveLength(9);
    expect(rows.every(row => !row.discovered)).toBe(true);
  });

  it('수역 어종 반환 항목에 표시 폼(일반·변이)에 맞는 가격을 포함한다', () => {
    const game = newState();
    const [first, second] = selectFishAtSpot(SPOTS[0].id, game);
    expect(first.price).toBe(priceOf(first.fish, 'normal'));

    game.dex[second.fish.id] = { variant: { count: 1, maxSize: 20, first: null } };
    const updated = selectFishAtSpot(SPOTS[0].id, game).find(r => r.fish.id === second.fish.id);
    expect(updated?.price).toBe(priceOf(second.fish, 'variant'));
    expect(updated?.price).toBeGreaterThan(priceOf(second.fish, 'normal'));
  });

  it('하위 존(특수 해역)에 있으면 그 존을 문맥으로 쓰고 표는 최상위 존을 쓴다', () => {
    const view = selectRegionViewData(newState(), 'world', [], 'coron', null, null);
    expect(view.contextZone).toBe('coron');
    expect(view.zone.id).toBe('coron');
    expect(view.tableZone.id).toBe('seasia');
  });

  it('다른 씬의 구역이 스토어에 남아 있으면 지역 기본 구역을 쓴다', () => {
    expect(selectRegionViewData(newState(), 'village', [], 'coron', null, null).contextZone)
      .toBe('village');
  });

  it('배가 모자라면 배 부족, 파워가 모자라면 파워 부족, 둘 다 되면 낚시 가능이다', () => {
    // 드래곤 홀 요구 파워를 처음 채우는 레벨. 코론 침선 지대 요구 파워에는 모자란다
    const rod = Array.from({ length: 100 }, (_, i) => i + 1).find(level => powerOfLevel(level) >= powerReqOf('dragonhole'))!;
    const power = powerOfLevel(rod);
    expect(power).toBeLessThan(powerReqOf('coron'));
    const junk = { ...newState(), boat: 3, rod };
    expect(selectSpotStatus({ ...junk, boat: 0 }, 'coron')).toEqual({ kind: 'boat', boatName: '정크선' });
    expect(selectSpotStatus(junk, 'coron')).toEqual({ kind: 'power', power, req: powerReqOf('coron') });
    expect(selectSpotStatus(junk, 'dragonhole')).toEqual({ kind: 'ok' });
  });

  it('하위 존이면 상위 구역을, 최상위 존이면 null을 준다', () => {
    expect(selectRegionViewData(newState(), 'world', [], 'coron', null, null).parentZone?.id).toBe('seasia');
    expect(selectRegionViewData(newState(), 'world', [], 'seasia', null, null).parentZone).toBeNull();
  });

  it('사거리 내 어군의 상태와 도감 진행(잡은 종/전체)을 준다', () => {
    const game = { ...newState(), boat: 3, rod: 9 };
    const view = selectRegionViewData(game, 'world', [], 'coron', 'coron', null);
    expect(view.focusedStatus).toEqual({ kind: 'power', power: 50, req: powerReqOf('coron') });
    expect(view.focusedDex).toEqual({ caught: 0, total: view.focusedFishes.length });
    expect(selectRegionViewData(game, 'world', [], 'seasia', null, null).focusedStatus).toBeNull();
  });

  it('다음 배는 지금 배의 바로 다음 단계이고, 마지막 배면 null이다', () => {
    const next = selectRegionViewData({ ...newState(), boat: 3 }, 'world', [], null, null, null).nextBoat;
    expect(next?.name).toBe('범선');
    expect(selectRegionViewData({ ...newState(), boat: MAX_BOAT }, 'world', [], null, null, null).nextBoat).toBeNull();
    expect(selectRegionViewData({ ...newState(), boat: MAX_BOAT - 1 }, 'world', [], null, null, null).nextBoat?.tier).toBe(MAX_BOAT);
  });

  it('가까운 어군마다 상태를 붙인다', () => {
    const schools: School[] = [{ id: 'c', spot: 'coron', x: 0, y: 0 }];
    const view = selectRegionViewData(
      { ...newState(), boat: 3, rod: 9 }, 'world', schools, null, null, { x: 0, y: 0 });
    expect(view.nearby[0].spot.id).toBe('coron');
    expect(view.nearby[0].status).toEqual({ kind: 'power', power: 50, req: powerReqOf('coron') });
  });

  it('등급 분포는 해역의 등급 확률을 전역 확률과 비교한다 — 가중치 절대치가 아니다', () => {
    expect(selectGradeLevel('benguela', 'epic')).toBe('mid');       // 안정화 프리셋 1% = 1%
    expect(selectGradeLevel('benguela', 'legendary')).toBe('mid');  // 0.2% = 0.2%
    expect(selectGradeLevel('azores', 'legendary')).toBe('low');    // 한 단계 이전 프리셋 0.11% < 0.2%
    expect(selectGradeLevel('mozstrait', 'legendary')).toBe('mid'); // 안정화 프리셋 1% = 1%
    expect(selectGradeLevel('indian', 'legendary')).toBe('mid');    // 안정화 프리셋 1% = 1%
    expect(selectGradeLevel('coron', 'epic')).toBe('high');         // 9% > 5%
    expect(selectGradeLevel('coron', 'rare')).toBe('mid');          // 20% = 20%
    expect(selectGradeLevel('barrierreef', 'rare')).toBe('high');   // 23% > 20%
    expect(selectGradeLevel('pond', 'rare')).toBe('mid');           // 프리셋을 쓰는 안정화 해역은 전역 확률과 같다
  });
});
