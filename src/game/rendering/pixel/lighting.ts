// 24시간 필드 색조·광원 공용 모듈 — 순수 TypeScript + 2D 캔버스 컨텍스트.
// rules/time.ts의 낮/밤 경계(DAY_START_HOUR~NIGHT_START_HOUR)와 nightDepthAtHour에서
// 새벽·낮·황혼·밤의 색조와 야간 픽셀 광원 강도를 연속 보간한다.
import type { Ctx } from './common.js';
import {
  DAY_START_HOUR,
  NIGHT_PEAK_HOUR,
  NIGHT_START_HOUR,
  nightDepthAtHour,
} from '../../rules/time.js';

export type RgbTriple = readonly [number, number, number];

export interface FieldAmbient {
  tintColor: string;
  tintAlpha: number;
  glowAlpha: number;
}

export interface FieldLight {
  x: number;
  y: number;
  radius: number;
  rgb: RgbTriple;
  alpha?: number;
}

interface AmbientAnchor {
  rgb: RgbTriple;
  tintAlpha: number;
  glowAlpha: number;
}

/** 해 뜸(DAY_START_HOUR) 직후 낮으로 풀리는 새벽 전이 길이(게임 시간) */
const DAWN_SPAN_H = 2.5;
/** 해 짐(NIGHT_START_HOUR) 직전 노을·황혼 전이 길이(게임 시간) */
const DUSK_SPAN_H = 3.0;
/** 밤 후반(정점→해 뜸)에서 깊은 밤 남색이 새벽빛으로 풀리기 시작하는 nightDepth 임계값 */
const PREDAWN_DEPTH_SPLIT = 0.25;

const DAY_CLEAR: AmbientAnchor = { rgb: [255, 224, 178], tintAlpha: 0.0, glowAlpha: 0.0 };
const DAWN_EDGE: AmbientAnchor = { rgb: [196, 132, 96], tintAlpha: 0.18, glowAlpha: 0.14 };
const DUSK_MID: AmbientAnchor = { rgb: [228, 132, 82], tintAlpha: 0.15, glowAlpha: 0.08 };
const NIGHT_EDGE: AmbientAnchor = { rgb: [28, 36, 72], tintAlpha: 0.24, glowAlpha: 0.45 };
const PREDAWN_TWILIGHT: AmbientAnchor = { rgb: [20, 26, 56], tintAlpha: 0.28, glowAlpha: 0.55 };
const NIGHT_PEAK: AmbientAnchor = { rgb: [8, 15, 38], tintAlpha: 0.42, glowAlpha: 0.95 };

function wrapHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

function lerpChannel(a: number, b: number, f: number): number {
  return Math.round(a + (b - a) * f);
}

function mixAmbient(a: AmbientAnchor, b: AmbientAnchor, f: number): FieldAmbient {
  const t = Math.max(0, Math.min(1, f));
  const r = lerpChannel(a.rgb[0], b.rgb[0], t);
  const g = lerpChannel(a.rgb[1], b.rgb[1], t);
  const bl = lerpChannel(a.rgb[2], b.rgb[2], t);
  return {
    tintColor: `rgb(${r},${g},${bl})`,
    tintAlpha: a.tintAlpha + (b.tintAlpha - a.tintAlpha) * t,
    glowAlpha: a.glowAlpha + (b.glowAlpha - a.glowAlpha) * t,
  };
}

/** 24시간 순환 시각을 받아 rules/time.ts 기준의 필드 색조와 야간 광원 강도를 돌려준다 */
export function sampleFieldAmbient(hour: number): FieldAmbient {
  if (!Number.isFinite(hour)) {
    return { tintColor: 'rgb(0,0,0)', tintAlpha: 0, glowAlpha: 0 };
  }
  const h = wrapHour(hour);
  if (h >= DAY_START_HOUR && h < NIGHT_START_HOUR) {
    const dawnEnd = DAY_START_HOUR + DAWN_SPAN_H;
    if (h < dawnEnd) {
      return mixAmbient(DAWN_EDGE, DAY_CLEAR, (h - DAY_START_HOUR) / DAWN_SPAN_H);
    }
    const duskStart = NIGHT_START_HOUR - DUSK_SPAN_H;
    if (h > duskStart) {
      const duskMid = NIGHT_START_HOUR - DUSK_SPAN_H / 2;
      if (h <= duskMid) {
        return mixAmbient(DAY_CLEAR, DUSK_MID, (h - duskStart) / (DUSK_SPAN_H / 2));
      }
      return mixAmbient(DUSK_MID, NIGHT_EDGE, (h - duskMid) / (DUSK_SPAN_H / 2));
    }
    return mixAmbient(DAY_CLEAR, DAY_CLEAR, 0);
  }

  const depth = nightDepthAtHour(h);
  const isEvening = h >= NIGHT_START_HOUR || h < NIGHT_PEAK_HOUR;
  if (isEvening) {
    return mixAmbient(NIGHT_EDGE, NIGHT_PEAK, depth);
  }
  if (depth >= PREDAWN_DEPTH_SPLIT) {
    return mixAmbient(
      PREDAWN_TWILIGHT,
      NIGHT_PEAK,
      (depth - PREDAWN_DEPTH_SPLIT) / (1 - PREDAWN_DEPTH_SPLIT),
    );
  }
  return mixAmbient(DAWN_EDGE, PREDAWN_TWILIGHT, depth / PREDAWN_DEPTH_SPLIT);
}

/** 정수 격자에 맞춘 다단 가산(lighter) 픽셀 광원 */
export function pixelGlow(
  ctx: Ctx,
  x: number,
  y: number,
  radius: number,
  rgb: RgbTriple,
  alpha: number,
): void {
  if (alpha <= 0 || radius < 2) return;
  const cx = Math.round(x);
  const cy = Math.round(y);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let r = radius; r >= 2; r -= 3) {
    const a = alpha * (1 - r / (radius + 2));
    const ir = Math.round(r);
    ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
    ctx.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
  }
  ctx.restore();
}

/** 화면 공간에 24시간 색조 오버레이와 야간 광원을 순서대로 적용한다 */
export function drawFieldLighting(
  ctx: Ctx,
  width: number,
  height: number,
  hour: number,
  lights: readonly FieldLight[],
): void {
  const ambient = sampleFieldAmbient(hour);
  if (ambient.tintAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = ambient.tintAlpha;
    ctx.fillStyle = ambient.tintColor;
    ctx.fillRect(0, 0, Math.round(width), Math.round(height));
    ctx.restore();
  }
  if (ambient.glowAlpha <= 0 || lights.length === 0) return;
  for (const light of lights) {
    if (
      light.x + light.radius < 0
      || light.x - light.radius > width
      || light.y + light.radius < 0
      || light.y - light.radius > height
    ) {
      continue;
    }
    pixelGlow(ctx, light.x, light.y, light.radius, light.rgb, (light.alpha ?? 1) * ambient.glowAlpha);
  }
}
