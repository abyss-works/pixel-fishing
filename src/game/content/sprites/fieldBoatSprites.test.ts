import { describe, it, expect } from 'vitest';
import { BOAT_PALETTE } from './boatSprites.generated';
import {
  FIELD_BOAT_DECK_COL, FIELD_BOAT_FEET, FIELD_BOAT_H, FIELD_BOAT_LOWER_SPRITES, FIELD_BOAT_RAIL,
  FIELD_BOAT_SKIN_DECK_COL, FIELD_BOAT_SKIN_LOWER_SPRITES, FIELD_BOAT_SKIN_SPRITES, FIELD_BOAT_SKIN_UPPER_SPRITES,
  FIELD_BOAT_SPRITES, FIELD_BOAT_UPPER_SPRITES, FIELD_BOAT_W, FIELD_BOAT_WATERLINE,
} from './fieldBoatSprites';
import { INDEX_CHARS, TRANSPARENT, validateSprite } from './types';
import { BOATS } from '../boats';
import { BOAT_SKINS } from '../wardrobe';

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

  it('난간 행은 서는 행과 흘수선 사이이고 상부·하부 레이어가 원본을 빠짐없이 나눈다', () => {
    expect(FIELD_BOAT_RAIL).toBe(17);
    expect(FIELD_BOAT_RAIL).toBeLessThan(FIELD_BOAT_FEET);
    expect(FIELD_BOAT_FEET).toBeLessThan(FIELD_BOAT_WATERLINE);
    for (const b of BOATS) {
      const rows = FIELD_BOAT_SPRITES[b.tier].frames[0];
      const lower = FIELD_BOAT_LOWER_SPRITES[b.tier];
      const upper = FIELD_BOAT_UPPER_SPRITES[b.tier];
      expect(validateSprite(lower), b.name).toEqual([]);
      expect(validateSprite(upper), b.name).toEqual([]);
      expect([lower.w, lower.h], b.name).toEqual([FIELD_BOAT_W, FIELD_BOAT_H]);
      rows.forEach((row, y) => {
        const lowerRow = lower.frames[0][y];
        const upperRow = upper.frames[0][y];
        // 난간 행 위는 상부만, 난간 행부터는 하부만 칠한다
        expect(upperRow, `${b.name} ${y} upper`).toBe(y < FIELD_BOAT_RAIL ? row : TRANSPARENT.repeat(FIELD_BOAT_W));
        expect(lowerRow, `${b.name} ${y} lower`).toBe(y >= FIELD_BOAT_RAIL ? row : TRANSPARENT.repeat(FIELD_BOAT_W));
      });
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

describe('필드용 배 스킨 스프라이트', () => {
  it('모든 배 스킨에 48×24 격자와 공용 팔레트가 있고 상·하부 레이어 무결성 오류가 없다', () => {
    for (const skin of BOAT_SKINS) {
      const s = FIELD_BOAT_SKIN_SPRITES[skin.id];
      const upper = FIELD_BOAT_SKIN_UPPER_SPRITES[skin.id];
      const lower = FIELD_BOAT_SKIN_LOWER_SPRITES[skin.id];
      expect(s, skin.name).toBeDefined();
      expect([s.w, s.h], skin.name).toEqual([FIELD_BOAT_W, FIELD_BOAT_H]);
      expect(s.palette, skin.name).toBe(BOAT_PALETTE);
      expect(validateSprite(s), skin.name).toEqual([]);
      expect(validateSprite(upper), `${skin.name} upper`).toEqual([]);
      expect(validateSprite(lower), `${skin.name} lower`).toEqual([]);
      s.frames[0].forEach((row, y) => {
        expect(upper.frames[0][y], `${skin.name} ${y} upper`).toBe(y < FIELD_BOAT_RAIL ? row : TRANSPARENT.repeat(FIELD_BOAT_W));
        expect(lower.frames[0][y], `${skin.name} ${y} lower`).toBe(y >= FIELD_BOAT_RAIL ? row : TRANSPARENT.repeat(FIELD_BOAT_W));
      });
    }
  });

  it('격자는 3×3 체크무늬를 갖지 않고 흘수선(20행)과 갑판(19행, deckCol)이 불투명하다', () => {
    for (const skin of BOAT_SKINS) {
      const rows = FIELD_BOAT_SKIN_SPRITES[skin.id].frames[0];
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
      expect(found, skin.name).toBe(0);
      expect(rows[FIELD_BOAT_WATERLINE].replaceAll(TRANSPARENT, '').length, skin.name).toBeGreaterThan(8);
      const deckCol = FIELD_BOAT_SKIN_DECK_COL[skin.id];
      expect(deckCol, skin.name).toBeGreaterThanOrEqual(4);
      expect(deckCol, skin.name).toBeLessThan(FIELD_BOAT_W - 4);
      expect(rows[19][deckCol], skin.name).not.toBe(TRANSPARENT);
      expect(INDEX_CHARS).toContain(rows[19][deckCol]);
    }
  });
});
