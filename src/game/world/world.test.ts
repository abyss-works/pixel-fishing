// R4, R4b: 지역 충돌·군집 배치·경로 무결성과 존 계층을 검증한다.
// 공통 무결성은 REGION_PACKS를 순회한다 — 새 지역을 등록하면 자동으로 검증 대상이 된다.
import { describe, it, expect } from 'vitest';
import { spotById } from '../content/spots';
import { SALE_BASES } from '../content/places';
import { ZONES, topZoneOf, zoneById, zoneOfSpot } from '../content/zones';
import { zoneOfPort } from '../content/bounties';
import { BOATS, MAX_BOAT, nextBoatText } from '../content/boats';
import { WATER_STYLE } from '../rendering/pixel/styles';
import type { MapCellDef, RegionPack, School } from './index';
import {
  REGION_PACKS, BASE_PACKS, LIVE_REGIONS, ZoneTracker, canMove, zoneOf, closedSeaBlock, movePlayer, inTrigger, nearestSchoolInRange,
  entryPoint, furnitureAt, inClosedSea, HOME_FURNITURE, HARBOR_FURNITURE, MANILA_FURNITURE, COLOMBO_FURNITURE,
  TOAMASINA_FURNITURE, WALVISBAY_FURNITURE,
  VILLAGE, VILLAGE_W, V_POND, V_HOUSE, V_DOOR, V_SPAWN, V_BRIDGE, V_PIER, V_PORT, V_SCHOOLS,
  WORLD, WORLD_MAP, WORLD_SPAWN, WORLD_BOUNDS, HARBORS, schoolsOf, generateWorldSchools, SEAM_SCHOOL_DEAD_ZONE,
  CHAMPIONSHIP_W, CHAMPIONSHIP_H, CHAMPIONSHIP_CABIN, CHAMPIONSHIP_SPAWN, CHAMPIONSHIP_SCHOOLS,
} from './index';
import { CAST_RANGE } from '../rules/balance';
import { cellDefAt, compileMap, mapBounds, snowAt } from './mask';
import { WORLD_LEGEND } from './regions/world';
import { ANCHORS as WORLD_ANCHORS, WINDOW as WORLD_WINDOW, ROWS as WORLD_ROWS } from './regions/generated/world.mask';
import { EARTH_MAP, worldToEarth, implementedRect } from '../../presentation/views/overlays/world-map/atlas';

// 대양 어군은 날짜 시드 배치다 — 팩 공통 검증은 고정 날짜 하나로, 도달 가능성은 여러 날로 본다
const TEST_DAY = '2026-10-18';
const SCHOOL_DAYS = ['2026-10-18', '2026-10-19', '2026-10-20', '2026-12-31', '2027-03-01'];
const schoolsFor = (pack: RegionPack): School[] => schoolsOf(pack.id, TEST_DAY);

// 게임 좌표계 — 전지구 고정 원점(경도 -180, 위도 85.0344827586207) 기준, 경도 32px/°, 위도 31.9px/°
const ORIGIN_LAT = WORLD_WINDOW.latMax;
const worldAt = (lon: number, lat: number): [number, number] => [
  Math.round((lon + 180) * 32),
  Math.round((ORIGIN_LAT - lat) * 31.9),
];

// 시작점에서 BFS — 군집·트리거마다 도달 가능한 칸이 있는지 검증
interface Reachability {
  reachableNear: (s: School) => boolean;
  reachedRect: (r: { x: number; y: number; w: number; h: number }) => boolean;
  reachedPoint: (p: { x: number; y: number }) => boolean;
}
/** 같은 팩·시작점의 360° BFS는 한 번만 돈다 — 테스트마다 반복하면 부하 시 5초를 넘긴다.
 *  키는 팩 **신원**이다 — id·bounds가 같은 다른 팩(지도 교체)이 결과를 섞지 않게 한다. */
const reachCache = new WeakMap<RegionPack, Map<string, Reachability>>();

function reachabilityCheck(pack: RegionPack, start: { x: number; y: number } = pack.spawn) {
  const cacheKey = `${Math.round(start.x)},${Math.round(start.y)}`;
  let byStart = reachCache.get(pack);
  if (!byStart) {
    byStart = new Map();
    reachCache.set(pack, byStart);
  }
  const cached = byStart.get(cacheKey);
  if (cached) return cached;
  const STEP = 4;
  // 탐색 격자는 이동 영역(bounds)의 서북 모서리에서 시작한다
  const b = pack.bounds;
  const cols = Math.ceil(b.w / STEP), rows = Math.ceil(b.h / STEP);
  const key = (cx: number, cy: number) => cy * cols + cx;
  const visited = new Uint8Array(cols * rows);
  const toX = (cx: number) => b.x + cx * STEP, toY = (cy: number) => b.y + cy * STEP;
  const queue: [number, number][] = [[Math.round((start.x - b.x) / STEP), Math.round((start.y - b.y) / STEP)]];
  visited[key(queue[0][0], queue[0][1])] = 1;
  // head 인덱스로 꺼낸다 — shift()는 매번 배열을 당겨 360° 전체(약 2.8M칸) 탐색이 O(n²)가 된다
  for (let head = 0; head < queue.length; head++) {
    const [cx, cy] = queue[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (visited[key(nx, ny)]) continue;
      if (!canMove(pack, toX(nx), toY(ny))) continue;
      visited[key(nx, ny)] = 1;
      queue.push([nx, ny]);
    }
  }
  const reachableNear = (s: School) => {
    const r = Math.ceil(CAST_RANGE / STEP);
    const scx = Math.round((s.x - b.x) / STEP), scy = Math.round((s.y - b.y) / STEP);
    for (let cx = scx - r; cx <= scx + r; cx++) {
      for (let cy = scy - r; cy <= scy + r; cy++) {
        if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
        if (Math.hypot(toX(cx) - s.x, toY(cy) - s.y) > CAST_RANGE) continue;
        if (visited[key(cx, cy)]) return true;
      }
    }
    return false;
  };
  const reachedRect = (r: { x: number; y: number; w: number; h: number }) => {
    for (let cx = Math.floor((r.x - b.x) / STEP); cx <= Math.floor((r.x + r.w - 1 - b.x) / STEP); cx++) {
      for (let cy = Math.floor((r.y - b.y) / STEP); cy <= Math.floor((r.y + r.h - 1 - b.y) / STEP); cy++) {
        if (visited[key(cx, cy)]) return true;
      }
    }
    return false;
  };
  const reachedPoint = (p: { x: number; y: number }) => {
    const cx = Math.round((p.x - b.x) / STEP), cy = Math.round((p.y - b.y) / STEP);
    return cx >= 0 && cy >= 0 && cx < cols && cy < rows && visited[key(cx, cy)] === 1;
  };
  const result = { reachableNear, reachedRect, reachedPoint };
  byStart.set(cacheKey, result);
  return result;
}

// ============ 공통 무결성 — 모든 지역 팩 자동 검증 (R4b) ============

describe.each(Object.values(REGION_PACKS))('$id R4b: 레벨디자인 무결성 (팩 공통)', pack => {
  it('군집은 자기 존 위에 있다', () => {
    for (const s of schoolsFor(pack)) {
      const cellZone = zoneOf(pack, s.x, s.y);
      const expected = zoneOfSpot(s.spot);
      expect(cellZone, `${s.id} 셀 구역`).toBe(expected);
      if (pack.movement === 'sail') expect(canMove(pack, s.x, s.y), s.id).toBe(true);
    }
  });

  it('시작점은 이동 가능한 곳이고 어떤 트리거 안도 아니다', () => {
    expect(canMove(pack, pack.spawn.x, pack.spawn.y)).toBe(true);
    for (const trig of pack.triggers) {
      expect(inTrigger(pack.spawn, trig.rect), trig.action).toBe(false);
    }
  });

  it('시작점에서 곧바로 캐스팅할 수 없다 (군집은 사거리 밖)', () => {
    expect(nearestSchoolInRange(schoolsFor(pack), pack.spawn.x, pack.spawn.y, CAST_RANGE), pack.id).toBeNull();
  });

  it('모든 군집·트리거는 시작점에서 도달 가능 (BFS)', () => {
    const { reachableNear, reachedRect } = reachabilityCheck(pack);
    for (const s of schoolsFor(pack)) {
      expect(reachableNear(s), `${s.id}에 닿을 자리가 없음`).toBe(true);
    }
    for (const trig of pack.triggers) {
      expect(reachedRect(trig.rect), `${trig.action} 트리거로 가는 길이 막혀 있음`).toBe(true);
    }
  });
});

// ============ 마스크 정합성 — 지형·수역 작성 실수 감시 ============

describe('대양 어군 — 날짜가 바뀌어도 시작점에서 바다로 닿는다 (BFS)', () => {
  it.each(SCHOOL_DAYS)('%s', day => {
    const { reachableNear } = reachabilityCheck(WORLD);
    for (const s of generateWorldSchools(day)) {
      expect(reachableNear(s), `${day} ${s.id}에 닿을 자리가 없음`).toBe(true);
    }
  });
});


describe('도달성 캐시 키', () => {
  it('팩 신원별이다 — 같은 id·bounds라도 지도가 다르면 앞선 결과를 돌려주지 않는다', () => {
    const original = reachabilityCheck(WORLD);
    const school = generateWorldSchools(TEST_DAY).find(s =>
      original.reachableNear(s) && Math.hypot(s.x - WORLD.spawn.x, s.y - WORLD.spawn.y) > CAST_RANGE);
    expect(school).toBeDefined();

    // 같은 id·bounds·시작점에 모든 칸이 육지인 지도 — 이동할 곳이 없어 어떤 군집에도 닿지 않는다
    const landRows = Array.from({ length: WORLD_MAP.rows }, () => 'L'.repeat(WORLD_MAP.cols));
    const barren: RegionPack = {
      ...WORLD,
      map: compileMap(WORLD_MAP.cellW, WORLD_MAP.cellH, { L: { land: true } }, landRows),
    };
    expect(barren.id).toBe(WORLD.id);
    expect(barren.bounds).toEqual(WORLD.bounds);
    expect(reachabilityCheck(barren).reachableNear(school!)).toBe(false);

    // 원래 팩의 결과는 새 팩 때문에 바뀌지 않는다
    expect(reachabilityCheck(WORLD)).toBe(original);
    expect(reachabilityCheck(WORLD).reachableNear(school!)).toBe(true);
  });
});

describe.each(Object.values(REGION_PACKS))('$id 마스크 정합성', pack => {
  it('군집 spot은 실제 수역 데이터에 있다', () => {
    for (const s of schoolsFor(pack)) {
      expect(spotById(s.spot), `${pack.id}/${s.id} 알 수 없는 수역`).toBeDefined();
    }
  });

  it('수역 정의는 물이어야 한다 — 육지와 겹치는 수역 정의 금지', () => {
    if (!pack.map) return;
    for (const def of mapPalette(pack.map)) {
      if (def.land) expect(def.zone ?? null, `육지 정의에 zone ${def.zone}`).toBeNull();
      if (def.style) expect(WATER_STYLE[def.style], `없는 물 스타일 ${def.style}`).toBeDefined();
    }
  });

  it('낚시 수역은 충분한 면적을 유지한다 (육지가 덮어 삼켜지지 않았나)', () => {
    if (!pack.map) { // rect 지형 — 조각 존재만 확인
      for (const s of schoolsFor(pack)) {
        expect(pack.terrain!.some(t => t.kind === 'water'), s.spot).toBe(true);
      }
      return;
    }
    for (const spot of new Set(schoolsFor(pack).map(s => s.spot))) {
      let cells = 0;
      for (const code of pack.map.codes) {
        const def = pack.map.palette[code];
        if (def?.zone && zoneOfSpot(spot) === def.zone) cells++;
      }
      expect(cells, `${pack.id} ${spot}`).toBeGreaterThanOrEqual(24); // ≈ 24셀(1,536px²)
    }
  });
});

/** 컴파일된 팔레트 편집 (undefined 슬롯 제외) */
function mapPalette(map: NonNullable<RegionPack['map']>): NonNullable<MapCellDef>[] {
  return map.palette.filter((d): d is MapCellDef => !!d);
}

// ============ 지역 1: 마을 — 고정 좌표 회귀 ============

describe('마을 R4: 충돌 (도보)', () => {
  it('땅은 걷고 물은 못 걷는다', () => {
    expect(canMove(VILLAGE, V_SPAWN.x, V_SPAWN.y)).toBe(true);
    expect(canMove(VILLAGE, 214, 120)).toBe(false); // 연못
    expect(canMove(VILLAGE, 250, 220)).toBe(false); // 강
    expect(canMove(VILLAGE, 100, 330)).toBe(false); // 남쪽 바다
    expect(canMove(VILLAGE, V_HOUSE.x + 10, V_HOUSE.y + 10)).toBe(false); // 집
  });

  it('다리와 포구 부두는 물 위에서도 걷는다', () => {
    expect(canMove(VILLAGE, V_BRIDGE.x + 10, 220)).toBe(true);  // 강 위 다리
    expect(canMove(VILLAGE, V_PIER.x + 8, 330)).toBe(true);     // 바다 위 부두
  });

  it('존 판정: 마을 전체가 village 존', () => {
    expect(zoneOf(VILLAGE, 214, 120)).toBe('village');
    expect(zoneOf(VILLAGE, 250, 220)).toBe('village');
    expect(zoneOf(VILLAGE, 100, 330)).toBe('village');
    expect(zoneOf(VILLAGE, V_SPAWN.x, V_SPAWN.y)).toBe('village');
  });

  it('연못으로 걸으면 막히고, 물가를 따라 미끄러진다', () => {
    let pos = { x: 170, y: 120 }; // 연못 서쪽 물가
    expect(canMove(VILLAGE, pos.x, pos.y)).toBe(true);
    for (let i = 0; i < 40; i++) pos = movePlayer(VILLAGE, pos, 1, 0, 0.05, 75);
    expect(canMove(VILLAGE, pos.x, pos.y)).toBe(true);
    expect(pos.x).toBeLessThan(V_POND.x);
    let slid = { x: 170, y: 120 };
    for (let i = 0; i < 10; i++) slid = movePlayer(VILLAGE, slid, 1, 1, 0.05, 75);
    expect(slid.y).toBeGreaterThan(120);
    expect(canMove(VILLAGE, slid.x, slid.y)).toBe(true);
  });
});

describe('마을 트리거', () => {
  it('집 문/포구 트리거 좌표', () => {
    expect(inTrigger({ x: V_DOOR.x + 10, y: V_DOOR.y + 4 }, V_DOOR)).toBe(true);
    expect(inTrigger({ x: V_PORT.x + 8, y: V_PORT.y + 6 }, V_PORT)).toBe(true);
  });

  it('필드에는 상점 트리거가 없다 — 배 구매는 집의 목공소에서 한다', () => {
    expect(VILLAGE.triggers.map(t => t.action).sort()).toEqual(['base', 'travel']);
    expect(VILLAGE.buildings.map(b => b.sprite)).toEqual(['house']);
  });
});

describe('마을 지형 — 화면 한 장 너비', () => {
  it('너비는 필드 화면 한 장(448)이고 모든 어군·장식·지형이 그 안에 있다', () => {
    expect(VILLAGE_W).toBe(448);
    for (const s of V_SCHOOLS) expect(s.x).toBeLessThan(VILLAGE_W);
    for (const d of VILLAGE.decorations) expect(d.x).toBeLessThan(VILLAGE_W);
    for (const t of VILLAGE.terrain ?? []) expect(t.rect.x + t.rect.w).toBeLessThanOrEqual(VILLAGE_W);
  });
  it('다리·부두·출항 지점은 가로 가운데에 있다', () => {
    for (const r of [V_BRIDGE, V_PIER, V_PORT]) expect(r.x + r.w / 2).toBe(VILLAGE_W / 2);
  });
});

// ============ 병합 바다(오픈월드) — 구역 경계·게이트 회귀 ============

describe('대양(병합) R4: 충돌 (항해)', () => {
  it('세 바다의 열린 물이 하나의 지도에서 항해 가능하다', () => {
    expect(canMove(WORLD, WORLD_SPAWN.x, WORLD_SPAWN.y)).toBe(true);
    expect(canMove(WORLD, ...worldAt(131.5, 31.5)), '태평양(고향 앞바다)').toBe(true);
    expect(canMove(WORLD, ...worldAt(112, 13)), '남중국해(동남아)').toBe(true);
    expect(canMove(WORLD, ...worldAt(65, 12)), '아라비아해(인도양)').toBe(true);
    // 육지 샘플 — 구 3지역 테스트의 경위도를 그대로 승격
    expect(canMove(WORLD, ...worldAt(127.5, 37)), '한반도').toBe(false);
    expect(canMove(WORLD, ...worldAt(134, -25)), '호주').toBe(false);
    expect(canMove(WORLD, ...worldAt(77.5, 8.5)), '인도 남단').toBe(false);
    // 동서는 원통 — 서쪽 끝 밖(-5)은 동쪽 끝(11515)으로 이어진다. 남북은 유한 경계다.
    expect(canMove(WORLD, -5, 100), '서쪽 끝 밖').toBe(true);
    expect(canMove(WORLD, WORLD.bounds.x + 100, WORLD.bounds.y + WORLD.bounds.h - 3)).toBe(false);
  });

  it('수역 판정 — 군집이 모여 있는 곳의 존이 곧 수역이다 (존 계층 모델)', () => {
    // spot은 어군 오브젝트 — 좌표 → spot 매핑이 아니라 군집의 존 소속으로 확인한다 (R4b 공통)
    for (const day of SCHOOL_DAYS) {
      for (const s of generateWorldSchools(day)) {
        expect(zoneOf(WORLD, s.x, s.y), `${day} ${s.id}(${s.spot}) 존`).toBe(zoneOfSpot(s.spot));
      }
    }
  });
});

describe('대양(병합) 동서 원통 경계', () => {
  it('경계 물은 그대로 건너고, 경계 육지는 막힌다 (좌우 판정이 같다)', () => {
    const W = WORLD.bounds.w;
    // y=100(9행)은 좌우 끝이 모두 물 — 건넌다
    expect(canMove(WORLD, 4, 100)).toBe(true);
    expect(canMove(WORLD, W - 1, 100)).toBe(true);
    // y=434(39행)는 좌우 끝이 모두 육지 — 막힌다
    expect(canMove(WORLD, 4, 434)).toBe(false);
    expect(canMove(WORLD, W - 1, 434)).toBe(false);
    // 범위 밖 x는 반대편 끝으로 접힌다 — 판정·구역이 같다
    expect(canMove(WORLD, -4, 100)).toBe(canMove(WORLD, W - 4, 100));
    expect(zoneOf(WORLD, -4, 100)).toBe(zoneOf(WORLD, W - 4, 100));
  });

  it('경계를 넘는 이동은 x를 정본 범위 [0, W)로 접는다', () => {
    const W = WORLD.bounds.w;
    // 동쪽: 11518 + 4 = 11522 → 2
    expect(movePlayer(WORLD, { x: W - 2, y: 100 }, 1, 0, 0.05, 80).x).toBe(2);
    // 서쪽: 2 - 4 = -2 → 11518
    expect(movePlayer(WORLD, { x: 2, y: 100 }, -1, 0, 0.05, 80).x).toBe(W - 2);
  });
});

describe('대양(병합) 구역 경계 — zoneOf 좌표 판정', () => {
  it('루손 해협(19N)을 사이에 두고 태평양/동남아 구역이 나뉜다', () => {
    expect(zoneOf(WORLD, ...worldAt(130, 19.5)), '19N 북쪽').toBe('pacific');
    expect(zoneOf(WORLD, ...worldAt(130, 18.5)), '19N 남쪽').toBe('seasia');
  });

  it('말라카 해협(98.5E)을 사이에 두고 동남아/인도양 구역이 나뉜다', () => {
    expect(zoneOf(WORLD, ...worldAt(97.5, 2)), '해협 서쪽').toBe('indian');
    expect(zoneOf(WORLD, ...worldAt(99.5, 4)), '해협 동쪽').toBe('seasia');
  });

  it('마다가스카르 섬 동해안(50.5E)을 사이에 두고 인도양/마다가스카르 구역이 나뉜다', () => {
    expect(zoneOf(WORLD, ...worldAt(51.5, -20)), '섬 동쪽 바다').toBe('indian');
    expect(zoneOf(WORLD, ...worldAt(40.5, -20)), '모잠비크 해협').toBe('madagascar');
    expect(zoneOf(WORLD, ...worldAt(43.2, -13.6)), '코모로 심해').toBe('comorodeep');
  });

  it('희망봉 경도(20E)를 사이에 두고 마다가스카르/남대서양 구역이 나뉜다', () => {
    expect(zoneOf(WORLD, ...worldAt(21, -35.5)), '20E 동쪽').toBe('madagascar');
    expect(zoneOf(WORLD, ...worldAt(19, -35.5)), '20E 서쪽').toBe('southatlantic');
    expect(zoneOf(WORLD, ...worldAt(0, -20)), '남대서양 열린 바다').toBe('southatlantic');
    expect(zoneOf(WORLD, ...worldAt(11.5, -23.5)), '벵겔라 앞바다').toBe('benguela');
    expect(zoneOf(WORLD, ...worldAt(-5.2, -15.95)), '세인트헬레나').toBe('sthelena');
    expect(zoneOf(WORLD, ...worldAt(-8, -29)), '남대서양 라벨 문자').toBe('southatlantic');
  });

  it('구역 밖 물(내륙해 잉여)은 zone도 spot도 없다', () => {
    // 카스피 해 남부(창 안에 걸치는 대표 내륙수) — 통행은 가능해도 구역·낚시 대상이 아니다
    const at = worldAt(51, 39);
    if (canMove(WORLD, at[0], at[1])) { // 마스크 재생성에 따라 잉여 물의 존재는 변할 수 있다
      expect(zoneOf(WORLD, at[0], at[1])).toBeUndefined();
      for (const day of SCHOOL_DAYS) {
        expect(nearestSchoolInRange(generateWorldSchools(day), at[0], at[1], CAST_RANGE * 5), day).toBeNull();
      }
    }
  });

  it('모든 구역 소속 물 셀은 spots 데이터의 구역과 일치한다 (spot 불변 × zone 뷰 정합)', () => {
    const map = WORLD.map!;
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        const def = map.palette[map.codes[r * map.cols + c]];
        if (!def || def.land) continue;
        if (def.zone) {
          const z = zoneById(def.zone)!;
          // 존 계층화 — 셀의 zone이 유효한 존 id인지만 확인 (spot은 셀에 없음)
          expect(z, `(${c},${r}) 알 수 없는 zone ${def.zone}`).toBeDefined();
        }
        // spot은 셀에 없음 — 어군 오브젝트로 분리됨
      }
    }
  });

  it('게이트는 zones 데이터의 entryBoat를 따른다 (진입 방향 일괄)', () => {
    expect(zoneById('seasia')!.entryBoat).toBe(3);
    expect(zoneById('indian')!.entryBoat).toBe(5);
    expect(zoneById('madagascar')!.entryBoat).toBe(7);
    expect(zoneById('southatlantic')!.entryBoat).toBe(8);
    for (const z of ZONES) {
      for (const sid of z.spots) expect(zoneOfSpot(sid)).toBe(z.id);
    }
  });
});

describe('남대서양 지도', () => {
  const walvis = BASE_PACKS.walvisbay.exitAt!;

  it('월비스베이항 출항 지점과 접안 자리는 용승대 위다', () => {
    expect(zoneOf(WORLD, walvis.x, walvis.y)).toBe('benguela');
    const dock = WORLD.triggers.find(t => t.action === 'base' && t.base === 'walvisbay')!;
    expect(zoneOf(WORLD, dock.rect.x + dock.rect.w / 2, dock.rect.y + dock.rect.h / 2)).toBe('benguela');
  });

  it('월비스베이항 건물은 육지 위이고 접안 트리거는 물 위다', () => {
    const b = WORLD.buildings.find(bd => bd.rect === HARBORS.walvisbay.building)!;
    expect(b).toBeDefined();
    expect(WORLD.labels.some(l => l.text === '월비스베이항')).toBe(true);
    expect(canMove(WORLD, b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2), '건물 안').toBe(false);
    const dock = WORLD.triggers.find(t => t.action === 'base' && t.base === 'walvisbay')!;
    expect(canMove(WORLD, dock.rect.x + dock.rect.w / 2, dock.rect.y + dock.rect.h / 2)).toBe(true);
  });

  // 첫 월비스베이 BFS는 360° 전역 탐색이라 부하 시 5초를 넘는다 — 단언은 그대로 두고 시간만 준다
  it('월비스베이항 출항 지점에서 모든 구역의 어군·접안 트리거에 닿는다 (희망봉 통과 포함)', () => {
    const { reachableNear, reachedRect, reachedPoint } = reachabilityCheck(WORLD, walvis);
    expect(reachedPoint(WORLD_SPAWN), '고향 항구 앞바다(희망봉을 돌아 인도양, 태평양)').toBe(true);
    for (const trig of WORLD.triggers) {
      expect(reachedRect(trig.rect), `${trig.action} 트리거로 가는 길이 막혀 있음`).toBe(true);
    }
    for (const day of SCHOOL_DAYS) {
      for (const s of generateWorldSchools(day)) {
        expect(reachableNear(s), `${day} ${s.id}에 닿을 자리가 없음`).toBe(true);
      }
    }
  }, 30_000);

  it('희망봉 남쪽 바다를 지나 마다가스카르 구역과 남대서양 구역이 이어진다', () => {
    const { reachedPoint } = reachabilityCheck(WORLD, walvis);
    expect(reachedPoint({ x: worldAt(21, -35.5)[0], y: worldAt(21, -35.5)[1] }), '20E 동쪽').toBe(true);
    expect(reachedPoint({ x: worldAt(19, -35.5)[0], y: worldAt(19, -35.5)[1] }), '20E 서쪽').toBe(true);
  });

  it('용승대와 세인트헬레나 어군은 자기 하위 존 위에 있다', () => {
    for (const day of SCHOOL_DAYS) {
      const schools = generateWorldSchools(day);
      for (const spot of ['benguela', 'sthelena'] as const) {
        const mine = schools.filter(s => s.spot === spot);
        expect(mine.length, `${day} ${spot} 어군 수`).toBeGreaterThanOrEqual(1);
        for (const s of mine) expect(zoneOf(WORLD, s.x, s.y), `${day} ${s.id}`).toBe(spot);
      }
    }
  });

  const OPENED_RECT_SPOTS = [
    [-30, -15, '서남대서양', 'southatlantic', true],
    [-72, 15, '카리브해', 'northatlantic', true],
    [10, 38, '서지중해', 'northatlantic', false],
    [-78, -15, '남미 서부 해역', 'southatlantic', false],
  ] as const;

  it('직사각형 창 안의 서남대서양·카리브해·서지중해·남미 서부 해역은 열려 있다', () => {
    const fromWalvis = reachabilityCheck(WORLD, walvis);
    const fromLisbon = reachabilityCheck(WORLD, BASE_PACKS.lisbon.exitAt!);
    for (const [lon, lat, name, expectedZone, atlanticReachable] of OPENED_RECT_SPOTS) {
      const [x, y] = worldAt(lon, lat);
      expect(cellDefAt(WORLD.map!, x, y)?.water, `${name}은 물`).toBe(true);
      expect(inClosedSea(WORLD, x, y), `${name}은 미개방 바다가 아님`).toBe(false);
      expect(canMove(WORLD, x, y), `${name} 통행 가능`).toBe(true);
      expect(zoneOf(WORLD, x, y), `${name} 구역`).toBe(expectedZone);
      if (atlanticReachable) {
        expect(fromWalvis.reachedPoint({ x, y }), `월비스베이→${name}`).toBe(true);
        expect(fromLisbon.reachedPoint({ x, y }), `리스본→${name}`).toBe(true);
      }
    }
  });

  it('홍해는 열지 않은 바다에 들지 않는다 — 수에즈만과 아카바만 입구 포함', () => {
    for (const [lon, lat, name] of [[38, 20, '홍해 중부'], [33.5, 28, '수에즈만'], [34.5, 27.3, '아카바만 입구'], [38.5, 23, '홍해 북부']] as const) {
      const [x, y] = worldAt(lon, lat);
      expect(cellDefAt(WORLD.map!, x, y)?.water, `${name}은 물`).toBe(true);
      expect(inClosedSea(WORLD, x, y), name).toBe(false);
    }
  });

  it('적도를 사이에 두고 남대서양과 북대서양이 이어진다', () => {
    const [sx, sy] = worldAt(-8, -0.5);
    const [nx, ny] = worldAt(-8, 0.5);
    expect(zoneOf(WORLD, sx, sy)).toBe('southatlantic');
    expect(zoneOf(WORLD, nx, ny)).toBe('northatlantic');
    expect(canMove(WORLD, nx, ny)).toBe(true);
    // 리스본항·아조레스·버뮤다 확인
    const lisbon = BASE_PACKS.lisbon.exitAt!;
    expect(zoneOf(WORLD, lisbon.x, lisbon.y)).toBe('northatlantic');
    expect(zoneOf(WORLD, ...worldAt(-28, 38.5))).toBe('azores');
    expect(zoneOf(WORLD, ...worldAt(-64.2, 32.3))).toBe('bermuda');
    // 리스본항에서 아조레스·버뮤다·고향 항구까지 도달 가능
    const fromLisbon = reachabilityCheck(WORLD, lisbon);
    expect(fromLisbon.reachedPoint(WORLD_SPAWN), '리스본→부산항').toBe(true);
    for (const day of SCHOOL_DAYS) {
      for (const s of generateWorldSchools(day).filter(sc => sc.spot === 'azores' || sc.spot === 'bermuda')) {
        expect(zoneOf(WORLD, s.x, s.y), `${day} ${s.id}`).toBe(s.spot);
        expect(fromLisbon.reachableNear(s), `${day} 리스본→${s.id}`).toBe(true);
      }
    }
  });

  it('WORLD_MAP과 EARTH_MAP 구현 영역 안에 closed: true 셀이 없다', () => {
    const closedWorld: number[] = [];
    for (let i = 0; i < WORLD_MAP.codes.length; i++) {
      if (WORLD_MAP.palette[WORLD_MAP.codes[i]]?.closed) closedWorld.push(i);
    }
    expect(closedWorld).toEqual([]);

    const win = implementedRect();
    const closedEarth: string[] = [];
    for (let r = 0; r < EARTH_MAP.rows; r++) {
      const cy = (r + 0.5) * EARTH_MAP.cellH;
      if (cy < win.y || cy >= win.y + win.h) continue;
      for (let c = 0; c < EARTH_MAP.cols; c++) {
        const cx = (c + 0.5) * EARTH_MAP.cellW;
        if (cx < win.x || cx >= win.x + win.w) continue;
        const def = EARTH_MAP.palette[EARTH_MAP.codes[r * EARTH_MAP.cols + c]];
        if (def?.closed) closedEarth.push(`(${c},${r})`);
      }
    }
    expect(closedEarth).toEqual([]);
  });

  it('WORLD_LEGEND N 범례와 inClosedSea·closedSeaBlock 인프라는 합성 N 셀에서 계속 동작한다', () => {
    expect(WORLD_LEGEND.N).toEqual({ water: true, style: 'sea', closed: true });
    const map = compileMap(8, 11, WORLD_LEGEND, ['pppp', 'pppp', 'NNNN', 'NNNN']);
    const synth: RegionPack = {
      ...WORLD,
      bounds: mapBounds(map),
      map,
      buildings: [],
      triggers: [],
      spawn: { x: 16, y: 16 },
    };
    expect(inClosedSea(synth, 16, 16)).toBe(false);
    expect(canMove(synth, 16, 16)).toBe(true);
    expect(inClosedSea(synth, 16, 26)).toBe(true);
    expect(canMove(synth, 16, 26)).toBe(false);
    expect(closedSeaBlock(synth, { x: 16, y: 20 }, 0, 1, 0.05, 80)).toBe('아직 열리지 않은 바다라 들어설 수 없어요.');
  });
});

describe('세계지도(earth) — 작은 섬', () => {
  it('세인트헬레나, 울릉도, 독도가 최소 한 칸 육지로 보인다', () => {
    for (const [name, lon, lat] of [['세인트헬레나', -5.7, -15.95], ['울릉도', 130.87, 37.5], ['독도', 131.87, 37.24]] as const) {
      const [x, y] = earthPx(lon, lat);
      expect(cellDefAt(EARTH_MAP, x, y)?.land, name).toBe(true);
    }
  });
});

describe('작은 섬 — 세인트헬레나, 울릉도, 독도', () => {
  const ISLANDS = [
    { name: '세인트헬레나', lon: -5.7, lat: -15.95, col: 37, row: 173 },
    { name: '울릉도', lon: 130.87, lat: 37.5, col: 583, row: 18 },
    { name: '독도', lon: 131.87, lat: 37.24, col: 587, row: 19 },
  ];
  const cellCenter = (col: number, row: number) => ({ x: (col + 660) * 8 + 4, y: (row + 119) * 11 + 5 });
  const { cellW, cellH } = WORLD.map!;

  it.each(ISLANDS)('$name은 한 칸짜리 육지이고 둘레는 바다다', ({ lon, lat, col, row }) => {
    const [x, y] = worldAt(lon, lat);
    expect(Math.floor(x / 8) - 660).toBe(col);
    expect(Math.floor(y / 11) - 119).toBe(row);
    const c = cellCenter(col, row);
    expect(canMove(WORLD, c.x, c.y)).toBe(false);
    expect(cellDefAt(WORLD.map!, c.x, c.y)?.land).toBe(true);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      expect(canMove(WORLD, c.x + dx * cellW, c.y + dy * cellH), `이웃 (${dx},${dy})`).toBe(true);
    }
  });

  it('세인트헬레나 해역 타원이 섬을 둘러싼다', () => {
    const c = cellCenter(37, 173);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      expect(zoneOf(WORLD, c.x + dx * cellW, c.y + dy * cellH)).toBe('sthelena');
    }
  });

  it('섬이 있어도 고향 항구 출항 지점에서 섬 둘레 바다까지 닿고 접안과 어군 배치가 막히지 않는다', () => {
    const { reachedPoint } = reachabilityCheck(WORLD);
    const fromWalvis = reachabilityCheck(WORLD, BASE_PACKS.walvisbay.exitAt!);
    for (const { col, row } of ISLANDS) {
      const c = cellCenter(col, row);
      const side = { x: c.x + cellW, y: c.y };
      expect(reachedPoint(side), '고향 출항 지점에서 섬 옆 바다').toBe(true);
      expect(fromWalvis.reachedPoint(side), '월비스베이 출항 지점에서 섬 옆 바다').toBe(true);
    }
    expect(canMove(WORLD, WORLD_SPAWN.x, WORLD_SPAWN.y)).toBe(true);
    const home = WORLD.triggers.find(t => t.action === 'base' && t.base === 'harbor')!;
    expect(reachedPoint({ x: home.rect.x + home.rect.w / 2, y: home.rect.y + home.rect.h / 2 })).toBe(true);
    for (const day of SCHOOL_DAYS) {
      for (const s of generateWorldSchools(day)) {
        for (const { col, row } of ISLANDS) {
          const c = cellCenter(col, row);
          expect(Math.hypot(s.x - c.x, s.y - c.y), `${day} ${s.id}`).toBeGreaterThan(cellW * 1.5);
        }
      }
    }
  });
});

// ============ 북극해 — 마스크·존·항구·게이트 ============

describe('북극해 마스크', () => {
  const counts = () => {
    const map = WORLD.map!;
    const out = { arcticSea: 0, arcticLabel: 0, svalbard: 0, greenlandfjord: 0, ice: 0 };
    for (let i = 0; i < map.codes.length; i++) {
      const def = map.palette[map.codes[i]];
      if (!def) continue;
      if (def.zone === 'arctic') { if (def.label) out.arcticLabel++; else out.arcticSea++; }
      else if (def.zone === 'svalbard') out.svalbard++;
      else if (def.zone === 'greenlandfjord') out.greenlandfjord++;
      if (def.landStyle === 'ice') out.ice++;
    }
    return out;
  };

  it('q 51,828칸 · y 665칸 · f 390칸 · A 12칸이 찍혀 있다', () => {
    expect(counts()).toMatchObject({ arcticSea: 51_828, arcticLabel: 12, svalbard: 665, greenlandfjord: 390 });
  });

  it('빙하 육지(i)는 그린란드·스발바르 상자에만 있고 육지로 판정된다', () => {
    const { ice } = counts();
    expect(ice).toBeGreaterThan(0);
    expect(cellDefAt(WORLD.map!, ...worldAt(-40, 75))?.landStyle, '그린란드 빙하').toBe('ice');
    expect(canMove(WORLD, ...worldAt(-40, 75)), '빙하 통행 불가').toBe(false);
    expect(cellDefAt(WORLD.map!, ...worldAt(130, 60))?.landStyle, '시베리아는 얼음 아님').toBeUndefined();
  });

  it('범례 q/y/f/A/i/G가 정의되어 있고 항해 창 크기는 그대로다', () => {
    expect(WORLD_LEGEND.q).toMatchObject({ water: true, zone: 'arctic' });
    expect(WORLD_LEGEND.y).toMatchObject({ water: true, zone: 'svalbard', label: '스발바르 폴리냐' });
    expect(WORLD_LEGEND.f).toMatchObject({ water: true, zone: 'greenlandfjord', label: '그린란드 피오르' });
    expect(WORLD_LEGEND.A).toMatchObject({ water: true, zone: 'arctic', label: '북극해' });
    expect(WORLD_LEGEND.i).toMatchObject({ land: true, landStyle: 'ice' });
    expect(WORLD_LEGEND.G).toMatchObject({ land: true, landStyle: 'glacier' });
    expect(WORLD_BOUNDS).toEqual({ x: 0, y: 0, w: 11_520, h: 3_861 });
  });

  it('q는 66.5N 이상의 맨물을 전 경도에서 덮는다', () => {
    const map = WORLD.map!;
    for (let r = 0; r < map.rows; r++) {
      const lat = WORLD_WINDOW.latMax - (r + 0.5) * (WORLD_WINDOW.latMax - WORLD_WINDOW.latMin) / WORLD_ROWS;
      if (lat < 66.5) continue;
      for (let c = 0; c < map.cols; c++) {
        const def = map.palette[map.codes[r * map.cols + c]];
        if (!def?.water || def.zone) continue;
        throw Error(`(${c},${r}) ${lat.toFixed(2)}N 맨물에 구역이 없다`);
      }
    }
    expect(cellDefAt(map, 1, 6)?.zone, '서단').toBe('arctic');
    expect(cellDefAt(map, WORLD_BOUNDS.w - 1, 6)?.zone, '동단').toBe('arctic');
  });

  it('빙하(G)는 총 21칸·8패치이고 각 1~3칸이며 북극 육지 위에서 통행 불가다', () => {
    const map = WORLD.map!;
    const cells = new Set<number>();
    const special = new Set<number>();
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        const i = r * map.cols + c;
        const def = map.palette[map.codes[i]];
        if (def?.landStyle === 'glacier') cells.add(i);
        if (def?.zone === 'svalbard' || def?.zone === 'greenlandfjord' || def?.label === '북극해') special.add(i);
      }
    }
    expect(cells.size).toBe(21);
    // 4이웃 연결로 패치를 센다
    const seen = new Set<number>();
    const patches: number[] = [];
    for (const start of cells) {
      if (seen.has(start)) continue;
      let size = 0;
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const i = stack.pop()!;
        size++;
        const c = i % map.cols, r = (i - c) / map.cols;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = c + dc, nr = r + dr;
          const ni = nr * map.cols + nc;
          if (nc < 0 || nr < 0 || nc >= map.cols || nr >= map.rows || seen.has(ni) || !cells.has(ni)) continue;
          seen.add(ni); stack.push(ni);
        }
      }
      patches.push(size);
    }
    expect(patches.length).toBe(8);
    for (const n of patches) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(3);
    }

    const harborRects = Object.values(HARBORS).flatMap(h => [h.building, h.dock, h.berth]);
    for (const i of cells) {
      const c = i % map.cols, r = (i - c) / map.cols;
      const lat = WORLD_WINDOW.latMax - (r + 0.5) * (WORLD_WINDOW.latMax - WORLD_WINDOW.latMin) / WORLD_ROWS;
      const x = c * map.cellW + 4, y = r * map.cellH + 5;
      expect(lat, `(${c},${r})`).toBeGreaterThanOrEqual(70.5); // q 경계(66.5N)에서 충분히 북쪽
      expect(special.has(i), '스발바르/그린란드/북극해 라벨과 비겹침').toBe(false);
      expect(harborRects.some(rect => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h),
        `항구와 비겹침 (${c},${r})`).toBe(false);
      expect(canMove(WORLD, x, y), `(${c},${r})`).toBe(false);
    }
  });

  it('저해상도 세계지도는 작은 빙하 패치를 상속하지 않는다', () => {
    expect(Object.values(EARTH_MAP.palette).some(def => def?.landStyle === 'glacier')).toBe(false);
  });

  it('북극 q는 날짜변경선까지 전 경도를 덮고, 스발바르·그린란드 특수 해역은 데드존 밖이다', () => {
    const map = WORLD.map!;
    let westQ = false, eastQ = false;
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        const def = map.palette[map.codes[r * map.cols + c]];
        if (!def?.zone) continue;
        if (def.zone === 'arctic' && !def.label) {
          if (c * map.cellW < SEAM_SCHOOL_DEAD_ZONE) westQ = true;
          if ((c + 1) * map.cellW > WORLD.bounds.w - SEAM_SCHOOL_DEAD_ZONE) eastQ = true;
        }
        if (!['svalbard', 'greenlandfjord'].includes(def.zone)) continue;
        expect(c * map.cellW, `(${c},${r})`).toBeGreaterThanOrEqual(SEAM_SCHOOL_DEAD_ZONE);
        expect((c + 1) * map.cellW).toBeLessThanOrEqual(WORLD.bounds.w - SEAM_SCHOOL_DEAD_ZONE);
      }
    }
    expect(westQ, '서단').toBe(true);
    expect(eastQ, '동단').toBe(true);
  });

  it('빙하 육지(i)는 그린란드·스발바르 상자 밖에 없다', () => {
    const map = WORLD.map!;
    const boxes = [{ lonMin: -60, lonMax: -20, latMin: 67, latMax: 84 }, { lonMin: 10, lonMax: 30, latMin: 76, latMax: 81 }];
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        if (map.palette[map.codes[r * map.cols + c]]?.landStyle !== 'ice') continue;
        const lon = WORLD_WINDOW.lonMin + (c + 0.5) * (WORLD_WINDOW.lonMax - WORLD_WINDOW.lonMin) / 1440, lat = WORLD_WINDOW.latMax - (r + 0.5) * (WORLD_WINDOW.latMax - WORLD_WINDOW.latMin) / WORLD_ROWS;
        expect(boxes.some(b => lon >= b.lonMin && lon <= b.lonMax && lat >= b.latMin && lat <= b.latMax), `(${c},${r})`).toBe(true);
      }
    }
  });

  it('열린 바다 p는 40E·66.5N까지, q는 그 위 북극권을 덮는다', () => {
    expect(zoneOf(WORLD, ...worldAt(0, 60))).toBe('northatlantic');
    expect(zoneOf(WORLD, ...worldAt(30, 75))).toBe('arctic');
  });

  it('월드·세계지도 마스크에 위도·눈 설정이 실린다', () => {
    expect(WORLD_MAP.snow).toMatchObject({ latTop: WORLD_WINDOW.latMax, lonLeft: WORLD_WINDOW.lonMin });
    expect(WORLD_MAP.snow!.latPerRow).toBeCloseTo((WORLD_WINDOW.latMax - WORLD_WINDOW.latMin) / WORLD_ROWS, 6);
    expect(EARTH_MAP.snow).toMatchObject({ latTop: 85, lonLeft: -180 });
    expect(EARTH_MAP.snow!.latPerRow).toBeCloseTo(170 / 247, 6);
  });

  it('필드·미니맵·세계지도가 같은 경위도에서 같은 눈을 갖는다', () => {
    const samples: [number, number][] = [[5.3, 60], [5.3, 70], [0, 66], [-100, 75], [140, 62], [179.9, 69]];
    for (const [lon, lat] of samples) {
      expect(snowAt(lon, lat, WORLD_MAP.snow!), `${lon}E ${lat}N`).toBe(snowAt(lon, lat, EARTH_MAP.snow!));
    }
  });

  it('세계지도(earth)도 같은 문자와 얼음 육지를 상속한다', () => {
    const earthCount = { arctic: 0, svalbard: 0, greenlandfjord: 0, ice: 0 };
    for (const code of EARTH_MAP.codes) {
      const def = EARTH_MAP.palette[code];
      if (!def) continue;
      if (def.zone === 'arctic') earthCount.arctic++;
      else if (def.zone === 'svalbard') earthCount.svalbard++;
      else if (def.zone === 'greenlandfjord') earthCount.greenlandfjord++;
      if (def.landStyle === 'ice') earthCount.ice++;
    }
    for (const [key, n] of Object.entries(earthCount)) expect(n, key).toBeGreaterThan(0);
  });
});

describe('니올레순항 — 항해·접안·게이트', () => {
  const nyalesund = HARBORS.nyalesund;

  it('앵커·출항점이 확정 좌표이고 항구 목록이 7곳이다', () => {
    expect(WORLD_ANCHORS.nyalesund).toEqual({ x: 6157, y: 195, facing: 'west' });
    expect(Object.keys(HARBORS)).toHaveLength(7);
    expect(nyalesund.departure).toEqual({ x: 6109, y: 195 });
  });

  it('출항점·접안 트리거가 폴리냐(y) 위이고 건물은 육지다', () => {
    expect(zoneOf(WORLD, nyalesund.departure.x, nyalesund.departure.y)).toBe('svalbard');
    const trig = WORLD.triggers.find(t => t.action === 'base' && t.base === 'nyalesund')!;
    expect(trig.rect).toEqual(nyalesund.berth);
    expect(zoneOf(WORLD, trig.rect.x + trig.rect.w / 2, trig.rect.y + trig.rect.h / 2)).toBe('svalbard');
    expect(WORLD.labels.some(l => l.text === '니올레순항')).toBe(true);
    expect(WORLD.buildings.some(b => b.rect === nyalesund.building && b.sprite === 'harbor')).toBe(true);
    expect(WORLD.decks!.some(d => d.rect === nyalesund.dock)).toBe(true);
  });

  it('고향 항구·북대서양에서 니올레순항과 두 해역 어군에 닿는다', () => {
    const fromHome = reachabilityCheck(WORLD);
    const fromLisbon = reachabilityCheck(WORLD, BASE_PACKS.lisbon.exitAt!);
    expect(fromHome.reachedPoint(nyalesund.departure), '고향→니올레순항').toBe(true);
    expect(fromLisbon.reachedPoint(nyalesund.departure), '리스본→니올레순항').toBe(true);
    for (const day of SCHOOL_DAYS) {
      for (const s of generateWorldSchools(day).filter(sc => sc.spot === 'svalbard' || sc.spot === 'greenlandfjord')) {
        expect(fromLisbon.reachableNear(s), `${day} ${s.id}`).toBe(true);
      }
    }
  });

  it('배 9단계는 66.5N 북극권 경계에서 되밀리고 10단계는 통과한다', () => {
    const gate = new ZoneTracker();
    gate.init('northatlantic');
    const blocked = gate.step('arctic', 0, 9);
    expect(blocked.revert).toBe(true);
    expect(blocked.blocked).toContain('극지쇄빙선(10단계)');
    expect(blocked.blocked).toContain('북극해');
    const passed = gate.step('arctic', 0, 10);
    expect(passed.revert).toBe(false);
    expect(gate.step('arctic', 400, 10).enteredTop).toBe('arctic');
  });
});

// ============ 구역 전이 추적기 — 즉시 게이트 × dwell 히스테리시스 (고도화 A-1·A-2) ============

describe('ZoneTracker — 게이트는 즉시, 표시 전환은 히스테리시스', () => {
  it('자격 미달 진입은 즉시 되밀기 + 구역 이름이 든 안내문', () => {
    const t = new ZoneTracker();
    t.init('pacific');
    const s = t.step('seasia', 0, 2); // boat 2 < entryBoat 3
    expect(s.revert).toBe(true);
    expect(s.blocked).toContain('동남아&오세아니아');
    // 같은 프레임에 다시 시도해도 같은 결과 (게이트는 상태를 소모하지 않는다)
    expect(t.step('seasia', 0, 2).revert).toBe(true);
  });

  it('게이트 안내문은 다음 배의 조건과 살 곳을 배 데이터에서 덧붙인다', () => {
    const t = new ZoneTracker();
    t.init('pacific');
    const blocked = t.step('seasia', 0, 1).blocked!; // 돛단배가 다음 단계
    const next = BOATS[1];
    expect(blocked).toContain(`다음 배 ${next.name}`);
    expect(blocked).toContain(`명성 ${next.fameReq.toLocaleString('ko-KR')}`);
    expect(blocked).toContain(`골드 ${next.price.toLocaleString('ko-KR')}`);
    expect(blocked).toContain('조선소');
  });

  it('다음 배 안내 — 명성 조건이 없으면 골드만, 마지막 배면 빈 문자열', () => {
    expect(nextBoatText(0)).toBe(`다음 배 ${BOATS[0].name}: 골드 ${BOATS[0].price.toLocaleString('ko-KR')}. 집 목공소나 항구 조선소에서 살 수 있어요.`);
    expect(nextBoatText(MAX_BOAT)).toBe('');
  });

  it('자격이 되면 dwell(400ms) 후에야 "들어섰다"가 커밋된다', () => {
    const t = new ZoneTracker();
    t.init('pacific');
    expect(t.step('seasia', 0, 3).enteredTop).toBeNull();   // 통과 — 아직 커밋 아님
    expect(t.step('seasia', 399, 3).enteredTop).toBeNull(); // dwell 미달
    const s = t.step('seasia', 400, 3);
    expect(s.enteredTop).toBe('seasia');
  });

  it('dwell 중 경계에서 되돌아가면 커밋이 취소된다 — 로어·토스트 떨림 방지', () => {
    const t = new ZoneTracker();
    t.init('pacific');
    t.step('seasia', 0, 3);
    t.step('pacific', 100, 3);   // 되돌아감 — pending 취소
    expect(t.step('pacific', 5000, 3).enteredTop).toBeNull();
    // 이후 정상 재진입은 처음부터 다시 dwell을 채운다
    t.step('seasia', 5000, 3);
    expect(t.step('seasia', 5399, 3).enteredTop).toBeNull();
    expect(t.step('seasia', 5400, 3).enteredTop).toBe('seasia');
  });

  it('진입 후 게이트 검증은 커밋 전에도 새 구역 기준으로 쓴다 (인도양 5단계)', () => {
    const t = new ZoneTracker();
    t.init('seasia');
    // 동남아에 들어온 지 얼마 안 돼(커밋 전) 바로 인도양 경계로 — 게이트는 즉시 판정이다
    const s = t.step('indian', 10, 4); // boat 4 < 5
    expect(s.revert).toBe(true);
    expect(t.step('indian', 11, 5).revert).toBe(false); // 자격 되면 통과
  });

  it('구역 밖 물(null)은 전이로 치지 않는다 — 카스피 같은 잉여 물 통과가 상태를 흔들지 않는다', () => {
    const t = new ZoneTracker();
    t.init('indian');
    expect(t.step(null, 0, 6).enteredTop).toBeNull();
    expect(t.step(null, 5000, 6).enteredTop).toBeNull();
    // 게이트도 흔들리지 않는다 — 잉여 물에서 곧바로 태평양(게이트 없음)으로는 갈 수 없지만
    // 상태 기준은 여전히 indian이라 미달 배로 seasia 진입이 정상적으로 막힌다
    expect(t.step('seasia', 5001, 2).revert).toBe(true);
  });
});

// ============ 세계지도(earth) — 전지구 마스크·좌표 변환 ============

const earthPx = (lon: number, lat: number): [number, number] => {
  const w = EARTH_MAP.cols * EARTH_MAP.cellW, h = EARTH_MAP.rows * EARTH_MAP.cellH;
  return [Math.floor((lon + 180) / 360 * w), Math.floor((85 - lat) / 170 * h)];
};

describe('세계지도(earth) — 전지구 마스크와 좌표 변환', () => {
  const earthAt2 = (lon: number, lat: number) => {
    const [x, y] = earthPx(lon, lat);
    return EARTH_MAP.palette[
      EARTH_MAP.codes[Math.floor(y / EARTH_MAP.cellH) * EARTH_MAP.cols + Math.floor(x / EARTH_MAP.cellW)]];
  };

  it('extends 상속 — 구현 영역의 존 문자가 earth 마스크에도 찍혀 있다', () => {
    const countZone = (zone: string): number => {
      let n = 0;
      for (const code of EARTH_MAP.codes) {
        const d = EARTH_MAP.palette[code];
        if (d?.zone === zone) n++;
      }
      return n;
    };
    expect(countZone('pacific'), '태평양 열린 바다').toBeGreaterThan(0);
    expect(countZone('indian'), '인도양 연안').toBeGreaterThan(0);
    expect(countZone('deep'), '마리아나 해구·드래곤 홀').toBeGreaterThan(0);
    expect(countZone('coron'), '코론').toBeGreaterThan(0);
    expect(countZone('barrierreef'), '그레이트 배리어 리프').toBeGreaterThan(0);
    expect(countZone('southindian'), '남인도양').toBeGreaterThan(0);
    expect(countZone('madagascar'), '모잠비크 해협').toBeGreaterThan(0);
    expect(countZone('comorodeep'), '코모로 심해').toBeGreaterThan(0);
  });

  it('구현 영역 밖은 지구의 나머지다 — 동태평양은 물, 북아메리카는 육지, 어디도 구역이 없다', () => {
    const epac = earthAt2(-140, 20);     // 동태평양 (미개척)
    expect(epac?.water ?? false).toBe(true);
    expect(epac?.zone).toBeUndefined();
    expect(earthAt2(-100, 45)?.land, '북아메리카').toBe(true);
    expect(earthAt2(20, 0)?.land ?? earthAt2(20, 0)?.water, '아프리카 해안은 정의돼 있다').toBeDefined();
  });

  it('날짜변경선을 넘는 육지가 잘리지 않는다', () => {
    expect(earthAt2(175, 66)?.land, '추코트카').toBe(true);
    expect(earthAt2(172, 66)?.land, '추코트카 내륙').toBe(true);
    expect(earthAt2(-169, 65.5)?.water, '베링 해협').toBe(true);
    expect(earthAt2(-165, 65)?.land, '알래스카').toBe(true);
  });

  it('구현 영역 rect는 world 마스크 크기와 스케일 일치한다 (16px/° × 360°×121°)', () => {
    const win = implementedRect();
    expect(win.w).toBeGreaterThanOrEqual(5752);
    expect(win.w).toBeLessThanOrEqual(5768);
    expect(win.h).toBeGreaterThanOrEqual(1928);
    expect(win.h).toBeLessThanOrEqual(1944);
  });

  it('worldToEarth — 항구 앵커가 구현 영역 안에 뜬다', () => {
    const win = implementedRect();
    for (const a of [WORLD_ANCHORS.harbor, WORLD_ANCHORS.manila, WORLD_ANCHORS.colombo, WORLD_ANCHORS.toamasina, WORLD_ANCHORS.walvisbay, WORLD_ANCHORS.lisbon]) {
      const e = worldToEarth(a.x, a.y);
      expect(e.x, `lon anchor ${a.x}`).toBeGreaterThanOrEqual(win.x);
      expect(e.x).toBeLessThanOrEqual(win.x + win.w);
      expect(e.y).toBeGreaterThanOrEqual(win.y);
      expect(e.y).toBeLessThanOrEqual(win.y + win.h);
    }
  });

  it('worldToEarth 역변환이 닫힌다 — earth px → 경위도 → world px 원점 복원', () => {
    const roundTrip = (x: number, y: number): [number, number] => {
      const e = worldToEarth(x, y);
      const lon = -180 + e.x / (EARTH_MAP.cols * EARTH_MAP.cellW) * 360;
      const lat = 85 - e.y / (EARTH_MAP.rows * EARTH_MAP.cellH) * 170;
      const wx = (lon + 180) * 32;
      const wy = (ORIGIN_LAT - lat) * 31.9;
      return [wx, wy];
    };
    const [rx, ry] = roundTrip(WORLD_SPAWN.x, WORLD_SPAWN.y);
    expect(Math.abs(rx - WORLD_SPAWN.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(ry - WORLD_SPAWN.y)).toBeLessThanOrEqual(1);
  });
});

// ============ 지역 이동 무한 루프 금지 (필수 게이트) ============
// 도착점(스폰·entryPoint 착지)이 시설 트리거(접안 등)의 최소 이격 거리 안이면,
// 착지 후 첫 이동에 즉시 재발화해 포탈 사이에 갇힌다(고향↔태평양 무한 접안 사건).

const TRIGGER_CLEARANCE = 8; // 일반 이동 속도(px/프레임)를 상회하는 최소 이격(px)

describe.each(Object.values(REGION_PACKS))('$id 지역 이동 게이트: 재발화 루프 금지', pack => {
  const nearFacilityTrigger = (p: { x: number; y: number }) => pack.triggers.some(t =>
    t.action !== 'travel' &&
    p.x >= t.rect.x - TRIGGER_CLEARANCE && p.x <= t.rect.x + t.rect.w + TRIGGER_CLEARANCE &&
    p.y >= t.rect.y - TRIGGER_CLEARANCE && p.y <= t.rect.y + t.rect.h + TRIGGER_CLEARANCE);

  it('스폰은 어떤 시설 트리거에서도 최소 이격 거리 밖이다', () => {
    expect(nearFacilityTrigger(pack.spawn), `${pack.id} 스폰이 시설 트리거 인접`).toBe(false);
  });

  it('이 지역으로 나오는 모든 거점의 출항 지점(exitAt)도 물 위이고 시설 트리거에서 최소 이격 거리 밖이다', () => {
    // 출항 지점이 접안 트리거에 닿아 있으면 나오자마자 다시 접안해 항구에 갇힌다(투아마시나항)
    for (const base of Object.values(BASE_PACKS)) {
      if (base.region !== pack.id || !base.exitAt) continue;
      expect(canMove(pack, base.exitAt.x, base.exitAt.y), `${base.id} 출항 지점이 육지`).toBe(true);
      expect(nearFacilityTrigger(base.exitAt), `${base.id} 출항 지점이 시설 트리거 인접`).toBe(false);
      // 출항하자마자 구역 경계 판정이 끼어들지 않게 — 접안한 자리와 같은 구역에서 나온다
      const dock = pack.triggers.find(t => t.action === 'base' && t.base === base.id);
      if (dock) {
        const center = { x: dock.rect.x + dock.rect.w / 2, y: dock.rect.y + dock.rect.h / 2 };
        expect(zoneOf(pack, base.exitAt.x, base.exitAt.y), `${base.id} 출항 지점의 구역`)
          .toBe(zoneOf(pack, center.x, center.y));
      }
    }
  });

  it('접안 트리거의 물칸은 그 항구가 있는 바다에 속한다 — 접안은 바다의 경계 게이트를 지난 뒤다', () => {
    // 리듀서는 항구 이동을 그 바다의 진입 배 단계로 재검증한다. 접안 자리가 게이트 밖이면 정상 접안이 거부된다
    for (const trig of pack.triggers) {
      if (trig.action !== 'base' || !trig.base) continue;
      const port = zoneOfPort(trig.base);
      let water = 0;
      for (let x = trig.rect.x; x < trig.rect.x + trig.rect.w; x++) {
        for (let y = trig.rect.y; y < trig.rect.y + trig.rect.h; y++) {
          if (!canMove(pack, x, y)) continue;
          water++;
          const z = zoneOf(pack, x, y);
          expect(z && topZoneOf(z), `${trig.base} 접안 (${x},${y})`).toBe(port);
        }
      }
      expect(water, `${trig.base} 접안 물칸`).toBeGreaterThan(0);
    }
  });

  it('모든 해상 입장 착지점(entryPoint)도 시설 트리거에서 최소 이격 거리 밖이다', () => {
    for (const src of Object.values(REGION_PACKS)) {
      for (const trig of src.triggers) {
        if (trig.action !== 'travel' || trig.to !== pack.id || !trig.entry) continue;
        for (let fx = trig.rect.x + 8; fx <= trig.rect.x + trig.rect.w - 8; fx += 16) {
          const from = trig.entry.edge === 'top'
            ? { x: fx, y: trig.rect.y + trig.rect.h - 1 }
            : { x: fx, y: trig.rect.y + 1 };
          const p = entryPoint(pack, trig, from);
          expect(nearFacilityTrigger(p), `${src.id}→${pack.id} ${fx}px 입장 착지점`).toBe(false);
        }
      }
    }
  });
});

// ============ 공통 ============

describe('R5: 군집 판정 반경', () => {
  it('반경 안이면 가장 가까운 군집, 밖이면 null', () => {
    const s = V_SCHOOLS[0];
    expect(nearestSchoolInRange(V_SCHOOLS, s.x + 10, s.y - 10, CAST_RANGE)?.id).toBe(s.id);
    expect(nearestSchoolInRange(V_SCHOOLS, V_SPAWN.x, V_SPAWN.y, CAST_RANGE)).toBeNull();
    for (const day of SCHOOL_DAYS) {
      expect(nearestSchoolInRange(generateWorldSchools(day), WORLD_SPAWN.x, WORLD_SPAWN.y, CAST_RANGE), day)
        .toBeNull();
    }
  });
});

describe('거점 시설 히트테스트 (R1~R3b)', () => {
  it('집/항구 각 시설 중심 클릭 → 해당 시설', () => {
    for (const f of HOME_FURNITURE) {
      expect(furnitureAt('home', f.x + f.w / 2, f.y + f.h / 2)?.id).toBe(f.id);
    }
    for (const f of HARBOR_FURNITURE) {
      expect(furnitureAt('harbor', f.x + f.w / 2, f.y + f.h / 2)?.id).toBe(f.id);
    }
    for (const f of MANILA_FURNITURE) {
      expect(furnitureAt('manila', f.x + f.w / 2, f.y + f.h / 2)?.id).toBe(f.id);
    }
    for (const f of COLOMBO_FURNITURE) {
      expect(furnitureAt('colombo', f.x + f.w / 2, f.y + f.h / 2)?.id).toBe(f.id);
    }
    for (const f of TOAMASINA_FURNITURE) {
      expect(furnitureAt('toamasina', f.x + f.w / 2, f.y + f.h / 2)?.id).toBe(f.id);
    }
    for (const f of WALVISBAY_FURNITURE) {
      expect(furnitureAt('walvisbay', f.x + f.w / 2, f.y + f.h / 2)?.id).toBe(f.id);
    }
  });
  it('마을행(travel)은 항구에만 있고, 여객선 빠른 이동(ferry)은 집과 항구 모두에 있다', () => {
    expect(HARBOR_FURNITURE.some(f => f.id === 'travel')).toBe(true);
    expect(HARBOR_FURNITURE.some(f => f.id === 'ferry')).toBe(true);
    expect(HOME_FURNITURE.some(f => f.id === 'travel')).toBe(false);
    expect(HOME_FURNITURE.some(f => f.id === 'ferry')).toBe(true);
  });
  it('시설 순서 — 집과 항구의 메뉴 구성', () => {
    const ids = (id: keyof typeof BASE_PACKS) => BASE_PACKS[id].furniture.map(f => f.id);
    expect(ids('home')).toEqual(['rank', 'rod', 'boat', 'sell', 'wardrobe', 'kitchen', 'ferry', 'exit']);
    const port = ['rank', 'bounty', 'rod', 'boat', 'sell', 'travel', 'ferry', 'exit'];
    expect(ids('harbor')).toEqual(port);
    expect(ids('manila')).toEqual(port);
    expect(ids('toamasina')).toEqual(port);
    expect(ids('walvisbay')).toEqual(port);
    expect(ids('colombo')).toEqual(port);
  });
  it('같은 거점 안의 시설 영역은 서로 겹치지 않는다', () => {
    for (const pack of Object.values(BASE_PACKS)) {
      const fs = pack.furniture;
      for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i], b = fs[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${pack.id}: ${a.id}·${b.id}`).toBe(false);
      }
    }
  });
  it('빈 공간은 null', () => {
    expect(furnitureAt('home', 160, 40)).toBeNull();
  });
});

describe('판매 시설이 있는 거점 표', () => {
  it('거점 데이터의 판매 가구와 같다', () => {
    for (const pack of Object.values(BASE_PACKS)) {
      expect(SALE_BASES[pack.id], pack.id).toBe(pack.furniture.some(f => f.id === 'sell'));
    }
  });
});

describe('이벤트 2: 강태공 분지 호수(championship)', () => {
  it('LIVE_REGIONS에 championship이 포함된다', () => {
    expect(LIVE_REGIONS).toContain('championship');
  });

  it('도보 구역이며 showOthers가 켜져 있고 zoneOf가 championship을 반환한다', () => {
    const champ = REGION_PACKS.championship;
    expect(champ.movement).toBe('walk');
    expect(champ.showOthers).toBe(true);
    expect(zoneOf(champ, champ.spawn.x, champ.spawn.y)).toBe('championship');
  });

  it('분지 호수 크기는 464×288이고 차분한 초록 바탕과 최외곽 눈 테두리 groundDetail을 가진다', () => {
    const champ = REGION_PACKS.championship;
    expect(CHAMPIONSHIP_W).toBe(464);
    expect(CHAMPIONSHIP_H).toBe(288);
    expect(champ.bounds).toEqual({ x: 0, y: 0, w: 464, h: 288 });
    expect(champ.ground).toEqual({
      kind: 'grass',
      color: '#3e6f59',
      dot: '#2f5a47',
      mapColor: '#3f6e59',
    });
    expect(typeof champ.groundDetail).toBe('function');

    const rects: Array<{ x: number; y: number; w: number; h: number; color: string }> = [];
    let fillStyle = '';
    const mockCtx = {
      get fillStyle() { return fillStyle; },
      set fillStyle(v: string) { fillStyle = v; },
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push({ x, y, w, h, color: fillStyle });
      },
    } as unknown as CanvasRenderingContext2D;
    champ.groundDetail!(mockCtx, 0);

    const colors = new Set(rects.map(r => r.color));
    expect(colors.has('#cedee9')).toBe(true);
    expect(colors.has('#e0edf6')).toBe(true);
    expect(colors.has('#9bb3c5')).toBe(true);
    expect(colors.has('#4c826a')).toBe(true);

    // 물가 주변(호수 바로 바깥 보행로)은 흰눈(#cedee9/#e0edf6)으로 덮지 않는다
    const snowRects = rects.filter(r => r.color === '#cedee9' || r.color === '#e0edf6');
    const waters = (champ.terrain ?? []).filter(t => t.kind === 'water').map(t => t.rect);
    const lakeMinX = Math.min(...waters.map(r => r.x));
    const lakeMaxX = Math.max(...waters.map(r => r.x + r.w));
    const lakeMinY = Math.min(...waters.map(r => r.y));
    const lakeMaxY = Math.max(...waters.map(r => r.y + r.h));
    const hitsShoreRing = snowRects.some(r =>
      r.x < lakeMaxX + 8 && r.x + r.w > lakeMinX - 8 &&
      r.y < lakeMaxY + 8 && r.y + r.h > lakeMinY - 8,
    );
    expect(hitsShoreRing).toBe(false);
  });

  it('겨울 반짝임 상시 연출이 광원·서리·장식 세 층을 정해진 강도로 그린다', () => {
    const champ = REGION_PACKS.championship;
    const rects: Array<{ x: number; y: number; w: number; h: number; color: string }> = [];
    let fillStyle = '';
    const mockCtx = {
      globalCompositeOperation: 'source-over',
      save() {},
      restore() {},
      get fillStyle() { return fillStyle; },
      set fillStyle(v: string) { fillStyle = v; },
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push({ x, y, w, h, color: fillStyle });
      },
    } as unknown as CanvasRenderingContext2D;

    champ.flavor!(mockCtx, 0);
    const colors = rects.map(r => r.color);

    expect(colors.some(c => c.startsWith('rgba(255, 213, 79,')), '따뜻한 광원').toBe(true);
    expect(colors).toContain('rgba(229, 57, 53, 0.9)');
    const frostAlpha = colors
      .map(c => /^rgba\(205, 238, 255, ([0-9.]+)\)$/.exec(c)?.[1])
      .filter((v): v is string => Boolean(v))
      .map(Number);
    expect(frostAlpha.length, '서리 반짝임').toBeGreaterThan(0);
    expect(Math.max(...frostAlpha), '서리 반짝임 강도 30%').toBeLessThanOrEqual(0.24);
    const centerAlpha = colors
      .map(c => /^rgba\(79, 195, 247, ([0-9.]+)\)$/.exec(c)?.[1])
      .filter((v): v is string => Boolean(v))
      .map(Number)
      .filter(v => v < 0.1);
    expect(Math.max(...centerAlpha), '호수 중앙 광원 강도 50%').toBeGreaterThanOrEqual(0.03);
  });

  it('분지 호수 어군 6곳이 배치되고 호수 4면 보행로·데크에서 모두 도달 가능하며 29개 장식이 겹치지 않는다', () => {
    const champ = REGION_PACKS.championship;
    const schools = schoolsOf('championship', TEST_DAY);
    expect(schools).toHaveLength(6);
    expect(CHAMPIONSHIP_SCHOOLS).toHaveLength(6);
    for (const s of schools) {
      expect(s.spot).toBe('championship');
      expect(canMove(champ, s.x, s.y), `${s.id} 호수 위`).toBe(false);
    }
    const decks = (champ.terrain ?? []).filter(t => t.kind === 'deck');
    expect(decks).toHaveLength(3);
    for (const d of decks) {
      expect(canMove(champ, d.rect.x + d.rect.w / 2, d.rect.y + d.rect.h / 2)).toBe(true);
    }

    // 장식 29점 세부 수량 및 겹침·경계 검사
    expect(champ.decorations).toHaveLength(29);
    const counts = champ.decorations.reduce<Record<string, number>>((acc, d) => {
      acc[d.kind] = (acc[d.kind] ?? 0) + 1;
      return acc;
    }, {});
    expect(counts).toEqual({
      xmasTree: 3,
      snowPine: 11,
      snowman: 2,
      giftBox: 3,
      candyCane: 4,
      lantern: 6,
    });

    const decoBox = (d: (typeof champ.decorations)[number]) => {
      switch (d.kind) {
        case 'xmasTree': return { x: d.x - 2, y: d.y - 3, w: 16, h: 22 };
        case 'snowPine': return { x: d.x - 1, y: d.y + 1, w: 14, h: 17 };
        case 'snowman': return { x: d.x + 1, y: d.y, w: 10, h: 17 };
        case 'giftBox': return { x: d.x, y: d.y, w: 8, h: 9 };
        case 'candyCane': return { x: d.x + 2, y: d.y + 1, w: 5, h: 11 };
        case 'lantern': return { x: d.x, y: d.y, w: 6, h: 18 };
        default: return { x: d.x, y: d.y, w: 10, h: 10 };
      }
    };
    const overlaps = (
      a: { x: number; y: number; w: number; h: number },
      b: { x: number; y: number; w: number; h: number },
    ) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

    const boxes = champ.decorations.map(decoBox);
    const terrains = (champ.terrain ?? []).map(t => t.rect);
    const cabin = champ.buildings[0];
    expect(champ.buildings).toHaveLength(1);
    expect(cabin.rect).toEqual(CHAMPIONSHIP_CABIN);
    expect(canMove(champ, cabin.rect.x + cabin.rect.w / 2, cabin.rect.y + cabin.rect.h / 2)).toBe(false);
    const cabinLabel = champ.labels.find(l => l.text === '산타 오두막');
    expect(cabinLabel).toBeDefined();
    expect(cabinLabel!.y).toBeGreaterThanOrEqual(16);
    expect(cabinLabel!.y).toBeLessThan(CHAMPIONSHIP_CABIN.y);

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      // 외곽 능선(11px 여유) 안쪽 배치
      expect(box.x, `deco ${i} left`).toBeGreaterThanOrEqual(12);
      expect(box.y, `deco ${i} top`).toBeGreaterThanOrEqual(12);
      expect(box.x + box.w, `deco ${i} right`).toBeLessThanOrEqual(CHAMPIONSHIP_W - 12);
      expect(box.y + box.h, `deco ${i} bottom`).toBeLessThanOrEqual(CHAMPIONSHIP_H - 12);
      expect(overlaps(box, cabin.rect), `deco ${i} vs cabin`).toBe(false);
      for (const t of terrains) expect(overlaps(box, t), `deco ${i} vs terrain`).toBe(false);
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlaps(box, boxes[j]), `deco ${i} vs ${j}`).toBe(false);
      }
    }

    // 호수 둘레 북·서·동·남 4면 모두 스폰에서 도보 도달 가능
    const waters = (champ.terrain ?? []).filter(t => t.kind === 'water').map(t => t.rect);
    const lakeMinX = Math.min(...waters.map(r => r.x));
    const lakeMaxX = Math.max(...waters.map(r => r.x + r.w));
    const lakeMinY = Math.min(...waters.map(r => r.y));
    const lakeMaxY = Math.max(...waters.map(r => r.y + r.h));
    const { reachedPoint } = reachabilityCheck(champ, CHAMPIONSHIP_SPAWN);
    expect(reachedPoint({ x: CHAMPIONSHIP_W / 2, y: lakeMinY - 10 }), '북쪽 호안').toBe(true);
    expect(reachedPoint({ x: lakeMinX - 10, y: (lakeMinY + lakeMaxY) / 2 }), '서쪽 호안').toBe(true);
    expect(reachedPoint({ x: lakeMaxX + 10, y: (lakeMinY + lakeMaxY) / 2 }), '동쪽 호안').toBe(true);
    expect(reachedPoint({ x: CHAMPIONSHIP_W / 2, y: lakeMaxY + 10 }), '남쪽 호안').toBe(true);
  });

  it('산타 오두막 문 leaveEventZone 트리거가 스폰과 겹치지 않고 도달 가능하며 안내 문구를 포함한다', () => {
    const champ = REGION_PACKS.championship;
    const leaveTrigger = champ.triggers.find(t => t.action === 'leaveEventZone');
    expect(leaveTrigger).toBeDefined();
    expect(leaveTrigger!.rect).toEqual({
      x: CHAMPIONSHIP_CABIN.x + CHAMPIONSHIP_CABIN.w / 2 - 10,
      y: CHAMPIONSHIP_CABIN.y + CHAMPIONSHIP_CABIN.h,
      w: 20,
      h: 8,
    });
    expect(inTrigger(CHAMPIONSHIP_SPAWN, leaveTrigger!.rect)).toBe(false);
    expect(champ.info.tips[0]).toBe(
      '이벤트 창에서 언제든 분지 호수로 들어오고 나갈 수 있고, 북쪽 산타 오두막 문으로도 나갈 수 있어요.',
    );

    const { reachedPoint } = reachabilityCheck(champ, CHAMPIONSHIP_SPAWN);
    const doorCenter = {
      x: leaveTrigger!.rect.x + leaveTrigger!.rect.w / 2,
      y: leaveTrigger!.rect.y + leaveTrigger!.rect.h / 2,
    };
    expect(reachedPoint(doorCenter), '산타 오두막 문 트리거').toBe(true);
  });

  it('canMove는 도보(walk) 지역의 map 지형에서 물을 막고 데크를 허용한다', () => {
    const map = compileMap(16, 16, {
      '.': { water: false, zone: 'championship' },
      '~': { water: true, style: 'river', zone: 'championship' },
    }, [
      '....',
      '.~~.',
      '.~~.',
      '....',
    ]);
    const walkMapPack: RegionPack = {
      ...REGION_PACKS.championship,
      bounds: mapBounds(map),
      map,
      terrain: undefined,
      decks: [{ rect: { x: 16, y: 16, w: 16, h: 16 }, style: 'pier' }],
      buildings: [],
      triggers: [],
      spawn: { x: 8, y: 8 },
    };
    expect(canMove(walkMapPack, 8, 8)).toBe(true);
    expect(canMove(walkMapPack, 40, 24)).toBe(false);
    expect(canMove(walkMapPack, 24, 24)).toBe(true);
    expect(zoneOf(walkMapPack, 8, 8)).toBe('championship');
  });
});
