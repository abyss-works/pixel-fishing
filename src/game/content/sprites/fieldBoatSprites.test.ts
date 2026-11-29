import { describe, it, expect } from 'vitest';
import { BOAT_PALETTE } from './boatSprites.generated';
import {
  FIELD_BOAT_DECK_COL, FIELD_BOAT_FEET, FIELD_BOAT_H, FIELD_BOAT_SPRITES, FIELD_BOAT_W, FIELD_BOAT_WATERLINE,
} from './fieldBoatSprites';
import { INDEX_CHARS, TRANSPARENT, validateSprite } from './types';
import { BOATS } from '../boats';

describe('필드용 배 스프라이트', () => {
  it('배 데이터의 모든 단계에 48×24 격자가 있고 무결성 오류가 없다', () => {
    for (const b of BOATS) {
      const s = FIELD_BOAT_SPRITES[b.tier];
      expect(s, b.name).toBeDefined();
      expect([s.w, s.h], b.name).toEqual([FIELD_BOAT_W, FIELD_BOAT_H]);
      expect(s.palette, b.name).toBe(BOAT_PALETTE);
      expect(validateSprite(s), b.name).toEqual([]);
    }
  });

  it('격자는 3×3 칸이 두 색으로 번갈아 채워진 체크무늬를 갖지 않는다', () => {
    for (const b of BOATS) {
      const rows = FIELD_BOAT_SPRITES[b.tier].frames[0];
      let found = 0;
      for (let y = 0; y + 2 < rows.length; y++) {
        for (let x = 0; x + 2 < rows[0].length; x++) {
          const a = rows[y][x], c = rows[y][x + 1];
          if (a === c || a === TRANSPARENT && c === TRANSPARENT) continue;
          let ok = true;
          for (let dy = 0; dy < 3 && ok; dy++) for (let dx = 0; dx < 3; dx++) {
            if (rows[y + dy][x + dx] !== ((dx + dy) % 2 === 0 ? a : c)) { ok = false; break; }
          }
          if (ok) found++;
        }
      }
      expect(found, b.name).toBe(0);
    }
  });

  it('흘수선 행에 선체가 있고 서는 행 위에는 사람이 설 갑판이 있다', () => {
    for (const b of BOATS) {
      const rows = FIELD_BOAT_SPRITES[b.tier].frames[0];
      expect(rows[FIELD_BOAT_WATERLINE].replaceAll(TRANSPARENT, '').length, b.name).toBeGreaterThan(8);
      expect(rows[FIELD_BOAT_FEET + 1][FIELD_BOAT_DECK_COL[b.tier]], b.name).not.toBe(TRANSPARENT);
      expect(INDEX_CHARS).toContain(rows[FIELD_BOAT_FEET + 1][FIELD_BOAT_DECK_COL[b.tier]]);
    }
  });

  it('서는 열은 격자 안이고 3단계는 소개용 그림의 서는 열을 1.5배해 내린 값이다', () => {
    for (const b of BOATS) {
      expect(FIELD_BOAT_DECK_COL[b.tier], b.name).toBeGreaterThanOrEqual(4);
      expect(FIELD_BOAT_DECK_COL[b.tier], b.name).toBeLessThan(FIELD_BOAT_W - 4);
    }
    expect(FIELD_BOAT_DECK_COL[3]).toBe(Math.floor(11 * 1.5));
  });
});
