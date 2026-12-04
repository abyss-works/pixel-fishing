// 24시간 필드 색조·광원 공용 모듈 — 순수 TypeScript + 2D 캔버스 컨텍스트.
// 게임 시각(0~24시)에 따라 새벽·낮·황혼·밤의 색조와 야간 픽셀 광원 강도를 보간한다.
import type { Ctx } from './common.js';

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

interface AmbientStop {
  h: number;
  rgb: RgbTriple;
  tintAlpha: number;
  glowAlpha: number;
}

const AMBIENT_STOPS: readonly AmbientStop[] = [
  { h: 0.0,  rgb: [10, 18, 42],   tintAlpha: 0.38, glowAlpha: 0.85 },
  { h: 2.0,  rgb: [8, 15, 38],    tintAlpha: 0.42, glowAlpha: 0.95 },
  { h: 5.0,  rgb: [20, 26, 56],   tintAlpha: 0.30, glowAlpha: 0.55 },
  { h: 6.5,  rgb: [188, 122, 92], tintAlpha: 0.18, glowAlpha: 0.12 },
  { h: 8.5,  rgb: [232, 186, 130], tintAlpha: 0.04, glowAlpha: 0.0 },
  { h: 9.0,  rgb: [255, 224, 178], tintAlpha: 0.0,  glowAlpha: 0.0 },
  { h: 16.5, rgb: [255, 214, 153], tintAlpha: 0.0,  glowAlpha: 0.0 },
  { h: 18.0, rgb: [228, 132, 82], tintAlpha: 0.16, glowAlpha: 0.08 },
  { h: 19.5, rgb: [112, 66, 122], tintAlpha: 0.24, glowAlpha: 0.38 },
  { h: 20.5, rgb: [24, 30, 62],   tintAlpha: 0.32, glowAlpha: 0.65 },
  { h: 21.5, rgb: [14, 22, 48],   tintAlpha: 0.36, glowAlpha: 0.78 },
  { h: 24.0, rgb: [10, 18, 42],   tintAlpha: 0.38, glowAlpha: 0.85 },
];

function wrapHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

function lerpChannel(a: number, b: number, f: number): number {
  return Math.round(a + (b - a) * f);
}

/** 24시간 순환 시각을 받아 필드 전체 색조와 야간 광원 강도를 돌려준다 */
export function sampleFieldAmbient(hour: number): FieldAmbient {
  if (!Number.isFinite(hour)) {
    return { tintColor: 'rgb(0,0,0)', tintAlpha: 0, glowAlpha: 0 };
  }
  const h = wrapHour(hour);
  for (let i = 0; i < AMBIENT_STOPS.length - 1; i++) {
    const a = AMBIENT_STOPS[i];
    const b = AMBIENT_STOPS[i + 1];
    if (h >= a.h && h <= b.h) {
      const span = Math.max(0.001, b.h - a.h);
      const f = (h - a.h) / span;
      const r = lerpChannel(a.rgb[0], b.rgb[0], f);
      const g = lerpChannel(a.rgb[1], b.rgb[1], f);
      const bl = lerpChannel(a.rgb[2], b.rgb[2], f);
      return {
        tintColor: `rgb(${r},${g},${bl})`,
        tintAlpha: a.tintAlpha + (b.tintAlpha - a.tintAlpha) * f,
        glowAlpha: a.glowAlpha + (b.glowAlpha - a.glowAlpha) * f,
      };
    }
  }
  const first = AMBIENT_STOPS[0];
  return {
    tintColor: `rgb(${first.rgb[0]},${first.rgb[1]},${first.rgb[2]})`,
    tintAlpha: first.tintAlpha,
    glowAlpha: first.glowAlpha,
  };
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
