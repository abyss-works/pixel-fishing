import { describe, it, expect } from 'vitest';
import { BOAT_PALETTE, BOAT_WATERLINE } from './boatSprites.generated';
import { BOAT_SKIN_SPRITES } from './boatSkinSprites';
import { TRANSPARENT, validateSprite } from './types';
import { BOAT_SKINS } from '../wardrobe';

describe('배 스킨 UI 스프라이트', () => {
  it('모든 배 스킨에 32×16 격자와 공용 팔레트가 있고 무결성 오류가 없다', () => {
    for (const skin of BOAT_SKINS) {
      const s = BOAT_SKIN_SPRITES[skin.id];
      expect(s, skin.name).toBeDefined();
      expect([s.w, s.h], skin.name).toEqual([32, 16]);
      expect(s.palette, skin.name).toBe(BOAT_PALETTE);
      expect(validateSprite(s), skin.name).toEqual([]);
    }
  });

  it('흘수선(13행) 불투명 폭이 8보다 크고 갑판(11행)에 불투명 픽셀이 있다', () => {
    expect(BOAT_WATERLINE).toBe(13);
    for (const skin of BOAT_SKINS) {
      const rows = BOAT_SKIN_SPRITES[skin.id].frames[0];
      expect(rows[13].replaceAll(TRANSPARENT, '').length, skin.name).toBeGreaterThan(8);
      expect(rows[11].replaceAll(TRANSPARENT, '').length, skin.name).toBeGreaterThan(0);
    }
  });
});
