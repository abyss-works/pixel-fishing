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
import type { EventPullCatch, EventResultStageMode } from '../../../../features/events/model/events';
import type { PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import { drawPerson } from '../../../../game/rendering/pixel/sprites/actors';
import { useMobileLayout } from '../../../layouts/useMobileLayout';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import { HOTKEY_TIER, hasModifier, useKeyScope } from '../../../ui/hotkeys';
import Inset from '../../../ui/Inset';
import PixelIcon from '../../../ui/PixelIcon';

const LOGICAL_W = 220;
const LOGICAL_H = 116;
const PX = 2;
const WATER_Y = 74;
const BOBBER_X = 110;
const MAX_CANVAS_CATCHES = 5;

const HOOK_END_SEC = 0.55;
const PRE_CROWN_DURATION_SEC = 0.65;

const PULL_TIMING: Record<
  EventResultStageMode,
  { readonly totalSec: number; readonly reelEndSec: number; readonly holdStartSec: number }
> = {
  'single-winner': { totalSec: 3.6, reelEndSec: 1.6, holdStartSec: 2.25 },
  'multi-winner': { totalSec: 5.0, reelEndSec: 1.5, holdStartSec: 3.6 },
  podium: { totalSec: 5.3, reelEndSec: 1.55, holdStartSec: 3.95 },
};

const REEL_CUES: readonly PullRevealSfxCue[] = ['reel1', 'reel2', 'reel3', 'reel4'];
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

interface PullSlot {
  readonly item: EventPullCatch;
  readonly x: number;
  readonly landY: number;
  readonly startSec: number;
  readonly durSec: number;
  readonly pedH: number;
  readonly pedW: number;
  readonly cue: PullRevealSfxCue;
  readonly rankText?: string;
  readonly trophy?: boolean;
  readonly crownBeam?: boolean;
}

interface PullPlan {
  readonly totalSec: number;
  readonly reelEndSec: number;
  readonly holdStartSec: number;
  readonly preCrownStartSec: number | null;
  readonly preCrownEndSec: number | null;
  readonly preCrownX: number;
  readonly flashPeakSec: number | null;
  readonly slots: readonly PullSlot[];
}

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

  // 초승달
  fillPx(ctx, 20, 12, 8, 8, '#f4e7b5');
  fillPx(ctx, 24, 12, 5, 6, '#08101f');

  // 반짝이는 픽셀 별
  const tick = Math.floor(elapsedSec * 3);
  for (const s of STARS) {
    const bright = (tick + s.phase) % 6 !== 0;
    const col = s.gold ? (bright ? '#ffd54f' : '#7a6534') : (bright ? '#d8e4ff' : '#4a6085');
    fillPx(ctx, s.x, s.y, 1, 1, col);
  }

  // 수면 물결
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

  // 달빛 반사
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

function drawQuestionSilhouette(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  golden: boolean,
) {
  const sx = Math.round(cx);
  const sy = Math.round(y);
  fillPx(ctx, sx - 10, sy, 20, 10, '#071426');
  fillPx(ctx, sx - 8, sy - 2, 16, 2, golden ? '#5c4714' : '#14375c');
  fillPx(ctx, sx - 8, sy + 10, 16, 1, golden ? '#ffd54f' : '#2d6ea3');
  ctx.save();
  ctx.font = 'bold 16px "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#07111f';
  ctx.fillText('?', sx * PX + 1, (sy + 5) * PX + 1);
  ctx.fillStyle = golden ? '#ffd54f' : '#4fc3f7';
  ctx.fillText('?', sx * PX, (sy + 5) * PX);
  ctx.restore();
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
  const count = 26;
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
  const outer = Math.min(0.48, alpha);
  const inner = Math.min(0.55, alpha * 1.15);
  ctx.fillStyle = `rgba(255, 213, 79, ${outer.toFixed(2)})`;
  ctx.fillRect(Math.round(cx - 15) * PX, 0, 30 * PX, Math.round(bottomY) * PX);
  ctx.fillStyle = `rgba(255, 243, 196, ${inner.toFixed(2)})`;
  ctx.fillRect(Math.round(cx - 7) * PX, 0, 14 * PX, Math.round(bottomY) * PX);
}

function drawPixelBubble(ctx: CanvasRenderingContext2D, cx: number, topY: number, text: string) {
  const bx = Math.round(cx - 38);
  const by = Math.round(topY);
  const bw = 76;
  const bh = 16;
  fillPx(ctx, bx - 1, by, bw + 2, bh, '#0a1526');
  fillPx(ctx, bx, by - 1, bw, bh + 2, '#0a1526');
  fillPx(ctx, bx, by, bw, bh, '#ffd54f');
  fillPx(ctx, bx + 1, by + 1, bw - 2, bh - 2, '#14243d');
  fillPx(ctx, cx - 2, by + bh, 4, 2, '#ffd54f');
  fillPx(ctx, cx - 1, by + bh + 2, 2, 1, '#ffd54f');
  ctx.save();
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 16px "Noto Sans KR", sans-serif';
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
  const bw = width;
  const bx = Math.round(cx - bw / 2);
  fillPx(ctx, bx, y, bw, 11, highlight ? '#ffd54f' : '#2b4568');
  fillPx(ctx, bx + 1, y + 1, bw - 2, 9, '#0a1526');
  ctx.save();
  ctx.fillStyle = highlight ? '#ffd54f' : '#f2f7fb';
  ctx.font = 'bold 12px "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxChars = bw >= 52 ? 6 : bw >= 42 ? 5 : 4;
  ctx.fillText(clipText(label, maxChars), Math.round(cx) * PX, Math.round(y + 5.5) * PX);
  ctx.restore();
}

function drawOverflowBadge(ctx: CanvasRenderingContext2D, extraCount: number) {
  const bw = 34;
  const bh = 12;
  const bx = LOGICAL_W - bw - 6;
  const by = 6;
  fillPx(ctx, bx, by, bw, bh, '#ffd54f');
  fillPx(ctx, bx + 1, by + 1, bw - 2, bh - 2, '#14243d');
  ctx.save();
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 13px "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`+${extraCount}명`, Math.round(bx + bw / 2) * PX, Math.round(by + bh / 2) * PX);
  ctx.restore();
}

function drawMiniTrophy(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  fillPx(ctx, cx - 3, cy - 6, 6, 4, '#ffd54f');
  fillPx(ctx, cx - 2, cy - 2, 4, 2, '#c9a227');
  fillPx(ctx, cx - 1, cy, 2, 2, '#ffd54f');
  fillPx(ctx, cx - 3, cy + 2, 6, 1, '#ffd54f');
}

function buildPullPlan(mode: EventResultStageMode, catches: readonly EventPullCatch[]): PullPlan {
  const timing = PULL_TIMING[mode];
  if (catches.length === 0) {
    return {
      ...timing,
      preCrownStartSec: null,
      preCrownEndSec: null,
      preCrownX: BOBBER_X,
      flashPeakSec: null,
      slots: [],
    };
  }

  if (mode === 'single-winner') {
    const startSec = timing.reelEndSec;
    const durSec = timing.holdStartSec - startSec;
    return {
      ...timing,
      preCrownStartSec: null,
      preCrownEndSec: null,
      preCrownX: BOBBER_X,
      flashPeakSec: startSec + 0.04,
      slots: [{
        item: catches[0],
        x: 110,
        landY: 62,
        startSec,
        durSec,
        pedH: 16,
        pedW: 68,
        cue: 'legend',
        crownBeam: true,
      }],
    };
  }

  if (mode === 'podium') {
    // 3위 -> 2위 -> 0.65초 뜸 들이기 -> 1위 순서로 낚아 올려 2-1-3 단상에 착지시킨다
    const byRank = new Map<number, EventPullCatch>();
    for (const c of catches) {
      if (c.rank !== undefined && !byRank.has(c.rank)) byRank.set(c.rank, c);
    }
    const p3 = byRank.get(3) ?? catches[2];
    const p2 = byRank.get(2) ?? catches[1];
    const p1 = byRank.get(1) ?? catches[0];

    const slots: PullSlot[] = [];
    let cursor = timing.reelEndSec;
    if (p3) {
      slots.push({
        item: p3,
        x: 170,
        landY: 68,
        startSec: cursor,
        durSec: 0.5,
        pedH: 12,
        pedW: 48,
        cue: 'splash',
        rankText: '3위',
      });
      cursor += 0.6;
    }
    if (p2) {
      slots.push({
        item: p2,
        x: 50,
        landY: 64,
        startSec: cursor,
        durSec: 0.5,
        pedH: 16,
        pedW: 48,
        cue: 'splash',
        rankText: '2위',
      });
      cursor += 0.5;
    }

    let preCrownStartSec: number | null = null;
    let preCrownEndSec: number | null = null;
    let flashPeakSec: number | null = null;
    if (p1) {
      preCrownStartSec = cursor;
      preCrownEndSec = cursor + PRE_CROWN_DURATION_SEC;
      const firstStart = preCrownEndSec;
      const firstDur = Math.max(0.55, timing.holdStartSec - firstStart);
      flashPeakSec = firstStart + 0.04;
      slots.push({
        item: p1,
        x: 110,
        landY: 58,
        startSec: firstStart,
        durSec: firstDur,
        pedH: 22,
        pedW: 48,
        cue: 'legend',
        rankText: '1위',
        trophy: true,
        crownBeam: true,
      });
    }

    return {
      ...timing,
      preCrownStartSec,
      preCrownEndSec,
      preCrownX: 110,
      flashPeakSec,
      slots,
    };
  }

  const visible = catches.slice(0, MAX_CANVAS_CATCHES);
  const presets: Record<number, { xs: readonly number[]; pedW: number }> = {
    1: { xs: [110], pedW: 64 },
    2: { xs: [70, 150], pedW: 54 },
    3: { xs: [48, 110, 172], pedW: 48 },
    4: { xs: [34, 85, 136, 186], pedW: 42 },
    5: { xs: [26, 68, 110, 152, 194], pedW: 36 },
  };
  const preset = presets[visible.length] ?? presets[5];
  const pullSpan = timing.holdStartSec - timing.reelEndSec;
  const step = pullSpan / visible.length;
  const durSec = Math.min(0.45, step * 0.9);
  const slots: PullSlot[] = visible.map((item, idx) => ({
    item,
    x: preset.xs[idx],
    landY: 66,
    startSec: timing.reelEndSec + idx * step,
    durSec,
    pedH: 10,
    pedW: preset.pedW,
    cue: idx === visible.length - 1 ? 'epic' : 'splash',
  }));

  return {
    ...timing,
    preCrownStartSec: null,
    preCrownEndSec: null,
    preCrownX: BOBBER_X,
    flashPeakSec: null,
    slots,
  };
}

function triggerTimelineCues(
  t: number,
  plan: PullPlan,
  fired: Set<string>,
  emit: (cue: PullRevealSfxCue) => void,
) {
  const fireOnce = (key: string, cue: PullRevealSfxCue) => {
    if (fired.has(key)) return;
    fired.add(key);
    emit(cue);
  };

  // 릴링 단계 4단 피치 상승 효과음
  if (t >= HOOK_END_SEC) {
    const reelSpan = Math.max(0.01, plan.reelEndSec - HOOK_END_SEC);
    for (let i = 0; i < REEL_CUES.length; i++) {
      const cueAt = HOOK_END_SEC + (reelSpan * i) / REEL_CUES.length;
      if (t >= cueAt) {
        fireOnce(REEL_CUES[i], REEL_CUES[i]);
      }
    }
  }

  // 시상대 1위 직전 뜸 들이기 긴장음
  if (plan.preCrownStartSec !== null && t >= plan.preCrownStartSec) {
    fireOnce('preCrown', 'preCrown');
  }

  // 슬롯별 순차 인양 효과음
  for (let i = 0; i < plan.slots.length; i++) {
    if (t >= plan.slots[i].startSec) {
      fireOnce(`slot-${i}`, plan.slots[i].cue);
    }
  }

  // 착지 여운 팡파르
  if (t >= plan.holdStartSec) {
    fireOnce('settle', 'settle');
  }
}

function drawPullScene(
  ctx: CanvasRenderingContext2D,
  elapsedSec: number,
  mash: MashState,
  pullSec: number | null,
  mode: EventResultStageMode,
  catches: readonly EventPullCatch[],
  plan: PullPlan,
) {
  ctx.imageSmoothingEnabled = false;

  const isStruggle = mash.phase === 'struggle';
  const isBreak = mash.phase === 'break';
  const isReeling = mash.phase === 'pulling' && pullSec !== null && pullSec >= HOOK_END_SEC && pullSec < plan.reelEndSec;
  const isPreCrown =
    mash.phase === 'pulling' &&
    pullSec !== null &&
    plan.preCrownStartSec !== null &&
    plan.preCrownEndSec !== null &&
    pullSec >= plan.preCrownStartSec &&
    pullSec < plan.preCrownEndSec;

  // 힘겨루기, 돌파, 릴링, 1위 직전 뜸 들이기 동안 1-2px 정수 흔들림
  let shakeX = 0;
  let shakeY = 0;
  if (isStruggle) {
    const amp = mash.lastTapFlash > 0.2 ? 2 : 1;
    shakeX = Math.round(Math.sin(elapsedSec * 48) * amp);
    shakeY = mash.lastTapFlash > 0.35 ? Math.round(Math.cos(elapsedSec * 52) * 1) : 0;
  } else if (isBreak) {
    shakeX = Math.round(Math.sin(elapsedSec * 60) * 2);
    shakeY = Math.round(Math.cos(elapsedSec * 56) * 1);
  } else if (isReeling || isPreCrown) {
    shakeX = Math.round(Math.sin((pullSec ?? 0) * (isPreCrown ? 52 : 44)) * 1);
    shakeY = isPreCrown ? Math.round(Math.cos((pullSec ?? 0) * 46) * 1) : 0;
  }

  ctx.save();
  if (shakeX !== 0 || shakeY !== 0) {
    ctx.translate(shakeX * PX, shakeY * PX);
  }

  drawNightSea(ctx, elapsedSec);

  // 1) 입질 대기: 찌 톡톡 2단 잠김 + 2단 파문 + 말풍선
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

    // 2단 파문
    const r1 = 5 + (Math.floor(elapsedSec * 12) % 12);
    const r2 = 5 + (Math.floor((elapsedSec + 0.45) * 12) % 12);
    fillPx(ctx, BOBBER_X - r1, WATER_Y + 1, r1 * 2, 1, '#4fc3f7');
    fillPx(ctx, BOBBER_X - r2, WATER_Y + 3, r2 * 2, 1, '#2d6ea3');

    const bubbleY = 36 + Math.round(Math.sin(elapsedSec * 4) * 1.5);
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

  // 4) 인양 타임라인 구간
  const t = Math.min(plan.totalSec, Math.max(0, pullSec ?? HOOK_END_SEC));
  const inHook = t < HOOK_END_SEC;
  const inHold = t >= plan.holdStartSec;

  // 낚싯대 휨 계산
  let bend = 0;
  let lift = 0;
  if (inHook) {
    bend = Math.sin((t / HOOK_END_SEC) * Math.PI) * 18;
  } else if (isReeling) {
    bend = 11 + Math.sin(t * 28) * 3;
    lift = 0.25;
  } else if (isPreCrown) {
    bend = 15 + Math.sin(t * 36) * 2.5;
    lift = 0.4;
  } else if (!inHold) {
    const pullRatio = (t - plan.reelEndSec) / Math.max(0.01, plan.holdStartSec - plan.reelEndSec);
    bend = Math.max(2, (1 - pullRatio) * 10);
    lift = Math.min(1, 0.4 + pullRatio * 0.6);
  } else {
    bend = 1;
    lift = 1;
  }

  const rodTipX = Math.round(166 - bend * 0.45 + lift * 12);
  const rodTipY = Math.round(20 + bend - lift * 11);
  drawQuadRod(ctx, LOGICAL_W - 2, 42, 188, Math.round(12 + bend * 0.6), rodTipX, rodTipY);

  // 물음표 실루엣 릴링 구간
  if (isReeling) {
    const rp = (t - HOOK_END_SEC) / Math.max(0.01, plan.reelEndSec - HOOK_END_SEC);
    const silX = BOBBER_X + Math.round(Math.sin(t * 32) * 4);
    const silY = WATER_Y + 14 - Math.round(rp * 8);
    drawLinePx(ctx, rodTipX, rodTipY, silX, WATER_Y + 2, '#f2f7fb');
    drawWaterBubbles(ctx, BOBBER_X, t, false, rp);
    drawQuestionSilhouette(ctx, silX, silY, false);
  }

  // 시상대 1위 직전 0.65초 뜸 들이기 (수면 기포 고조 + 황금 빛기둥)
  if (isPreCrown && plan.preCrownStartSec !== null && plan.preCrownEndSec !== null) {
    const pp = (t - plan.preCrownStartSec) / Math.max(0.01, plan.preCrownEndSec - plan.preCrownStartSec);
    const silX = plan.preCrownX + Math.round(Math.sin(t * 42) * 3);
    drawGoldPillar(ctx, plan.preCrownX, WATER_Y, 0.14 + pp * 0.34);
    drawLinePx(ctx, rodTipX, rodTipY, silX, WATER_Y + 2, '#ffd54f');
    drawWaterBubbles(ctx, plan.preCrownX, t, true, pp);
    drawQuestionSilhouette(ctx, silX, WATER_Y + 6, true);
  }

  // 순차 인양 및 단상 착지
  let activeSlot: PullSlot | null = null;
  for (const s of plan.slots) {
    if (t >= s.startSec && t < s.startSec + s.durSec) activeSlot = s;
  }

  for (let idx = 0; idx < plan.slots.length; idx++) {
    const s = plan.slots[idx];
    if (t < s.startSec) continue;
    const localT = Math.min(1, (t - s.startSec) / Math.max(0.01, s.durSec));
    const landed = localT >= 1;

    // 착지 받침대
    const pedTop = s.landY;
    const isGoldPed = Boolean(s.item.me || s.trophy || s.crownBeam);
    fillPx(ctx, s.x - s.pedW / 2, pedTop, s.pedW, s.pedH, isGoldPed ? '#ffd54f' : '#2b4568');
    fillPx(ctx, s.x - s.pedW / 2 + 1, pedTop + 1, s.pedW - 2, s.pedH - 2, '#14243d');
    if (landed) {
      const pedLabel = s.rankText ?? (s.item.me ? '나 당첨' : s.item.badge);
      ctx.save();
      ctx.fillStyle = isGoldPed ? '#ffd54f' : '#9db2ce';
      ctx.font = 'bold 12px "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pedLabel, Math.round(s.x) * PX, Math.round(pedTop + s.pedH / 2) * PX);
      ctx.restore();
    }

    // 아바타 위치 계산 (수면 아래에서 포물선으로 인양)
    let ax = s.x;
    let ay = s.landY;
    if (!landed) {
      const ease = 1 - Math.pow(1 - localT, 2);
      ax = Math.round(BOBBER_X + (s.x - BOBBER_X) * ease);
      const arc = Math.sin(localT * Math.PI) * 32;
      ay = Math.round((WATER_Y + 14) * (1 - ease) + s.landY * ease - arc);
      drawSplash(ctx, BOBBER_X, WATER_Y, Math.min(1, localT * 1.4));
    } else if (inHold) {
      const hop = Math.round(Math.abs(Math.sin((t - plan.holdStartSec) * 8 + idx) * 4));
      ay = s.landY - hop;
    }

    if (s.crownBeam && localT > 0.15) {
      drawGoldPillar(ctx, s.x, s.landY, inHold ? 0.24 : 0.34);
    }

    if (activeSlot === s) {
      drawLinePx(ctx, rodTipX, rodTipY, ax, ay - 18, '#ffd54f');
      fillPx(ctx, ax + 6, ay - 14, 5, 5, '#ffd54f');
      fillPx(ctx, ax + 7, ay - 13, 3, 3, '#fb923c');
    }

    // 실제 인게임 픽셀 아바타 렌더 (모자, 의상, 코스튬 반영)
    ctx.save();
    ctx.scale(PX, PX);
    drawPerson(ctx, Math.round(ax), Math.round(ay), s.item.look);
    ctx.restore();

    if (s.trophy && landed) {
      drawMiniTrophy(ctx, ax, ay - 26);
    }

    if (landed) {
      const sparkElapsed = t - (s.startSec + s.durSec);
      if (sparkElapsed <= 0.9) {
        drawGoldSparks(ctx, s.x, s.landY - 12, Math.min(1, sparkElapsed * 1.35));
      }
      drawNamePlate(ctx, s.x, pedTop + s.pedH + 2, s.item.nickname, Math.max(36, s.pedW), isGoldPed);
    }
  }

  // 착지 여운: 픽셀 축하 꽃가루
  if (inHold) {
    drawConfetti(ctx, t - plan.holdStartSec);
  }

  // 복수 당첨자 6명 이상 오버플로 배지
  const lastSlot = plan.slots[plan.slots.length - 1];
  if (mode === 'multi-winner' && catches.length > MAX_CANVAS_CATCHES && lastSlot && t >= lastSlot.startSec) {
    drawOverflowBadge(ctx, catches.length - MAX_CANVAS_CATCHES);
  }

  // 1위 등장 순간 짧은 화이트/황금 플래시
  if (plan.flashPeakSec !== null) {
    const dist = Math.abs(t - plan.flashPeakSec);
    if (dist <= 0.18) {
      const flashAlpha = Math.max(0, 1 - dist / 0.18) * 0.42;
      ctx.fillStyle = `rgba(255, 246, 214, ${flashAlpha.toFixed(2)})`;
      ctx.fillRect(0, 0, LOGICAL_W * PX, LOGICAL_H * PX);
    }
  }

  ctx.restore();
}

/** 공용 이벤트 결과 낚아올림 연출 (연타 힘겨루기 후 실제 주인공 아바타를 수면 위로 인양한다) */
export default function EventPullReveal({
  mode,
  stageTitle = '결과 발표',
  promptText,
  catches,
  onComplete,
  onPullSfx,
}: {
  mode: EventResultStageMode;
  stageTitle?: string;
  promptText: string;
  catches: readonly EventPullCatch[];
  onComplete: () => void;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
}) {
  const isMobile = useMobileLayout();
  const [phase, setPhase] = useState<MashPhase>('idle');
  const [gaugePct, setGaugePct] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const mashRef = useRef<MashState>(createMashState());
  const pullStartRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const firedCuesRef = useRef<Set<string>>(new Set());
  const uiGaugeRef = useRef(0);
  const uiPhaseRef = useRef<MashPhase>('idle');

  const onCompleteRef = useRef(onComplete);
  const onPullSfxRef = useRef(onPullSfx);
  const modeRef = useRef(mode);
  const catchesRef = useRef(catches);
  const planRef = useRef<PullPlan>(buildPullPlan(mode, catches));

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    onPullSfxRef.current = onPullSfx;
  }, [onPullSfx]);

  useEffect(() => {
    modeRef.current = mode;
    catchesRef.current = catches;
    planRef.current = buildPullPlan(mode, catches);
  }, [mode, catches]);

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

  const handleTap = useCallback(() => {
    if (completedRef.current) return;
    const prev = mashRef.current;
    if (prev.phase === 'break' || prev.phase === 'pulling') return;
    const next = applyMashTap(prev);
    mashRef.current = next;
    syncUi(next);
    if (next.phase === 'break') {
      firedCuesRef.current = new Set(['hook']);
      onPullSfxRef.current?.('hook');
    } else {
      onPullSfxRef.current?.(mashSfxCueForGauge(next.gauge));
    }
  }, [syncUi]);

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
      if (cur.phase === 'struggle' || cur.phase === 'break') {
        const dtSec = Math.min(cur.phase === 'break' ? 1 : 0.25, rawDt);
        const next = stepMashState(cur, dtSec);
        if (next !== cur) {
          mashRef.current = next;
          syncUi(next);
        }
        if (next.phase === 'pulling' && pullStartRef.current === null) {
          pullStartRef.current = now;
        }
      }

      const activeMash = mashRef.current;
      if (activeMash.phase === 'pulling') {
        if (pullStartRef.current === null) pullStartRef.current = now;
        const plan = planRef.current;
        const pullSec = Math.min(plan.totalSec, HOOK_END_SEC + (now - pullStartRef.current) / 1000);
        triggerTimelineCues(pullSec, plan, firedCuesRef.current, cue => {
          onPullSfxRef.current?.(cue);
        });
        if (ctx) drawPullScene(ctx, elapsedSec, activeMash, pullSec, modeRef.current, catchesRef.current, plan);
        if (pullSec >= plan.totalSec) {
          finishReveal();
          return;
        }
      } else if (ctx) {
        drawPullScene(ctx, elapsedSec, activeMash, null, modeRef.current, catchesRef.current, planRef.current);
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

  const isLocked = phase === 'break' || phase === 'pulling';
  const showGauge = phase === 'struggle' || phase === 'break';
  const primaryLabel = phase === 'idle'
    ? '챔질해서 결과 낚기'
    : phase === 'struggle'
      ? '힘껏 당기기'
      : '결과를 낚아 올리는 중';
  const guideText = phase === 'idle'
    ? (isMobile
      ? '버튼이나 화면을 눌러 챔질해 결과를 낚아올려 보세요.'
      : '버튼이나 Space, Enter 키로 챔질해 결과를 낚아올려 보세요.')
    : phase === 'struggle'
      ? (isMobile
        ? '버튼이나 화면을 연속으로 눌러 게이지를 채워 주세요.'
        : '버튼이나 Space, Enter 키를 연타해 게이지를 채워 주세요.')
      : '잠시만 기다리면 결과가 수면 위로 올라와요.';

  return (
    <Inset
      tone="deep"
      border="gold"
      className="p-3 mobile:p-2.5 flex flex-col items-center gap-2.5 text-center"
      aria-label="결과 개봉 연출"
    >
      <div className="w-full flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gold">
          <PixelIcon glyph={mode === 'single-winner' ? 'crown' : 'trophy'} size={13} className="shrink-0" />
          <span>{stageTitle}</span>
        </span>
      </div>
      <div className="w-full flex justify-center bg-bg border border-line p-1">
        <canvas
          ref={canvasRef}
          width={LOGICAL_W * PX}
          height={LOGICAL_H * PX}
          onClick={handleTap}
          aria-label="밤바다 낚싯대 결과 낚아올림 캔버스"
          className="block w-full max-w-[440px] aspect-[220/116] [image-rendering:pixelated] cursor-pointer select-none touch-manipulation"
        />
      </div>

      <div
        className={cx('w-full max-w-[440px] flex flex-col gap-1', !showGauge && 'invisible')}
        aria-hidden={!showGauge || undefined}
      >
        <div className="flex items-center justify-between text-2xs">
          <span className="font-bold text-text">당기는 힘</span>
          <span className="pf-accent font-bold text-gold tabular-nums">{gaugePct}%</span>
        </div>
        <div
          role={showGauge ? 'progressbar' : undefined}
          aria-label={showGauge ? '당기는 힘' : undefined}
          aria-valuemin={showGauge ? 0 : undefined}
          aria-valuemax={showGauge ? 100 : undefined}
          aria-valuenow={showGauge ? gaugePct : undefined}
          className="w-full h-3 bg-bg border border-line p-0.5"
        >
          <div
            className={gaugePct >= 100 ? 'h-full bg-gold' : 'h-full bg-accent'}
            style={{ width: `${gaugePct}%` }}
          />
        </div>
      </div>

      <p className="m-0 text-xs text-text leading-relaxed break-keep">{promptText}</p>
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center justify-center">
          <Button
            ref={buttonRef}
            variant="primary"
            disabled={isLocked}
            aria-busy={isLocked}
            onClick={handleTap}
          >
            <PixelIcon glyph="rod" size={14} />
            {primaryLabel}
          </Button>
        </div>
        <div className="min-h-[28px] flex items-center justify-center">
          {phase !== 'idle' && (
            <Button size="sm" onClick={finishReveal}>
              결과 바로 보기
            </Button>
          )}
        </div>
      </div>
      <span className="text-2xs text-text-dim break-keep">{guideText}</span>
    </Inset>
  );
}
