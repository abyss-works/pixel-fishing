import { describe, it, expect } from 'vitest';
import {
  DEFAULT_LOOK, FORCED_REGION_HAT, HATS, OUTFITS,
  effectiveLookForRegion, forcedHatForRegion, hatById, isAchievementHat, isEventHat, isStarterOutfit,
  outfitById, safeLook, safeOutfits,
} from './wardrobe';

const HEX = /^#[0-9a-f]{6}$/;

describe('옷장 콘텐츠', () => {
  it('의상은 시작 6종과 이벤트 1종이고 id가 겹치지 않는다', () => {
    expect(OUTFITS).toHaveLength(7);
    expect(new Set(OUTFITS.map(o => o.id)).size).toBe(7);
    expect(OUTFITS.filter(o => o.source === 'starter').map(o => o.id))
      .toEqual(['default', 'fisher', 'sunset', 'navy', 'forest', 'nightsea']);
    expect(OUTFITS.filter(o => o.source === 'event').map(o => o.id)).toEqual(['snowman-body']);
    for (const o of OUTFITS) expect(o.name.length).toBeGreaterThan(0);
  });

  it('기본 외형은 기본 의상이고 모자가 없다', () => {
    expect(DEFAULT_LOOK).toEqual({ outfit: 'default', hat: null });
    expect(isStarterOutfit('default')).toBe(true);
    expect(isStarterOutfit('snowman-body')).toBe(false);
  });

  it('outfitById는 있는 id만 돌려준다', () => {
    expect(outfitById('fisher')?.name).toBe('어부');
    expect(outfitById('nope')).toBeUndefined();
    expect(outfitById(null)).toBeUndefined();
    expect(outfitById(3)).toBeUndefined();
  });

  it('모자는 골드 5종, 업적 52종, 이벤트 4종으로 총 61종이고 id가 겹치지 않는다', () => {
    expect(HATS).toHaveLength(61);
    expect(new Set(HATS.map(h => h.id)).size).toBe(61);

    const goldHats = HATS.slice(0, 5);
    expect(goldHats.map(h => h.id)).toEqual(['cap-red', 'cap-blue', 'cap-yellow', 'cap-green', 'cap-black']);
    expect(goldHats.map(h => h.price)).toEqual([50_000, 50_000, 100_000, 200_000, 500_000]);
    for (const h of goldHats) {
      expect(h.source).toBe('gold');
      expect(isAchievementHat(h)).toBe(false);
      expect(isEventHat(h)).toBe(false);
      expect(h.color).toMatch(HEX);
      expect(Number.isInteger(h.price) && h.price > 0).toBe(true);
    }

    const achHats = HATS.slice(5, 57);
    expect(achHats).toHaveLength(52);
    expect(achHats.map(h => h.id)).toEqual([
      'straw-hat', 'sou-wester', 'coral-bandana', 'saffron-turban', 'worn-tricorn', 'fog-beanie',
      'braid-captain-cap', 'anchor-beret', 'watch-sailor-cap', 'earflap-cap',
      'crescent-hood', 'ink-hood', 'polar-beret', 'polar-knit-cap',
      'strait-night-cap', 'inkglass-beanie', 'lookout-storm-hat', 'pitch-lookout-cap',
      'measure-band-cap', 'iron-hook-hat', 'lure-bucket-hat', 'gold-hook-hat',
      'harpooner-pillbox', 'shipowner-bowler', 'salt-fisher-cap',
      'megalodon-work-cap', 'megalodon-fin-cap', 'megalodon-silver-visor',
      'leviathan-dive-hood', 'leviathan-bell-cap', 'leviathan-serpent-hat',
      'ananta-lantern-hood', 'ananta-rope-cap', 'ananta-astrolabe-hat',
      'dunkleos-trawl-hat', 'dunkleos-rivet-leather', 'dunkleos-jaw-helm',
      'adamastor-pier-cap', 'adamastor-storm-hood', 'adamastor-lantern-hood',
      'jasconius-island-cap', 'jasconius-ember-visor', 'jasconius-rockback-hat',
      'ridge-compass-cap', 'ridge-lantern-cap', 'vanishing-hood',
      'gloucester-fog-cap', 'gloucester-vertebra-visor', 'gloucester-crest-hat',
      'guabancex-sargasso-hood', 'guabancex-eye-hat', 'guabancex-fin-crown',
    ]);
    for (const h of achHats) {
      expect(h.source).toBe('achievement');
      expect(isAchievementHat(h)).toBe(true);
      expect(isEventHat(h)).toBe(false);
      expect(h.achievementId).toBeTruthy();
      expect(h.price).toBe(0);
      expect(h.color).toMatch(HEX);
      if (h.accentColor !== undefined) expect(h.accentColor).toMatch(HEX);
    }

    const eventHats = HATS.slice(57);
    expect(eventHats).toHaveLength(4);
    expect(eventHats.map(h => h.id)).toEqual(['event-hat-basin-conical', 'event-hat-abyss-crown', 'santa-hat', 'snowman-head']);
    for (const h of eventHats) {
      expect(h.source).toBe('event');
      expect(isEventHat(h)).toBe(true);
      expect(isAchievementHat(h)).toBe(false);
      expect(h.price).toBe(0);
      expect(h.color).toMatch(HEX);
      if (h.accentColor !== undefined) expect(h.accentColor).toMatch(HEX);
    }
    expect(eventHats[2]).toEqual({
      id: 'santa-hat',
      name: '산타모자',
      color: '#c62828',
      accentColor: '#eceff1',
      price: 0,
      source: 'event',
    });
    expect(eventHats[3]).toMatchObject({ id: 'snowman-head', name: '눈사람 머리', source: 'event' });
  });

  it('hatById는 있는 id만 돌려준다', () => {
    expect(hatById('cap-red')?.name).toBe('빨간 모자');
    expect(hatById('nope')).toBeUndefined();
    expect(hatById(null)).toBeUndefined();
    expect(hatById(3)).toBeUndefined();
  });
});

describe('safeLook', () => {
  it('올바른 외형은 그대로 돌려준다', () => {
    expect(safeLook({ outfit: 'navy', hat: 'cap-green' })).toEqual({ outfit: 'navy', hat: 'cap-green' });
    expect(safeLook({ outfit: 'default', hat: null })).toEqual(DEFAULT_LOOK);
  });

  it('옛 웃옷·바지 번호 조합은 시작 의상으로 옮겨 읽는다', () => {
    expect(safeLook({ ['sh' + 'irt']: 0, ['pa' + 'nts']: 0 })).toEqual({ outfit: 'default', hat: null });
    expect(safeLook({ ['sh' + 'irt']: 6, ['pa' + 'nts']: 1 })).toEqual({ outfit: 'fisher', hat: null });
    expect(safeLook({ ['sh' + 'irt']: 2, ['pa' + 'nts']: 7 })).toEqual({ outfit: 'sunset', hat: null });
    expect(safeLook({ ['sh' + 'irt']: 10, ['pa' + 'nts']: 5 })).toEqual({ outfit: 'navy', hat: null });
    expect(safeLook({ ['sh' + 'irt']: 4, ['pa' + 'nts']: 2 })).toEqual({ outfit: 'forest', hat: null });
    expect(safeLook({ ['sh' + 'irt']: 7, ['pa' + 'nts']: 3 })).toEqual({ outfit: 'nightsea', hat: null });
    expect(safeLook({ ['sh' + 'irt']: 1, ['pa' + 'nts']: 1 })).toEqual({ outfit: 'default', hat: null });
  });

  it('모자 필드가 없으면 모자 없음으로 읽는다', () => {
    expect(safeLook({ outfit: 'sunset' })).toEqual({ outfit: 'sunset', hat: null });
  });

  it('없거나 형식이 틀리면 기본 외형이고, 모르는 모자 id는 모자 없음이다', () => {
    for (const raw of [undefined, null, 5, 'x', []]) {
      expect(safeLook(raw), JSON.stringify(raw)).toEqual(DEFAULT_LOOK);
    }
    expect(safeLook({ outfit: 'fisher' })).toEqual({ outfit: 'fisher', hat: null });
    expect(safeLook({ outfit: 'snowman-body', hat: 'cap-purple' })).toEqual({ outfit: 'snowman-body', hat: null });
    expect(safeLook({ outfit: 'snowman-body', hat: 7 })).toEqual({ outfit: 'snowman-body', hat: null });
    expect(safeLook({ outfit: 'nope', hat: null })).toEqual(DEFAULT_LOOK);
  });

  it('필요한 필드만 남긴다', () => {
    expect(safeLook({ outfit: 'forest', hat: null, extra: 1 })).toEqual({ outfit: 'forest', hat: null });
  });
});

describe('safeOutfits', () => {
  it('현행 카탈로그의 이벤트 의상만 중복 없이 남긴다', () => {
    expect(safeOutfits(['snowman-body', 'snowman-body', 'default', 'nope', 3])).toEqual(['snowman-body']);
    expect(safeOutfits(null)).toEqual([]);
    expect(safeOutfits('snowman-body')).toEqual([]);
  });
});

describe('구역 강제 모자 도우미', () => {
  it('FORCED_REGION_HAT과 forcedHatForRegion은 championship에만 santa-hat을 돌려준다', () => {
    expect(FORCED_REGION_HAT).toEqual({ championship: 'santa-hat' });
    expect(forcedHatForRegion('championship')).toBe('santa-hat');
    expect(forcedHatForRegion('world')).toBeNull();
    expect(forcedHatForRegion('village')).toBeNull();
  });

  it('effectiveLookForRegion은 원본 look을 바꾸지 않고 강제 구역에서만 모자를 덮어쓴다', () => {
    const base = { outfit: 'forest', hat: 'cap-red' };
    const overridden = effectiveLookForRegion(base, 'championship');
    expect(overridden).toEqual({ outfit: 'forest', hat: 'santa-hat' });
    expect(overridden).not.toBe(base);
    expect(base).toEqual({ outfit: 'forest', hat: 'cap-red' });

    const already = { outfit: 'fisher', hat: 'santa-hat' };
    expect(effectiveLookForRegion(already, 'championship')).toBe(already);
    expect(effectiveLookForRegion(base, 'world')).toBe(base);
  });
});
