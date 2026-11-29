import { describe, expect, it } from 'vitest';
import { FIELD_VIEW, mobileFieldView } from './fieldView';
import { cameraFor } from '../rendering/canvas/scenes/camera';

describe('FIELD_VIEW', () => {
  it('PC 필드 시야는 448x252다', () => {
    expect(FIELD_VIEW).toEqual({ w: 448, h: 252 });
  });
});

describe('mobileFieldView', () => {
  it('폭은 252 월드 픽셀, 높이는 스테이지 높이 ÷ 폭 × 252에서 소수를 버린다', () => {
    expect(mobileFieldView(390, 700)).toEqual({ w: 252, h: 452 }); // 700/390*252 = 452.3
    expect(mobileFieldView(360, 640)).toEqual({ w: 252, h: 448 }); // 정확히 448
  });

  it('스테이지 폭이 같아도 높이에 따라 시야 높이가 달라진다', () => {
    expect(mobileFieldView(400, 800).h).toBeGreaterThan(mobileFieldView(400, 600).h);
  });

  it('게임 영역이 채팅 펼침이나 키보드로 줄면 시야 높이도 그 비율로 줄고, 폭은 그대로다', () => {
    expect(mobileFieldView(390, 522)).toEqual({ w: 252, h: 337 }); // 채팅 접힘: 522/390*252 = 337.2
    expect(mobileFieldView(390, 322)).toEqual({ w: 252, h: 208 }); // 키보드와 채팅 펼침: 322/390*252 = 208.07
  });

  it('스테이지 크기를 아직 모르면(0) PC 시야를 돌려준다', () => {
    expect(mobileFieldView(0, 0)).toEqual(FIELD_VIEW);
    expect(mobileFieldView(390, 0)).toEqual(FIELD_VIEW);
  });
});

describe('cameraFor', () => {
  const world = { x: 0, y: 0, w: 1000, h: 800 };

  it('플레이어를 시야 가운데에 둔다', () => {
    expect(cameraFor({ x: 500, y: 400 }, world, { w: 252, h: 452 })).toEqual({ x: 374, y: 174 });
  });

  it('월드 경계에서 멈춘다', () => {
    const view = { w: 252, h: 452 };
    expect(cameraFor({ x: 0, y: 0 }, world, view)).toEqual({ x: 0, y: 0 });
    expect(cameraFor({ x: 1000, y: 800 }, world, view)).toEqual({ x: 748, y: 348 });
  });

  it('시야가 월드보다 크면 0에 둔다', () => {
    expect(cameraFor({ x: 50, y: 50 }, { x: 0, y: 0, w: 100, h: 100 }, { w: 252, h: 452 })).toEqual({ x: 0, y: 0 });
  });

  it('원점에서 떨어진 영역에서는 그 영역의 경계에서 멈춘다', () => {
    const area = { x: 9000, y: 1300, w: 1000, h: 800 };
    const view = { w: 252, h: 452 };
    expect(cameraFor({ x: 0, y: 0 }, area, view)).toEqual({ x: 9000, y: 1300 });
    expect(cameraFor({ x: 20000, y: 9000 }, area, view)).toEqual({ x: 9748, y: 1648 });
    expect(cameraFor({ x: 9500, y: 1700 }, area, view)).toEqual({ x: 9374, y: 1474 });
  });

  it('PC 시야로는 기존 448x252 기준과 같다', () => {
    expect(cameraFor({ x: 500, y: 400 }, world, FIELD_VIEW)).toEqual({ x: 276, y: 274 });
  });

  describe('동서 원통(wrapX)', () => {
    const cylinder = { x: 0, y: 0, w: 11520, h: 3861 };
    const view = { w: 448, h: 252 };

    it('경계에서 x를 주기로 접는다 (x=5 → 11301)', () => {
      expect(cameraFor({ x: 5, y: 1000 }, cylinder, view, true).x).toBe(11301);
    });

    it('동쪽 끝(x=W-5)은 11291이다', () => {
      expect(cameraFor({ x: 11515, y: 1000 }, cylinder, view, true).x).toBe(11291);
    });

    it('세로는 wrap하지 않고 기존처럼 clamp한다', () => {
      expect(cameraFor({ x: 5000, y: 0 }, cylinder, view, true).y).toBe(0);
      expect(cameraFor({ x: 5000, y: 5000 }, cylinder, view, true).y).toBe(3861 - 252);
    });

    it('시야가 세계보다 넓으면 x는 세계 왼쪽 끝에 둔다', () => {
      expect(cameraFor({ x: 5000, y: 1000 }, { x: 0, y: 0, w: 200, h: 100 }, view, true).x).toBe(0);
    });
  });
});
