import { describe, it, expect } from 'vitest';
import { drawBoat, drawCostume, drawHead, drawOtherPerson, drawOtherShip, drawPerson } from './actors.js';
import { fieldBoatLayout, nameplateLayout } from './fieldBoat.js';
import { UI } from '../common.js';
import { HATS } from '../../../content/wardrobe.js';
import type { Ctx } from '../common.js';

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
    drawPerson(base.ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: null, costume: null, boatSkin: null });
    // 모자 없을 때는 머리(1), 머리카락(2), 셔츠(1), 바지(1) = 5개
    expect(base.rects.length).toBe(5);

    const achSignatures = new Set<string>();

    for (const hat of HATS) {
      const { ctx, rects } = makeFakeCtx();
      drawPerson(ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: hat.id, costume: null, boatSkin: null });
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
    drawPerson(santa.ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: 'santa-hat', costume: null, boatSkin: null });
    const santaRects = santa.rects.slice(1, -2);
    expect(santaRects.some(r => r.color === '#c62828')).toBe(true);
    expect(santaRects.some(r => r.color === '#eceff1')).toBe(true);

    const championHat = makeFakeCtx();
    drawPerson(championHat.ctx, px, py, { shirt: 0, pants: 0, outfit: 'default', hat: 'event-hat-angler-champion', costume: null, boatSkin: null });
    const championHatRects = championHat.rects.slice(1, -2);
    expect(championHatRects).toHaveLength(12);
    expect(championHatRects.some(r => r.color === '#c9b27c')).toBe(true);
    expect(championHatRects.some(r => r.color === '#c94a4a')).toBe(true);
    expect(championHatRects.some(r => r.color === '#38404d')).toBe(true);
    expect(championHatRects.some(r => r.color === '#eef3f7')).toBe(true);
    expect(championHatRects.some(r => r.color === '#8c7647')).toBe(true);
    for (const r of championHatRects) {
      expect(r.x).toBeGreaterThanOrEqual(px - 6);
      expect(r.x + r.w).toBeLessThanOrEqual(px + 6);
      expect(r.y).toBeGreaterThanOrEqual(py - 20);
      expect(r.y + r.h).toBeLessThanOrEqual(py - 15);
    }
  });
});

describe('drawHead 모자 픽셀 경계 (headOnly 12x10)', () => {
  it('기본·업적·이벤트 모자 전 종과 모자 없음 상태가 headOnly 12x10 캔버스 경계 [0..12, 0..10] 안에 들어간다', () => {
    const hx = 6;
    const hy = 10;
    const w = 12;
    const h = 10;

    for (const hatId of [null, ...HATS.map(hat => hat.id)]) {
      const { ctx, rects } = makeFakeCtx();
      drawHead(ctx, hx, hy, { shirt: 0, pants: 0, outfit: 'default', hat: hatId, costume: null, boatSkin: null });
      expect(rects.length, `${hatId ?? 'none'} rects`).toBeGreaterThan(0);
      for (const r of rects) {
        expect(r.x, `${hatId ?? 'none'} x`).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w, `${hatId ?? 'none'} x+w`).toBeLessThanOrEqual(w);
        expect(r.y, `${hatId ?? 'none'} y`).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h, `${hatId ?? 'none'} y+h`).toBeLessThanOrEqual(h);
      }
    }

    const headChampion = makeFakeCtx();
    drawHead(headChampion.ctx, hx, hy, { shirt: 0, pants: 0, outfit: 'default', hat: 'event-hat-angler-champion', costume: null, boatSkin: null });
    const hatOnlyRects = headChampion.rects.slice(1);
    expect(hatOnlyRects).toHaveLength(12);
    for (const r of hatOnlyRects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(12);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.h).toBeLessThanOrEqual(5);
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

  it('facing=1일 때 수평 반전(scale(-1, 1))으로 그리고 동력선(5단계 이상) 이동 시 굴뚝 연기를 그린다', () => {
    const scales: [number, number][] = [];
    const c = makeFakeCtx();
    c.ctx.scale = ((sx: number, sy: number) => { scales.push([sx, sy]); }) as typeof c.ctx.scale;
    drawBoat(c.ctx, 100, 120, 1.2, undefined, 5, 1, true);
    expect(scales).toContainEqual([-1, 1]);

    const rowboat = makeFakeCtx();
    drawBoat(rowboat.ctx, 100, 120, 1.2, undefined, 1, -1, true);
    const steamer = makeFakeCtx();
    drawBoat(steamer.ctx, 100, 120, 1.2, undefined, 5, -1, true);
    // 동력선(5단계)은 사람 기본 5개 사각형 외에 굴뚝 연기 사각형을 추가로 그린다
    expect(steamer.rects.length).toBeGreaterThan(rowboat.rects.length);
  });
});


describe('drawCostume 전신 코스튬', () => {
  it('전신은 사람 16×22 캔버스(x-7..x+7, y-21..y) 안에 들어간다', () => {
    const px = 7;
    const py = 21;
    const { ctx, rects } = makeFakeCtx();
    drawCostume(ctx, px, py, 'snowman', 'full');
    expect(rects.length).toBeGreaterThan(10);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(px - 7);
      expect(r.x + r.w).toBeLessThanOrEqual(px + 7);
      expect(r.y).toBeGreaterThanOrEqual(py - 21);
      expect(r.y + r.h).toBeLessThanOrEqual(py);
    }
  });

  it('전신은 두 덩이·나뭇가지 팔 세 갈래·목도리·양동이·당근 코·숯눈과 단추를 그린다', () => {
    const { ctx, rects } = makeFakeCtx();
    drawCostume(ctx, 20, 20, 'snowman', 'full');
    // 아래 뚱뚱한 몸 12×8, 위 머리 8×6 — 가운데 눈덩이는 두지 않는다
    expect(rects.some(r => r.w === 12 && r.h === 8 && r.color === '#edf5fc')).toBe(true);
    expect(rects.some(r => r.w === 8 && r.h === 6 && r.color === '#edf5fc')).toBe(true);
    // 목도리, 양동이 깃 10×1과 몸 6×3, 당근 코, 나뭇가지, 숯
    expect(rects.some(r => r.color === '#e53935')).toBe(true);
    expect(rects.some(r => r.w === 10 && r.h === 1 && r.color === '#263238')).toBe(true);
    expect(rects.some(r => r.w === 6 && r.h === 3 && r.color === '#263238')).toBe(true);
    expect(rects.some(r => r.color === '#ff7043')).toBe(true);
    expect(rects.some(r => r.color === '#6d4c41')).toBe(true);
    expect(rects.some(r => r.color === '#182540')).toBe(true);
    // 두 팔과 양쪽 세 갈래 손 — 나뭇가지 rect 여섯 개
    expect(rects.filter(r => r.color === '#6d4c41')).toHaveLength(6);
    // 왼쪽 바깥 열과 오른쪽 바깥 열에 위·가운데·아래 세 갈래가 걸친다
    expect(rects.filter(r => r.color === '#6d4c41' && r.x <= 13 && r.x + r.w >= 14)).toHaveLength(3);
    expect(rects.filter(r => r.color === '#6d4c41' && r.x <= 26 && r.x + r.w >= 27)).toHaveLength(3);
  });

  it('drawPerson은 코스튬이 있으면 shirt·pants·hat·outfit을 읽지 않고 코스튬만 그린다', () => {
    const a = makeFakeCtx();
    const b = makeFakeCtx();
    drawPerson(a.ctx, 20, 20, { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: 'snowman', boatSkin: null });
    drawPerson(b.ctx, 20, 20, { shirt: 11, pants: 11, outfit: 'coat', hat: 'cap-black', costume: 'snowman', boatSkin: null });
    expect(a.rects).toEqual(b.rects);
  });

  it('drawHead는 코스튬이 있으면 머리만 그리고 몸이 없다', () => {
    const { ctx, rects } = makeFakeCtx();
    drawHead(ctx, 6, 10, { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: 'snowman', boatSkin: null });
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(12);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.h).toBeLessThanOrEqual(10);
    }
    expect(rects.some(r => r.w === 12 && r.h === 8)).toBe(false);
  });

  it('강태공 세트(angler-champion) 전신은 16×22 경계 안에서 모자·얼굴·피싱 조끼·고정 남색 바지를 그리고 밑외형에 영향받지 않는다', () => {
    const px = 7;
    const py = 21;
    const a = makeFakeCtx();
    const b = makeFakeCtx();
    drawPerson(a.ctx, px, py, { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: 'angler-champion', boatSkin: null });
    drawPerson(b.ctx, px, py, { shirt: 11, pants: 7, outfit: 'coat', hat: 'cap-black', costume: 'angler-champion', boatSkin: null });
    expect(a.rects).toEqual(b.rects);
    expect(a.rects.length).toBeGreaterThan(15);
    for (const r of a.rects) {
      expect(r.x).toBeGreaterThanOrEqual(px - 7);
      expect(r.x + r.w).toBeLessThanOrEqual(px + 7);
      expect(r.y).toBeGreaterThanOrEqual(py - 21);
      expect(r.y + r.h).toBeLessThanOrEqual(py);
    }
    expect(a.rects.some(r => r.color === '#c9b27c')).toBe(true);
    expect(a.rects.some(r => r.color === '#38404d')).toBe(true);
    expect(a.rects.some(r => r.color === '#c94a4a')).toBe(true);
    expect(a.rects.some(r => r.color === '#eef3f7')).toBe(true);
    expect(a.rects.some(r => r.color === '#ffcc99')).toBe(true);
    expect(a.rects.some(r => r.color === '#7d7b4d')).toBe(true);
    expect(a.rects.some(r => r.color === '#969362')).toBe(true);
    expect(a.rects.some(r => r.color === '#545231')).toBe(true);
    expect(a.rects.some(r => r.color === '#f7fafc')).toBe(true);
    expect(a.rects.at(-1)).toEqual({ x: px - 2, y: py - 2, w: 4, h: 2, color: '#31427a' });
  });

  it('강태공 세트(angler-champion) head 모드는 12×10 경계 안에 얼굴과 사파리 챙모자만 그린다', () => {
    const a = makeFakeCtx();
    const b = makeFakeCtx();
    drawHead(a.ctx, 6, 10, { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: 'angler-champion', boatSkin: null });
    drawHead(b.ctx, 6, 10, { shirt: 5, pants: 4, outfit: 'hood', hat: 'cap-red', costume: 'angler-champion', boatSkin: null });
    expect(a.rects).toEqual(b.rects);
    expect(a.rects).toHaveLength(13);
    for (const r of a.rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(12);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.h).toBeLessThanOrEqual(10);
    }
    expect(a.rects.some(r => r.color === '#ffcc99')).toBe(true);
    expect(a.rects.some(r => r.color === '#c9b27c')).toBe(true);
    expect(a.rects.some(r => r.color === '#7d7b4d')).toBe(false);
  });
});
