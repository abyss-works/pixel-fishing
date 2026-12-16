import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../common';

interface Op {
  kind: 'sprite' | 'rect';
  x: number;
  y: number;
  sprite?: unknown;
  opts?: { outline?: string };
}

const log = vi.hoisted(() => [] as Op[]);

// drawSprite만 가로채 실제 래스터 없이 그리기 순서와 레이어를 본다
vi.mock('../sprite', () => ({
  drawSprite: (_ctx: unknown, sprite: unknown, _colors: unknown, _scale: number, x: number, y: number, opts?: Op['opts']) => {
    log.push({ kind: 'sprite', x, y, sprite, opts });
  },
  rasterize: () => null,
  drawSpriteCentered: () => undefined,
  wobbleOffsets: () => [],
}));

import { drawBoat, drawOtherShip } from './actors';
import { fieldBoatLayout } from './fieldBoat';
import {
  FIELD_BOAT_LOWER_SPRITES, FIELD_BOAT_SKIN_LOWER_SPRITES, FIELD_BOAT_SKIN_UPPER_SPRITES, FIELD_BOAT_UPPER_SPRITES,
} from '../../../content/sprites/fieldBoatSprites';
import { DEFAULT_LOOK } from '../../../content/wardrobe';

function makeCtx(): Ctx {
  const ctx = {
    fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', strokeStyle: '', lineWidth: 1,
    drawImage() {}, translate() {}, scale() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    measureText(str: string) { return { width: str.length * 6 }; },
    fillText() {},
    fillRect(x: number, y: number, w: number, h: number) { log.push({ kind: 'rect', x, y, w, h } as Op & { w: number; h: number }); },
  };
  return ctx as unknown as Ctx;
}

describe('필드 배 레이어 그리기', () => {
  it('상부 → 사람 → 하부 순서로 그리고 배에는 외곽선을 넘기지 않는다', () => {
    log.length = 0;
    drawBoat(makeCtx(), 100, 120, 0, undefined, 4);
    const l = fieldBoatLayout(4, 100, 120, 0);
    const sprites = log.filter(o => o.kind === 'sprite');
    // 상부가 먼저, 사람이 가운데, 하부가 마지막이다
    expect(sprites).toHaveLength(2);
    expect(sprites[0].sprite).toBe(FIELD_BOAT_UPPER_SPRITES[4]);
    expect(sprites[1].sprite).toBe(FIELD_BOAT_LOWER_SPRITES[4]);
    const shirt = log.findIndex(o => o.kind === 'rect' && (o as Op & { w: number }).w === 6
      && (o as Op & { h: number }).h === 7 && o.x === l.footX - 3 && o.y === l.footY - 10);
    const firstSprite = log.findIndex(o => o.kind === 'sprite');
    let lastSprite = -1;
    log.forEach((o, i) => { if (o.kind === 'sprite') lastSprite = i; });
    expect(firstSprite).toBeLessThan(shirt);
    expect(shirt).toBeLessThan(lastSprite);
    for (const s of sprites) {
      expect(s.x).toBe(l.left);
      expect(s.y).toBe(l.top);
      expect(s.opts?.outline).toBeUndefined();
    }
  });

  it('다른 플레이어 배도 서버가 준 단계(10단계 극지쇄빙선)의 레이어를 같은 자리에 그린다', () => {
    log.length = 0;
    drawOtherShip(makeCtx(), { x: 100, y: 120, nick: '강태공', line: false, stale: false, boat: 10 }, 0);
    const l = fieldBoatLayout(10, 100, 120, 0);
    const sprites = log.filter(o => o.kind === 'sprite');
    expect(sprites).toHaveLength(2);
    expect(sprites[0].sprite).toBe(FIELD_BOAT_UPPER_SPRITES[10]);
    expect(sprites[1].sprite).toBe(FIELD_BOAT_LOWER_SPRITES[10]);
    for (const s of sprites) {
      expect(s.x).toBe(l.left);
      expect(s.y).toBe(l.top);
      expect(s.opts?.outline).toBeUndefined();
    }
  });

  it('배 스킨이 적용되면 상부 → 사람 → 하부 순서로 배 스킨 레이어를 그리고 외곽선을 넘기지 않는다', () => {
    log.length = 0;
    const look = { ...DEFAULT_LOOK, boatSkin: 'angler-raft' };
    drawBoat(makeCtx(), 100, 120, 0, look, 8);
    const l = fieldBoatLayout(8, 100, 120, 0, 'angler-raft');
    const sprites = log.filter(o => o.kind === 'sprite');
    expect(sprites).toHaveLength(2);
    expect(sprites[0].sprite).toBe(FIELD_BOAT_SKIN_UPPER_SPRITES['angler-raft']);
    expect(sprites[1].sprite).toBe(FIELD_BOAT_SKIN_LOWER_SPRITES['angler-raft']);
    const shirt = log.findIndex(o => o.kind === 'rect' && (o as Op & { w: number }).w === 6
      && (o as Op & { h: number }).h === 7 && o.x === l.footX - 3 && o.y === l.footY - 10);
    const firstSprite = log.findIndex(o => o.kind === 'sprite');
    let lastSprite = -1;
    log.forEach((o, i) => { if (o.kind === 'sprite') lastSprite = i; });
    expect(firstSprite).toBeLessThan(shirt);
    expect(shirt).toBeLessThan(lastSprite);
    for (const s of sprites) {
      expect(s.x).toBe(l.left);
      expect(s.y).toBe(l.top);
      expect(s.opts?.outline).toBeUndefined();
    }
  });

  it('다른 플레이어 배도 배 스킨이 있으면 스킨 레이어와 스킨 손 자리로 그린다', () => {
    log.length = 0;
    const look = { ...DEFAULT_LOOK, boatSkin: 'angler-raft' };
    drawOtherShip(makeCtx(), { x: 100, y: 120, nick: '강태공', line: true, stale: false, boat: 8, look }, 0);
    const l = fieldBoatLayout(8, 100, 120, 0, 'angler-raft');
    const sprites = log.filter(o => o.kind === 'sprite');
    expect(sprites).toHaveLength(2);
    expect(sprites[0].sprite).toBe(FIELD_BOAT_SKIN_UPPER_SPRITES['angler-raft']);
    expect(sprites[1].sprite).toBe(FIELD_BOAT_SKIN_LOWER_SPRITES['angler-raft']);
    for (const s of sprites) {
      expect(s.x).toBe(l.left);
      expect(s.y).toBe(l.top);
      expect(s.opts?.outline).toBeUndefined();
    }
  });

  it('우측 이동(facing=1, moving=true) 프레임에서도 상부 → 사람 → 하부 순서를 유지하며 오류 없이 그린다', () => {
    log.length = 0;
    drawBoat(makeCtx(), 100, 120, 0.8, undefined, 6, 1, true);
    const sprites = log.filter(o => o.kind === 'sprite');
    expect(sprites).toHaveLength(2);
    expect(sprites[0].sprite).toBe(FIELD_BOAT_UPPER_SPRITES[6]);
    expect(sprites[1].sprite).toBe(FIELD_BOAT_LOWER_SPRITES[6]);
  });
});
