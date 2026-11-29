// 미니맵 인터프리터 — RegionPack을 축소 표현으로 그리고 내 위치를 점멸 표시한다.
// 구 월드맵 라벨 모드는 호출되지 않아 제거했다. 전체 지구 조망은 아틀라스가 담당한다.
import { R, label, UI } from '../../../../game/rendering/pixel/common.js';
import type { Ctx } from '../../../../game/rendering/pixel/common.js';
import { BUILDING_SPRITES } from '../../../../game/rendering/pixel/sprites/buildings.js';
import { drawMaskTerrain } from '../../../../game/rendering/pixel/sprites/mask.js';
import { drawLand, drawWaterFill } from '../../../../game/rendering/pixel/sprites/scenery.js';
import { drawSchools } from '../../../../game/rendering/pixel/sprites/overlays.js';
import type { Point, Rect, RegionPack, School } from '../../../../game/world/types';
import { visibleWorldCopies, wrapX } from '../../../../game/world/wrap.js';

/** 미니맵 crop 크기 — 필드 시야(448×252)의 3배 폭 감각. 16:9라 미니맵 프레임(aspect-video)에
 *  왜곡 없이 들어간다. 필드 시야 1.4× 확대(오픈월드 고도화)에 맞춰 비례 조정 — 1344px = 32px/°
 *  기준 약 42°로, 지리적으로도 구 ocean 지역 한 장(40°)과 같은 스케일이다. 팩이 더 작으면
 *  (마을 640×360) 팩 전체가 보인다 — 구 계약과 동일. */
export const MINIMAP_VIEW_W = 1344, MINIMAP_VIEW_H = 756;

/** 플레이어 중심 미니맵 시야. 세로는 지도 경계 clamp, wrap 팩의 가로는 주기로 접어
 *  플레이어가 계속 화면 가운데에 오게 한다(경계에서 crop이 양쪽을 함께 걸친다). */
export function minimapView(pack: RegionPack, player: Point): Rect {
  const b = pack.bounds;
  const w = Math.min(MINIMAP_VIEW_W, b.w);
  const h = Math.min(MINIMAP_VIEW_H, b.h);
  const x = pack.wrapX
    ? (w >= b.w ? b.x : wrapX(player.x - w / 2, b))
    : Math.max(b.x, Math.min(player.x - w / 2, b.x + b.w - w));
  const y = Math.max(b.y, Math.min(player.y - h / 2, b.y + b.h - h));
  return { x, y, w, h };
}

/** schools = 이 지역의 현재 어군(세션 배치 날짜 기준) — 어군은 미니맵에만 그린다 */
export function renderWorldMap(
  ctx: Ctx, pack: RegionPack, schools: School[], player: Point, boat: number,
  opts: { t?: number; view?: Rect; zoneName?: string | null; mates?: readonly Point[] } = {},
) {
  // 캔버스 배면 크기 = 팩 크기와 무관하게 호출자가 정한다(병합 바다는 축소 배면으로 메모리 절감).
  // view가 있으면 그 사각형만(현재 위치 기준 crop — 전체 지구 조망은 세계지도 모달 소관).
  const view = opts.view ?? pack.bounds;
  const s = ctx.canvas.width / view.w;
  // 지도가 커질수록 pack 좌표 마커는 화면에서 쪼그라든다 — 표시 크기 보정(1/s)
  const z = 1 / s;
  const period = pack.bounds.w;

  // 지형·건물·어군은 카메라가 걸치는 사본마다 그린다. wrap 팩이 경계를 걸치면 왼쪽 끝과
  // 오른쪽 끝이 한 화면에서 이어지고, 걸치지 않으면 사본 하나만 그린다.
  const copies = pack.wrapX ? visibleWorldCopies(view, pack.bounds) : [0];
  for (const k of copies) {
    const copyX = view.x - k * period;
    ctx.setTransform(s, 0, 0, s, -copyX * s, -view.y * s);
    // 지형 (플랫 채움 — 필드의 테두리/모래테 장식은 생략. crop 밖은 컬링으로 미순회)
    if (pack.map) {
      drawMaskTerrain(ctx, pack.map, false, undefined, { x: copyX, y: view.y, w: view.w, h: view.h });
    } else {
      const g = pack.ground!;
      R(ctx, pack.bounds.x, pack.bounds.y, pack.bounds.w, pack.bounds.h, g.mapColor);
      for (const t of pack.terrain!) {
        if (t.kind === 'water') drawWaterFill(ctx, t.style, t.rect);
        else if (t.kind === 'deck') R(ctx, t.rect.x, t.rect.y, t.rect.w, t.rect.h, '#8d6e63');
        else drawLand(ctx, t.rect);
      }
    }
    for (const b of pack.buildings) {
      const c = BUILDING_SPRITES[b.sprite].mapColor;
      if (c) R(ctx, b.rect.x + b.rect.w / 2 - b.rect.w * z / 2,
               b.rect.y + b.rect.h / 2 - b.rect.h * z / 2, b.rect.w * z, b.rect.h * z, c);
    }
    // 미니맵은 축소판이라 잠금 라벨("배 N단계")을 생략한다 — 필드(drawSchools 기본값)와의 차이
    drawSchools(ctx, schools, boat, opts.t ?? 0, false, z);
  }

  // 마커(길드원·내 점)는 화면에 들어오는 사본 하나만 고른다 — 같은 점이 두 번 보이지 않게.
  // 경계 데드존 덕분에 어군도 같은 점이 두 사본에서 동시에 화면에 들지 않는다.
  const copyFor = (x: number): number => (pack.wrapX ? Math.round((view.x + view.w / 2 - x) / period) : 0);
  const applyCopy = (k: number) => {
    const copyX = view.x - k * period;
    ctx.setTransform(s, 0, 0, s, -copyX * s, -view.y * s);
  };

  // 길드원 — 길드 채팅과 같은 보라 점(어두운 테두리). 내 점보다 작게, 내 점 아래에 그린다
  for (const m of opts.mates ?? []) {
    applyCopy(copyFor(m.x));
    R(ctx, m.x - 5 * z, m.y - 5 * z, 10 * z, 10 * z, '#0a1526');
    R(ctx, m.x - 4 * z, m.y - 4 * z, 8 * z, 8 * z, UI.guild);
  }

  // 점멸 점 — 표시 크기 일정 유지(zoom 보정). wrap 팩은 화면 안 사본 하나에 그린다.
  const blink = (Math.sin((opts.t ?? 0) * 6) + 1) / 2 > 0.35;
  if (blink) {
    applyCopy(copyFor(player.x));
    R(ctx, player.x - 6 * z, player.y - 6 * z, 12 * z, 12 * z, '#ffffff');
  }

  // 현재 구역 이름 — 화면 상단 중앙(표시 스케일, pack 좌표 무관). 미니맵 전용 옵션.
  if (opts.zoneName) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    label(ctx, opts.zoneName, ctx.canvas.width / 2, 11, UI.gold, 8);
  }
}
