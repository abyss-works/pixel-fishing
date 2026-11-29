import { describe, it, expect } from 'vitest';
import { drawBoat, drawHead, drawOtherPerson, drawOtherShip, drawPerson } from './actors';
import { fieldBoatLayout, nameplateLayout } from './fieldBoat';
import { UI } from '../common';
import { HATS } from '../../../content/wardrobe';
import type { Ctx } from '../common';

interface RectCall {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

function makeFakeCtx(): { ctx: Ctx; rects: RectCall[]; texts: { text: string; x: number; y: number }[]; alphas: number[] } {
  const rects: RectCall[] = [];
  const texts: { text: string; x: number; y: number }[] = [];
  const alphas: number[] = [];
  let fillStyle = '';
  let globalAlpha = 1;
  const ctx = {
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v: number) { globalAlpha = v; alphas.push(v); },
    font: '',
    textAlign: 'left',
    drawImage() {},
    translate() {},
    scale() {},
    strokeStyle: '',
    lineWidth: 1,
    save() {},
    restore() { globalAlpha = 1; },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    measureText(str: string) { return { width: str.length * 6 }; },
    fillText(text: string, x: number, y: number) { texts.push({ text, x, y }); },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, color: fillStyle });
    },
  } as unknown as Ctx;
  return { ctx, rects, texts, alphas };
}

describe('drawPerson 모자 픽셀 경계', () => {
  it('61종 모든 모자의 fillRect 좌표가 person(16x22, 원점 7,21) 경계 안에 들어간다', () => {
    const px = 7;
    const py = 21;
    // drawPerson 호출 시 머리, 몸통, 바지 외에 모자가 그리는 rect만 추출
    const base = makeFakeCtx();
    drawPerson(base.ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: null });
    // 모자 없을 때는 머리(1), 머리카락(2), 셔츠(1), 바지(1) = 5개
    expect(base.rects.length).toBe(5);

    const achSignatures = new Set<string>();

    for (const hat of HATS) {
      const { ctx, rects } = makeFakeCtx();
      drawPerson(ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: hat.id });
      // 머리(index 0), 모자(index 1 .. length-3), 셔츠(length-2), 바지(length-1)
      const hatRects = rects.slice(1, -2);
      expect(hatRects.length, `${hat.id} hatRects`).toBeGreaterThan(0);

      for (const r of hatRects) {
        expect(r.x, `${hat.id} x`).toBeGreaterThanOrEqual(px - 6);
        expect(r.x + r.w, `${hat.id} x+w`).toBeLessThanOrEqual(px + 8);
        expect(r.y, `${hat.id} y`).toBeGreaterThanOrEqual(py - 20);
        expect(r.y + r.h, `${hat.id} y+h`).toBeLessThanOrEqual(py - (hat.id === 'snowman-head' ? 10 : 13));
      }

      if (hat.source === 'achievement') {
        const sig = hatRects.map(r => `${r.x - px},${r.y - py},${r.w},${r.h},${r.color}`).join('|');
        achSignatures.add(sig);
      }
    }

    expect(achSignatures.size).toBe(52);

    const santa = makeFakeCtx();
    drawPerson(santa.ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: 'santa-hat' });
    const santaRects = santa.rects.slice(1, -2);
    expect(santaRects.some(r => r.color === '#c62828')).toBe(true);
    expect(santaRects.some(r => r.color === '#eceff1')).toBe(true);
  });
});

describe('drawHead 모자 픽셀 경계 (headOnly 12x10)', () => {
  it('기본·업적 모자 전 종과 모자 없음 상태가 headOnly 12x10 캔버스 경계 [0..12, 0..10] 안에 들어간다', () => {
    const hx = 6;
    const hy = 10;
    const w = 12;
    const h = 10;

    for (const hatId of [null, ...HATS.map(hat => hat.id)]) {
      const { ctx, rects } = makeFakeCtx();
      drawHead(ctx, hx, hy, { shirt: 0, pants: 0, outfit: 'default', hat: hatId });
      expect(rects.length, `${hatId ?? 'none'} rects`).toBeGreaterThan(0);
      for (const r of rects) {
        expect(r.x, `${hatId ?? 'none'} x`).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w, `${hatId ?? 'none'} x+w`).toBeLessThanOrEqual(w);
        expect(r.y, `${hatId ?? 'none'} y`).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h, `${hatId ?? 'none'} y+h`).toBeLessThanOrEqual(h);
      }
    }
  });
});

describe('drawOtherPerson 도보 타 플레이어 렌더링', () => {
  it('발 아래 그림자, 사람, 어두운 이름표 알약 배경, 낚싯줄·찌, 방치 표시를 그린다', () => {
    const active = makeFakeCtx();
    drawOtherPerson(active.ctx, {
      x: 100, y: 120, nick: '강태공', line: true, stale: false,
      bob: { x: 124, y: 132 }, idle: '5분',
    }, 1.0);
    expect(active.rects.length).toBeGreaterThan(5);
    expect(active.texts.some(t => t.text === '강태공')).toBe(true);
    expect(active.texts.some(t => t.text === '5분')).toBe(true);
    expect(active.rects.some(r => r.color === '#e53935')).toBe(true);

    const stale = makeFakeCtx();
    drawOtherPerson(stale.ctx, {
      x: 100, y: 120, nick: '자리비움', line: false, stale: true,
    }, 1.0);
    expect(stale.alphas[0]).toBeLessThan(0.5);
    expect(stale.rects.some(r => r.color === '#e53935')).toBe(false);
  });
});

describe('drawOtherShip 필드 타 플레이어 배', () => {
  const base = { x: 100, y: 120, nick: '강태공', line: false, stale: false, boat: 5 };

  it('길드가 없으면 닉네임만 이름표 자리에 그린다', () => {
    const c = makeFakeCtx();
    drawOtherShip(c.ctx, base, 0);
    const nameY = fieldBoatLayout(5, 100, 120, 0).nameY;
    expect(c.texts.filter(t => t.text === '강태공').map(t => t.y)).toContain(nameY);
    expect(c.texts.length).toBe(2); // 글자와 그림자
  });

  it('길드가 있으면 닉네임 아래 작은 한 줄로 길드 이름을 길드 채팅 색으로 그린다', () => {
    const c = makeFakeCtx();
    const colors: string[] = [];
    Object.defineProperty(c.ctx, 'fillStyle', {
      get: () => colors[colors.length - 1],
      set: (v: string) => { colors.push(v); },
    });
    const texts: string[] = [];
    c.ctx.fillText = ((s: string) => { texts.push(`${s}|${colors[colors.length - 1]}`); }) as typeof c.ctx.fillText;
    drawOtherShip(c.ctx, { ...base, guild: '등대지기', bubble: '안녕' }, 0);
    expect(texts).toContain(`등대지기|${UI.guild}`);
    expect(UI.guild).toBe('#d9b3ff');
  });

  it('길드 줄은 이름표 자리, 닉네임은 그 위, 말풍선은 길드 줄만큼 더 올라간다', () => {
    const c = makeFakeCtx();
    drawOtherShip(c.ctx, { ...base, guild: '등대지기', bubble: '안녕', }, 0);
    const lay = nameplateLayout(fieldBoatLayout(5, 100, 120, 0).nameY, true);
    const y = (s: string) => c.texts.filter(t => t.text === s).at(-1)!.y; // 그림자 다음에 본 글자
    expect(y('강태공')).toBe(lay.nickY);
    expect(y('등대지기')).toBe(lay.guildY);
    expect(y('안녕')).toBe(lay.bubbleY - 1);
  });

  it('길드가 null이거나 빈 문자열이면 길드 줄이 없다', () => {
    for (const guild of [null, '']) {
      const c = makeFakeCtx();
      drawOtherShip(c.ctx, { ...base, guild }, 0);
      expect(c.texts.length).toBe(2);
    }
  });

  it('배 단계가 없으면 1단계로 그린다', () => {
    const a = makeFakeCtx(), b = makeFakeCtx();
    drawOtherShip(a.ctx, { x: 10, y: 50, nick: 'a', line: false, stale: false }, 0);
    drawOtherShip(b.ctx, { x: 10, y: 50, nick: 'a', line: false, stale: false, boat: 1 }, 0);
    expect(a.rects).toEqual(b.rects);
  });
});

describe('drawBoat', () => {
  it('단계가 주어지면 그 단계의 서는 열 발 자리에 사람을 세운다', () => {
    const c = makeFakeCtx();
    drawBoat(c.ctx, 100, 120, 0, undefined, 4);
    const l = fieldBoatLayout(4, 100, 120, 0);
    // 셔츠 사각형 왼쪽 위 = (footX - 3, footY - 10)
    expect(c.rects.some(r => r.x === l.footX - 3 && r.y === l.footY - 10 && r.w === 6 && r.h === 7)).toBe(true);
  });
});
