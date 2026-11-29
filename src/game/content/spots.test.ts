// 수역 데이터 계약 — 북극해 두 해역의 배·요구 파워·지역 열과 전체 개수를 고정한다.
import { describe, it, expect } from 'vitest';
import { EVENT_SPOTS, SPOTS, spotById } from './spots';

describe('수역 데이터', () => {
  it('전체 정규 수역은 17곳(마을 2 + 병합 바다 15)이고 id가 유일하다', () => {
    expect(SPOTS).toHaveLength(17);
    const ids = SPOTS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(EVENT_SPOTS).toHaveLength(1);
  });

  it('북극해 두 해역은 배 10단계·요구 파워 355·390·지역 열 arctic이다', () => {
    expect(spotById('svalbard')).toMatchObject({
      name: '스발바르 폴리냐', boatTier: 10, region: 'arctic', powerReq: 355,
    });
    expect(spotById('greenlandfjord')).toMatchObject({
      name: '그린란드 피오르', boatTier: 10, region: 'arctic', powerReq: 390,
    });
  });

  it('두 해역은 등급 가중치 덮어쓰기가 없어 지역 단계 프리셋을 따른다', () => {
    expect(spotById('svalbard')!.rarityWeight).toBeUndefined();
    expect(spotById('greenlandfjord')!.rarityWeight).toBeUndefined();
  });
});
