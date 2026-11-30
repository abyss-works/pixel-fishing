// 어군 배치 — 지역별 "지금의 어군" 단일 출처.
// 마을(연못·강)은 고정 어군이고, 대양은 날짜 시드로 절차 배치한다.
// 생성은 순수 함수다: 같은 날짜 문자열이면 어느 기기에서 계산해도 같은 배치가 나온다.
// 날짜(시드)는 boot 결과로 서버가 정하고 기능 계층이 세션 동안 보관한다 — 여기서는 모른다.
import type { SpotId } from '../content/spots';
import { ZONES, zoneGroup, zoneOfSpot } from '../content/zones';
import type { ZoneId } from '../content/zones';
import type { Point, RegionId, Rect, School } from './types';
import { HARBORS, WORLD, WORLD_MAP } from './regions/world';
import { V_SCHOOLS } from './regions/village';
import { CHAMPIONSHIP_SCHOOLS } from './regions/championship';
import { cellIndex, indexCenter, localCell } from './mask';
import { canMove } from './engine';

/** 해역별 어군 개수 범위 — 일반 해역(최상위 존의 스팟)과 특수 해역(하위 존의 스팟) */
export const GENERAL_SCHOOLS = { min: 7, max: 8 } as const;
export const SPECIAL_SCHOOLS = { min: 1, max: 2 } as const;

/** 어군 사이 최소 간격(px) = 캐스팅 판정 반경(CAST_RANGE 48)의 2.5배.
 *  두 어군이 한 캐스팅 반경에 함께 들어오지 않고(2배 초과), 마커 24px가 겹쳐 보이지 않는다.
 *  밸런스 상수를 여기서 import하면 층서(rules → world)가 뒤집히므로 값을 두고 테스트가 대조한다.
 *  항구 앞(스폰·접안 트리거) 여유로도 같은 값을 쓴다 — 접안 직후 바로 캐스팅되지 않게. */
export const SCHOOL_MIN_GAP = 120;

/** 날짜변경선(동서 원통의 이음새) 양쪽 각 120px — 경도 3.75°.
 *  낚시 사거리(CAST_RANGE 48px)의 2.5배라, 경계에 플레이어가 있어도 반대편 어군과의 최단
 *  거리가 120px 이상이다. 즉 경계를 걸친 낚싯줄·점프 쌍이 아예 생기지 않는다.
 *  SCHOOL_MIN_GAP과 같은 값이라 경계 밖 첫 어군의 간격 규칙과도 일관된다. */
export const SEAM_SCHOOL_DEAD_ZONE = 120;

/** 일반 해역 첫 어군의 대응 항구 출항점 기준 근접 반경(px) */
export const HARBOR_NEARBY_RANGE = { min: SCHOOL_MIN_GAP, max: 220 } as const;

const NEARBY_HARBOR: Partial<Record<SpotId, Point>> = {
  sea: HARBORS.harbor.departure,
  indian: HARBORS.colombo.departure,
  mozstrait: HARBORS.toamasina.departure,
  // 특수 해역에도 근접 링을 적용한다 — 넓은 폴리냐에서 니올레순항 앞 첫 어군을 찾기 쉽게
  svalbard: HARBORS.nyalesund.departure,
};

export function schoolsOf(region: RegionId, day: string): School[] {
  if (region === 'village') return V_SCHOOLS;
  if (region === 'championship') return CHAMPIONSHIP_SCHOOLS;
  return worldSchools(day);
}

// ---------- 시드 난수 — 문자열 해시(FNV-1a) → mulberry32 ----------

function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 후보 칸 — 날짜와 무관한 지형 파생(1회 계산) ----------

/** 존별 후보 칸 인덱스(전지구 격자 기준 — 창이 바뀌어도 같은 칸은 같은 인덱스). 조건: 그 존의 물 칸 · 스폰에서 바다로 닿음 ·
 *  8방향 이웃에 육지 없음 · 항구 앞 여유 밖 · 건물 밖 · 통행 가능 */
let candidateCache: Map<ZoneId, number[]> | null = null;

function candidatesByZone(): Map<ZoneId, number[]> {
  if (candidateCache) return candidateCache;
  const map = WORLD_MAP;
  const { cols, rows } = map;
  const defAt = (c: number, r: number) =>
    c < 0 || r < 0 || c >= cols || r >= rows ? undefined : map.palette[map.codes[r * cols + c]];

  // 스폰에서 4방향 BFS — 물 칸만 통과. 내륙 호수처럼 바다와 끊긴 물을 제외한다.
  const reachable = new Uint8Array(cols * rows);
  const start = localCell(map, WORLD.spawn.x, WORLD.spawn.y);
  if (!start) throw Error('출발점이 항해 창 밖이다');
  const queue: number[] = [start.r * cols + start.c];
  reachable[queue[0]] = 1;
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    const c = idx % cols, r = (idx - c) / cols;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nc = c + dx, nr = r + dy;
      const def = defAt(nc, nr);
      if (!def?.water || def.closed) continue;
      const nidx = nr * cols + nc;
      if (reachable[nidx]) continue;
      reachable[nidx] = 1;
      queue.push(nidx);
    }
  }

  const nearLand = (c: number, r: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (defAt(c + dx, r + dy)?.land) return true;
      }
    }
    return false;
  };
  const distToRect = (x: number, y: number, rect: Rect): number => Math.hypot(
    Math.max(rect.x - x, 0, x - (rect.x + rect.w)),
    Math.max(rect.y - y, 0, y - (rect.y + rect.h)),
  );
  const nearHarbor = (x: number, y: number): boolean =>
    Math.hypot(x - WORLD.spawn.x, y - WORLD.spawn.y) < SCHOOL_MIN_GAP
    || WORLD.triggers.some(t => distToRect(x, y, t.rect) < SCHOOL_MIN_GAP)
    || WORLD.buildings.some(b => distToRect(x, y, b.rect) === 0);

  const out = new Map<ZoneId, number[]>();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const local = r * cols + c;
      const def = map.palette[map.codes[local]];
      if (!def?.water || !def.zone || !reachable[local] || nearLand(c, r)) continue;
      const idx = cellIndex(map, c, r);
      const { x, y } = indexCenter(map, idx);
      // 날짜변경선 양쪽 데드존 — 경계를 걸친 낚시 쌍을 없애려 여기서 후보를 빼 두면
      // 날짜 시드 배치·항구 앞 우선 배치·미니맵 점이 모두 자동으로 이 규칙을 따른다.
      if (x < SEAM_SCHOOL_DEAD_ZONE || x >= WORLD.bounds.w - SEAM_SCHOOL_DEAD_ZONE) continue;
      if (nearHarbor(x, y) || !canMove(WORLD, x, y)) continue; // 항구 앞·건물·통행 불가 칸 제외
      let list = out.get(def.zone);
      if (!list) out.set(def.zone, list = []);
      list.push(idx);
    }
  }
  candidateCache = out;
  return out;
}

/** 존의 어군 후보 칸(전지구 격자 인덱스) — 후보 수를 직접 확인하는 조회 뷰.
 *  배치 규칙(그 존 물·스폰에서 닿음·8방향 육지 없음·항구 여유·데스존·통행)을 그대로 쓴 캐시를 읽는다. */
export function candidateCellsOf(zone: ZoneId): readonly number[] {
  return candidatesByZone().get(zone) ?? [];
}

// ---------- 생성 ----------

/** 배치 순서 — 특수 해역(좁은 하위 존, 최소 1개 보장)을 먼저 놓고 일반 해역을 채운다.
 *  존 트리에서 파생하므로 스팟을 추가하면 자동으로 배치 대상이 된다. */
function placementOrder(): Array<{ spot: SpotId; min: number; max: number }> {
  const worldZones = ZONES.filter(z => zoneGroup(z.id) === 'world');
  const special = worldZones.filter(z => z.parent)
    .flatMap(z => z.spots.map(spot => ({ spot, ...SPECIAL_SCHOOLS })));
  const general = worldZones.filter(z => !z.parent)
    .flatMap(z => z.spots.map(spot => ({ spot, ...GENERAL_SCHOOLS })));
  return [...special, ...general];
}

/** 대양 어군 — 날짜 시드로 결정되는 순수 생성. 스팟마다 독립 난수 흐름을 쓰므로
 *  한 스팟의 후보가 바뀌어도 다른 스팟의 배치는 그대로다. 간격 조건을 끝내 못 채우면
 *  그 스팟은 놓은 만큼만 둔다(특수 해역은 첫 자리가 항상 성공해 1개가 보장된다). */
export function generateWorldSchools(day: string): School[] {
  const candidates = candidatesByZone();
  const placed: School[] = [];
  for (const { spot, min, max } of placementOrder()) {
    const zone = zoneOfSpot(spot);
    const pool = zone ? [...(candidates.get(zone) ?? [])] : [];
    const rng = mulberry32(hashSeed(`${day}/${spot}`));
    const count = min + Math.floor(rng() * (max - min + 1));
    const canPlace = (x: number, y: number): boolean =>
      !placed.some(s => Math.hypot(s.x - x, s.y - y) < SCHOOL_MIN_GAP);
    let n = 0;

    // 대응 항구가 있는 해역은 그 출항점 근접 링에서 자기 존 유효 후보 중 첫 어군 1개를 우선 고른다
    const departure = NEARBY_HARBOR[spot];
    if (departure && count > 0) {
      const nearPool = pool.filter(idx => {
        const { x, y } = indexCenter(WORLD_MAP, idx);
        const d = Math.hypot(x - departure.x, y - departure.y);
        return d >= HARBOR_NEARBY_RANGE.min && d <= HARBOR_NEARBY_RANGE.max && canPlace(x, y);
      });
      if (nearPool.length > 0) {
        const idx = nearPool[Math.floor(rng() * nearPool.length)];
        const { x, y } = indexCenter(WORLD_MAP, idx);
        placed.push({ id: `${spot}-${++n}`, spot, x, y });
      }
    }

    // Fisher–Yates 셔플 뒤 앞에서부터 간격 조건을 만족하는 칸을 고른다
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (const idx of pool) {
      if (n >= count) break;
      const { x, y } = indexCenter(WORLD_MAP, idx);
      if (!canPlace(x, y)) continue;
      placed.push({ id: `${spot}-${++n}`, spot, x, y });
    }
  }
  return placed;
}

// 날짜별 결과 캐시(1칸) — 프레임 루프·미니맵·지역 탭이 같은 배열을 공유한다
let dayCache: { day: string; schools: School[] } | null = null;

function worldSchools(day: string): School[] {
  if (dayCache?.day !== day) dayCache = { day, schools: generateWorldSchools(day) };
  return dayCache.schools;
}
