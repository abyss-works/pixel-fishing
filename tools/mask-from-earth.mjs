#!/usr/bin/env node
// 지형 마스크 생성기 — Natural Earth 벤더 지형을 지역 설정대로 래스터라이즈해
// TypeScript 모듈로 내보낸다.
//
// 사용법: node tools/mask-from-earth.mjs <configs/<id>.json 경로|inline-json> [--out <파일.ts>]
//   --out 없으면 rows만 stdout에 찍는다. 생성 결과를 눈으로 확인한다.
//
// 설정 스키마:
//   id            산출 식별자(헤더/로그용)
//   extends       (선택) 부모 설정 — zones·openZones·islands·iceBoxes·glaciers를 물려받는다
//                 (부모 먼저 → 자식이 나중 = 자식 스탬프 우선). anchors는 상속하지 않는다 —
//                 지형 검증은 각 설정의 해상도에서 성립하는 값이라 재사용하면 오탐난다.
//   replaceGlaciers (선택) true면 부모의 glaciers를 상속하지 않고 자식 것만 쓴다(저해상도 자식용).
//   geo           벤더 링 배열 JSON 입력
//   cell          { w, h }  셀 픽셀(비등방 — 종횡비 보정용)
//   grid          { cols, rows }
//   window        { lonMin, lonMax, latMin, latMax }  경위도 창(단일 근원)
//   zones[]       { ch, name, lon, lat, rx, ry }  타원 특화 수역(육지 우선, 나중 항목 우선)
//   openZones[]   { ch, lonMin, lonMax, latMin, latMax }  열린 바다 구역 — **맨물('.'=기본 물)만**
//                 지정 문자로 바꾼다(오픈월드 구역 경계 인코딩용). 배열 순서 = 나중 항목 우선,
//                 특화 수역·육지는 절대 덮지 않는다.
//   globalGrid    (선택) 전지구 고정 격자 { origin: { lon, lat }, cellsPerDeg: { lon, lat } }
//                 게임 픽셀 좌표의 원점(서북 모서리)과 해상도를 창과 무관하게 고정한다. 창의 서북 모서리는
//                 원점에서 정수 칸 떨어져야 하고, 창의 해상도는 cellsPerDeg와 같아야 한다 — 아니면 생성 중단.
//                 없으면 창의 서북 모서리가 원점이다(오프셋 0).
//   islands[]     { name, lon, lat }  벤더 데이터에 칸 단위로 잡히지 않는 작은 섬 — 경위도가 속한 칸 하나를 육지로 찍는다
//                 (섬은 칸 한 개가 최소 단위다). 특화 수역 스탬프 전에 찍으므로 수역 타원이 섬을 둘러싼다.
//   iceBoxes[]    { lonMin, lonMax, latMin, latMax }  빙하·만년설 상자 — 상자 안의 기존 육지를 얼음 육지('i')로
//                 바꾼다. 이동 판정·특화 수역 스탬프·앵커 검증은 'i'를 육지와 같게 본다.
//   glaciers[]    { lonMin, lonMax, latMin, latMax }  작은 빙하 패치 — 상자 안의 기존 육지(L/i)를 빙하('G')로
//                 바꾼다. 이동 판정은 육지와 같고 렌더러만 얼음과 다른 팔레트로 찍는다.
//   anchors{}     이름 → { lon, lat, dx?, dy?, terrain?: 'land'|'water', facing? }
//                 경위도 → 원점 기준 게임 픽셀 선형 투영 후 dx/dy(px) 오프셋. terrain 검증 실패 시 생성 중단.
//
// 철칙: 이 도구와 configs가 지형의 단일 근원이다. 런타임은 generated 모듈만 읽고
// 손으로 좌표를 찍지 않는다. 앵커를 하드코딩하지 않는다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
const outFile = outIdx >= 0 ? argv.splice(outIdx, 2)[1] : null;
const src = argv[0];
if (!src) {
  console.error('사용법: node tools/mask-from-earth.mjs <configs/<id>.json|inline-json> [--out 파일.ts]');
  process.exit(2);
}

const readJson = p => JSON.parse(readFileSync(resolve(p), 'utf8').replace(/^\uFEFF/, ''));
const cfg = src.startsWith('{') ? JSON.parse(src) : readJson(src);
if (cfg.extends) {
  if (src.startsWith('{')) { console.error('[inline] extends는 파일 설정에서만 지원한다'); process.exit(2); }
  const base = readJson(cfg.extends);
  for (const key of ['zones', 'openZones', 'islands', 'iceBoxes', 'glaciers']) {
    if (key === 'glaciers' && cfg.replaceGlaciers) continue;
    cfg[key] = [...(base[key] ?? []), ...(cfg[key] ?? [])];
  }
}

const { id = '(inline)', geo, zones = [], openZones = [], islands = [], iceBoxes = [], glaciers = [], anchors = {} } = cfg;
const cellW = cfg.cell?.w ?? 8;
const cellH = cfg.cell?.h ?? 11;
const cols = cfg.grid?.cols;
const rows = cfg.grid?.rows;
const win = cfg.window;
if (!geo || !cols || !rows || !win ||
    [win.lonMin, win.lonMax, win.latMin, win.latMax].some(v => typeof v !== 'number')) {
  console.error(`[${id}] 설정 누락: geo, grid.cols/rows, window.lonMin/lonMax/latMin/latMax`);
  process.exit(2);
}

const LAND = 'L';
const ICE = 'i';
const GLACIER = 'G';
/** 육지 판정 — 얼음 육지(i)·빙하(G)도 이동 불가 육지와 같다 */
const isLandCh = (ch) => ch === LAND || ch === ICE || ch === GLACIER;
const W = cols * cellW, H = rows * cellH;
const warns = [];

// --- 0. 좌표계: 전지구 고정 원점 + 창의 칸 오프셋 ---
// globalGrid가 없으면 창의 서북 모서리가 원점이고 해상도는 창에서 파생한다(오프셋 0).
const gg = cfg.globalGrid;
const cpd = gg ? gg.cellsPerDeg : { lon: cols / (win.lonMax - win.lonMin), lat: rows / (win.latMax - win.latMin) };
const origin = gg ? gg.origin : { lon: win.lonMin, lat: win.latMax };
if (gg && ![cpd.lon, cpd.lat, origin.lon, origin.lat].every(v => typeof v === 'number')) {
  console.error(`[${id}] 설정 누락: globalGrid.origin.lon/lat, globalGrid.cellsPerDeg.lon/lat`);
  process.exit(2);
}
const dLon = gg ? 1 / cpd.lon : (win.lonMax - win.lonMin) / cols; // °/열
const dLat = gg ? 1 / cpd.lat : (win.latMax - win.latMin) / rows; // °/행
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
if (!near(cols / (win.lonMax - win.lonMin), cpd.lon) || !near(rows / (win.latMax - win.latMin), cpd.lat)) {
  console.error(`[${id}] 창의 격자 해상도(${cols / (win.lonMax - win.lonMin)}열/°, ${rows / (win.latMax - win.latMin)}행/°)가 전지구 격자(${cpd.lon}열/°, ${cpd.lat}행/°)와 다르다`);
  process.exit(2);
}
const offColF = (win.lonMin - origin.lon) * cpd.lon;
const offRowF = (origin.lat - win.latMax) * cpd.lat;
if (offColF < -1e-6 || offRowF < -1e-6 || Math.abs(offColF - Math.round(offColF)) > 1e-6 ||
    Math.abs(offRowF - Math.round(offRowF)) > 1e-6) {
  console.error(`[${id}] 창의 서북 모서리가 원점에서 정수 칸 떨어진 자리가 아니다 (열 ${offColF}, 행 ${offRowF})`);
  process.exit(2);
}
const offCol = Math.round(offColF), offRow = Math.round(offRowF);
const globalCols = gg ? Math.round(360 * cpd.lon) : cols;
// 경위도 ↔ 창 안 (열, 행) 실수 좌표. 원점 기준이라 창이 바뀌어도 같은 경위도는 같은 전지구 칸에 떨어진다.
const colOf = lon => (lon - origin.lon) / dLon - offCol;
const rowOf = lat => (origin.lat - lat) / dLat - offRow;
const lonAt = c => origin.lon + (offCol + c) * dLon; // 열 c 서쪽 가장자리
const latAt = r => origin.lat - (offRow + r) * dLat; // 행 r 북쪽 가장자리

// --- 1. 육지 래스터 (짝수-홀수 레이캐스팅, 셀 중심 판정) ---
const landData = readJson(geo);
// 퇴화 링 필터 — 벤더 데이터(world-atlas land-50m)에는 전 경도를 가로지르는 수평 밴드 조각이
// 섞여 있다(예: lon -180..180, lat -16.54..-16.49, 4점). 이런 링은 한 행 전체를 육지로
// 오염시킨다 — 셀 중심이 밴드에 걸리면 바다가 통째로 막혀 지역이 분단된다. 실지형에
// "경도 90° 이상 × 위도 0.1° 이하" 모양은 없다.
// 날짜변경선 언랩 — 벤더 육지 링은 베링 해협 같은 곳에서 경도가 -180 ↔ +179로 360도 점프한다.
// 그대로 두면 레이캐스팅이 그 점프를 지도 전체를 가로지르는 가로 변으로 읽어 위도 한 줄을
// 육지로 채우고 추코트카 같은 반대편 땅을 물로 뒤집는다. 링 경도를 연속으로 펼쳐 두고,
// 셀 경도를 링 범위로 ±360 옮겨 판정한다(아래 래스터 루프).
const unwrapRing = (ring) => {
  const out = [[ring[0][0], ring[0][1]]];
  let prev = ring[0][0];
  for (let i = 1; i < ring.length; i++) {
    let lo = ring[i][0];
    const la = ring[i][1];
    while (lo - prev > 180) lo -= 360;
    while (lo - prev < -180) lo += 360;
    out.push([lo, la]);
    prev = lo;
  }
  return out;
};
const rings = [];
for (const ring of landData.rings) {
  let lo0 = Infinity, lo1 = -Infinity, la0 = Infinity, la1 = -Infinity;
  for (const [lo, la] of ring) {
    if (lo < lo0) lo0 = lo; if (lo > lo1) lo1 = lo;
    if (la < la0) la0 = la; if (la > la1) la1 = la;
  }
  if (lo1 - lo0 >= 90 && la1 - la0 <= 0.1) {
    warns.push(`퇴화 링 폐기 — lon ${lo0}..${lo1}, lat ${la0}..${la1} (${ring.length}점)`);
    continue;
  }
  rings.push(unwrapRing(ring));
}
const ch = Array.from({ length: rows }, () => Array(cols).fill('.'));
let landCells = 0;

const pointInRing = (lon, lat, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

for (const ring of rings) {
  // 링 bbox → 후보 셀 범위 선계산 (±180 언랩은 벤더 단계에서 끝난 상태)
  let lo0 = Infinity, lo1 = -Infinity, la0 = Infinity, la1 = -Infinity;
  for (const [lo, la] of ring) {
    if (lo < lo0) lo0 = lo; if (lo > lo1) lo1 = lo;
    if (la < la0) la0 = la; if (la > la1) la1 = la;
  }
  // 언랩한 링이 ±180 밖으로 나가면(날짜변경선을 넘는 대륙) 셀 경도를 ±360 옮겨 판정하므로
  // 후보 열은 전 경도로 잡는다. 그런 링은 소수라 비용이 작다.
  const wide = lo0 < -180 || lo1 > 180 || lo1 - lo0 > 360;
  const c0 = wide ? 0 : Math.max(0, Math.floor(colOf(lo0)));
  const c1 = wide ? cols - 1 : Math.min(cols - 1, Math.ceil(colOf(lo1)));
  const r0 = Math.max(0, Math.floor(rowOf(la1)));
  const r1 = Math.min(rows - 1, Math.ceil(rowOf(la0)));
  if (c0 > c1 || r0 > r1) continue;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (ch[r][c] === LAND) continue;
      let lon = lonAt(c + 0.5);
      const lat = latAt(r + 0.5);
      // 언랩된 링 범위 밖이면 셀 경도를 ±360 옮겨 날짜변경선 건너편을 같은 링으로 판정한다
      if (lon < lo0) lon += 360;
      else if (lon > lo1) lon -= 360;
      if (pointInRing(lon, lat, ring)) { ch[r][c] = LAND; landCells++; }
    }
  }
}

// --- 1.5. 작은 섬 스탬프 (칸 하나) ---
const islandCells = [];
for (const isl of islands) {
  if (typeof isl.lon !== 'number' || typeof isl.lat !== 'number') {
    console.error(`[${id}] 잘못된 island: ${JSON.stringify(isl)}`);
    process.exit(2);
  }
  const c = Math.floor(colOf(isl.lon)), r = Math.floor(rowOf(isl.lat));
  if (c < 0 || r < 0 || c >= cols || r >= rows) { warns.push(`island '${isl.name ?? ''}' 가 격자 밖이다`); continue; }
  if (ch[r][c] !== LAND) { ch[r][c] = LAND; landCells++; }
  islandCells.push({ name: isl.name ?? '', c, r });
}

// --- 1.6. 빙하·만년설 스탬프 (상자 안의 기존 육지를 i로) ---
let iceCells = 0;
for (const box of iceBoxes) {
  if (![box.lonMin, box.lonMax, box.latMin, box.latMax].every(v => typeof v === 'number')) {
    console.error(`[${id}] 잘못된 iceBox: ${JSON.stringify(box)}`);
    process.exit(2);
  }
  let n = 0;
  const c0 = Math.max(0, Math.ceil(colOf(box.lonMin) - 0.5));
  const c1 = Math.min(cols - 1, Math.floor(colOf(box.lonMax) - 0.5));
  const r0 = Math.max(0, Math.ceil(rowOf(box.latMax) - 0.5));
  const r1 = Math.min(rows - 1, Math.floor(rowOf(box.latMin) - 0.5));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (ch[r][c] !== LAND) continue;
      ch[r][c] = ICE; n++; iceCells++;
    }
  }
  if (!n) warns.push(`iceBox '${box.lonMin}..${box.lonMax}E, ${box.latMin}..${box.latMax}N' 가 육지를 한 칸도 덮지 않았다`);
}

// --- 1.7. 빙하 패치 스탬프 (상자 안의 기존 육지 L/i를 G로) ---
let glacierCells = 0;
for (const box of glaciers) {
  if (![box.lonMin, box.lonMax, box.latMin, box.latMax].every(v => typeof v === 'number')) {
    console.error(`[${id}] 잘못된 glacier: ${JSON.stringify(box)}`);
    process.exit(2);
  }
  let n = 0;
  const c0 = Math.max(0, Math.ceil(colOf(box.lonMin) - 0.5));
  const c1 = Math.min(cols - 1, Math.floor(colOf(box.lonMax) - 0.5));
  const r0 = Math.max(0, Math.ceil(rowOf(box.latMax) - 0.5));
  const r1 = Math.min(rows - 1, Math.floor(rowOf(box.latMin) - 0.5));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (!isLandCh(ch[r][c])) continue;
      ch[r][c] = GLACIER; n++; glacierCells++;
    }
  }
  if (!n) warns.push(`glacier '${box.lonMin}..${box.lonMax}E, ${box.latMin}..${box.latMax}N' 가 육지를 한 칸도 덮지 않았다`);
}

// --- 2. 특화 수역 스탬프 (육지 우선, 나중 항목 우선) ---
for (const z of zones) {
  if (!z.ch || z.ch === LAND || typeof z.lon !== 'number' || typeof z.lat !== 'number' ||
      !z.rx || !z.ry) {
    console.error(`[${id}] 잘못된 zone: ${JSON.stringify(z)}`);
    process.exit(2);
  }
  let n = 0;
  const rc = Math.ceil(z.ry / dLat), cc = Math.ceil(z.rx / dLon);
  const zr0 = Math.max(0, Math.round(rowOf(z.lat)) - rc);
  const zr1 = Math.min(rows - 1, Math.round(rowOf(z.lat)) + rc);
  const zc0 = Math.max(0, Math.round(colOf(z.lon)) - cc);
  const zc1 = Math.min(cols - 1, Math.round(colOf(z.lon)) + cc);
  for (let r = zr0; r <= zr1; r++) {
    for (let c = zc0; c <= zc1; c++) {
      if (isLandCh(ch[r][c])) continue;
      const dLo = (lonAt(c + 0.5) - z.lon) / z.rx;
      const dLa = (z.lat - latAt(r + 0.5)) / z.ry;
      if (dLo * dLo + dLa * dLa <= 1) { ch[r][c] = z.ch; n++; }
    }
  }
  if (!n) warns.push(`zone '${z.ch}'(${z.name ?? ''}) 가 한 칸도 찍히지 않았다`);
}

// --- 2.5. 열린 바다 구역 스탬프 (맨물만 — 육지·특화 수역 보존, 나중 항목 우선) ---
const OZ = '.'; // 스탬프 대상 = 아무 정의도 안 받은 기본 물
for (const oz of openZones) {
  if (!oz.ch || oz.ch === OZ || isLandCh(oz.ch) ||
      ![oz.lonMin, oz.lonMax, oz.latMin, oz.latMax].every(v => typeof v === 'number')) {
    console.error(`[${id}] 잘못된 openZone: ${JSON.stringify(oz)}`);
    process.exit(2);
  }
  let n = 0;
  const c0 = Math.max(0, Math.ceil(colOf(oz.lonMin) - 0.5));
  const c1 = Math.min(cols - 1, Math.floor(colOf(oz.lonMax) - 0.5));
  const r0 = Math.max(0, Math.ceil(rowOf(oz.latMax) - 0.5));
  const r1 = Math.min(rows - 1, Math.floor(rowOf(oz.latMin) - 0.5));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (ch[r][c] !== OZ) continue; // 육지·특화 수역·선찍은 구역 보존
      ch[r][c] = oz.ch; n++;
    }
  }
  if (!n) warns.push(`openZone '${oz.ch}' (${oz.lonMin}..${oz.lonMax}E, ${oz.latMin}..${oz.latMax}N) 가 한 칸도 찍히지 않았다`);
}

// --- 3. 앵커 투영 + 지형 검증 (하드코딩 좌표의 대체재 — 경위도가 단일 근원) ---
const project = a => ({
  x: Math.round((a.lon - origin.lon) * cpd.lon * cellW + (a.dx ?? 0)),
  y: Math.round((origin.lat - a.lat) * cpd.lat * cellH + (a.dy ?? 0)),
});
const errors = [];
const projected = {};
for (const [name, a] of Object.entries(anchors)) {
  if (typeof a.lon !== 'number' || typeof a.lat !== 'number') {
    errors.push(`앵커 ${name}: lon/lat 숫자 필요`); continue;
  }
  if (a.facing !== undefined && !['north', 'south', 'east', 'west'].includes(a.facing)) {
    errors.push(`앵커 ${name}: facing은 north, south, east, west 중 하나여야 한다 (받은 값: ${JSON.stringify(a.facing)})`); continue;
  }
  const p = project(a);
  projected[name] = a.facing ? { ...p, facing: a.facing } : p;
  const cc = Math.floor(p.x / cellW) - offCol, rr = Math.floor(p.y / cellH) - offRow;
  if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) {
    errors.push(`앵커 ${name}: (${p.x},${p.y}) 가 격자 밖`); continue;
  }
  const cur = ch[rr][cc];
  if (a.terrain === 'land' && !isLandCh(cur)) {
    errors.push(`앵커 ${name}: (${p.x},${p.y}) 육지여야 하는데 '${cur}' — lon/lat/dx/dy 조정 필요`);
  } else if (a.terrain === 'water' && isLandCh(cur)) {
    errors.push(`앵커 ${name}: (${p.x},${p.y}) 물이어야 하는데 육지 — lon/lat/dx/dy 조정 필요`);
  }
}

// --- 4. 종횡비 정합 리포트 (경고만 — 게임 판단은 사람 몫) ---
const pxPerDegLon = W / (win.lonMax - win.lonMin);
const pxPerDegLat = H / (win.latMax - win.latMin);
const midLat = (win.latMax + win.latMin) / 2;
const idealRatio = 1 / Math.cos(midLat * Math.PI / 180);
const ratio = (pxPerDegLat / pxPerDegLon) / idealRatio;

console.error(`[${id}] 격자 ${cols}x${rows}셀(${W}x${H}px) · 창 lon ${win.lonMin}..${win.lonMax} lat ${win.latMin}..${win.latMax} · 육지 ${landCells}칸(얼음 ${iceCells}칸, 빙하 ${glacierCells}칸)`);
console.error(`[${id}] 종횡비 px/°경=${pxPerDegLon.toFixed(1)} px/°위=${pxPerDegLat.toFixed(1)} · 위도 ${midLat}° 기준 이상비 대비 ${(ratio * 100).toFixed(0)}%${Math.abs(ratio - 1) > 0.12 ? '  ⚠ 12% 초과 권장 이탈' : ''}`);
for (const i of islandCells) {
  console.error(`[${id}] 섬 ${i.name} = 격자 (열 ${i.c}, 행 ${i.r}), 게임 좌표 (${(i.c + offCol) * cellW},${(i.r + offRow) * cellH})`);
}
for (const [name, p] of Object.entries(projected)) {
  console.error(`[${id}] 앵커 ${name} = (${p.x},${p.y})${anchors[name].terrain ? `[${anchors[name].terrain}]` : ''}`);
}

if (!outFile) {
  // 눈 확인 모드는 검증 실패와 무관하게 rows부터 보여준다 (좌표 조정 루프용)
  console.log(ch.map(r => r.join('')).join('\n'));
  warns.forEach(w => console.warn(`⚠ ${w}`));
  for (const e of errors) console.error(`[${id}] 오류: ${e}`);
  process.exit(errors.length ? 1 : 0);
}
if (errors.length) {
  for (const e of errors) console.error(`[${id}] 오류: ${e}`);
  process.exit(1);
}

// --- 5. 내보내기 ---
const rowsTs = ch.map(r => `  '${r.join('')}',`).join('\n');
const anchorsTs = Object.entries(projected)
  .map(([name, p]) => `  ${safeIdent(name)}: { x: ${p.x}, y: ${p.y}${p.facing ? `, facing: '${p.facing}'` : ''} },`)
  .join('\n');

const relCfg = src.startsWith('{') ? '(inline)' : src.replaceAll('\\', '/');
const module_ = `// AUTO-GENERATED — 생성 도구 산출물. 손편집 금지.
// 재생성: node tools/mask-from-earth.mjs ${relCfg} --out ${outFile.replaceAll('\\', '/')}
// 출처: ${landData.source}
export const CELL_W = ${cellW};
export const CELL_H = ${cellH};
export const WINDOW: { lonMin: number; lonMax: number; latMin: number; latMax: number } =
  { lonMin: ${win.lonMin}, lonMax: ${win.lonMax}, latMin: ${win.latMin}, latMax: ${win.latMax} };
// 게임 픽셀 좌표계 — 원점(서북 모서리)의 경위도, 열·행당 해상도, 창의 서북 모서리가 원점에서 떨어진 칸 수,
// 전지구 격자의 열 수(칸 인덱스 = 행 * GLOBAL_COLS + 열). 앵커는 이 좌표계의 픽셀이다.
export const ORIGIN: { lon: number; lat: number } = { lon: ${origin.lon}, lat: ${origin.lat} };
export const CELLS_PER_DEG: { lon: number; lat: number } = { lon: ${cpd.lon}, lat: ${cpd.lat} };
export const GRID_OFFSET: { col: number; row: number } = { col: ${offCol}, row: ${offRow} };
export const GLOBAL_COLS = ${globalCols};
export const COLS = ${cols};
export const ROWS = ${rows};
export const MASK_ROWS: string[] = [
${rowsTs}
];
export const ANCHORS: Record<string, { x: number; y: number; facing?: string }> = {
${anchorsTs}
};
`;

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, module_);
console.error(`[${id}] → ${outFile} 기록 완료 (${cols * rows}셀, 앵커 ${Object.keys(projected).length}개)`);
warns.forEach(w => console.warn(`⚠ ${w}`));

function safeIdent(name) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : `'${name}'`;
}
