import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '../../../ui/Button';
import Inset from '../../../ui/Inset';

const LOGICAL_W = 120;
const LOGICAL_H = 56;
const PX = 2;
const WATER_Y = 34;
const BOBBER_X = 60;
const PULL_DURATION_MS = 900;

interface SplashDrop {
  vx: number;
  vy: number;
  color: string;
  size: number;
}

interface GoldSpark {
  vx: number;
  vy: number;
  color: string;
  size: number;
}

const STARS: readonly { x: number; y: number; phase: number; gold: boolean }[] = [
  { x: 10, y: 6, phase: 0, gold: false },
  { x: 24, y: 12, phase: 2, gold: true },
  { x: 38, y: 5, phase: 4, gold: false },
  { x: 52, y: 9, phase: 1, gold: false },
  { x: 74, y: 7, phase: 3, gold: true },
  { x: 89, y: 14, phase: 5, gold: false },
  { x: 104, y: 6, phase: 2, gold: false },
  { x: 112, y: 16, phase: 4, gold: true },
  { x: 18, y: 20, phase: 1, gold: false },
  { x: 96, y: 21, phase: 3, gold: false },
];

const SPLASH_DROPS: readonly SplashDrop[] = [
  { vx: -26, vy: -34, color: '#ffffff', size: 2 },
  { vx: -18, vy: -44, color: '#9fd6ff', size: 1 },
  { vx: -9, vy: -48, color: '#ffffff', size: 2 },
  { vx: 8, vy: -46, color: '#ffffff', size: 2 },
  { vx: 17, vy: -42, color: '#9fd6ff', size: 1 },
  { vx: 25, vy: -32, color: '#ffffff', size: 2 },
  { vx: -31, vy: -22, color: '#9fd6ff', size: 1 },
  { vx: 30, vy: -24, color: '#9fd6ff', size: 1 },
];

const GOLD_SPARKS: readonly GoldSpark[] = [
  { vx: -36, vy: -20, color: '#ffd86b', size: 2 },
  { vx: -24, vy: -34, color: '#fff3b0', size: 2 },
  { vx: -10, vy: -38, color: '#f5a623', size: 2 },
  { vx: 10, vy: -36, color: '#ffd86b', size: 2 },
  { vx: 24, vy: -32, color: '#fff3b0', size: 2 },
  { vx: 36, vy: -18, color: '#f5a623', size: 2 },
  { vx: -30, vy: -4, color: '#fff3b0', size: 1 },
  { vx: 32, vy: -6, color: '#ffd86b', size: 1 },
  { vx: -14, vy: -14, color: '#ffd86b', size: 1 },
  { vx: 15, vy: -16, color: '#fff3b0', size: 1 },
];

function fillPx(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x) * PX, Math.round(y) * PX, Math.round(w) * PX, Math.round(h) * PX);
}

function drawPixelLine(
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
  for (let steps = 0; steps < 200; steps++) {
    ctx.fillRect(ix0 * PX, iy0 * PX, PX, PX);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; ix0 += sx; }
    if (e2 < dx) { err += dx; iy0 += sy; }
  }
}

function drawBobber(ctx: CanvasRenderingContext2D, cx: number, cy: number, submergedClipY: number | null) {
  const rows: readonly { dy: number; x: number; w: number; color: string }[] = [
    // 안테나 끝
    { dy: -7, x: 0, w: 1, color: '#ffd86b' },
    { dy: -6, x: 0, w: 1, color: '#e03c3c' },
    // 상단 외곽선
    { dy: -5, x: -2, w: 5, color: '#0b101d' },
    // 빨간 윗몸
    { dy: -4, x: -3, w: 7, color: '#0b101d' },
    { dy: -4, x: -2, w: 5, color: '#e03c3c' },
    { dy: -4, x: -1, w: 2, color: '#ff8a8a' },
    { dy: -3, x: -4, w: 9, color: '#0b101d' },
    { dy: -3, x: -3, w: 7, color: '#e03c3c' },
    { dy: -3, x: -2, w: 2, color: '#ff8a8a' },
    { dy: -2, x: -4, w: 9, color: '#0b101d' },
    { dy: -2, x: -3, w: 7, color: '#e03c3c' },
    // 허리 띠
    { dy: -1, x: -4, w: 9, color: '#0b101d' },
    { dy: -1, x: -3, w: 7, color: '#f0f4fa' },
    // 흰 아랫몸
    { dy: 0, x: -4, w: 9, color: '#0b101d' },
    { dy: 0, x: -3, w: 7, color: '#f0f4fa' },
    { dy: 0, x: 2, w: 2, color: '#b9c8dc' },
    { dy: 1, x: -3, w: 7, color: '#0b101d' },
    { dy: 1, x: -2, w: 5, color: '#f0f4fa' },
    { dy: 1, x: 1, w: 2, color: '#b9c8dc' },
    { dy: 2, x: -2, w: 5, color: '#0b101d' },
  ];

  const baseY = Math.round(cy);
  for (const r of rows) {
    const py = baseY + r.dy;
    if (submergedClipY !== null && py > submergedClipY) continue;
    fillPx(ctx, cx + r.x, py, r.w, 1, r.color);
  }
}

function drawBobberScene(ctx: CanvasRenderingContext2D, elapsedSec: number, pullProgress: number | null) {
  // 밤하늘 배경 (이진 알파 단색 밴드)
  fillPx(ctx, 0, 0, LOGICAL_W, 12, '#090f1d');
  fillPx(ctx, 0, 12, LOGICAL_W, 16, '#0d1629');

  // 초승달
  fillPx(ctx, 16, 6, 4, 4, '#f4e7b5');
  fillPx(ctx, 18, 6, 2, 3, '#090f1d');

  // 반짝이는 픽셀 별
  const tick = Math.floor(elapsedSec * 3);
  for (const star of STARS) {
    const bright = (tick + star.phase) % 6 !== 0;
    fillPx(ctx, star.x, star.y, 1, 1, star.gold ? (bright ? '#ffd86b' : '#7a6534') : (bright ? '#d8e4ff' : '#4a6085'));
  }

  // 수평선과 밤바다
  fillPx(ctx, 0, 28, LOGICAL_W, 1, '#1d3254');
  fillPx(ctx, 0, 29, LOGICAL_W, LOGICAL_H - 29, '#12233d');

  // 수면 물결 줄무늬 (정수 픽셀 스텝 이동)
  const waveShift = Math.floor(elapsedSec * 7);
  for (let row = 0; row < 5; row++) {
    const y = 31 + row * 5;
    const speed = row % 2 === 0 ? 1 : -1;
    const offset = ((waveShift * speed) % 24 + 24) % 24;
    for (let x = -24 + offset; x < LOGICAL_W; x += 24) {
      fillPx(ctx, x, y, 8, 1, row < 2 ? '#1e3a60' : '#183152');
      fillPx(ctx, x + 12, y + 1, 5, 1, '#2b5280');
    }
  }

  // 달빛 반사
  const moonJitter = Math.floor(elapsedSec * 2) % 2;
  fillPx(ctx, 15 + moonJitter, 31, 5, 1, '#5d84b3');
  fillPx(ctx, 16 - moonJitter, 35, 3, 1, '#3d6390');
  fillPx(ctx, 17 + moonJitter, 40, 2, 1, '#2b5280');

  // 찌 위치와 수면 클립 계산
  let bobberY = WATER_Y + Math.round(Math.sin(elapsedSec * 2.8) * 1.5);
  let clipY: number | null = WATER_Y + 1;

  if (pullProgress !== null) {
    if (pullProgress < 0.32) {
      // 물속으로 잠김
      const t = pullProgress / 0.32;
      bobberY = WATER_Y + Math.round(t * 7);
      clipY = WATER_Y + 1;
    } else if (pullProgress < 0.65) {
      // 물보라와 함께 힘차게 솟아오름
      const t = (pullProgress - 0.32) / 0.33;
      const eased = 1 - (1 - t) * (1 - t);
      bobberY = WATER_Y + 6 - Math.round(eased * 19);
      clipY = bobberY > WATER_Y - 1 ? WATER_Y + 1 : null;
    } else {
      // 정점에서 잔진동하며 금빛 스파크 폭발
      const t = (pullProgress - 0.65) / 0.35;
      bobberY = WATER_Y - 13 - Math.round(Math.sin(t * Math.PI) * 2);
      clipY = null;
    }
  }

  // 낚싯줄 (우상단에서 찌 안테나 끝까지)
  drawPixelLine(ctx, LOGICAL_W - 10, 0, BOBBER_X, bobberY - 7, '#a8bdd6');

  // 찌 그리기
  drawBobber(ctx, BOBBER_X, bobberY, clipY);

  // 수면 파문 링
  if (pullProgress === null) {
    const r = 5 + (Math.floor(elapsedSec * 4) % 5);
    fillPx(ctx, BOBBER_X - r, WATER_Y + 1, 2, 1, '#79a8d8');
    fillPx(ctx, BOBBER_X + r - 1, WATER_Y + 1, 2, 1, '#79a8d8');
  } else {
    const ringRadius = 5 + Math.round(pullProgress * 18);
    fillPx(ctx, BOBBER_X - ringRadius, WATER_Y + 1, 3, 1, '#d8ecff');
    fillPx(ctx, BOBBER_X + ringRadius - 2, WATER_Y + 1, 3, 1, '#d8ecff');
  }

  // 물보라 입자 (잠김 직후 ~ 상승 구간)
  if (pullProgress !== null && pullProgress >= 0.25 && pullProgress <= 0.85) {
    const st = (pullProgress - 0.25) / 0.6;
    for (const drop of SPLASH_DROPS) {
      const dx = BOBBER_X + drop.vx * st;
      const dy = WATER_Y + drop.vy * st + 44 * st * st;
      if (dy <= WATER_Y + 3 && dy >= 2) {
        fillPx(ctx, dx, dy, drop.size, drop.size, drop.color);
      }
    }
  }

  // 금빛 픽셀 사각 스파크 (상승 후반 ~ 완료)
  if (pullProgress !== null && pullProgress >= 0.45) {
    const gt = (pullProgress - 0.45) / 0.55;
    for (const spark of GOLD_SPARKS) {
      const sx = BOBBER_X + spark.vx * gt;
      const sy = WATER_Y - 10 + spark.vy * gt + 18 * gt * gt;
      if (sx >= 1 && sx < LOGICAL_W - 2 && sy >= 1 && sy < LOGICAL_H - 2) {
        fillPx(ctx, sx, sy, spark.size, spark.size, spark.color);
      }
    }
  }
}

/** 추첨 결과 개봉 연출 — 밤바다 픽셀 찌를 당겨 결과를 확인한다 */
export default function EventBobberReveal({
  onReveal,
}: {
  onReveal: () => void;
}) {
  const [pulling, setPulling] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const pullingRef = useRef(false);
  const pullStartRef = useRef<number | null>(null);
  const onRevealRef = useRef(onReveal);

  useEffect(() => {
    onRevealRef.current = onReveal;
  }, [onReveal]);

  const startPull = useCallback(() => {
    if (pullingRef.current) return;
    pullingRef.current = true;
    pullStartRef.current = null;
    setPulling(true);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d') ?? null;

    let rafId = 0;
    let baseTime: number | null = null;
    let active = true;

    const frame = (now: number) => {
      if (!active) return;
      if (baseTime === null) baseTime = now;
      const elapsedSec = (now - baseTime) / 1000;

      if (pullingRef.current) {
        if (pullStartRef.current === null) pullStartRef.current = now;
        const progress = Math.min(1, (now - pullStartRef.current) / PULL_DURATION_MS);
        if (ctx) drawBobberScene(ctx, elapsedSec, progress);
        if (progress >= 1) {
          onRevealRef.current();
          return;
        }
      } else if (ctx) {
        drawBobberScene(ctx, elapsedSec, null);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (pullingRef.current) return;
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
      className="p-3 flex flex-col items-center gap-2.5 text-center"
      aria-label="추첨 결과 개봉"
    >
      <span className="text-xs font-bold text-gold">추첨 결과가 도착했어요</span>
      <canvas
        ref={canvasRef}
        width={LOGICAL_W * PX}
        height={LOGICAL_H * PX}
        aria-label="밤바다 찌 챔질 연출"
        className="block border border-line bg-bg max-w-full"
        style={{ imageRendering: 'pixelated' }}
      />
      <Button
        ref={buttonRef}
        variant="primary"
        disabled={pulling}
        aria-busy={pulling}
        onClick={startPull}
      >
        찌 당겨 결과 보기
      </Button>
      <span className="text-2xs text-text-dim">버튼이나 Space 키로 찌를 당겨 결과를 확인해요.</span>
    </Inset>
  );
}
