import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MASH_BREAK_HOLD_SEC,
  applyMashTap,
  createMashState,
  mashSfxCueForGauge,
  stepMashState,
  type MashPhase,
  type MashState,
} from '../../../../features/events/model/eventPullMash';
import type { EventPersonalPullSummary } from '../../../../features/events/model/events';
import type { PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import type { Look } from '../../../../game/content/wardrobe';
import { drawPerson } from '../../../../game/rendering/pixel/sprites/actors';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import { HOTKEY_TIER, hasModifier, useKeyScope } from '../../../ui/hotkeys';
import Inset from '../../../ui/Inset';
import PixelIcon from '../../../ui/PixelIcon';
import ProgressCount from '../../../ui/ProgressCount';
import ProgressMeter from '../../../ui/ProgressMeter';

const LOGICAL_W = 220;
const LOGICAL_H = 116;
const PX = 2;
const WATER_Y = 74;
const BOBBER_X = 110;
const LAND_Y = 64;
const HOIST_DURATION_SEC = 0.75;
const TOTAL_PULL_SEC = 1.9;

const CONFETTI_COLORS = ['#ffd54f', '#4fc3f7', '#f472b6', '#f2f7fb', '#fb923c'] as const;

interface StarSpec {
  readonly x: number;
  readonly y: number;
  readonly phase: number;
  readonly gold: boolean;
}

const STARS: readonly StarSpec[] = [
  { x: 14, y: 10, phase: 0, gold: false },
  { x: 32, y: 18, phase: 2, gold: true },
  { x: 54, y: 9, phase: 4, gold: false },
  { x: 78, y: 15, phase: 1, gold: false },
  { x: 108, y: 8, phase: 3, gold: true },
  { x: 134, y: 17, phase: 5, gold: false },
  { x: 162, y: 10, phase: 2, gold: false },
  { x: 186, y: 20, phase: 4, gold: true },
  { x: 206, y: 12, phase: 1, gold: false },
  { x: 24, y: 34, phase: 3, gold: false },
  { x: 148, y: 30, phase: 0, gold: false },
  { x: 198, y: 36, phase: 2, gold: false },
];

const SPLASH_DROPS: readonly [number, number, string, number][] = [
  [-28, -32, '#f2f7fb', 2],
  [-18, -42, '#4fc3f7', 2],
  [-8, -46, '#f2f7fb', 2],
  [9, -44, '#f2f7fb', 2],
  [19, -40, '#4fc3f7', 2],
  [29, -30, '#f2f7fb', 2],
  [-34, -18, '#9fd6ff', 1],
  [34, -20, '#9fd6ff', 1],
];

const GOLD_SPARKS: readonly [number, number, string, number][] = [
  [-38, -22, '#ffd54f', 2],
  [-22, -34, '#fff3b0', 2],
  [-6, -38, '#fb923c', 2],
  [8, -36, '#ffd54f', 2],
  [24, -32, '#fff3b0', 2],
  [38, -20, '#fb923c', 2],
  [-30, -4, '#fff3b0', 1],
  [32, -6, '#ffd54f', 1],
  [0, -26, '#ffd54f', 2],
];

type RevealAsyncState = 'idle' | 'pending' | 'resolved' | 'error';

function fillPx(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x) * PX, Math.round(y) * PX, Math.round(w) * PX, Math.round(h) * PX);
}

function drawLinePx(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
) {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  ctx.fillStyle = color;
  for (let step = 0; step < 300; step++) {
    ctx.fillRect(ix0 * PX, iy0 * PX, PX, PX);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; ix0 += sx; }
    if (e2 < dx) { err += dx; iy0 += sy; }
  }
}

function drawQuadRod(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
) {
  let prevX = x0;
  let prevY = y0;
  const segs = 12;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    drawLinePx(ctx, prevX, prevY, x, y, i < 5 ? '#795548' : '#b08968');
    drawLinePx(ctx, prevX, prevY + 1, x, y + 1, '#3e2723');
    prevX = x;
    prevY = y;
  }
}

function drawBobber(ctx: CanvasRenderingContext2D, cx: number, cy: number, clipY: number | null) {
  const rows: readonly [number, number, number, string][] = [
    [-7, 0, 1, '#ffd54f'],
    [-6, 0, 1, '#e03c3c'],
    [-5, -2, 5, '#0b101d'],
    [-4, -3, 7, '#0b101d'],
    [-4, -2, 5, '#e03c3c'],
    [-4, -1, 2, '#ff8a8a'],
    [-3, -4, 9, '#0b101d'],
    [-3, -3, 7, '#e03c3c'],
    [-3, -2, 2, '#ff8a8a'],
    [-2, -4, 9, '#0b101d'],
    [-2, -3, 7, '#e03c3c'],
    [-1, -4, 9, '#0b101d'],
    [-1, -3, 7, '#f2f7fb'],
    [0, -4, 9, '#0b101d'],
    [0, -3, 7, '#f2f7fb'],
    [0, 2, 2, '#b9c8dc'],
    [1, -3, 7, '#0b101d'],
    [1, -2, 5, '#f2f7fb'],
    [2, -2, 5, '#0b101d'],
  ];
  const baseY = Math.round(cy);
  for (const r of rows) {
    const py = baseY + r[0];
    if (clipY !== null && py > clipY) continue;
    fillPx(ctx, cx + r[1], py, r[2], 1, r[3]);
  }
}

function drawNightSea(ctx: CanvasRenderingContext2D, elapsedSec: number) {
  fillPx(ctx, 0, 0, LOGICAL_W, 24, '#08101f');
  fillPx(ctx, 0, 24, LOGICAL_W, 38, '#0c182d');
  fillPx(ctx, 0, 62, LOGICAL_W, 2, '#1d3557');
  fillPx(ctx, 0, 64, LOGICAL_W, LOGICAL_H - 64, '#11243f');
  fillPx(ctx, 0, 92, LOGICAL_W, LOGICAL_H - 92, '#0d1b31');

  fillPx(ctx, 20, 12, 8, 8, '#f4e7b5');
  fillPx(ctx, 24, 12, 5, 6, '#08101f');

  const tick = Math.floor(elapsedSec * 3);
  for (const s of STARS) {
    const bright = (tick + s.phase) % 6 !== 0;
    const col = s.gold ? (bright ? '#ffd54f' : '#7a6534') : (bright ? '#d8e4ff' : '#4a6085');
    fillPx(ctx, s.x, s.y, 1, 1, col);
  }

  const shift = Math.floor(elapsedSec * 8);
  for (let row = 0; row < 6; row++) {
    const y = 68 + row * 8;
    const dir = row % 2 === 0 ? 1 : -1;
    const off = ((shift * dir) % 32 + 32) % 32;
    for (let x = -32 + off; x < LOGICAL_W; x += 32) {
      fillPx(ctx, x, y, 10, 1, row < 2 ? '#1e3c64' : '#183254');
      fillPx(ctx, x + 16, y + 1, 6, 1, '#2b5485');
    }
  }

  const mj = Math.floor(elapsedSec * 2) % 2;
  fillPx(ctx, 18 + mj, 68, 9, 1, '#5d84b3');
  fillPx(ctx, 20 - mj, 76, 6, 1, '#3d6390');
  fillPx(ctx, 21 + mj, 84, 4, 1, '#2b5280');
}

function drawSplash(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number) {
  for (const d of SPLASH_DROPS) {
    const dx = Math.round(cx + d[0] * t);
    const dy = Math.round(cy + d[1] * t + 52 * t * t);
    if (dy <= cy + 4 && dy >= 4) {
      fillPx(ctx, dx, dy, d[3], d[3], d[2]);
    }
  }
}

function drawWaterBubbles(ctx: CanvasRenderingContext2D, cx: number, t: number, golden: boolean, intensity: number) {
  const count = golden ? 12 : 8;
  for (let b = 0; b < count; b++) {
    const spread = golden ? 10 + intensity * 12 : 14;
    const bx = Math.round(cx + Math.sin(b * 1.4 + t * (golden ? 14 : 10)) * spread);
    const rise = Math.round(((t * (golden ? 36 : 24) + b * 5) % (golden ? 18 : 10)) * (golden ? 0.5 + intensity : 1));
    const by = WATER_Y + 2 - rise;
    const color = golden
      ? (b % 2 === 0 ? '#ffd54f' : '#f2f7fb')
      : (b % 2 === 0 ? '#f2f7fb' : '#4fc3f7');
    fillPx(ctx, bx, by, 2, 2, color);
  }
}

function drawGoldSparks(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number) {
  for (const s of GOLD_SPARKS) {
    const sx = Math.round(cx + s[0] * t);
    const sy = Math.round(cy + s[1] * t + 18 * t * t);
    if (sx > 2 && sx < LOGICAL_W - 4 && sy > 2 && sy < LOGICAL_H - 4) {
      fillPx(ctx, sx, sy, s[3], s[3], s[2]);
    }
  }
}

function drawConfetti(ctx: CanvasRenderingContext2D, holdElapsedSec: number) {
  const count = 24;
  for (let i = 0; i < count; i++) {
    const sx = ((i * 29 + 17) % (LOGICAL_W - 20)) + 10;
    const speed = 18 + (i % 5) * 6;
    const sy = Math.round(((holdElapsedSec * speed + i * 19) % 88) + 6);
    const drift = Math.round(Math.sin(holdElapsedSec * 3.2 + i) * 3);
    fillPx(ctx, sx + drift, sy, 2, 2, CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
  }
}

function drawGoldPillar(ctx: CanvasRenderingContext2D, cx: number, bottomY: number, alpha: number) {
  if (alpha <= 0) return;
  const outer = Math.min(0.42, alpha);
  const inner = Math.min(0.5, alpha * 1.15);
  ctx.fillStyle = `rgba(255, 213, 79, ${outer.toFixed(2)})`;
  ctx.fillRect(Math.round(cx - 18) * PX, 0, 36 * PX, Math.round(bottomY) * PX);
  ctx.fillStyle = `rgba(255, 243, 196, ${inner.toFixed(2)})`;
  ctx.fillRect(Math.round(cx - 8) * PX, 0, 16 * PX, Math.round(bottomY) * PX);
}

function drawPixelBubble(ctx: CanvasRenderingContext2D, cx: number, topY: number, text: string) {
  const bx = Math.round(cx - 42);
  const by = Math.round(topY);
  const bw = 84;
  const bh = 16;
  fillPx(ctx, bx - 1, by, bw + 2, bh, '#0a1526');
  fillPx(ctx, bx, by - 1, bw, bh + 2, '#0a1526');
  fillPx(ctx, bx, by, bw, bh, '#ffd54f');
  fillPx(ctx, bx + 1, by + 1, bw - 2, bh - 2, '#14243d');
  fillPx(ctx, cx - 2, by + bh, 4, 2, '#ffd54f');
  fillPx(ctx, cx - 1, by + bh + 2, 2, 1, '#ffd54f');
  ctx.save();
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 14px "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, Math.round(cx) * PX, Math.round(by + bh / 2) * PX + 1);
  ctx.restore();
}

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}..`;
}

function drawNamePlate(ctx: CanvasRenderingContext2D, cx: number, y: number, label: string, width: number, highlight: boolean) {
  const bx = Math.round(cx - width / 2);
  fillPx(ctx, bx, y, width, 11, highlight ? '#ffd54f' : '#2b4568');
  fillPx(ctx, bx + 1, y + 1, width - 2, 9, '#0a1526');
  ctx.save();
  ctx.fillStyle = highlight ? '#ffd54f' : '#f2f7fb';
  ctx.font = 'bold 12px "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clipText(label, 7), Math.round(cx) * PX, Math.round(y + 5.5) * PX);
  ctx.restore();
}

function drawMiniTrophy(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  fillPx(ctx, cx - 4, cy - 6, 8, 5, '#ffd54f');
  fillPx(ctx, cx - 5, cy - 5, 1, 3, '#c9a227');
  fillPx(ctx, cx + 4, cy - 5, 1, 3, '#c9a227');
  fillPx(ctx, cx - 2, cy - 1, 4, 2, '#c9a227');
  fillPx(ctx, cx - 1, cy + 1, 2, 2, '#ffd54f');
  fillPx(ctx, cx - 4, cy + 3, 8, 2, '#ffd54f');
}

function drawCompletionPlaque(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  fillPx(ctx, cx - 5, cy - 5, 10, 10, '#2b4568');
  fillPx(ctx, cx - 4, cy - 4, 8, 8, '#101e34');
  fillPx(ctx, cx - 2, cy - 2, 4, 2, '#4fc3f7');
  fillPx(ctx, cx - 3, cy + 1, 6, 1, '#9db2ce');
}

function drawPersonalPullScene(
  ctx: CanvasRenderingContext2D,
  elapsedSec: number,
  mash: MashState,
  pullSec: number | null,
  myLook: Look,
  myNickname: string,
  outcome: EventPersonalPullSummary,
) {
  ctx.imageSmoothingEnabled = false;

  const isStruggle = mash.phase === 'struggle';
  const isBreak = mash.phase === 'break';

  let shakeX = 0;
  let shakeY = 0;
  if (isStruggle) {
    const amp = mash.lastTapFlash > 0.2 ? 2 : 1;
    shakeX = Math.round(Math.sin(elapsedSec * 48) * amp);
    shakeY = mash.lastTapFlash > 0.35 ? Math.round(Math.cos(elapsedSec * 52) * 1) : 0;
  } else if (isBreak) {
    shakeX = Math.round(Math.sin(elapsedSec * 60) * 2);
    shakeY = Math.round(Math.cos(elapsedSec * 56) * 1);
  }

  ctx.save();
  if (shakeX !== 0 || shakeY !== 0) {
    ctx.translate(shakeX * PX, shakeY * PX);
  }

  drawNightSea(ctx, elapsedSec);

  // 1) 입질 대기: 찌 2단 잠김 + 2단 파문 + 말풍선
  if (mash.phase === 'idle') {
    const bobCycle = elapsedSec % 1.8;
    const dip = (bobCycle > 0.25 && bobCycle < 0.42) || (bobCycle > 0.56 && bobCycle < 0.75) ? 3 : 0;
    const bobWave = Math.sin(elapsedSec * 4.5) * 1.2;
    const by = WATER_Y + Math.round(bobWave) + dip;
    const rodTipX = 166;
    const rodTipY = 20 + Math.round(Math.sin(elapsedSec * 4.5) * 1);
    drawQuadRod(ctx, LOGICAL_W - 2, 42, 192, 22, rodTipX, rodTipY);
    drawLinePx(ctx, rodTipX, rodTipY, BOBBER_X, by - 7, '#cbd8e8');
    drawBobber(ctx, BOBBER_X, by, WATER_Y + 1);

    const r1 = 5 + (Math.floor(elapsedSec * 12) % 12);
    const r2 = 5 + (Math.floor((elapsedSec + 0.45) * 12) % 12);
    fillPx(ctx, BOBBER_X - r1, WATER_Y + 1, r1 * 2, 1, '#4fc3f7');
    fillPx(ctx, BOBBER_X - r2, WATER_Y + 3, r2 * 2, 1, '#2d6ea3');

    const bubbleY = 34 + Math.round(Math.sin(elapsedSec * 4) * 1.5);
    drawPixelBubble(ctx, BOBBER_X, bubbleY, '입질이 왔어요');
    ctx.restore();
    return;
  }

  // 2) 힘겨루기 연타 구간
  if (isStruggle) {
    const ratio = Math.min(1, Math.max(0, mash.gauge / 100));
    const bend = 5 + ratio * 13 + mash.lastTapFlash * 3;
    const rodTipX = Math.round(166 - bend * 0.45);
    const rodTipY = Math.round(20 + bend);
    drawQuadRod(ctx, LOGICAL_W - 2, 42, 188, Math.round(12 + bend * 0.6), rodTipX, rodTipY);

    const bobX = BOBBER_X + Math.round(Math.sin(elapsedSec * 28) * (2 + ratio * 2));
    const bobY = WATER_Y + Math.round(3 + ratio * 5);
    drawLinePx(ctx, rodTipX, rodTipY, bobX, bobY - 5, ratio >= 0.6 ? '#ffd54f' : '#f2f7fb');
    drawBobber(ctx, bobX, bobY, WATER_Y + 1);
    drawWaterBubbles(ctx, bobX, elapsedSec, ratio >= 0.75, ratio);
    if (mash.lastTapFlash > 0.05) {
      drawSplash(ctx, bobX, WATER_Y, 1 - mash.lastTapFlash * 0.75);
    }
    drawPixelBubble(ctx, BOBBER_X, 26, '줄이 팽팽해요');
    ctx.restore();
    return;
  }

  // 3) 100% 돌파 구간: 낚싯대 최대 휨 + 수면 파열 물보라 + 올라와요
  if (isBreak) {
    const bp = Math.min(1, mash.breakElapsedSec / MASH_BREAK_HOLD_SEC);
    const bend = 20;
    const rodTipX = Math.round(166 - bend * 0.45);
    const rodTipY = Math.round(20 + bend);
    drawQuadRod(ctx, LOGICAL_W - 2, 42, 188, Math.round(12 + bend * 0.6), rodTipX, rodTipY);
    const by = WATER_Y + Math.round(bp * 11);
    drawLinePx(ctx, rodTipX, rodTipY, BOBBER_X, by - 5, '#ffd54f');
    drawBobber(ctx, BOBBER_X, by, WATER_Y + 1);
    drawSplash(ctx, BOBBER_X, WATER_Y, bp);
    drawWaterBubbles(ctx, BOBBER_X, elapsedSec, true, 1);
    drawPixelBubble(ctx, BOBBER_X, 24, '올라와요');
    ctx.restore();
    return;
  }

  // 4) 인양 완료 구간: 오직 내 픽셀 캐릭터 1명과 결과 표식(황금 빛기둥·트로피 또는 완주 기록 패)만 인양
  const t = Math.min(TOTAL_PULL_SEC, Math.max(0, pullSec ?? 0));
  const p = Math.min(1, t / HOIST_DURATION_SEC);
  const landed = p >= 1;
  const ease = 1 - Math.pow(1 - p, 2);

  const bend = landed ? 2 : Math.max(2, (1 - p) * 14);
  const lift = Math.min(1, 0.35 + p * 0.65);
  const rodTipX = Math.round(166 - bend * 0.45 + lift * 12);
  const rodTipY = Math.round(20 + bend - lift * 11);
  drawQuadRod(ctx, LOGICAL_W - 2, 42, 188, Math.round(12 + bend * 0.6), rodTipX, rodTipY);

  if (outcome.celebrated && p > 0.15) {
    drawGoldPillar(ctx, BOBBER_X, LAND_Y, landed ? 0.24 : 0.34);
  }

  // 단일 본인 받침대
  const pedW = 76;
  const pedH = 16;
  fillPx(ctx, BOBBER_X - pedW / 2, LAND_Y, pedW, pedH, outcome.celebrated ? '#ffd54f' : '#4fc3f7');
  fillPx(ctx, BOBBER_X - pedW / 2 + 1, LAND_Y + 1, pedW - 2, pedH - 2, '#14243d');
  if (landed) {
    ctx.save();
    ctx.fillStyle = outcome.celebrated ? '#ffd54f' : '#f2f7fb';
    ctx.font = 'bold 12px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(outcome.badgeLabel, BOBBER_X * PX, Math.round(LAND_Y + pedH / 2) * PX);
    ctx.restore();
  }

  let ay = LAND_Y;
  if (!landed) {
    const arc = Math.sin(p * Math.PI) * 26;
    ay = Math.round((WATER_Y + 14) * (1 - ease) + LAND_Y * ease - arc);
    drawSplash(ctx, BOBBER_X, WATER_Y, Math.min(1, p * 1.4));
    drawLinePx(ctx, rodTipX, rodTipY, BOBBER_X, ay - 18, outcome.celebrated ? '#ffd54f' : '#f2f7fb');
  } else if (outcome.celebrated) {
    const hop = Math.round(Math.abs(Math.sin((t - HOIST_DURATION_SEC) * 8) * 4));
    ay = LAND_Y - hop;
  }

  ctx.save();
  ctx.scale(PX, PX);
  drawPerson(ctx, BOBBER_X, Math.round(ay), myLook);
  ctx.restore();

  if (p >= 0.85) {
    if (outcome.celebrated) {
      drawMiniTrophy(ctx, BOBBER_X + 18, ay - 12);
    } else {
      drawCompletionPlaque(ctx, BOBBER_X + 18, ay - 12);
    }
  }

  if (landed) {
    const holdElapsed = t - HOIST_DURATION_SEC;
    if (outcome.celebrated) {
      if (holdElapsed <= 0.9) {
        drawGoldSparks(ctx, BOBBER_X, LAND_Y - 12, Math.min(1, holdElapsed * 1.35));
      }
      drawConfetti(ctx, holdElapsed);
    }
    drawNamePlate(ctx, BOBBER_X, LAND_Y + pedH + 2, myNickname, pedW, outcome.celebrated);
  }

  if (outcome.celebrated && t <= 0.18) {
    const flashAlpha = Math.max(0, 1 - t / 0.18) * 0.36;
    ctx.fillStyle = `rgba(255, 246, 214, ${flashAlpha.toFixed(2)})`;
    ctx.fillRect(0, 0, LOGICAL_W * PX, LOGICAL_H * PX);
  }

  ctx.restore();
}

/** 본인 결과 전용 낚아올림 연출 (연타 힘겨루기 돌파 시 서버 개봉 후 내 픽셀 아바타와 결과 표식만 인양한다) */
export default function EventPullReveal({
  myLook,
  myNickname,
  revealed,
  celebrated,
  pullBadgeLabel,
  onRequestReveal,
  onComplete,
  onPullSfx,
}: {
  myLook: Look;
  myNickname: string;
  /** 이미 서버 개봉이 끝난 상태(연출 다시 보기)면 true -> API 호출 생략 */
  revealed: boolean;
  celebrated: boolean;
  pullBadgeLabel: string;
  onRequestReveal?: () => Promise<EventPersonalPullSummary>;
  onComplete: () => void;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
}) {
  const [phase, setPhase] = useState<MashPhase>('idle');
  const [gaugePct, setGaugePct] = useState(0);
  const [revealState, setRevealState] = useState<RevealAsyncState>(() => (revealed ? 'resolved' : 'idle'));
  const [revealError, setRevealError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const mashRef = useRef<MashState>(createMashState());
  const pullStartRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const firedCuesRef = useRef<Set<string>>(new Set());
  const uiGaugeRef = useRef(0);
  const uiPhaseRef = useRef<MashPhase>('idle');

  const revealedRef = useRef(revealed);
  const revealStateRef = useRef<RevealAsyncState>(revealed ? 'resolved' : 'idle');
  const skipAfterResolveRef = useRef(false);
  const outcomeRef = useRef<EventPersonalPullSummary>({ celebrated, badgeLabel: pullBadgeLabel });

  const onRequestRevealRef = useRef(onRequestReveal);
  const onCompleteRef = useRef(onComplete);
  const onPullSfxRef = useRef(onPullSfx);
  const myLookRef = useRef(myLook);
  const myNicknameRef = useRef(myNickname);

  useEffect(() => {
    onRequestRevealRef.current = onRequestReveal;
  }, [onRequestReveal]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    onPullSfxRef.current = onPullSfx;
  }, [onPullSfx]);

  useEffect(() => {
    myLookRef.current = myLook;
    myNicknameRef.current = myNickname;
  }, [myLook, myNickname]);

  useEffect(() => {
    if (revealed && revealStateRef.current === 'idle') {
      revealedRef.current = true;
      revealStateRef.current = 'resolved';
      outcomeRef.current = { celebrated, badgeLabel: pullBadgeLabel };
    }
  }, [revealed, celebrated, pullBadgeLabel]);

  const syncUi = useCallback((next: MashState) => {
    const rounded = Math.round(next.gauge);
    if (uiPhaseRef.current !== next.phase) {
      uiPhaseRef.current = next.phase;
      setPhase(next.phase);
    }
    if (uiGaugeRef.current !== rounded) {
      uiGaugeRef.current = rounded;
      setGaugePct(rounded);
    }
  }, []);

  const finishReveal = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  const triggerRevealRequest = useCallback((skipAfter: boolean) => {
    if (skipAfter) skipAfterResolveRef.current = true;

    if (revealedRef.current || revealStateRef.current === 'resolved' || !onRequestRevealRef.current) {
      revealStateRef.current = 'resolved';
      setRevealState('resolved');
      setRevealError(null);
      if (skipAfterResolveRef.current) finishReveal();
      return;
    }

    if (revealStateRef.current === 'pending') return;

    revealStateRef.current = 'pending';
    setRevealState('pending');
    setRevealError(null);

    void onRequestRevealRef.current().then(
      summary => {
        outcomeRef.current = summary;
        revealedRef.current = true;
        revealStateRef.current = 'resolved';
        setRevealState('resolved');
        setRevealError(null);
        if (skipAfterResolveRef.current) {
          finishReveal();
        }
      },
      () => {
        revealStateRef.current = 'error';
        setRevealState('error');
        setRevealError('결과를 불러오지 못했어요. 다시 시도해 주세요.');
      },
    );
  }, [finishReveal]);

  const handleTap = useCallback(() => {
    if (completedRef.current) return;
    if (revealStateRef.current === 'pending' || revealStateRef.current === 'error') return;
    const prev = mashRef.current;
    if (prev.phase === 'break' || prev.phase === 'pulling') return;
    const next = applyMashTap(prev);
    mashRef.current = next;
    syncUi(next);
    if (next.phase === 'break') {
      firedCuesRef.current = new Set(['hook']);
      onPullSfxRef.current?.('hook');
      triggerRevealRequest(false);
    } else {
      onPullSfxRef.current?.(mashSfxCueForGauge(next.gauge));
    }
  }, [syncUi, triggerRevealRequest]);

  const handleSkip = useCallback(() => {
    if (completedRef.current) return;
    if (revealStateRef.current === 'pending') {
      skipAfterResolveRef.current = true;
      return;
    }
    triggerRevealRequest(true);
  }, [triggerRevealRequest]);

  const handleRetry = useCallback(() => {
    if (completedRef.current) return;
    triggerRevealRequest(skipAfterResolveRef.current);
  }, [triggerRevealRequest]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d') ?? null;

    let rafId = 0;
    let baseTime: number | null = null;
    let lastTime: number | null = null;
    let active = true;

    const frame = (now: number) => {
      if (!active) return;
      if (baseTime === null) baseTime = now;
      const rawDt = lastTime === null ? 0 : Math.max(0, (now - lastTime) / 1000);
      lastTime = now;
      const elapsedSec = (now - baseTime) / 1000;

      const cur = mashRef.current;
      if (cur.phase === 'struggle') {
        const dtSec = Math.min(0.25, rawDt);
        const next = stepMashState(cur, dtSec);
        if (next !== cur) {
          mashRef.current = next;
          syncUi(next);
        }
      } else if (cur.phase === 'break') {
        const dtSec = Math.min(1, rawDt);
        const nextElapsed = Math.min(MASH_BREAK_HOLD_SEC, cur.breakElapsedSec + dtSec);
        const readyToPull = nextElapsed >= MASH_BREAK_HOLD_SEC && revealStateRef.current === 'resolved';
        const next: MashState = {
          ...cur,
          phase: readyToPull ? 'pulling' : 'break',
          breakElapsedSec: nextElapsed,
          lastTapFlash: Math.max(0, cur.lastTapFlash - dtSec * 4.5),
        };
        mashRef.current = next;
        syncUi(next);
        if (next.phase === 'pulling' && pullStartRef.current === null) {
          pullStartRef.current = now;
          const cue: PullRevealSfxCue = outcomeRef.current.celebrated ? 'legend' : 'splash';
          firedCuesRef.current.add('hoist');
          onPullSfxRef.current?.(cue);
        }
      }

      const activeMash = mashRef.current;
      if (activeMash.phase === 'pulling') {
        if (pullStartRef.current === null) pullStartRef.current = now;
        const pullSec = Math.min(TOTAL_PULL_SEC, (now - pullStartRef.current) / 1000);
        if (pullSec >= HOIST_DURATION_SEC && !firedCuesRef.current.has('settle')) {
          firedCuesRef.current.add('settle');
          onPullSfxRef.current?.('settle');
        }
        if (ctx) {
          drawPersonalPullScene(
            ctx,
            elapsedSec,
            activeMash,
            pullSec,
            myLookRef.current,
            myNicknameRef.current,
            outcomeRef.current,
          );
        }
        if (pullSec >= TOTAL_PULL_SEC) {
          finishReveal();
          return;
        }
      } else if (ctx) {
        drawPersonalPullScene(
          ctx,
          elapsedSec,
          activeMash,
          null,
          myLookRef.current,
          myNicknameRef.current,
          outcomeRef.current,
        );
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [finishReveal, syncUi]);

  useKeyScope(e => {
    const isTriggerKey = e.code === 'Space' || e.key === ' ' || e.code === 'Enter' || e.key === 'Enter';
    if (!isTriggerKey) return;
    if (hasModifier(e)) return;
    if (completedRef.current) return;
    if (revealStateRef.current === 'pending' || revealStateRef.current === 'error') return;
    const curPhase = mashRef.current.phase;
    if (curPhase === 'break' || curPhase === 'pulling') return;
    const target = e.target as HTMLElement | null;
    if (target) {
      const tag = target.tagName;
      if ((tag === 'BUTTON' || tag === 'A') && target !== buttonRef.current) return;
    }
    e.preventDefault();
    if (e.repeat) return true;
    handleTap();
    return true;
  }, { tier: HOTKEY_TIER.STAGE_CONFIRM + 1 });

  const isPending = revealState === 'pending';
  const isError = revealState === 'error';
  const isLocked = phase === 'break' || phase === 'pulling' || isPending;
  const showGauge = phase === 'struggle' || phase === 'break';

  const statusText = phase === 'idle'
    ? '내 결과에 입질이 왔어요.'
    : phase === 'struggle'
      ? '줄이 팽팽해요.'
      : phase === 'break'
        ? '내 결과가 올라와요.'
        : '내 결과를 낚아 올렸어요.';

  const primaryLabel = phase === 'idle'
    ? '챔질해서 결과 낚기'
    : phase === 'struggle'
      ? '힘껏 당기기'
      : phase === 'break'
        ? '결과를 건져 올리는 중'
        : '결과 확인하기';

  return (
    <div
      className="flex flex-col gap-2.5"
      aria-label="결과 개봉 연출"
    >
      <Inset tone="deep" className="w-full flex flex-col gap-2 p-1.5">
        <canvas
          ref={canvasRef}
          width={LOGICAL_W * PX}
          height={LOGICAL_H * PX}
          onClick={handleTap}
          aria-label="내 결과 낚아올림 캔버스"
          className="block w-full max-w-[440px] mx-auto aspect-[220/116] [image-rendering:pixelated] cursor-pointer select-none touch-manipulation"
        />
        <div className="w-full max-w-[440px] mx-auto flex flex-col gap-1.5 px-1">
          <span className="text-xs font-bold text-gold break-keep">{statusText}</span>
          {showGauge && (
            <ProgressMeter
              current={gaugePct}
              target={100}
              tone={gaugePct >= 100 ? 'gold' : 'accent'}
              stacked
              heightClass="h-3"
              ariaLabel="당기는 힘"
              leftLabel={<span className="font-bold text-text">당기는 힘</span>}
              rightLabel={<ProgressCount value={`${gaugePct}%`} className="text-2xs" />}
              className="w-full"
            />
          )}
          {revealError && (
            <p role="alert" className="m-0 text-xs text-danger break-keep">
              {revealError}
            </p>
          )}
        </div>
      </Inset>

      <ButtonRow>
        {isError ? (
          <Button size="sm" variant="primary" onClick={handleRetry}>
            다시 시도
          </Button>
        ) : (
          <>
            {phase !== 'pulling' && (
              <Button size="sm" variant="ghost" disabled={isPending} onClick={handleSkip}>
                결과 바로 보기
              </Button>
            )}
            <Button
              ref={buttonRef}
              size="sm"
              variant="primary"
              disabled={phase === 'pulling' ? false : isLocked}
              aria-busy={isLocked && phase !== 'pulling'}
              onClick={phase === 'pulling' ? finishReveal : handleTap}
              className="min-w-[168px]"
            >
              <PixelIcon glyph="rod" size={14} />
              {primaryLabel}
            </Button>
          </>
        )}
      </ButtonRow>
    </div>
  );
}
