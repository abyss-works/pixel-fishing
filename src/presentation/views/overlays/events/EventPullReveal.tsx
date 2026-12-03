import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../../../features/display/service/reducedMotion';
import type { EventPullCatch, EventResultStageMode } from '../../../../features/events/model/events';
import { drawPerson } from '../../../../game/rendering/pixel/sprites/actors';
import Button from '../../../ui/Button';
import Inset from '../../../ui/Inset';
import PixelIcon from '../../../ui/PixelIcon';

const LOGICAL_W = 220;
const LOGICAL_H = 116;
const PX = 2;
const WATER_Y = 74;
const BOBBER_X = 110;
const MAX_CANVAS_CATCHES = 5;
const PULL_DURATION_SINGLE_MS = 1650;
const PULL_DURATION_MULTI_MS = 2200;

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
  readonly start: number;
  readonly dur: number;
  readonly pedH: number;
  readonly pedW: number;
  readonly rankText?: string;
  readonly trophy?: boolean;
  readonly crownBeam?: boolean;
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
    const dx = cx + d[0] * t;
    const dy = cy + d[1] * t + 52 * t * t;
    if (dy <= cy + 4 && dy >= 4) {
      fillPx(ctx, dx, dy, d[3], d[3], d[2]);
    }
  }
}

function drawGoldSparks(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number) {
  for (const s of GOLD_SPARKS) {
    const sx = cx + s[0] * t;
    const sy = cy + s[1] * t + 18 * t * t;
    if (sx > 2 && sx < LOGICAL_W - 4 && sy > 2 && sy < LOGICAL_H - 4) {
      fillPx(ctx, sx, sy, s[3], s[3], s[2]);
    }
  }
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
  ctx.fillText(text, cx * PX, (by + bh / 2) * PX + 1);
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
  ctx.fillText(clipText(label, maxChars), cx * PX, (y + 5.5) * PX + 0.5);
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
  ctx.fillText(`+${extraCount}명`, (bx + bw / 2) * PX, (by + bh / 2) * PX + 0.5);
  ctx.restore();
}

function drawMiniTrophy(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  fillPx(ctx, cx - 3, cy - 6, 6, 4, '#ffd54f');
  fillPx(ctx, cx - 2, cy - 2, 4, 2, '#c9a227');
  fillPx(ctx, cx - 1, cy, 2, 2, '#ffd54f');
  fillPx(ctx, cx - 3, cy + 2, 6, 1, '#ffd54f');
}

function buildPullSlots(mode: EventResultStageMode, catches: readonly EventPullCatch[]): PullSlot[] {
  if (catches.length === 0) return [];
  if (mode === 'single-winner') {
    return [{
      item: catches[0],
      x: 110,
      landY: 62,
      start: 0.16,
      dur: 0.50,
      pedH: 16,
      pedW: 68,
      crownBeam: true,
    }];
  }
  if (mode === 'podium') {
    // 3위 -> 2위 -> 1위 순서로 낚아 올려 2-1-3 단상에 착지시킨다
    const byRank = new Map<number, EventPullCatch>();
    for (const c of catches) {
      if (c.rank !== undefined && !byRank.has(c.rank)) byRank.set(c.rank, c);
    }
    const p3 = byRank.get(3) ?? catches[2];
    const p2 = byRank.get(2) ?? catches[1];
    const p1 = byRank.get(1) ?? catches[0];
    const ordered: Array<{ item: EventPullCatch; x: number; landY: number; pedH: number; rankText: string; trophy?: boolean }> = [];
    if (p3) ordered.push({ item: p3, x: 170, landY: 68, pedH: 12, rankText: '3위' });
    if (p2) ordered.push({ item: p2, x: 50, landY: 64, pedH: 16, rankText: '2위' });
    if (p1) ordered.push({ item: p1, x: 110, landY: 58, pedH: 22, rankText: '1위', trophy: true });
    const count = ordered.length;
    const span = count > 1 ? 0.42 / (count - 1) : 0;
    return ordered.map((o, idx) => ({
      item: o.item,
      x: o.x,
      landY: o.landY,
      start: 0.16 + idx * span,
      dur: idx === count - 1 ? 0.28 : 0.24,
      pedH: o.pedH,
      pedW: 48,
      rankText: o.rankText,
      trophy: o.trophy,
    }));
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
  const step = visible.length > 1 ? 0.44 / (visible.length - 1) : 0;
  return visible.map((item, idx) => ({
    item,
    x: preset.xs[idx],
    landY: 66,
    start: 0.16 + idx * step,
    dur: 0.24,
    pedH: 10,
    pedW: preset.pedW,
  }));
}

function drawPullScene(
  ctx: CanvasRenderingContext2D,
  elapsedSec: number,
  progress: number | null,
  mode: EventResultStageMode,
  catches: readonly EventPullCatch[],
) {
  drawNightSea(ctx, elapsedSec);

  if (progress === null) {
    // 입질 대기 상태
    const bobWave = Math.sin(elapsedSec * 5.2) * 2;
    const by = WATER_Y + Math.round(bobWave);
    const rodTipX = 166;
    const rodTipY = 20 + Math.round(Math.sin(elapsedSec * 5.2) * 1);
    drawQuadRod(ctx, LOGICAL_W - 2, 42, 192, 22, rodTipX, rodTipY);
    drawLinePx(ctx, rodTipX, rodTipY, BOBBER_X, by - 7, '#cbd8e8');
    drawBobber(ctx, BOBBER_X, by, WATER_Y + 1);
    const r1 = 6 + (Math.floor(elapsedSec * 6) % 8);
    fillPx(ctx, BOBBER_X - r1, WATER_Y + 1, 3, 1, '#79a8d8');
    fillPx(ctx, BOBBER_X + r1 - 2, WATER_Y + 1, 3, 1, '#79a8d8');
    const bubbleY = 38 + Math.round(Math.sin(elapsedSec * 4) * 1.5);
    drawPixelBubble(ctx, BOBBER_X, bubbleY, '입질이 왔어요');
    return;
  }

  // 챔질 및 아바타 인양 진행
  const bend = progress < 0.25
    ? Math.sin((progress / 0.25) * Math.PI) * 16
    : Math.max(0, (1 - progress) * 10);
  const lift = progress < 0.16 ? 0 : Math.min(1, (progress - 0.16) / 0.35);
  const rodTipX = Math.round(166 - bend * 0.5 + lift * 12);
  const rodTipY = Math.round(20 + bend - lift * 12);
  drawQuadRod(ctx, LOGICAL_W - 2, 42, 188, 12 + bend * 0.6, rodTipX, rodTipY);

  if (progress < 0.18) {
    const t = progress / 0.18;
    const by = WATER_Y + Math.round(t * 10);
    drawLinePx(ctx, rodTipX, rodTipY, BOBBER_X, by - 5, '#ffd54f');
    drawBobber(ctx, BOBBER_X, by, WATER_Y + 1);
    drawSplash(ctx, BOBBER_X, WATER_Y, t);
    return;
  }

  const slots = buildPullSlots(mode, catches);
  let activeSlot: PullSlot | null = null;
  for (const s of slots) {
    if (progress >= s.start && progress < s.start + s.dur) activeSlot = s;
  }

  for (const s of slots) {
    if (progress < s.start) continue;
    const localT = Math.min(1, (progress - s.start) / s.dur);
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
      ctx.fillText(pedLabel, s.x * PX, (pedTop + s.pedH / 2) * PX + 0.5);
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
    } else {
      const hopT = Math.max(0, (progress - 0.80) / 0.20);
      const hop = hopT > 0 ? Math.round(Math.abs(Math.sin(hopT * Math.PI * 2)) * 4) : 0;
      ay = s.landY - hop;
    }

    if (s.crownBeam && localT > 0.3) {
      fillPx(ctx, s.x - 14, 14, 28, s.landY - 14, 'rgba(255, 213, 79, 0.14)');
      fillPx(ctx, s.x - 7, 10, 14, s.landY - 10, 'rgba(255, 213, 79, 0.22)');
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
      drawGoldSparks(ctx, s.x, s.landY - 12, Math.min(1, (progress - (s.start + s.dur)) * 2.5));
      drawNamePlate(ctx, s.x, pedTop + s.pedH + 2, s.item.nickname, Math.max(36, s.pedW), isGoldPed);
    }
  }

  if (mode === 'multi-winner' && catches.length > MAX_CANVAS_CATCHES && progress >= 0.72) {
    drawOverflowBadge(ctx, catches.length - MAX_CANVAS_CATCHES);
  }
}

/** 공용 이벤트 결과 낚아올림 연출 — 낚싯대로 실제 주인공 아바타를 수면 위로 인양한다 */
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
  onPullSfx?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [pulling, setPulling] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const pullingRef = useRef(false);
  const pullStartRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const onPullSfxRef = useRef(onPullSfx);
  const modeRef = useRef(mode);
  const catchesRef = useRef(catches);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    onPullSfxRef.current = onPullSfx;
  }, [onPullSfx]);

  useEffect(() => {
    modeRef.current = mode;
    catchesRef.current = catches;
    if (reducedMotion && !pullingRef.current && !completedRef.current) {
      const ctx = canvasRef.current?.getContext('2d') ?? null;
      if (ctx) drawPullScene(ctx, 0, null, mode, catches);
    }
  }, [mode, catches, reducedMotion]);

  const finishReveal = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  const startPull = useCallback(() => {
    if (pullingRef.current || completedRef.current) return;
    pullingRef.current = true;
    pullStartRef.current = null;
    onPullSfxRef.current?.();
    if (reducedMotion) {
      const ctx = canvasRef.current?.getContext('2d') ?? null;
      if (ctx) drawPullScene(ctx, 0, 1, modeRef.current, catchesRef.current);
      finishReveal();
      return;
    }
    setPulling(true);
  }, [finishReveal, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d') ?? null;

    if (reducedMotion) {
      if (ctx) drawPullScene(ctx, 0, null, modeRef.current, catchesRef.current);
      return;
    }

    let rafId = 0;
    let baseTime: number | null = null;
    let active = true;

    const frame = (now: number) => {
      if (!active) return;
      if (baseTime === null) baseTime = now;
      const elapsedSec = (now - baseTime) / 1000;

      if (pullingRef.current) {
        if (pullStartRef.current === null) pullStartRef.current = now;
        const durationMs = modeRef.current === 'single-winner' ? PULL_DURATION_SINGLE_MS : PULL_DURATION_MULTI_MS;
        const progress = Math.min(1, (now - pullStartRef.current) / durationMs);
        if (ctx) drawPullScene(ctx, elapsedSec, progress, modeRef.current, catchesRef.current);
        if (progress >= 1) {
          finishReveal();
          return;
        }
      } else if (ctx) {
        drawPullScene(ctx, elapsedSec, null, modeRef.current, catchesRef.current);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [finishReveal, reducedMotion]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isTriggerKey = e.code === 'Space' || e.key === ' ' || e.code === 'Enter' || e.key === 'Enter';
      if (!isTriggerKey) return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (pullingRef.current || completedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
        if ((tag === 'BUTTON' || tag === 'A') && target !== buttonRef.current) return;
      }
      e.preventDefault();
      startPull();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startPull]);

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
          aria-label="밤바다 낚싯대 결과 낚아올림 캔버스"
          className="block w-full max-w-[440px] aspect-[220/116] [image-rendering:pixelated]"
        />
      </div>
      <p className="m-0 text-xs text-text leading-relaxed break-keep">{promptText}</p>
      <div className="flex items-center justify-center gap-2 flex-wrap">
        <Button
          ref={buttonRef}
          variant="primary"
          disabled={pulling}
          aria-busy={pulling}
          onClick={startPull}
        >
          <PixelIcon glyph="rod" size={14} />
          {pulling ? '결과를 낚아 올리는 중' : '챔질해서 결과 낚기'}
        </Button>
        {pulling && (
          <Button size="sm" onClick={finishReveal}>
            결과 바로 보기
          </Button>
        )}
      </div>
      <span className="text-2xs text-text-dim">
        버튼이나 Space, Enter 키로 챔질하면 결과를 확인할 수 있어요.
      </span>
    </Inset>
  );
}
