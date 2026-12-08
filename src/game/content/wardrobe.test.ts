import { describe, it, expect } from 'vitest';
import {
  BOAT_SKINS, COSTUMES, DEFAULT_LOOK, HATS, LEGACY_SNOWMAN_ITEMS, OUTFITS,
  RETIRED_CATALOG_ITEMS, boatSkinById, costumeById, hatById, isAchievementHat,
  isEventHat, isStarterOutfit, normalizeStoredMailCosmetics, outfitById,
  safeBoatSkins, safeCostumes, safeLook, safeOutfits,
} from './wardrobe.js';

const HEX = /^#[0-9a-f]{6}$/;

describe('옷장 콘텐츠', () => {
  it('의상은 기본 1종, 골드 5종으로 총 6종이고 id가 겹치지 않는다', () => {
    expect(OUTFITS).toHaveLength(6);
    expect(new Set(OUTFITS.map(o => o.id)).size).toBe(6);
    expect(OUTFITS.filter(o => o.source === 'starter').map(o => o.id)).toEqual(['base']);
    expect(OUTFITS.filter(o => o.source === 'gold').map(o => ({ id: o.id, price: o.price }))).toEqual([
      { id: 'raincoat', price: 50_000 },
      { id: 'vest', price: 100_000 },
      { id: 'uniform', price: 200_000 },
      { id: 'coat', price: 300_000 },
      { id: 'hood', price: 500_000 },
    ]);
    expect(OUTFITS[0].price).toBe(0);
    expect(outfitById('snowman-body')).toBeUndefined();
    expect(outfitById('angler-champion-vest')).toBeUndefined();
    for (const o of OUTFITS) {
      expect(o.name.length).toBeGreaterThan(0);
    }
  });

  it('코스튬은 이벤트 2종이고 강태공 세트는 미보유 시 숨김이며 눈사람은 숨김이 아니다', () => {
    expect(COSTUMES).toEqual([
      { id: 'snowman', name: '눈사람', source: 'event' },
      { id: 'angler-champion', name: '강태공 세트', source: 'event', hiddenWhenLocked: true },
    ]);
    expect(costumeById('snowman')?.name).toBe('눈사람');
    expect(costumeById('snowman')?.hiddenWhenLocked).toBeUndefined();
    expect(costumeById('angler-champion')).toEqual({
      id: 'angler-champion', name: '강태공 세트', source: 'event', hiddenWhenLocked: true,
    });
    expect(costumeById('nope')).toBeUndefined();
    expect(LEGACY_SNOWMAN_ITEMS).toEqual({
      'snowman-head': { name: '눈사람 머리', costume: 'snowman' },
      'snowman-body': { name: '눈사람 몸', costume: 'snowman' },
    });
  });

  it('배 스킨은 이벤트 1종(강태공 뗏목)이고 미보유 시 숨김이다', () => {
    expect(BOAT_SKINS).toEqual([
      { id: 'angler-raft', name: '강태공 뗏목', source: 'event', hiddenWhenLocked: true },
    ]);
    expect(boatSkinById('angler-raft')).toEqual({
      id: 'angler-raft', name: '강태공 뗏목', source: 'event', hiddenWhenLocked: true,
    });
    expect(boatSkinById('nope')).toBeUndefined();
    expect(boatSkinById(null)).toBeUndefined();
    expect(boatSkinById(3)).toBeUndefined();
  });

  it('기본 외형은 기본 의상이고 모자·코스튬·배 스킨이 없다', () => {
    expect(DEFAULT_LOOK).toEqual({ shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(isStarterOutfit('base')).toBe(true);
    expect(isStarterOutfit('snowman-body')).toBe(false);
  });

  it('outfitById는 있는 id만 돌려준다', () => {
    expect(outfitById('raincoat')?.name).toBe('우비');
    expect(outfitById('nope')).toBeUndefined();
    expect(outfitById(null)).toBeUndefined();
    expect(outfitById(3)).toBeUndefined();
  });

  it('모자는 골드 5종, 업적 52종, 이벤트 3종으로 총 60종이고 id가 겹치지 않는다', () => {
    expect(HATS).toHaveLength(60);
    expect(new Set(HATS.map(h => h.id)).size).toBe(60);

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
    expect(eventHats).toHaveLength(3);
    expect(eventHats.map(h => h.id)).toEqual([
      'event-hat-basin-conical',
      'event-hat-abyss-crown',
      'santa-hat',
    ]);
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
    expect(hatById('event-hat-angler-champion')).toBeUndefined();
    expect(hatById('snowman-head')).toBeUndefined();
  });

  it('hatById는 있는 id만 돌려준다', () => {
    expect(hatById('cap-red')?.name).toBe('빨간 모자');
    expect(hatById('nope')).toBeUndefined();
    expect(hatById(null)).toBeUndefined();
    expect(hatById(3)).toBeUndefined();
  });
});

describe('safeLook', () => {
  it('새 셰이프는 팔레트 번호와 의상, 코스튬, 배 스킨을 그대로 돌려준다', () => {
    expect(safeLook({ shirt: 2, pants: 7, outfit: 'uniform', hat: 'cap-green', costume: 'snowman', boatSkin: 'angler-raft' }))
      .toEqual({ shirt: 2, pants: 7, outfit: 'uniform', hat: 'cap-green', costume: 'snowman', boatSkin: 'angler-raft' });
    expect(safeLook({ shirt: 2, pants: 7, outfit: 'uniform', hat: 'cap-green', costume: 'angler-champion' }))
      .toEqual({ shirt: 2, pants: 7, outfit: 'uniform', hat: 'cap-green', costume: 'angler-champion', boatSkin: null });
    expect(safeLook(DEFAULT_LOOK)).toEqual(DEFAULT_LOOK);
  });

  it('옛 웃옷·바지 번호 셰이프는 색을 보존하고 기본 의상으로 읽는다', () => {
    expect(safeLook({ ['sh' + 'irt']: 6, ['pa' + 'nts']: 1 })).toEqual({ shirt: 6, pants: 1, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ ['sh' + 'irt']: 2, ['pa' + 'nts']: 7 })).toEqual({ shirt: 2, pants: 7, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ ['sh' + 'irt']: 99, ['pa' + 'nts']: 1 })).toEqual({ shirt: 0, pants: 1, outfit: 'base', hat: null, costume: null, boatSkin: null });
  });

  it('지금 배포된 외형 id 셰이프는 프리셋 색을 채우고 기본 의상으로 읽는다', () => {
    expect(safeLook({ outfit: 'default', hat: null })).toEqual(DEFAULT_LOOK);
    expect(safeLook({ outfit: 'fisher' })).toEqual({ shirt: 6, pants: 1, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ outfit: 'sunset', hat: 'cap-red' })).toEqual({ shirt: 2, pants: 7, outfit: 'base', hat: 'cap-red', costume: null, boatSkin: null });
    expect(safeLook({ outfit: 'navy' })).toEqual({ shirt: 10, pants: 5, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ outfit: 'forest' })).toEqual({ shirt: 4, pants: 2, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ outfit: 'nightsea' })).toEqual({ shirt: 7, pants: 3, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ outfit: 'snowman-body' })).toEqual({ shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null });
    expect(safeLook({ outfit: 'angler-champion-vest' })).toEqual({ shirt: 0, pants: 0, outfit: 'base', hat: null, costume: null, boatSkin: null });
  });

  it('없거나 형식이 틀리면 기본 외형이고, 모르는 모자·코스튬·배 스킨 id는 없음이다', () => {
    for (const raw of [undefined, null, 5, 'x', []]) {
      expect(safeLook(raw), JSON.stringify(raw)).toEqual(DEFAULT_LOOK);
    }
    expect(safeLook({ outfit: 'nope', hat: 'nope', costume: 'nope', boatSkin: 'nope' })).toEqual(DEFAULT_LOOK);
    expect(safeLook({ shirt: 0, pants: 0, outfit: 'hood', hat: 'cap-purple', costume: 'snowman', boatSkin: 'nope' }))
      .toEqual({ shirt: 0, pants: 0, outfit: 'hood', hat: null, costume: 'snowman', boatSkin: null });
  });

  it('필요한 필드만 남긴다', () => {
    expect(safeLook({ shirt: 0, pants: 0, outfit: 'hood', hat: null, extra: 1 }))
      .toEqual({ shirt: 0, pants: 0, outfit: 'hood', hat: null, costume: null, boatSkin: null });
  });
});

describe('보유 목록 위생', () => {
  it('safeOutfits는 현행 카탈로그의 골드 의상만 중복 없이 남긴다', () => {
    expect(safeOutfits(['raincoat', 'angler-champion-vest', 'raincoat', 'base', 'default', 'snowman-body', 'nope', 3]))
      .toEqual(['raincoat']);
    expect(safeOutfits(null)).toEqual([]);
    expect(safeOutfits('raincoat')).toEqual([]);
  });

  it('safeCostumes는 현행 카탈로그의 코스튬만 중복 없이 남긴다', () => {
    expect(safeCostumes(['snowman', 'angler-champion', 'snowman', 'nope', 3])).toEqual(['snowman', 'angler-champion']);
    expect(safeCostumes(null)).toEqual([]);
    expect(safeCostumes('snowman')).toEqual([]);
  });

  it('safeBoatSkins는 현행 카탈로그의 배 스킨만 중복 없이 남긴다', () => {
    expect(safeBoatSkins(['angler-raft', 'angler-raft', 'nope', 3])).toEqual(['angler-raft']);
    expect(safeBoatSkins(null)).toEqual([]);
    expect(safeBoatSkins('angler-raft')).toEqual([]);
  });
});

describe('은퇴 카탈로그 사전과 우편 외형 정규화', () => {
  it('RETIRED_CATALOG_ITEMS에 은퇴 항목 4종과 대체·승격 코스튬 매핑이 등록돼 있다', () => {
    expect(RETIRED_CATALOG_ITEMS).toEqual({
      'snowman-head': { kind: 'hat', name: '눈사람 머리', replacedByCostume: 'snowman', promoteToCostumeOnClaim: 'snowman' },
      'snowman-body': { kind: 'outfit', name: '눈사람 몸', replacedByCostume: 'snowman', promoteToCostumeOnClaim: 'snowman' },
      'event-hat-angler-champion': { kind: 'hat', name: '강태공 모자', replacedByCostume: 'angler-champion' },
      'angler-champion-vest': { kind: 'outfit', name: '강태공 조끼', replacedByCostume: 'angler-champion' },
    });
  });

  it('정상 활성 첨부는 수령 여부와 무관하게 중복을 제거하고 순서를 유지한다', () => {
    const input = {
      hats: ['santa-hat', 'cap-red', 'santa-hat'],
      outfits: ['raincoat', 'hood', 'raincoat'],
      costumes: ['snowman', 'angler-champion', 'snowman'],
      boatSkins: ['angler-raft', 'angler-raft'],
    };
    const expected = {
      hats: ['santa-hat', 'cap-red'],
      outfits: ['raincoat', 'hood'],
      costumes: ['snowman', 'angler-champion'],
      boatSkins: ['angler-raft'],
    };
    expect(normalizeStoredMailCosmetics({ ...input, claimed: false })).toEqual(expected);
    expect(normalizeStoredMailCosmetics({ ...input, claimed: true })).toEqual(expected);
  });

  it('replacedByCostume이 costumes에 함께 있으면 수령 여부와 무관하게 중복 은퇴 모자·의상을 정리한다', () => {
    const anglerInput = {
      hats: ['event-hat-angler-champion', 'santa-hat', 'event-hat-angler-champion'],
      outfits: ['angler-champion-vest', 'raincoat'],
      costumes: ['angler-champion'],
      boatSkins: ['angler-raft'],
    };
    expect(normalizeStoredMailCosmetics({ ...anglerInput, claimed: true })).toEqual({
      hats: ['santa-hat'],
      outfits: ['raincoat'],
      costumes: ['angler-champion'],
      boatSkins: ['angler-raft'],
    });
    expect(normalizeStoredMailCosmetics({ ...anglerInput, claimed: false })).toEqual({
      hats: ['santa-hat'],
      outfits: ['raincoat'],
      costumes: ['angler-champion'],
      boatSkins: ['angler-raft'],
    });

    const snowmanInput = {
      hats: ['snowman-head'],
      outfits: ['snowman-body'],
      costumes: ['snowman'],
      boatSkins: [],
    };
    expect(normalizeStoredMailCosmetics({ ...snowmanInput, claimed: true })).toEqual({
      hats: [],
      outfits: [],
      costumes: ['snowman'],
      boatSkins: [],
    });
    expect(normalizeStoredMailCosmetics({ ...snowmanInput, claimed: false })).toEqual({
      hats: [],
      outfits: [],
      costumes: ['snowman'],
      boatSkins: [],
    });
  });

  it('수령 완료 우편은 대체 코스튬이 없는 단독 은퇴 기록과 과거 기록을 중복 제거해 보존한다', () => {
    expect(normalizeStoredMailCosmetics({
      hats: ['event-hat-angler-champion', 'snowman-head', 'event-hat-angler-champion', '__retired-slug-sentinel__'],
      outfits: ['angler-champion-vest', 'snowman-body', 'snowman-body'],
      costumes: [],
      boatSkins: ['__retired-slug-sentinel__'],
      claimed: true,
    })).toEqual({
      hats: ['event-hat-angler-champion', 'snowman-head', '__retired-slug-sentinel__'],
      outfits: ['angler-champion-vest', 'snowman-body'],
      costumes: [],
      boatSkins: ['__retired-slug-sentinel__'],
    });
  });

  it('미수령 우편은 promoteToCostumeOnClaim 은퇴 파츠를 대상 코스튬으로 승격하고, 승격 없는 은퇴·미등록 항목과 기본 의상을 걸러낸다', () => {
    expect(normalizeStoredMailCosmetics({
      hats: ['event-hat-angler-champion', 'snowman-head', '__retired-slug-sentinel__', 'santa-hat'],
      outfits: ['angler-champion-vest', 'snowman-body', 'base', '__retired-slug-sentinel__', 'raincoat'],
      costumes: ['__retired-slug-sentinel__', 'snowman'],
      boatSkins: ['__retired-slug-sentinel__', 'angler-raft'],
      claimed: false,
    })).toEqual({
      hats: ['santa-hat'],
      outfits: ['raincoat'],
      costumes: ['snowman'],
      boatSkins: ['angler-raft'],
    });

    // 미수령 눈사람 파츠 단독/쌍 첨부는 코스튬 snowman으로 중복 없이 승격한다
    expect(normalizeStoredMailCosmetics({
      hats: ['snowman-head'],
      outfits: ['snowman-body'],
      costumes: [],
      boatSkins: [],
      claimed: false,
    })).toEqual({
      hats: [],
      outfits: [],
      costumes: ['snowman'],
      boatSkins: [],
    });

    expect(normalizeStoredMailCosmetics({
      hats: ['snowman-head'],
      outfits: [],
      costumes: [],
      boatSkins: [],
      claimed: false,
    })).toEqual({
      hats: [],
      outfits: [],
      costumes: ['snowman'],
      boatSkins: [],
    });

    expect(normalizeStoredMailCosmetics({
      hats: [],
      outfits: ['snowman-body'],
      costumes: [],
      boatSkins: [],
      claimed: false,
    })).toEqual({
      hats: [],
      outfits: [],
      costumes: ['snowman'],
      boatSkins: [],
    });

    // promoteToCostumeOnClaim이 없는 강태공 파츠는 미수령 시 필터링·제거 유지
    expect(normalizeStoredMailCosmetics({
      hats: ['event-hat-angler-champion'],
      outfits: ['angler-champion-vest'],
      costumes: ['__retired-slug-sentinel__'],
      boatSkins: ['__retired-slug-sentinel__'],
      claimed: false,
    })).toEqual({
      hats: [],
      outfits: [],
      costumes: [],
      boatSkins: [],
    });
  });

  it('빈 배열과 빈 문자열 경계를 안전하게 처리한다', () => {
    expect(normalizeStoredMailCosmetics({
      hats: [], outfits: [], costumes: [], boatSkins: [], claimed: false,
    })).toEqual({ hats: [], outfits: [], costumes: [], boatSkins: [] });

    expect(normalizeStoredMailCosmetics({
      hats: ['', ''], outfits: [''], costumes: [''], boatSkins: [''], claimed: true,
    })).toEqual({ hats: [], outfits: [], costumes: [], boatSkins: [] });
  });
});
