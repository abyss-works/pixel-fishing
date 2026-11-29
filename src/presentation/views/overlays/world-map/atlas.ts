// 세계지도(atlas) 렌더러 — 전지구 마스크(earth.mask)를 통째로 그리고, 구현 영역만 컬러로
// 비춘다. 지구는 아직 만들지 않은 바다가 대부분이라는 걸 보여주는 화면이다:
// 흑백 = 미개척, 컬러 = 지금 항해할 수 있는 세계.
//
// 장면 합성(세계지도)은 화면 계층이 소유하므로 픽셀 프리미티브 배럴에는 두지 않는다 —
// WorldMapModal이 이 모듈을 정적 import한다.
//
// 구현 영역 판정은 월드 설정의 window와 **같은 래스터라이즈 계약**(지구 설정이 월드 설정을
// extends — 구역 문자가 earth 마스크에도 찍힌다)이라, 여기서 하는 일은 좌표 변환과 톤 분기뿐이다.
import { R, label, UI } from '../../../../game/rendering/pixel/common.js';
import type { Ctx } from '../../../../game/rendering/pixel/common.js';
import { compileMap, snowFieldOf, zoneLabelAnchors } from '../../../../game/world/mask';
import { drawMaskTerrain } from '../../../../game/rendering/pixel/sprites/mask.js';
import type { CompiledMap, Point, Rect } from '../../../../game/world/types';
import { WORLD_LEGEND } from '../../../../game/world/regions/world';
import { FULL_VIEW, toScreen } from './mapView';
import type { MapView } from './mapView';
import { WINDOW as EARTH_WINDOW, COLS as E_COLS, ROWS as E_ROWS, CELL_W as E_CW, CELL_H as E_CH,
  MASK_ROWS as EARTH_MASK_ROWS } from '../../../../game/world/regions/generated/earth.mask';
import { ANCHORS as WORLD_ANCHORS } from '../../../../game/world/regions/generated/world.mask';
import { WORLD_BOUNDS } from '../../../../game/world/regions/world';
import { gameToLonLat } from '../../../../game/world/geo';

const EARTH_W = E_COLS * E_CW, EARTH_H = E_ROWS * E_CH;

/** 지구 마스크의 눈 불투명도 배율 — 지도 위 육지가 눈에 잠기지 않을 만큼만 남긴다 */
export const EARTH_SNOW_OPACITY = 0.3;

let cachedEarthMap: CompiledMap | null = null;

/** 전지구 컴파일 마스크 — world와 같은 legend(문자 체계를 extends로 상속받았다).
 *  눈은 옅게 찍는다(지구 마스크는 축소 지도라 흰 눈이 해안선·구역을 덮으면 읽기 어렵다).
 *  필드·미니맵의 눈 밀도는 그대로다.
 *  정적 import 시점이 아니라 첫 사용 시점에 컴파일해, 무거운 지형 생성 실패가 앱 초기화를
 *  막지 않고 모달 렌더 루프의 try/catch에서 안내·재시도로 처리되게 한다. */
export function earthMap(): CompiledMap {
  cachedEarthMap ??= compileMap(E_CW, E_CH, WORLD_LEGEND, EARTH_MASK_ROWS, undefined,
    snowFieldOf(EARTH_WINDOW, E_ROWS, E_COLS, EARTH_SNOW_OPACITY));
  return cachedEarthMap;
}

// 화면 크기 — 지구(5760×2717)를 폭 1280에 맞춘다(세계지도 2배 확대).
// 배면만 커지고 모달 표시 폭은 .pf-modal-worldmap(전역 스타일, 레이어 밖)이 min(1280px, 96vw)로
// 벌린다 — 1:1 픽셀 대응 화면에서 pixelated가 선명하다. Modal이 이 크기를 안다.
export const ATLAS_W = 1280;
export const ATLAS_H = Math.round(ATLAS_W * EARTH_H / EARTH_W);

/** 게임 좌표 → earth 지도 px (두 마스크가 같은 래스터라이즈 규약이라 경위도가 다리다 —
 *  변환은 모두 선형). */
export function worldToEarth(x: number, y: number): Point {
  const { lon, lat } = gameToLonLat(x, y);
  return {
    x: (lon - EARTH_WINDOW.lonMin) / (EARTH_WINDOW.lonMax - EARTH_WINDOW.lonMin) * EARTH_W,
    y: (EARTH_WINDOW.latMax - lat) / (EARTH_WINDOW.latMax - EARTH_WINDOW.latMin) * EARTH_H,
  };
}

/** 구현 영역(항해 창)의 earth px 사각형 — 컬러/흑백 경계의 단일 근원 */
export function implementedRect(): Rect {
  const a = worldToEarth(WORLD_BOUNDS.x, WORLD_BOUNDS.y);
  const b = worldToEarth(WORLD_BOUNDS.x + WORLD_BOUNDS.w, WORLD_BOUNDS.y + WORLD_BOUNDS.h);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}

/** 날짜변경선에서 이만큼(월드 px, ≈0.06°) 안에 있으면 마커를 반대편 끝에도 그린다.
 *  마커 점 지름(4px)의 절반이라, 경계를 걸친 점만 양 끝에 반쪽씩 보이고 경계에서 조금
 *  떨어진 플레이어에는 완전한 점이 두 곳에 생기지 않는다. */
export const ATLAS_SEAM_MARKER_BAND = 2;

/** 세계지도에 그릴 플레이어 마커 지점 — 아틀라스는 평면(무한 팬 없음)이라 끝을 넘는 사본 대신,
 *  경계에 붙은 플레이어를 반대편 끝에서 같은 거리만큼 안쪽에 하나 더 그린다.
 *  세계 x는 [bounds.x, bounds.x + bounds.w)이고 양 끝이 같은 자리다. */
export function seamMarkerCopies(player: Point): Point[] {
  const b = WORLD_BOUNDS;
  const fromWest = player.x - b.x, fromEast = b.x + b.w - player.x;
  if (Math.min(fromWest, fromEast) > ATLAS_SEAM_MARKER_BAND) return [{ x: player.x, y: player.y }];
  return [{ x: player.x, y: player.y }, { x: b.x + b.w - fromWest, y: player.y }];
}

const HARBORS: { name: string; anchor: { x: number; y: number } }[] = [
  { name: '부산항', anchor: WORLD_ANCHORS.harbor },
  { name: '마닐라항', anchor: WORLD_ANCHORS.manila },
  { name: '콜롬보항', anchor: WORLD_ANCHORS.colombo },
  { name: '투아마시나항', anchor: WORLD_ANCHORS.toamasina },
  { name: '월비스베이항', anchor: WORLD_ANCHORS.walvisbay },
  { name: '리스본항', anchor: WORLD_ANCHORS.lisbon },
  { name: '니올레순항', anchor: WORLD_ANCHORS.nyalesund },
];

/** 지구 전체 1회 렌더 — 호출자가 오프스크린 캔버스에 캐시한다(모달 열림당 1회).
 *  밝은 구역 = 구현 영역(지금 항해 가능), 흑백 = 아직 만들지 않은 세계. */
export function renderAtlasBase(ctx: Ctx, earth: CompiledMap): void {
  const s = ctx.canvas.width / EARTH_W;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#0a1524';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(s, 0, 0, s, 0, 0);
  drawMaskTerrain(ctx, earth, false, undefined, undefined, implementedRect());
}

/** 동적 레이어 — 경계선·구역 라벨·항구·점멸 점 (프레임마다, base 위에 얹는다).
 *  player는 world 팩 좌표(마을이면 null — 마을 좌표는 경위도가 없다).
 *  view는 확대·이동 상태다. 위치만 보기 상태로 옮기고 글자·점 크기는 그대로 둬 확대해도 읽힌다. */
export function renderAtlasOverlay(
  ctx: Ctx, worldMap: CompiledMap, player: Point | null, t: number, view: MapView = FULL_VIEW,
): void {
  const s = ctx.canvas.width / EARTH_W;
  const toDisplay = (p: Point): Point => {
    const e = worldToEarth(p.x, p.y);
    return toScreen(view, e.x * s, e.y * s);
  };

  // 구현 영역 경계선 — "지금의 세계"가 지구에서 차지하는 자리
  const win = implementedRect();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = 'rgba(255,213,79,0.55)';
  ctx.lineWidth = 1;
  const tl = toScreen(view, win.x * s, win.y * s);
  ctx.strokeRect(tl.x + 0.5, tl.y + 0.5, win.w * s * view.scale - 1, win.h * s * view.scale - 1);

  // 구역 라벨 — world 마스크의 라벨 문자 앵커(태평양/동남아&오세아니아/인도양/마다가스카르)를 표시 스케일로
  ctx.textAlign = 'center';
  for (const a of zoneLabelAnchors(worldMap)) {
    const d = toDisplay(a);
    label(ctx, a.text, d.x, d.y, UI.gold, 9);
  }

  // 항구 마커 — 접안 가능한 네 곳
  for (const h of HARBORS) {
    const d = toDisplay(h.anchor);
    R(ctx, d.x - 1.5, d.y - 1.5, 3, 3, UI.gold);
    label(ctx, h.name, d.x, d.y + 9, UI.dim, 8);
  }

  // 점멸 점 — 지금 서 있는 곳 (마을은 경위도가 없어 표시하지 않는다 — 항구 점이 고향을 가리킨다)
  const blink = (Math.sin(t * 6) + 1) / 2 > 0.35;
  if (player && blink) {
    // 경계에 붙었으면 반대편 끝에도 하나 더 — "여기서 저쪽으로 이어진다"
    for (const p of seamMarkerCopies(player)) {
      const d = toDisplay(p);
      R(ctx, d.x - 2, d.y - 2, 4, 4, '#ffffff');
    }
  }
}
