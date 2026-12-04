// 필드 컴포지터 — 지역 데이터를 해석해 "무엇을 어디에 어떤 순서로"만 결정한다.
// 직접 그리지 않는다. 단위 스프라이트와 스타일 토큰에 그리기를 위임한다 (계층: layout).
// 지형 소스는 둘 — 항해 지역은 마스크 페인터, 도보 지역은 사각형 조각으로 그린다.
// 지역 고유 연출은 pack.flavor 훅 하나만 허용 — 지형/건물을 훅에서 그리지 않는다.
import { R, SCALE } from '../../pixel/common.js';
import type { Ctx } from '../../pixel/common.js';
import { BUILDING_SPRITES } from '../../pixel/sprites/buildings.js';
import { drawBoat, drawIdle, drawOtherPerson, drawOtherShip, drawPerson, drawSpeech } from '../../pixel/sprites/actors.js';
import type { OtherShipView, Speech } from '../../pixel/sprites/actors.js';
import { fieldBoatHand, fieldBoatLayout } from '../../pixel/sprites/fieldBoat.js';
import type { WakeParticle } from '../../pixel/sprites/fieldBoat.js';
import { drawMaskLabels, drawMaskTerrain, drawViewportWaterDetails } from '../../pixel/sprites/mask.js';
import { drawFieldLighting } from '../../pixel/lighting.js';
import type { FieldLight } from '../../pixel/lighting.js';
import {
  drawCandyCane, drawDeck, drawGiftBox, drawLabel, drawLand, drawSnowman, drawSnowPine, drawTree, drawWater,
  drawWinterLantern, drawXmasTree,
} from '../../pixel/sprites/scenery.js';
import {
  drawBoatWake, drawFishJump, drawFishingGear, drawJudgmentFx, drawSchools, drawTimingBar, jumpPoint,
} from '../../pixel/sprites/overlays.js';
import { cameraFor } from './camera.js';
import { visibleWorldCopies } from '../../../world/wrap.js';
import { cellDefAt } from '../../../world/mask.js';
import type { RegionPack, School } from '../../../world/types';
import { FIELD_VIEW } from '../../../world/fieldView.js';
import type { ViewSize } from '../../../world/fieldView.js';
import type { GearView, JudgmentFx, JumpFx } from '../../pixel/sprites/overlays.js';
import { DEFAULT_LOOK } from '../../../content/wardrobe.js';
import type { Look } from '../../../content/wardrobe.js';

/** React 상태 → 캔버스 경계 뷰모델 — 게임 필드가 프레임마다 채워 보낸다.
    phase는 문자열로 받는다 — 렌더러는 게임 규칙 타입(FishingPhase)을 모른다 (계층 절단).
    schools = 이 지역의 현재 어군 — 팩 데이터가 아니라 세션(배치 날짜)이 정하므로 뷰로 받는다. */
export interface FieldView extends GearView {
  boat: number;
  schools: School[];
  /** 같은 바다의 다른 플레이어 — 항해 지역에서만 그린다 */
  others?: OtherShipView[];
  /** 같은 바다 다른 플레이어의 물고기 점프 연출 */
  peerJumps?: readonly JumpFx[];
  /** 챔질 판정 글자 — 판정 순간부터 짧게만 있다 */
  judgment?: JudgmentFx | null;
  /** 내 물고기 점프 연출 — 이동 직후에도 끊기지 않도록 낚시 단계와 별개로 그린다 */
  localJumps?: readonly JumpFx[];
  /** 내 머리 위 말풍선 — 내가 보낸 월드 채팅과 입력 중 표시. 다른 플레이어에게 보이는 것과 같다 */
  bubble?: Speech;
  /** 내 머리 위 방치 시간 문자열 — 없으면 그리지 않는다 */
  idle?: string | null;
  /** 카메라 시야 크기(월드 픽셀) — 없으면 PC 시야. 캔버스는 이 크기의 SCALE배다 */
  view?: ViewSize;
  /** 내 외형 — 없으면 기본 외형 */
  look?: Look;
  /** 게임 시각(0~24시 소수) — 없으면 낮 기본(색조·광원 생략) */
  gameHour?: number;
  /** 배가 바라보는 방향(-1=왼쪽, 1=오른쪽) — 없으면 -1 */
  boatFacing?: -1 | 1;
  /** 배가 현재 이동 중인가 — 항적·연기 연출에 쓴다 */
  boatMoving?: boolean;
  /** 선미 항적 입자 목록(월드 좌표) */
  wakeTrail?: readonly WakeParticle[];
}

export function renderRegion(ctx: Ctx, pack: RegionPack, v: FieldView) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  // 2배 확대에서 그림 점이 번지지 않게 한다
  ctx.imageSmoothingEnabled = false;
  const view = v.view ?? FIELD_VIEW;
  const cam = cameraFor(v.player, pack.bounds, view, !!pack.wrapX);
  const camX = cam.x | 0, camY = cam.y | 0;
  const b = pack.bounds;
  const openSea = !!pack.map; // mask 지역 = 전역이 바다 / village = 초지 내륙 수역
  // 동작 축소에서는 모든 흔들림과 도는 움직임의 시간을 멈춘다
  const motionT = v.reducedMotion ? 0 : v.t;
  const look = v.look ?? DEFAULT_LOOK;

  // 전 사본 지형 패스 → 전 사본 정적 오버레이 패스 → 전 사본 동적 패스.
  // 사본별로 완결하면 동쪽 경계에서 다음 사본의 지형이 앞 사본의 물결·라벨·배를 덮는다.
  const drawTerrain = (camCopyX: number) => {
    if (pack.map) {
      // 마스크 지형 — 육지·특화 수역이 격자에 들어 있다 (t = 구름 그림자·글린트 연출)
      // 뷰포트 컬링 — 사본 카메라에 보이는 칸만 찍는다(경계 건너편의 열이 빠지지 않게).
      // 라벨은 지형 패스에서 빼고 정적 오버레이에서 그린다 — 동쪽 경계 사본 지형이 앞 사본 라벨을 덮지 않게
      drawMaskTerrain(ctx, pack.map, true, v.t,
        { x: camCopyX, y: camY, w: view.w, h: view.h }, undefined, false);
    } else {
      // rect 지형 (village) — 초지 바탕 + 물 조각
      const g = pack.ground!;
      R(ctx, b.x, b.y, b.w, b.h, g.color);
      for (let i = 0; i < 80; i++) R(ctx, b.x + (i * 97) % b.w, b.y + (i * 61) % b.h, 2, 2, g.dot);
      pack.groundDetail?.(ctx, v.t);
      for (const t of pack.terrain!) if (t.kind === 'water') drawWater(ctx, t);
    }
  };

  // 물결·통행판·건물·장식·라벨·연출 = 정적 오버레이. 모든 사본의 지형 뒤에 그린다.
  const useViewportWater = openSea && !!pack.map && pack.map.cols * pack.map.cellW >= view.w;
  const waterExclusions = useViewportWater
    ? [...pack.buildings.map(bl => bl.rect), ...(pack.decks ?? []).map(d => d.rect)]
    : undefined;
  const drawStaticOverlay = () => {
    // 마스크 수역 라벨 — 전 사본 지형 뒤, 나머지 정적 오버레이보다 먼저
    if (pack.map) drawMaskLabels(ctx, pack.map);
    // 물결 — 대형 열린 바다는 사본 루프 밖에서 카메라 기준 1회 그린다. 소형 마스크·내륙 수역은 기존 순환.
    if (!useViewportWater && openSea) {
      for (let i = 0; i < pack.waveCount; i++) {
        const wx = b.x + (i * 89 + Math.sin(v.t * 0.8 + i) * 8 + b.w) % b.w;
        const wy = b.y + (i * 53) % b.h;
        R(ctx, wx, wy, 7, 1, 'rgba(255,255,255,0.16)');
      }
    } else if (!openSea) {
      const waters = pack.terrain!.filter(t => t.kind === 'water');
      for (let i = 0; i < pack.waveCount && waters.length; i++) {
        const wx = b.x + (i * 83 + Math.sin(v.t + i) * 6 + b.w) % b.w;
        const body = waters[i % waters.length].rect;
        R(ctx, Math.max(body.x, Math.min(wx, body.x + body.w - 8)),
          body.y + 6 + (i * 7) % Math.max(body.h - 10, 1), 8, 1, 'rgba(255,255,255,0.25)');
      }
    }

    // 육지/통행판 (rect 지형) 또는 통행판만 (마스크 지형)
    if (pack.map) {
      for (const d of pack.decks ?? []) drawDeck(ctx, { kind: 'deck', rect: d.rect, style: d.style });
    } else {
      for (const t of pack.terrain!) {
        if (t.kind === 'land') drawLand(ctx, t.rect);
        else if (t.kind === 'deck') drawDeck(ctx, t);
      }
    }

    // 건물 → 장식 → 라벨 → 지역 연출
    for (const b of pack.buildings) BUILDING_SPRITES[b.sprite].draw(ctx, b.rect, b.flip);
    for (const d of pack.decorations) {
      switch (d.kind) {
        case 'tree': drawTree(ctx, d.x, d.y); break;
        case 'xmasTree': drawXmasTree(ctx, d.x, d.y); break;
        case 'snowPine': drawSnowPine(ctx, d.x, d.y); break;
        case 'snowman': drawSnowman(ctx, d.x, d.y); break;
        case 'giftBox': drawGiftBox(ctx, d.x, d.y); break;
        case 'candyCane': drawCandyCane(ctx, d.x, d.y); break;
        case 'lantern': drawWinterLantern(ctx, d.x, d.y); break;
      }
    }
    for (const l of pack.labels) drawLabel(ctx, l);
    pack.flavor?.(ctx, motionT);
  };

  const drawDynamic = (camCopyX: number) => {
    // 동적: 어군/낚싯줄/점프 연출/플레이어/타이밍 바
    drawSchools(ctx, v.schools, v.boat, motionT, true, 1, v);
    if (pack.movement === 'sail' || pack.showOthers) {
      for (const o of v.others ?? []) {
        const otherView = { ...o, look: o.look ?? DEFAULT_LOOK };
        if (pack.movement === 'sail') drawOtherShip(ctx, otherView, motionT);
        else drawOtherPerson(ctx, otherView, motionT);
      }
    }
    // 내 말풍선은 닉네임이 없으므로 다른 플레이어의 이름표 자리에 놓는다
    const facing = v.boatFacing ?? -1;
    const stand = pack.movement === 'sail'
      ? fieldBoatLayout(v.boat, v.player.x, v.player.y, motionT, look.boatSkin, facing)
      : null;
    let speechY = v.player.y - 24;
    if (pack.movement === 'sail') {
      if (v.wakeTrail?.length) drawBoatWake(ctx, v.wakeTrail);
      if (v.boatFacing !== undefined || v.boatMoving !== undefined) {
        drawBoat(ctx, v.player.x, v.player.y, motionT, look, v.boat, facing, v.boatMoving ?? false);
      } else {
        drawBoat(ctx, v.player.x, v.player.y, motionT, look, v.boat);
      }
      speechY = stand!.nameY;
    } else drawPerson(ctx, v.player.x, v.player.y, look);
    // 그리는 순서: 다른 플레이어 → 내 배와 사람 → 낚싯줄 → 튀어오르는 물고기. 줄과 물고기는 배 그림에 가려지지 않는다
    // 배 위에서는 단계별로 사람이 서는 자리에서 줄이 나간다(다른 플레이어와 같은 기준)
    drawFishingGear(ctx, v, stand ? fieldBoatHand(stand) : undefined);
    // 점프 연출 컬링도 사본 카메라 기준 — 경계 건너편 사본의 점프를 빠뜨리지 않는다
    const jumpMinX = camCopyX - 32;
    const jumpMaxX = camCopyX + view.w + 32;
    const jumpMinY = camY - 48;
    const jumpMaxY = camY + view.h + 48;
    const inBox = (px: number, py: number) =>
      px >= jumpMinX && px <= jumpMaxX && py >= jumpMinY && py <= jumpMaxY;
    const inJumpView = (j: JumpFx) => {
      if (inBox(j.x, j.y)) return true;
      if (j.toX != null && j.toY != null && inBox(j.toX, j.toY)) return true;
      const pt = jumpPoint(j, j.t);
      return inBox(pt.x, pt.y);
    };
    for (const j of v.localJumps ?? []) {
      if (inJumpView(j)) drawFishJump(ctx, j, v.fishArt, v.reducedMotion);
    }
    for (const j of v.peerJumps ?? []) {
      if (inJumpView(j)) drawFishJump(ctx, j, v.fishArt, v.reducedMotion);
    }
    drawSpeech(ctx, v.player.x, speechY, v.bubble ?? null);
    drawIdle(ctx, v.player.x, speechY, v.idle ?? null);
    drawTimingBar(ctx, v);
    if (v.judgment) drawJudgmentFx(ctx, v, v.judgment);
  };

  ctx.save();
  // wrap 팩은 카메라가 걸치는 사본을 1~2개 고른다(경계를 걸치지 않으면 1개). 사각 팩은 사본 하나.
  const copies = pack.wrapX
    ? visibleWorldCopies({ x: camX, y: camY, w: view.w, h: view.h }, b)
    : [0];
  for (const k of copies) {
    const camCopyX = camX - k * b.w;
    ctx.save();
    ctx.translate(-camCopyX, -camY);
    drawTerrain(camCopyX);
    ctx.restore();
  }
  // 대형 열린 바다 수면 연출 — 사본 루프 밖에서 카메라 기준 1회만 그린다(경계 중복 알파 누적 방지)
  if (useViewportWater && pack.map) {
    ctx.save();
    ctx.translate(-camX, -camY);
    drawViewportWaterDetails(
      ctx,
      pack.map,
      { x: camX, y: camY, w: view.w, h: view.h },
      motionT,
      pack.wrapX ? b.w : undefined,
      waterExclusions,
    );
    ctx.restore();
  }
  for (const k of copies) {
    const camCopyX = camX - k * b.w;
    ctx.save();
    ctx.translate(-camCopyX, -camY);
    drawStaticOverlay();
    ctx.restore();
  }
  for (const k of copies) {
    const camCopyX = camX - k * b.w;
    ctx.save();
    ctx.translate(-camCopyX, -camY);
    drawDynamic(camCopyX);
    ctx.restore();
  }

  // 24시간 색조·광원 — 화면 공간 후처리로 사본과 무관하게 한 번만 적용한다
  if (v.gameHour !== undefined) {
    const lights: FieldLight[] = [];
    for (const k of copies) {
      const camCopyX = camX - k * b.w;
      lights.push({
        x: v.player.x - camCopyX,
        y: v.player.y - 8 - camY,
        radius: pack.movement === 'sail' ? 22 : 18,
        rgb: [255, 214, 130],
        alpha: 0.32,
      });
      if (pack.movement === 'sail') {
        for (const o of v.others ?? []) {
          lights.push({
            x: o.x - camCopyX,
            y: o.y - 8 - camY,
            radius: 16,
            rgb: [255, 208, 120],
            alpha: o.stale ? 0.12 : 0.22,
          });
        }
      }
      for (const bl of pack.buildings) {
        const isHarbor = bl.sprite === 'harbor';
        lights.push({
          x: bl.rect.x + bl.rect.w * 0.5 - camCopyX,
          y: bl.rect.y + bl.rect.h * (isHarbor ? 0.45 : 0.55) - camY,
          radius: isHarbor ? 26 : 22,
          rgb: isHarbor ? [255, 218, 128] : [255, 210, 120],
          alpha: isHarbor ? 0.3 : 0.26,
        });
      }
      if (pack.map) {
        for (const s of v.schools) {
          const sx = s.x - camCopyX;
          const sy = s.y - camY;
          if (sx < -20 || sx > view.w + 20 || sy < -20 || sy > view.h + 20) continue;
          if (cellDefAt(pack.map, s.x, s.y)?.style === 'deep') {
            lights.push({ x: sx, y: sy, radius: 14, rgb: [100, 216, 255], alpha: 0.16 });
          }
        }
      }
    }
    drawFieldLighting(ctx, view.w, view.h, v.gameHour, lights);
  }

  // 비네팅 — 화면 공간 후처리는 사본마다가 아니라 한 번만 (두 번 그리면 두 배로 어두워진다)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = vignette(ctx, view.w * SCALE, view.h * SCALE);
  ctx.fillRect(0, 0, view.w * SCALE, view.h * SCALE);

  ctx.restore();
}

// 비네팅 그라데이션 — 캔버스 크기가 같으면 ctx당 1회 생성 후 재사용 (매 틱 재생성 해소).
// 바깥 반지름은 긴 변 기준 — 세로로 긴 시야에서 안쪽 반지름(0.38h)을 넘지 않으면 그라데이션이 뒤집힌다.
// CanvasGradient는 ctx에 귀속되므로 ctx 키 WeakMap에 두고, 캔버스 크기가 바뀌면 다시 만든다.
const vignetteCache = new WeakMap<object, { w: number; h: number; gradient: CanvasGradient }>();

export function vignette(ctx: Ctx, w = FIELD_VIEW.w * SCALE, h = FIELD_VIEW.h * SCALE): CanvasGradient {
  const hit = vignetteCache.get(ctx);
  if (hit && hit.w === w && hit.h === h) return hit.gradient;
  const vg = ctx.createRadialGradient(
    w / 2, h * 0.42, h * 0.38,
    w / 2, h / 2, Math.max(w, h) * 0.62,
  );
  vg.addColorStop(0, 'rgba(4,9,18,0)');
  vg.addColorStop(1, 'rgba(4,9,18,0.34)');
  vignetteCache.set(ctx, { w, h, gradient: vg });
  return vg;
}
