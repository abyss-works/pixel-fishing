// 거점 인터프리터 — BasePack 데이터(가구 목록)를 그리는 유일한 거점 렌더러 (리팩토링 축 2).
// 구 renderHome/renderHarbor(시설별 switch 손코딩)를 대체한다. 배경(backdrop)은 거점 고유
// 연출이라 id 키 레지스트리로 남긴다 — 새 거점 = BasePack + backdrop 1개 + 가구 스프라이트.
import { R, label, UI, SCALE, W, H } from '../../pixel/common.js';
import type { Ctx } from '../../pixel/common.js';
import { FURNITURE_SPRITES } from '../../pixel/sprites/buildings.js';
import type { BaseId, BaseInfo, BasePack } from '../../../world/types';
import { facilityLabelText } from '../../../world/facilityLabel';

const BACKDROPS: Record<BaseId, (ctx: Ctx) => void> = {
  // 집 실내 — 벽/바닥/창(마을 풍경)
  home: ctx => {
    R(ctx, 0, 0, W, H, '#6d4c41');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 32) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 96, 34, 44, 34, '#a5d8ff');
    R(ctx, 98, 56, 40, 10, '#74c69d');
    R(ctx, 94, 32, 48, 3, '#4e342e'); R(ctx, 94, 67, 48, 3, '#4e342e');
    R(ctx, 94, 32, 3, 38, '#4e342e'); R(ctx, 139, 32, 3, 38, '#4e342e');
  },
  // 항구 부두 — 하늘/구름/바다/판자 바닥
  harbor: ctx => {
    R(ctx, 0, 0, W, 96, '#8ecae6');
    R(ctx, 40, 26, 26, 4, '#fff'); R(ctx, 210, 16, 32, 4, '#fff');
    R(ctx, 0, 96, W, 28, '#3f8cb5');
    R(ctx, 0, 96, W, 1, 'rgba(255,255,255,0.5)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(255,255,255,0.35)');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 0, 124, W, 2, '#a1887f');
  },
  // 마닐라항 부두 — 항구 배경에 열대 바다 톤만 입힌 판(구조 동일)
  manila: ctx => {
    R(ctx, 0, 0, W, 96, '#8ecae6');
    R(ctx, 40, 26, 26, 4, '#fff'); R(ctx, 210, 16, 32, 4, '#fff');
    R(ctx, 0, 96, W, 28, '#2f9d95');
    R(ctx, 0, 96, W, 1, 'rgba(255,255,255,0.5)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(255,255,255,0.35)');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 0, 124, W, 2, '#a1887f');
  },
  // 콜롬보항 부두 — 마닐라와 같은 구조에 몬순 하늘(무거운 구름) 톤만 입힌 판
  colombo: ctx => {
    R(ctx, 0, 0, W, 96, '#a3c6d9');
    R(ctx, 40, 22, 34, 5, 'rgba(255,255,255,0.75)'); R(ctx, 205, 14, 40, 5, 'rgba(255,255,255,0.65)');
    R(ctx, 120, 30, 26, 4, 'rgba(255,255,255,0.5)');
    R(ctx, 0, 96, W, 28, '#35849c');
    R(ctx, 0, 96, W, 1, 'rgba(255,255,255,0.45)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(255,255,255,0.3)');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 0, 124, W, 2, '#a1887f');
  },
  // 투아마시나항 부두 — 같은 구조에 열대 저녁빛 하늘과 짙은 해협 물 톤을 입힌 판
  toamasina: ctx => {
    R(ctx, 0, 0, W, 96, '#9bb7c9');
    R(ctx, 30, 20, 30, 4, 'rgba(255,255,255,0.7)'); R(ctx, 200, 12, 36, 5, 'rgba(255,255,255,0.6)');
    R(ctx, 0, 96, W, 28, '#2d6f8a');
    R(ctx, 0, 96, W, 1, 'rgba(255,255,255,0.45)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(255,255,255,0.3)');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 0, 124, W, 2, '#a1887f');
  },
  // 월비스베이항 부두 — 같은 구조에 안개 낀 회색 하늘과 차가운 대서양 물 톤을 입힌 판
  walvisbay: ctx => {
    R(ctx, 0, 0, W, 96, '#b4c1c9');
    R(ctx, 24, 24, 44, 5, 'rgba(255,255,255,0.7)'); R(ctx, 190, 16, 52, 5, 'rgba(255,255,255,0.65)');
    R(ctx, 110, 40, 60, 6, 'rgba(255,255,255,0.45)');
    R(ctx, 0, 96, W, 28, '#3a6478');
    R(ctx, 0, 96, W, 1, 'rgba(255,255,255,0.45)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(255,255,255,0.3)');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 0, 124, W, 2, '#a1887f');
  },
  // 니올레순항 부두 — 같은 구조에 눈·얼음 팔레트: 흐린 극지 하늘과 짙은 폴리냐 물, 눈 덮인 판자
  nyalesund: ctx => {
    R(ctx, 0, 0, W, 96, '#c9d6de');
    R(ctx, 28, 22, 44, 5, 'rgba(255,255,255,0.85)'); R(ctx, 196, 14, 54, 5, 'rgba(255,255,255,0.8)');
    R(ctx, 112, 38, 58, 6, 'rgba(255,255,255,0.55)');
    R(ctx, 0, 96, W, 28, '#274f66');
    R(ctx, 0, 96, W, 1, 'rgba(226,240,248,0.55)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(226,240,248,0.32)');
    for (let i = 0; i < 5; i++) R(ctx, 24 + i * 64, 112, 18, 3, 'rgba(244,249,252,0.75)');
    R(ctx, 0, 124, W, 56, '#b9c6ce');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#a2b1bb');
    R(ctx, 0, 124, W, 3, '#f4f9fc');
  },
  // 리스본항 부두 — 같은 구조에 석양 기운이 감도는 맑은 대서양 하늘과 깊은 청록 물 톤을 입힌 판
  lisbon: ctx => {
    R(ctx, 0, 0, W, 96, '#9cb8cc');
    R(ctx, 32, 20, 38, 4, 'rgba(255,248,236,0.75)'); R(ctx, 204, 14, 46, 5, 'rgba(255,248,236,0.65)');
    R(ctx, 128, 34, 42, 4, 'rgba(255,248,236,0.45)');
    R(ctx, 0, 96, W, 28, '#2d5870');
    R(ctx, 0, 96, W, 1, 'rgba(255,255,255,0.45)');
    for (let i = 0; i < 8; i++) R(ctx, 10 + i * 40, 104 + (i % 3) * 5, 12, 1, 'rgba(255,255,255,0.3)');
    R(ctx, 0, 124, W, 56, '#8d6e63');
    for (let i = 0; i < W; i += 26) R(ctx, i, 124, 1, 56, '#795548');
    R(ctx, 0, 124, W, 2, '#a1887f');
  },
};

/** 배경 그림의 맨 위 줄과 맨 아래 줄 색 — 세로 화면에서 그림 위아래 남는 자리를 같은 색으로 채운다.
 *  위 BACKDROPS의 첫 바탕(하늘/벽)과 마지막 바탕(바닥)과 같은 값이다 */
export const BASE_EDGE_COLORS: Record<BaseId, { top: string; bottom: string }> = {
  home: { top: '#6d4c41', bottom: '#8d6e63' },
  harbor: { top: '#8ecae6', bottom: '#8d6e63' },
  manila: { top: '#8ecae6', bottom: '#8d6e63' },
  colombo: { top: '#a3c6d9', bottom: '#8d6e63' },
  toamasina: { top: '#9bb7c9', bottom: '#8d6e63' },
  walvisbay: { top: '#b4c1c9', bottom: '#8d6e63' },
  lisbon: { top: '#9cb8cc', bottom: '#8d6e63' },
  nyalesund: { top: '#c9d6de', bottom: '#b9c6ce' },
};

/** 거점 배경만 그린다 — 가구와 라벨 없이 배경 위에 다른 표현을 얹을 때 쓴다 */
export function renderBaseBackdrop(ctx: Ctx, id: BaseId) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  BACKDROPS[id](ctx);
}

// 사람은 그리지 않는다 — 거점은 "들어와서 둘러보는 중" 1인칭 시점
export function renderBase(ctx: Ctx, pack: BasePack, info: BaseInfo) {
  renderBaseBackdrop(ctx, pack.id);
  for (const f of pack.furniture) {
    FURNITURE_SPRITES[f.sprite](ctx, f);
    label(ctx, facilityLabelText(f.label(info)), f.x + f.w / 2, f.y + f.labelDy, UI.gold, 8);
  }
  label(ctx, pack.headline, W / 2, 14, UI.text, 10);
}
