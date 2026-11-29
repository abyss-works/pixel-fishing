// 마스크 지형 페인터 — CompiledMap 격자를 픽셀 지형으로 찍는다 (작성은 ASCII, 결과는 픽셀).
// 셀은 비등방(sw×sh) — 세로 배율은 map.cellH가 결정하고 여기는 반영만 한다.
// 연출: 바다 수직 그라데이션(북 밝음→남 어둠) · 연안 얕은 물 rim · 해안 모래 디더링 ·
// 특화 수역 내부 텍스처(홀 내벽 음영·녹 얼룩·산호 모틀) · 수역 라벨 자동 배치(label 파생).
import { R, label } from '../common.js';
import type { Ctx } from '../common.js';
import { WATER_STYLE } from '../styles.js';
import type { CompiledMap, MapCellDef, Rect } from '../../../world/types';
import { snowAt, snowProbability, zoneLabelAnchors } from '../../../world/mask';

const LAND = '#74c69d', LAND_HI = '#8fd6b0', SAND = '#e9c46a', SPECK = '#2d6a4f';
// 빙하·만년설 팔레트 — 육지 landStyle 'ice'. 이동 판정은 육지와 같고 색만 다르다
const ICE = '#dfe9ef', ICE_HI = '#f4f9fc', ICE_SAND = '#c7d8e2', ICE_SPECK = '#9fb3c0';
// 빙하 패치 팔레트 — 육지 landStyle 'glacier'. 얼음(i)보다 희고 푸른 균열·그늘로 구분한다
const GLACIER = '#eef8fd', GLACIER_HI = '#ffffff', GLACIER_SAND = '#a9c7dc';
const GLACIER_CRACK = 'rgba(79,145,190,0.55)', GLACIER_SHADE = 'rgba(143,188,216,0.5)';
// 눈 — 위도 전이 확률로 셀마다 듬성듬성 찍는다(하드 경계 없음)
const SNOW = 'rgba(255,255,255,0.92)', SNOW_SHADE = 'rgba(214,232,244,0.8)';
const FAINT = 'rgba(242,247,251,0.5)';

// 흑백 톤 — toneRect 밖(미개척 세계). 무채색이되 물/육지의 명도 차는 유지해 해안선이 읽히게.
// 세계지도(atlas)가 구현 영역만 컬러로 비추는 "아직 가지 않은 바다" 연출용이다.
const MONO_WATER_TOP: RGB = [86, 94, 102], MONO_WATER_BOT: RGB = [36, 41, 48];
const MONO_LAND = '#7e8882', MONO_LAND_HI = '#949e98', MONO_SAND = '#a8b0ac', MONO_SPECK = '#4c554f';

// 라벨 앵커는 world/mask의 WeakMap 캐시가 지도 객체당 한 번만 계산한다(병합 바다 105k셀,
// 세계지도 505k셀) — 여기서 따로 캐시하지 않는다.

type RGB = readonly [number, number, number];
const rgbOf = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** 두 색 사이 선형 보간 — 수심 그라데이션용 */
const mix = (a: RGB, b: RGB, t: number): string =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;

// 스타일별 수면(밝은 쪽)과 싱연(어두운 쪽) 색 쌍 — 토큰 값에서 파생
const GRAD = new Map<string, { top: RGB; bot: RGB }>();
function seaTones(style: keyof typeof WATER_STYLE) {
  let g = GRAD.get(style);
  if (!g) {
    const c = rgbOf(WATER_STYLE[style].fill);
    g = {
      top: [
        Math.min(c[0] + 34, 255), Math.min(c[1] + 40, 255), Math.min(c[2] + 44, 255),
      ] as RGB,
      bot: [
        Math.round(c[0] * 0.55), Math.round(c[1] * 0.62), Math.round(c[2] * 0.72),
      ] as RGB,
    };
    GRAD.set(style, g);
  }
  return g;
}

/** view = 카메라 뷰포트(게임 좌표) — 병합 바다처럼 격자가 큰 지형은 보이는 칸만 찍는다
 *  (오픈월드 Phase 3: 전체 순회는 26k셀 × 프레임이라 컬링 필수). 미지정 = 전체(미니맵).
 *  tone = 컬러 영역(게임 좌표) — 이 사각형 **밖**은 흑백 톤(세계지도의 미개척 연출). 미지정 = 전부 컬러.
 *  labels = 수역 라벨을 이 패스에서 함께 그릴지. 지도 사본을 여러 장 그리는 필드는 false로 두고
 *  전 사본 지형이 끝난 뒤 drawMaskLabels로 한 번에 그린다(동쪽 경계 사본 지형이 앞 사본 라벨을 덮지 않게).
 *  격자는 원점에서 떨어진 자리에 놓이므로 칸은 격자 서북 모서리 기준으로 찍고 좌표만 옮긴다. */
export function drawMaskTerrain(
  ctx: Ctx, map: CompiledMap, detail: boolean, t?: number, view?: Rect, tone?: Rect, labels = true,
) {
  const shift = (r: Rect | undefined): Rect | undefined =>
    r && { x: r.x - map.originX, y: r.y - map.originY, w: r.w, h: r.h };
  ctx.save();
  ctx.translate(map.originX, map.originY);
  paintGrid(ctx, map, detail, t, shift(view), shift(tone));
  ctx.restore();
  if (!detail || !labels) return;
  drawMaskLabels(ctx, map);
}

/** 수역 라벨만 그리는 패스 — 지형 사본을 모두 그린 뒤 정적 오버레이에서 부른다.
 *  지형 패스에 섞으면 동쪽 경계에서 다음 사본의 지형이 앞 사본의 라벨을 덮는다.
 *  라벨은 절대 좌표라 사본 변환(호출자의 translate)을 그대로 탄다. */
export function drawMaskLabels(ctx: Ctx, map: CompiledMap): void {
  // 자동 배치 (label 파생 — 위치는 격자가 결정. 전체 순회라 world/mask이 WeakMap으로 캐시한다)
  for (const a of zoneLabelAnchors(map)) {
    label(ctx, a.text, a.x, a.y - 6, FAINT, 9);
  }
}

/** 격자 좌표계(서북 모서리가 원점)에서 칸을 찍는다 — view와 tone도 격자 좌표다 */
function paintGrid(
  ctx: Ctx, map: CompiledMap, detail: boolean, t?: number, view?: Rect, tone?: Rect,
) {
  const sw = map.cellW, sh = map.cellH;
  const c0 = view ? Math.max(0, Math.floor(view.x / sw) - 1) : 0;
  const c1 = view ? Math.min(map.cols - 1, Math.ceil((view.x + view.w) / sw) + 1) : map.cols - 1;
  const r0 = view ? Math.max(0, Math.floor(view.y / sh) - 1) : 0;
  const r1 = view ? Math.min(map.rows - 1, Math.ceil((view.y + view.h) / sh) + 1) : map.rows - 1;
  // 흑백 판정 — 셀 중심 기준. 세로 경계는 행 단위, 가로 경계는 열 단위로 갈라진다.
  const monoCol = (c: number): boolean => {
    if (!tone) return false;
    const x = c * sw + sw / 2;
    return x < tone.x || x >= tone.x + tone.w;
  };
  const monoRow = (r: number): boolean => {
    if (!tone) return false;
    const y = r * sh + sh / 2;
    return y < tone.y || y >= tone.y + tone.h;
  };
  const at = (c: number, r: number): MapCellDef | undefined =>
    c >= 0 && r >= 0 && c < map.cols && r < map.rows ? map.palette[map.codes[r * map.cols + c]] : undefined;
  const isLand = (c: number, r: number): boolean => !!at(c, r)?.land;

  // 1패스 — 셀 채움 (가로 런 병합 + 행 비례 수심 그라데이션: 북=밝은 수면 → 남=깊은 바다)
  // 그라데이션은 전체 행수 기준 — 병합 바다에서 3구역이 하나의 수직 톤으로 이어진다.
  // 런 키에 흑백 플래그를 섞는다 — tone 경계에서 같은 문자라도 색이 갈라져야 하니까.
  for (let r = r0; r <= r1; r++) {
    const depth = map.rows > 1 ? r / (map.rows - 1) : 0;
    const rowMono = monoRow(r);
    let start = c0;
    let key = -1;
    for (let c = c0; c <= c1 + 1; c++) {
      const code = c <= c1 ? map.codes[r * map.cols + c] : -2;
      const mono = rowMono || monoCol(c) || (!!tone && !!map.palette[code]?.closed);
      const k = code * 2 + (mono ? 1 : 0);
      if (k === key) continue;
      if (key >= 0) {
        const def = map.palette[(key - (key % 2)) / 2];
        const m = key % 2 === 1;
        let color: string;
        if (m) color = def?.land ? MONO_LAND : mix(MONO_WATER_TOP, MONO_WATER_BOT, depth);
        else if (def?.land) {
          color = def.landStyle === 'ice' ? ICE : def.landStyle === 'glacier' ? GLACIER : LAND;
        }
        else {
          const st = (def?.style ?? 'sea') as keyof typeof WATER_STYLE;
          const tone2 = seaTones(st);
          color = mix(tone2.top, tone2.bot, depth);
        }
        R(ctx, start * sw, r * sh, (c - start) * sw, sh, color);
      }
      key = k;
      start = c;
    }
  }

  // 1.5패스 — 위도 기반 눈. 물·얼음(i)·빙하(G)는 제외하고 육지 풀에만 찍는다.
  // 확률은 58N→63N으로 부드럽게 올라가고(63N 이상 0.98), 공통 격자 해시가 셀 단위로 눈 여부를 정한다.
  // 셀 하나는 잔점 몇 개가 아니라 덩이 패치로 덮는다 — 위도 확률이 높을수록 덮는 면적이 커져,
  // 이웃한 눈 셀이 이어지며 자연스러운 눈밭이 된다(하드 라인 없음).
  if (map.snow) {
    const { latTop, latPerRow, lonLeft, lonPerCol } = map.snow;
    const op = map.snow.opacity ?? 1;
    const snowFill = op === 1 ? SNOW : `rgba(255,255,255,${(0.92 * op).toFixed(2)})`;
    const snowShade = op === 1 ? SNOW_SHADE : `rgba(214,232,244,${(0.8 * op).toFixed(2)})`;
    // 패치 무늬는 화면 셀 인덱스로 뽑는다 — 공통 격자 판정(눈 여부)은 그대로 두고,
    // 필드에서 공통 셀 하나가 덮는 2×2 화면 셀이 같은 무늬를 반복하지 않게 한다.
    const cellRand = (c: number, r: number, salt: number): number => {
      let h = Math.imul(c + 1, 73856093) ^ Math.imul(r + 1, 19349663) ^ Math.imul(salt, 83492791);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    for (let r = r0; r <= r1; r++) {
      const lat = latTop - (r + 0.5) * latPerRow;
      const p = snowProbability(lat, map.snow);
      if (p <= 0) continue;
      const rowMono = monoRow(r);
      for (let c = c0; c <= c1; c++) {
        if (rowMono || monoCol(c)) continue;
        const def = at(c, r);
        if (!def?.land || def.landStyle) continue;
        const lon = lonLeft + (c + 0.5) * lonPerCol;
        if (!snowAt(lon, lat, map.snow)) continue;
        const x = c * sw, y = r * sh;
        if (!detail) {
          // 미니맵·세계지도 — 축소해도 보이게 셀 안쪽을 한 덩이로 밝힌다
          R(ctx, x + 1, y + 2, sw - 2, sh - 4, snowFill);
          continue;
        }
        // 셀 안 패치 — 확률이 높을수록 큰 덩이가 셀을 넓게 덮는다(저위도는 작은 패치 하나).
        const blob = (bx: number, by: number, bw: number, bh: number, color: string) => {
          const px = x + Math.max(0, Math.min(sw - bw, Math.round(bx)));
          const py = y + Math.max(0, Math.min(sh - bh, Math.round(by)));
          R(ctx, px, py, bw, bh, color);
        };
        const bw = 4 + Math.round(p * 3), bh = 3 + Math.round(p * 3);
        blob(cellRand(c, r, 1) * (sw - bw), cellRand(c, r, 2) * (sh - bh), bw, bh, snowFill);
        if (p > 0.2) blob(cellRand(c, r, 3) * (sw - 4), cellRand(c, r, 4) * (sh - 3), 4, 3, snowShade);
        if (p > 0.5) blob(cellRand(c, r, 5) * (sw - 3), cellRand(c, r, 6) * (sh - 3), 3, 3, snowFill);
        if (p > 0.8) blob(1, 1, sw - 2, sh - 2, snowShade); // 고위도 — 셀 대부분이 이어진 눈밭
      }
    }
  }

  if (!detail) return; // 미니맵 — 평면 채움만

  // 2패스 — 해안·수역 장식 (이웃 조회 at()은 창 밖도 읽는다 — 경계 셀의 모래테가 끊기지 않게)
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const def = at(c, r);
      const x = c * sw, y = r * sh;
      const mono = monoRow(r) || monoCol(c) || (!!tone && !!def?.closed);
      const surface = def?.landStyle;
      const landFill = mono ? MONO_LAND_HI : surface === 'ice' ? ICE_HI : surface === 'glacier' ? GLACIER_HI : LAND_HI;
      const sandFill = mono ? MONO_SAND : surface === 'ice' ? ICE_SAND : surface === 'glacier' ? GLACIER_SAND : SAND;

      if (def?.land) {
        // 육지: 물 접촉변 모래테 + 북변 하이라이트 + 스펙클
        if (!isLand(c, r - 1)) { R(ctx, x, y, sw, 2, landFill); R(ctx, x - 2, y - 2, sw + 4, 2, sandFill); }
        if (!isLand(c, r + 1)) R(ctx, x - 2, y + sh, sw + 4, 3, sandFill);
        if (!isLand(c - 1, r)) R(ctx, x - 2, y, 2, sh, sandFill);
        if (!isLand(c + 1, r)) R(ctx, x + sw, y, 2, sh, sandFill);
        if (surface === 'glacier') {
          // 흰 바탕 위 푸른 균열·그늘 — 얼음(i)과 시각적으로 구분한다
          const k = (c * 17 + r * 29) % 7;
          if (k < 3) R(ctx, x + 1 + k * 2, y + 2, 1, sh - 4, GLACIER_CRACK);
          if (k >= 3) R(ctx, x + 2, y + 2 + (k - 3) * 2, sw - 4, 1, GLACIER_SHADE);
          R(ctx, x + 1, y + 1, sw - 2, 1, GLACIER_HI);
          continue;
        }
        if (((c * 7 + r * 13) % 11) === 0) R(ctx, x + 2, y + Math.round(sh / 3), 3, 2, mono ? MONO_SPECK : surface === 'ice' ? ICE_SPECK : SPECK);
        continue;
      }

      // 물: 연안 얕은 물 rim — 육지에 닿은 셀은 밝게 깔고 모래 점을 디더링 (흰 알파라 무채색 공용)
      const nearLand = isLand(c - 1, r) || isLand(c + 1, r) || isLand(c, r - 1) || isLand(c, r + 1);
      if (nearLand) {
        R(ctx, x, y, sw, sh, 'rgba(226,247,255,0.16)');
        if (at(c, r - 1)?.land) for (let i = 0; i < sw; i += 4) R(ctx, x + i + ((c + r) % 2) * 2, y, 2, 1, sandFill);
        if (at(c, r + 1)?.land) for (let i = 0; i < sw; i += 4) R(ctx, x + i + ((c + r) % 2) * 2, y + sh - 1, 2, 1, sandFill);
        if (at(c - 1, r)?.land) for (let j = 0; j < sh; j += 4) R(ctx, x, y + j + ((c + r) % 2), 1, 2, sandFill);
        if (at(c + 1, r)?.land) for (let j = 0; j < sh; j += 4) R(ctx, x + sw - 1, y + j + ((c + r) % 2), 1, 2, sandFill);
      }

      // 특화 수역 텍스처 — 구현 영역에만 존재하는 스타일이라 흑백 분기 불필요
      if (def?.style === 'deep') {
        // 홀 내벽 — 경계 안쪽 음영으로 수직 감을 강조 + 드문 발광점
        const edge = !at(c - 1, r)?.style || !at(c + 1, r)?.style || !at(c, r - 1)?.style || !at(c, r + 1)?.style;
        if (edge && at(c, r - 1)?.style === 'deep') R(ctx, x, y, sw, 2, 'rgba(2,8,24,0.45)');
        if (((c * 11 + r * 5) % 17) === 0) R(ctx, x + 3, y + Math.round(sh / 2), 1, 1, 'rgba(159,216,255,0.7)');
      } else if (def?.style === 'wreck') {
        // 녹슨 철 얼룩
        if (((c * 13 + r * 7) % 9) === 0) R(ctx, x + 2, y + Math.round(sh / 2), 3, 2, 'rgba(160,100,47,0.55)');
      } else if (def?.style === 'coral') {
        // 산호 모틀
        if (((c * 5 + r * 3) % 7) === 0) R(ctx, x + 1, y + 2, 3, 2, 'rgba(127,224,212,0.5)');
      }
    }
  }

  // 3패스 — 이동 글린트 (탑다운 패럴랙스, t 있을 때만).
  // 표류 구름 그림자(원 3겹)는 없앴다 — 밤 연출과 겹쳐 지저분했다.
  if (t !== undefined) {
    const W = map.cols * sw, H = map.rows * sh;
    for (let i = 0; i < 26; i++) {
      const gx = (i * 137 + t * 26) % W;
      const gy = (i * 89 + t * 7) % H;
      if (Math.sin(t * 3 + i * 1.7) > 0.2) R(ctx, gx | 0, gy | 0, 2, 1, 'rgba(255,255,255,0.28)');
    }
  }
}
