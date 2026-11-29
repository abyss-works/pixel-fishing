// 지형 마스크 컴파일러 — 문자 격자(rows)를 격자 판정용 코드 배열로 바꾼다.
// "작성은 ASCII, 판정은 격자 조회, 렌더는 픽셀" — 저작 편의와 실행 구조를 분리하는 유일한 층.
// 셀은 비등방(cellW×cellH): 세로 배율로 지형 종횡비를 조정한다(기본 1:1, 항해 지역 8×11).
import type { CompiledMap, MapCellDef, Point, Rect, SnowField } from './types';

/** 격자(창)가 전지구 격자 안에서 놓인 자리 — 생성 마스크가 싣는 값이다 */
export interface GridPlacement { colOffset: number; rowOffset: number; globalCols: number }

/** placement를 생략하면 격자의 서북 모서리가 원점이다(전지구 격자를 쓰지 않는 마스크).
 *  snow를 주면 렌더러가 셀의 경위도에 따라 눈 패치를 찍는다(경위도 정보가 있는 지형 마스크용). */
export function compileMap(
  cellW: number,
  cellH: number,
  legend: Record<string, MapCellDef>,
  rows: string[],
  placement?: GridPlacement,
  snow?: SnowField,
): CompiledMap {
  const cols = rows[0]?.length ?? 0;
  const codes = new Uint8Array(cols * rows.length);
  const palette: (MapCellDef | undefined)[] = [];
  const indexOf = new Map<string, number>();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (row.length !== cols) throw Error(`마스크 ${r}행 길이 ${row.length} ≠ ${cols}`);
    for (let c = 0; c < cols; c++) {
      const ch = row[c];
      let i = indexOf.get(ch);
      if (i === undefined) {
        const def = legend[ch];
        if (!def) throw Error(`마스크 ${r}:${c} 알 수 없는 문자 '${ch}'`);
        i = palette.length; // 코드 = palette 인덱스 (0부터 — 모든 칸에 문자가 있으니 예약 슬롯 불필요)
        palette.push(def);
        indexOf.set(ch, i);
      }
      codes[r * cols + c] = i;
    }
  }
  const { colOffset, rowOffset, globalCols } = placement ?? { colOffset: 0, rowOffset: 0, globalCols: cols };
  return {
    cellW, cellH, cols, rows: rows.length, codes, palette,
    colOffset, rowOffset, globalCols, originX: colOffset * cellW, originY: rowOffset * cellH,
    ...(snow ? { snow } : {}),
  };
}

/** 격자(창)가 차지하는 게임 좌표 영역 */
export function mapBounds(map: CompiledMap): Rect {
  return { x: map.originX, y: map.originY, w: map.cols * map.cellW, h: map.rows * map.cellH };
}

/** 게임 좌표 → 격자 안 (열, 행). 격자 밖이면 null */
export function localCell(map: CompiledMap, x: number, y: number): { c: number; r: number } | null {
  const c = Math.floor((x - map.originX) / map.cellW), r = Math.floor((y - map.originY) / map.cellH);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return null;
  return { c, r };
}

/** 게임 좌표 → 셀 정의 (격자 밖이면 undefined) */
export function cellDefAt(map: CompiledMap, x: number, y: number): MapCellDef | undefined {
  const cell = localCell(map, x, y);
  return cell ? map.palette[map.codes[cell.r * map.cols + cell.c]] : undefined;
}

/** 격자 안 (열, 행) → 전지구 칸 인덱스. 창이 바뀌어도 같은 칸은 같은 인덱스다 */
export function cellIndex(map: CompiledMap, c: number, r: number): number {
  return (r + map.rowOffset) * map.globalCols + c + map.colOffset;
}

/** 전지구 칸 인덱스 → 칸 중앙의 게임 좌표. 세로는 11px라 반 칸을 내림해 정수 좌표를 유지한다 */
export function indexCenter(map: CompiledMap, idx: number): Point {
  const col = idx % map.globalCols, row = (idx - col) / map.globalCols;
  return { x: col * map.cellW + Math.floor(map.cellW / 2), y: row * map.cellH + Math.floor(map.cellH / 2) };
}

/** 수역 라벨 앵커 파생 — 같은 label을 가진 셀 군집의 bbox 상단 중앙.
 *  마스크 재생성/수역 이동 시 라벨이 자동 추적한다 (하드코딩 금지 규칙).
 *  지도 전체(세계지도 50만 셀)를 훑으므로 지도 객체별로 한 번만 계산해 WeakMap에 둔다 —
 *  프레임마다 부르는 동적 오버레이도 같은 배열을 받는다(지도 교체 시 자동 폐기). */
const LABEL_ANCHOR_CACHE = new WeakMap<CompiledMap, { text: string; x: number; y: number }[]>();
export function zoneLabelAnchors(map: CompiledMap): { text: string; x: number; y: number }[] {
  const cached = LABEL_ANCHOR_CACHE.get(map);
  if (cached) return cached;
  const boxes = new Map<number, { x0: number; x1: number; r0: number }>();
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      const code = map.codes[r * map.cols + c];
      const def = map.palette[code];
      if (!def?.label) continue;
      const b = boxes.get(code);
      if (b) { b.x0 = Math.min(b.x0, c); b.x1 = Math.max(b.x1, c); b.r0 = Math.min(b.r0, r); }
      else boxes.set(code, { x0: c, x1: c, r0: r });
    }
  }
  const anchors = [...boxes.entries()].map(([code, b]) => ({
    text: map.palette[code]?.label ?? '',
    x: map.originX + ((b.x0 + b.x1 + 1) / 2) * map.cellW,
    y: map.originY + b.r0 * map.cellH,
  }));
  LABEL_ANCHOR_CACHE.set(map, anchors);
  return anchors;
}

/** 지리 창과 격자 크기에서 눈 설정을 파생한다 — 월드·지구 마스크가 같은 식을 쓴다.
 *  opacity를 주면 그 마스크의 눈만 옅게 찍는다(지구 마스크는 지도 가독성을 위해 옅게). */
export function snowFieldOf(
  win: { lonMin: number; lonMax: number; latMin: number; latMax: number },
  rows: number,
  cols: number,
  opacity?: number,
): SnowField {
  return {
    latTop: win.latMax,
    latPerRow: (win.latMax - win.latMin) / rows,
    lonLeft: win.lonMin,
    lonPerCol: (win.lonMax - win.lonMin) / cols,
    snowGrid: { ...SNOW_GRID },
    ...(opacity !== undefined ? { opacity } : {}),
  };
}

/** 눈 공통 격자 — 세계지도 셀(0.5°×0.688°) 이상. 필드 2×2 셀이 이 한 칸에 들어간다 */
export const SNOW_ORIGIN = { lon: -180, lat: 85.0344827586207 };
export const SNOW_GRID = { lon: 0.5, lat: 2 / 2.9 };

const SNOW_HASH_A = 374761393, SNOW_HASH_B = 668265263;
const hashCell = (x: number, y: number): number => {
  let h = Math.imul(x, SNOW_HASH_A) + Math.imul(y, SNOW_HASH_B);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** 기본 눈 전이 구간 — 필드·미니맵·세계지도가 같은 기본값을 공유한다 */
export const SNOW_FROM_LAT = 58, SNOW_TO_LAT = 63;

/** 눈 확률 — 58N 미만 0, 58N부터 63N까지 단조 증가해 63N에서 0.98에 닿는 smoothstep.
 *  북극(63~85N)과 그 아래 북유럽·캐나다·러시아 북부까지 넓게 덮이고, 애매 구간은 58~63N의 5° 하나뿐이다. */
export function snowProbability(lat: number, snow: SnowField): number {
  const from = snow.fromLat ?? SNOW_FROM_LAT, to = snow.toLat ?? SNOW_TO_LAT;
  if (lat <= from) return 0;
  const t = Math.min(1, (lat - from) / Math.max(1e-6, to - from));
  return Math.min(0.98, t * t * (3 - 2 * t));
}

/** 공통 경위도 격자의 칸 — 원점 기준 내림이라 지도 해상도와 무관하게 같은 지점은 같은 칸이다 */
export function snowGridCell(lon: number, lat: number, snow: SnowField): { x: number; y: number } {
  const g = snow.snowGrid ?? SNOW_GRID;
  return {
    x: Math.floor((lon - SNOW_ORIGIN.lon) / g.lon),
    y: Math.floor((SNOW_ORIGIN.lat - lat) / g.lat),
  };
}

/** 한 지점에 눈이 있는가 — 필드·미니맵·세계지도가 같은 함수를 쓴다.
 *  눈 여부는 공통 격자 칸이 정한다(칸 중심 위도의 확률과 칸 해시). 그래서 같은 칸에 속한
 *  지도 해상도의 셀은 모두 같은 답을 얻고, 58N 미만은 확률 구간 밖이라 눈이 없다. */
export function snowAt(lon: number, lat: number, snow: SnowField): boolean {
  const from = snow.fromLat ?? SNOW_FROM_LAT;
  if (lat <= from) return false;
  const g = snow.snowGrid ?? SNOW_GRID;
  const { x, y } = snowGridCell(lon, lat, snow);
  const cellLat = SNOW_ORIGIN.lat - (y + 0.5) * g.lat;
  return hashCell(x, y) < snowProbability(cellLat, snow);
}
