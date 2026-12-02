import { describe, it, expect } from 'vitest';
import { HATS, OUTFITS, isAchievementHat, isEventHat } from '../../../game/content/wardrobe';
import type { Hat, Outfit } from '../../../game/content/wardrobe';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import {
  COSTUME_GRID, OUTFIT_GRID, clothesChanged, colorsName, costumeDetail, costumeName, hatCountText, hatDetail,
  outfitDetail, outfitName, previewLook, resolveHatDisplay, visibleHats, visibleOutfits,
} from './wardrobe';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

describe('clothesChanged와 colorsName', () => {
  it('고른 색이 입은 색과 같으면 바뀐 것이 없다', () => {
    expect(clothesChanged({ shirt: 0, pants: 0, outfit: 'base', hat: 'cap-red', costume: null }, { shirt: 0, pants: 0 })).toBe(false);
  });
  it('색이 다르면 바뀐 것이다 (의상·모자는 보지 않는다)', () => {
    expect(clothesChanged({ shirt: 6, pants: 1, outfit: 'base', hat: null, costume: null }, { shirt: 2, pants: 7 })).toBe(true);
  });
  it('프리셋과 같은 색은 프리셋 이름, 아니면 직접 고른 색이다', () => {
    expect(colorsName({ shirt: 6, pants: 1 })).toBe('어부');
    expect(colorsName({ shirt: 3, pants: 3 })).toBe('직접 고른 색');
  });
});

describe('outfitName과 OUTFIT_GRID', () => {
  it('등록된 의상은 이름을 돌려주고, 모르는 id는 기본이다', () => {
    expect(outfitName('raincoat')).toBe('우비');
    expect(outfitName('base')).toBe('기본');
    expect(outfitName('nope')).toBe('기본');
  });
  it('격자는 기본과 유료 5종으로 6칸이다', () => {
    expect(OUTFIT_GRID.map(o => o.id)).toEqual(['base', 'raincoat', 'vest', 'uniform', 'coat', 'hood']);
  });
});

describe('outfitDetail', () => {
  it('기본 의상은 무료로 입고, 골드 의상은 미보유면 사기 판정을 본다', () => {
    expect(outfitDetail(seed(), 'base')).toMatchObject({ owned: true, worn: true, source: 'starter', action: 'wear' });
    expect(outfitDetail(seed(), 'raincoat')).toMatchObject({ owned: false, worn: false, source: 'gold', action: 'buy', price: 50_000 });
    expect(outfitDetail(seed({ gold: 10_000 }), 'raincoat').buyBlock).toBeTruthy();
    expect(outfitDetail(seed({ gold: 500_000 }), 'raincoat').buyBlock).toBeNull();
  });

  it('보유한 골드 의상은 입을 수 있고, 은퇴한 눈사람 몸은 기본 의상으로 읽는다', () => {
    expect(outfitDetail(seed({ outfits: ['vest'] }), 'vest')).toMatchObject({ owned: true, action: 'wear' });
    expect(outfitDetail(seed(), 'snowman-body')).toMatchObject({ name: '기본', owned: true, action: 'wear' });
  });

  it('미보유 이벤트 의상은 visibleOutfits에서 숨기고, 보유하면 노출되며 출처 문구를 반환한다', () => {
    const eventOutfit = {
      id: 'angler-champion-vest',
      name: '강태공복',
      source: 'event' as Outfit['source'],
      price: 0,
    };
    const catalog: readonly Outfit[] = [...OUTFITS, eventOutfit];

    expect(visibleOutfits(seed(), catalog).some(o => o.id === eventOutfit.id)).toBe(false);
    expect(visibleOutfits(seed({ outfits: [eventOutfit.id] }), catalog).some(o => o.id === eventOutfit.id)).toBe(true);

    const owned = outfitDetail(seed({ outfits: [eventOutfit.id] }), eventOutfit.id, catalog);
    expect(owned).toMatchObject({
      name: '강태공복',
      price: 0,
      owned: true,
      worn: false,
      action: 'wear',
      buyBlock: null,
      eventHint: '강태공 선수권 대회 1위 보상',
    });

    const worn = outfitDetail(
      seed({
        outfits: [eventOutfit.id],
        look: { shirt: 0, pants: 0, outfit: eventOutfit.id, hat: null, costume: null },
      }),
      eventOutfit.id,
      catalog,
    );
    expect(worn).toMatchObject({
      owned: true,
      worn: true,
      action: 'wear',
      eventHint: '강태공 선수권 대회 1위 보상',
    });
  });
});

describe('costumeDetail과 COSTUME_GRID', () => {
  it('코스튬 격자는 지금 눈사람 1종이다', () => {
    expect(COSTUME_GRID.map(c => c.id)).toEqual(['snowman']);
  });
  it('가진 코스튬을 입고 있지 않으면 입기, 입고 있으면 벗기다', () => {
    expect(costumeDetail(seed(), 'snowman')).toMatchObject({ owned: false, worn: false, action: 'locked' });
    expect(costumeDetail(seed({ costumes: ['snowman'] }), 'snowman')).toMatchObject({ owned: true, worn: false, action: 'wear' });
    const worn = seed({ costumes: ['snowman'], look: { shirt: 0, pants: 0, outfit: 'base', hat: null, costume: 'snowman' } });
    expect(costumeDetail(worn, 'snowman')).toMatchObject({ owned: true, worn: true, action: 'unwear', hint: null });
  });
  it('미보유 코스튬은 이벤트 획득 안내를 준다', () => {
    expect(costumeDetail(seed(), 'snowman').hint).toBe('이벤트에서 받을 수 있어요.');
  });
  it('은퇴한 눈사람 세트 id는 이름을 유지한다', () => {
    expect(costumeName('snowman')).toBe('눈사람');
    expect(costumeName('snowman-head')).toBe('눈사람 머리');
    expect(costumeName('snowman-body')).toBe('눈사람 몸');
  });
});

describe('previewLook', () => {
  const game = seed({ costumes: ['snowman'], look: { shirt: 2, pants: 7, outfit: 'vest', hat: 'cap-red', costume: 'snowman' } });

  it('stored는 저장 외형을 그대로 쓴다', () => {
    expect(previewLook(game, { costume: null }, 'stored')).toEqual(game.look);
  });
  it('underlying은 초안을 반영하고 코스튬을 벗긴다', () => {
    expect(previewLook(game, { shirt: 6, outfit: 'coat' }, 'underlying')).toEqual({
      shirt: 6, pants: 7, outfit: 'coat', hat: 'cap-red', costume: null,
    });
  });
  it('candidate는 고른 코스튬을 적용한다', () => {
    expect(previewLook(game, { shirt: 6, costume: 'snowman' }, 'candidate')).toEqual({
      shirt: 6, pants: 7, outfit: 'vest', hat: 'cap-red', costume: 'snowman',
    });
  });
});

describe('hatCountText와 visibleHats', () => {
  const permanentCount = HATS.filter(h => !isEventHat(h)).length;

  it('미보유 이벤트 한정 모자는 목록과 전체 수에서 빠지고, 보유하면 더해진다', () => {
    const eventHat = HATS.find(isEventHat)!;
    expect(visibleHats(seed()).some(h => isEventHat(h))).toBe(false);
    expect(hatCountText(seed())).toBe(`0/${permanentCount}`);
    expect(hatCountText(seed({ hats: ['cap-red', 'cap-blue'] }))).toBe(`2/${permanentCount}`);

    expect(visibleHats(seed({ hats: [eventHat.id] })).some(h => h.id === eventHat.id)).toBe(true);
    expect(hatCountText(seed({ hats: [eventHat.id] }))).toBe(`1/${permanentCount + 1}`);
  });
});

describe('hatDetail', () => {
  it('가진 모자를 쓰고 있지 않으면 쓰기 버튼이다', () => {
    expect(hatDetail(seed({ hats: ['cap-red'] }), 'cap-red')).toMatchObject({ owned: true, worn: false, action: 'wear' });
  });
  it('쓰고 있는 모자는 벗기 버튼이다', () => {
    const game = seed({ hats: ['cap-red'], look: { shirt: 0, pants: 0, outfit: 'base', hat: 'cap-red', costume: null } });
    expect(hatDetail(game, 'cap-red')).toMatchObject({ owned: true, worn: true, action: 'unwear' });
  });
  it('없는 모자는 사기 버튼이고 골드가 충분하면 막지 않는다', () => {
    expect(hatDetail(seed({ gold: 50_000 }), 'cap-red')).toMatchObject({ owned: false, action: 'buy', price: 50_000, buyBlock: null });
  });
  it('골드가 모자라면 사기를 막고 이유를 준다', () => {
    const d = hatDetail(seed({ gold: 49_999 }), 'cap-red');
    expect(d.action).toBe('buy');
    expect(d.buyBlock).toBe('골드가 부족해요.');
  });
  it('아직 없는 업적 모자는 사기 대신 업적 잠금 상태고 해금 업적과 진척을 돌려준다', () => {
    const d = hatDetail(seed(), 'straw-hat');
    expect(d.action).toBe('achievement');
    expect(d.buyBlock).not.toBeNull();
    expect(d.unlock).toMatchObject({ achievementName: expect.any(String), condition: expect.any(String) });
    expect(d.unlock!.target).toBeGreaterThan(0);
    expect(d.unlock!.current).toBe(0);
  });
  it('가진 업적 모자는 쓰기 버튼이고 해금 업적 정보와 출처를 유지한다', () => {
    const game = seed({ hats: ['straw-hat'] });
    const d = hatDetail(game, 'straw-hat');
    expect(d).toMatchObject({
      owned: true,
      worn: false,
      price: 0,
      source: 'achievement',
      action: 'wear',
      buyBlock: null,
    });
    expect(d.unlock).toMatchObject({
      achievementName: '마을 돌연변이 도감',
      condition: expect.any(String),
    });
    expect(d.unlock!.target).toBeGreaterThan(0);

    const worn = hatDetail(seed({ hats: ['straw-hat'], look: { shirt: 0, pants: 0, outfit: 'base', hat: 'straw-hat', costume: null } }), 'straw-hat');
    expect(worn).toMatchObject({ owned: true, worn: true, source: 'achievement', action: 'unwear' });
    expect(worn.unlock).toEqual(d.unlock);
  });
  it('골드 모자는 보유 여부와 무관하게 source가 gold이고 unlock은 null이다', () => {
    expect(hatDetail(seed(), 'cap-red')).toMatchObject({ source: 'gold', unlock: null });
    expect(hatDetail(seed({ hats: ['cap-red'] }), 'cap-red')).toMatchObject({ owned: true, source: 'gold', unlock: null });
  });
  it('골드·업적 모자가 아닌 모자는 업적 잠금 상태가 아니다', () => {
    const hat = HATS.find(h => !isAchievementHat(h) && !isEventHat(h))!;
    expect(hatDetail(seed(), hat.id).action).toBe('buy');
  });
  it('이벤트 모자는 보유 여부에 따라 착용 또는 이벤트 한정 안내를 돌려준다', () => {
    const eventHat = HATS.find(isEventHat)!;
    expect(hatDetail(seed(), eventHat.id)).toMatchObject({
      owned: false, source: 'event', action: 'event', unlock: null,
    });
    expect(hatDetail(seed({ hats: [eventHat.id] }), eventHat.id)).toMatchObject({
      owned: true, source: 'event', action: 'wear', unlock: null,
    });
  });
  it('미토벌 네임드 업적 모자는 상세의 업적 이름과 조건에서 네임드 실명을 가린다', () => {
    const locked = hatDetail(seed(), 'megalodon-fin-cap');
    expect(locked.action).toBe('achievement');
    expect(locked.unlock).toEqual({
      achievementName: '태평양 네임드 토벌 5회',
      condition: '태평양의 네임드를 5회 토벌해요.',
      current: 0,
      target: 5,
    });
    expect(locked.unlock!.achievementName).not.toContain('메갈로돈');
    expect(locked.unlock!.condition).not.toContain('메갈로돈');

    const cleared = hatDetail(seed({ clearedNamed: ['pacific-named-megalodon'] }), 'megalodon-fin-cap');
    expect(cleared.unlock).toEqual({
      achievementName: '메갈로돈 토벌 5회',
      condition: '메갈로돈 토벌을 5회 마쳐요.',
      current: 1,
      target: 5,
    });
  });

  it('미보유 이벤트 모자는 사기(0G)가 아니라 이벤트 잠금 상태와 접속 선물 안내를 돌려준다', () => {
    const locked = hatDetail(seed({ gold: 1_000_000 }), 'santa-hat');
    expect(locked).toEqual({
      name: '산타모자',
      price: 0,
      source: 'event',
      owned: false,
      worn: false,
      action: 'event',
      buyBlock: '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.',
      unlock: null,
      eventHint: '겨울 이벤트 기간에 접속하면 우편함으로 받을 수 있어요.',
    });
  });

  it('보유한 이벤트 모자는 쓰기·벗기 상태와 이벤트 출처 안내를 돌려준다', () => {
    const owned = hatDetail(seed({ hats: ['santa-hat'] }), 'santa-hat');
    expect(owned).toEqual({
      name: '산타모자',
      price: 0,
      source: 'event',
      owned: true,
      worn: false,
      action: 'wear',
      buyBlock: null,
      unlock: null,
      eventHint: '겨울 이벤트 접속 선물',
    });

    const worn = hatDetail(seed({ hats: ['santa-hat'], look: { shirt: 0, pants: 0, outfit: 'base', hat: 'santa-hat', costume: null } }), 'santa-hat');
    expect(worn).toMatchObject({
      owned: true,
      worn: true,
      source: 'event',
      action: 'unwear',
      eventHint: '겨울 이벤트 접속 선물',
    });

    const champHat: Hat = {
      id: 'event-hat-angler-champion',
      name: '강태공 갓',
      color: '#ffd86b',
      price: 0,
      source: 'event',
    };
    const ownedChampHat = hatDetail(seed({ hats: [champHat.id] }), champHat.id, [...HATS, champHat]);
    expect(ownedChampHat).toMatchObject({
      owned: true,
      worn: false,
      source: 'event',
      action: 'wear',
      eventHint: '강태공 선수권 대회 1위 보상',
    });
  });
});

describe('resolveHatDisplay', () => {
  it('등록된 모자는 이름과 외형을 돌려주고, 알 수 없는 id는 id와 null 외형을 돌려준다', () => {
    expect(resolveHatDisplay('santa-hat')).toEqual({
      id: 'santa-hat',
      name: '산타모자',
      look: { shirt: 0, pants: 0, outfit: 'base', hat: 'santa-hat', costume: null },
    });
    expect(resolveHatDisplay('unknown-hat')).toEqual({
      id: 'unknown-hat',
      name: 'unknown-hat',
      look: null,
    });
    expect(resolveHatDisplay('snowman-head')).toEqual({
      id: 'snowman-head',
      name: '눈사람 머리',
      look: null,
    });
  });
});
