import { describe, it, expect } from 'vitest';
import {
  fishColors, fishRings, fishSprite, spriteKey,
  FISH_SHAPE_SPRITES, FISH_SPRITES, FISH_SPRITES_GENERATED,
} from './index';
import { OUTLINE_DARK, SILHOUETTE } from './common';
import { validateSprite, cellIndex, TRANSPARENT } from './types';
import { FISH } from '../fish';
import { NAMED } from '../named';
import { EVENT_FISH } from '../eventFish';

const NATIVE = [32, 16];

// 원화 PNG가 아직 없어 몸 형태 기본 격자로 그려지는 어종
// 원화 PNG 없이 손 수정 격자로만 두는 어종·네임드
const HAND_MADE = new Set([
  'jasconius', 'gloucester-serpent', 'guabancex', 'kalupiruk', 'aupallovik',
  'bluejack', 'atlanticbonito', 'europeanconger', 'johndory', 'atlanticblueshark', 'oceanmola', 'unreturning',
  'nightalfonsino', 'sunkenecho',
  'sargassumfish', 'americaneel', 'cobia', 'spottedeagleray', 'atlantictarpon', 'unraveledknot',
  'nightporcupine', 'vanishingpoint',
  'atlanticherring', 'polarcod', 'greenlandhalibut', 'starwolffish', 'greenlandshark', 'nighthalibut',
  'hafgufa', 'aegir', 'ran', 'capelin', 'arcticflounder', 'greenlandcod', 'nightsquid', 'arcticchar',
  'nightsalmon', 'stallo', 'tupilaq', 'draugr',
]);
const SHAPE_ONLY = new Set(['orangeroughy', 'kianda', 'kalunga']);

describe('원화 격자 (생성 파일)', () => {
  it('모든 어종에 일반·변이 격자가 있고 네임드에 일반 격자가 있다', () => {
    for (const f of FISH.filter(x => !SHAPE_ONLY.has(x.id))) {
      const normalKey = spriteKey(f.id, 'normal');
      const variantKey = spriteKey(f.id, 'variant');
      if (HAND_MADE.has(f.id)) {
        expect(FISH_SPRITES[normalKey], f.id).toBeDefined();
        expect(FISH_SPRITES[variantKey], f.id).toBeDefined();
      } else {
        expect(FISH_SPRITES_GENERATED[normalKey], f.id).toBeDefined();
        expect(FISH_SPRITES_GENERATED[variantKey], f.id).toBeDefined();
      }
    }
    for (const n of NAMED) {
      if (HAND_MADE.has(n.id)) expect(FISH_SPRITES[n.id], n.id).toBeDefined();
      else expect(FISH_SPRITES_GENERATED[n.id], n.id).toBeDefined();
    }
  });

  it('격자는 전부 32×16이고 무결성 오류가 없으며 팔레트는 고정 hex다', () => {
    for (const [key, s] of Object.entries(FISH_SPRITES_GENERATED)) {
      expect([s.w, s.h], key).toEqual(NATIVE);
      expect(validateSprite(s), key).toEqual([]);
      expect(s.palette.every(p => typeof p === 'string' && /^#[0-9a-f]{6}$/.test(p)), key).toBe(true);
    }
  });

  it('생성 격자의 키는 실제 어종·네임드 id다 — 고아 파일을 막는다', () => {
    const ids = new Set([...FISH.map(f => f.id), ...NAMED.map(n => n.id)]);
    for (const key of Object.keys(FISH_SPRITES_GENERATED)) {
      expect(ids.has(key.replace(/\.variant$/, '')), key).toBe(true);
    }
  });

  it('어종끼리 같은 그림을 쓰지 않는다 (일반 폼 기준)', () => {
    const grids = FISH.map(f => fishSprite(f).frames[0].join('\n'));
    expect(new Set(grids).size).toBe(grids.length);
  });
});

describe('형태 격자 (초안 생성기)', () => {
  it('모든 shape에 32×16 격자가 있고 무결성 오류가 없다', () => {
    const shapes = new Set([...FISH.map(f => f.shape), ...NAMED.map(n => n.shape)]);
    for (const shape of shapes) {
      const s = FISH_SHAPE_SPRITES[shape];
      expect(s, shape).toBeDefined();
      expect([s.w, s.h], shape).toEqual(NATIVE);
      expect(validateSprite(s), shape).toEqual([]);
    }
  });
});

describe('종별 수정 격자', () => {
  it('등록된 수정 격자는 모두 실제 키이고 무결성 오류가 없다', () => {
    const ids = new Set([...FISH.map(f => f.id), ...NAMED.map(n => n.id), ...EVENT_FISH.map(f => f.id)]);
    for (const [key, s] of Object.entries(FISH_SPRITES)) {
      expect(ids.has(key.replace(/\.variant$/, '')), key).toBe(true);
      expect(validateSprite(s!), key).toEqual([]);
    }
  });
});

describe('손 수정 네임드 격자', () => {
  it('야스코니우스는 손 수정 격자가 도감 초상으로 해석되고 다른 네임드와 그림이 다르다', () => {
    const j = NAMED.find(n => n.id === 'jasconius')!;
    expect(FISH_SPRITES.jasconius).toBeDefined();
    expect(fishSprite(j)).toBe(FISH_SPRITES.jasconius);
    expect([fishSprite(j).w, fishSprite(j).h]).toEqual(NATIVE);
    const grids = NAMED.map(n => fishSprite(n).frames[0].join('|'));
    expect(new Set(grids).size).toBe(grids.length);
  });
});

describe('어종 → 격자·색 배열', () => {
  const carp = FISH.find(f => f.id === 'carp')!;

  it('일반과 변이는 다른 격자(원화)를 가리키고, 미발견은 전 슬롯이 실루엣 색이다', () => {
    expect(fishSprite(carp, 'variant')).not.toBe(fishSprite(carp, 'normal'));
    const colors = fishColors(carp, 'normal', false);
    expect(colors.every(c => c === SILHOUETTE)).toBe(true);
    expect(colors.length).toBe(fishSprite(carp).palette.length);
  });

  it('원화 격자의 색 배열은 팔레트 그대로다 — 기준색이 끼어들지 않는다', () => {
    expect(fishColors(carp)).toEqual(fishSprite(carp).palette);
  });

  it('격자의 모든 인덱스가 색 배열 안에 있다', () => {
    for (const f of FISH) for (const form of ['normal', 'variant'] as const) {
      const colors = fishColors(f, form);
      for (const row of fishSprite(f, form).frames[0]) {
        for (const ch of row) {
          if (ch === TRANSPARENT) continue;
          expect(colors[cellIndex(ch)!], `${f.id}.${form}`).toBeDefined();
        }
      }
    }
  });

  it('원화가 없는 어종은 형태 격자로 떨어진다', () => {
    const ghost = { id: 'no-such-fish', shape: 'slim' as const };
    expect(fishSprite(ghost)).toBe(FISH_SHAPE_SPRITES.slim);
  });
});

describe('몸 둘레 링', () => {
  it('발견한 개체는 등급과 무관하게 어두운 윤곽 하나, 미발견은 링이 없다', () => {
    for (const rarity of ['common', 'rare', 'epic', 'legendary'] as const) {
      expect(fishRings({ rarity })).toEqual({ outline: OUTLINE_DARK });
    }
    expect(fishRings({ rarity: 'legendary' }, false)).toEqual({});
  });
});
