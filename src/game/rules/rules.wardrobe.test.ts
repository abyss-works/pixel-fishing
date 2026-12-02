// 옷장 판정 — 서버 리듀서와 화면이 같은 함수를 부른다
import { describe, it, expect } from 'vitest';
import { canBuyHat, canBuyOutfit, canWearBoatSkin, canWearHat, canWearOutfit, REJECT_TEXT } from './rules';
import { newState } from './logic';
import type { GameState } from './logic';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

describe('canWearOutfit', () => {
  it('기본 의상은 보유 목록에 없어도 입을 수 있다', () => {
    expect(canWearOutfit(seed(), 'base')).toEqual({ ok: true });
  });

  it('골드·이벤트 의상은 보유 목록에 있어야 하고, 없으면 거부한다', () => {
    expect(canWearOutfit(seed({ outfits: ['vest'] }), 'vest')).toEqual({ ok: true });
    expect(canWearOutfit(seed(), 'vest')).toEqual({ ok: false, reason: 'bad-request' });
    expect(canWearOutfit(seed({ outfits: ['raincoat'] }), 'raincoat')).toEqual({ ok: true });
    expect(canWearOutfit(seed(), 'raincoat')).toEqual({ ok: false, reason: 'bad-request' });
  });

  it('없는 의상 id나 의상이 아닌 값은 bad-request다', () => {
    for (const id of ['nope', null, 3, {}, undefined]) {
      expect(canWearOutfit(seed(), id), String(id)).toEqual({ ok: false, reason: 'bad-request' });
    }
  });
});

describe('canBuyHat', () => {
  it('골드가 가격과 같으면 살 수 있다', () => {
    expect(canBuyHat(seed({ gold: 50_000 }), 'cap-red')).toEqual({ ok: true });
  });

  it('골드가 가격보다 1 모자라면 not-enough-gold다', () => {
    expect(canBuyHat(seed({ gold: 49_999 }), 'cap-red')).toEqual({ ok: false, reason: 'not-enough-gold' });
  });

  it('이미 가진 모자는 hat-owned다 (골드가 충분해도)', () => {
    expect(canBuyHat(seed({ gold: 1e9, hats: ['cap-red'] }), 'cap-red')).toEqual({ ok: false, reason: 'hat-owned' });
  });

  it('없는 모자 id는 bad-request, 업적·이벤트 한정 모자는 골드 구매를 거부한다', () => {
    expect(canBuyHat(seed({ gold: 1e9 }), 'cap-pink')).toEqual({ ok: false, reason: 'bad-request' });
    expect(canBuyHat(seed({ gold: 1e9 }), null)).toEqual({ ok: false, reason: 'bad-request' });
    expect(canBuyHat(seed({ gold: 1e9 }), 'event-hat-basin-conical')).toEqual({ ok: false, reason: 'achievement-hat-only' });
    expect(canBuyHat(seed({ gold: 1e9 }), 'event-hat-abyss-crown')).toEqual({ ok: false, reason: 'achievement-hat-only' });
  });

  it('이벤트 모자(santa-hat)는 가격이 0이어도 골드로 살 수 없다', () => {
    expect(canBuyHat(seed({ gold: 1e9 }), 'santa-hat')).toEqual({ ok: false, reason: 'achievement-hat-only' });
  });
});

describe('canBuyOutfit', () => {
  it('골드가 가격 이상이고 미보유면 살 수 있다', () => {
    expect(canBuyOutfit(seed({ gold: 50_000 }), 'raincoat')).toEqual({ ok: true });
  });

  it('골드 부족·이미 보유·이벤트 의상·기본 의상·없는 id를 구분해 거부한다', () => {
    expect(canBuyOutfit(seed({ gold: 49_999 }), 'raincoat')).toEqual({ ok: false, reason: 'not-enough-gold' });
    expect(canBuyOutfit(seed({ gold: 1e9, outfits: ['raincoat'] }), 'raincoat')).toEqual({ ok: false, reason: 'outfit-owned' });
    expect(canBuyOutfit(seed({ gold: 1e9 }), 'snowman')).toEqual({ ok: false, reason: 'bad-request' });
    expect(canBuyOutfit(seed({ gold: 1e9 }), 'base')).toEqual({ ok: false, reason: 'outfit-event-only' });
    expect(canBuyOutfit(seed({ gold: 1e9 }), 'nope')).toEqual({ ok: false, reason: 'bad-request' });
  });
});

describe('canWearHat', () => {
  it('가진 모자는 쓸 수 있고 없음(벗기)은 언제나 된다', () => {
    expect(canWearHat(seed({ hats: ['cap-blue'] }), 'cap-blue')).toEqual({ ok: true });
    expect(canWearHat(seed({ hats: ['santa-hat'] }), 'santa-hat')).toEqual({ ok: true });
    expect(canWearHat(seed(), null)).toEqual({ ok: true });
  });

  it('갖지 않은 모자는 hat-not-owned, 없는 id는 bad-request다', () => {
    expect(canWearHat(seed(), 'cap-blue')).toEqual({ ok: false, reason: 'hat-not-owned' });
    expect(canWearHat(seed(), 'santa-hat')).toEqual({ ok: false, reason: 'hat-not-owned' });
    expect(canWearHat(seed({ hats: ['cap-blue'] }), 'nope')).toEqual({ ok: false, reason: 'bad-request' });
    expect(canWearHat(seed(), 5)).toEqual({ ok: false, reason: 'bad-request' });
  });
});

describe('canWearBoatSkin', () => {
  it('null(해제)은 배 단계·보유 여부와 무관하게 언제나 허용한다', () => {
    expect(canWearBoatSkin(seed({ boat: 0, boatSkins: [] }), null)).toEqual({ ok: true });
    expect(canWearBoatSkin(seed({ boat: 1, boatSkins: ['angler-raft'] }), null)).toEqual({ ok: true });
  });

  it('보유 중이고 배 1단계 이상이면 적용할 수 있다', () => {
    expect(canWearBoatSkin(seed({ boat: 1, boatSkins: ['angler-raft'] }), 'angler-raft')).toEqual({ ok: true });
    expect(canWearBoatSkin(seed({ boat: 8, boatSkins: ['angler-raft'] }), 'angler-raft')).toEqual({ ok: true });
  });

  it('모르는 id는 bad-request, 미보유는 boat-skin-not-owned, 배 0단계는 boat-skin-requires-boat로 거부한다', () => {
    expect(canWearBoatSkin(seed({ boat: 1, boatSkins: ['angler-raft'] }), 'nope')).toEqual({ ok: false, reason: 'bad-request' });
    expect(canWearBoatSkin(seed({ boat: 1 }), 5)).toEqual({ ok: false, reason: 'bad-request' });
    expect(canWearBoatSkin(seed({ boat: 0, boatSkins: [] }), 'angler-raft')).toEqual({ ok: false, reason: 'boat-skin-not-owned' });
    expect(canWearBoatSkin(seed({ boat: 3, boatSkins: [] }), 'angler-raft')).toEqual({ ok: false, reason: 'boat-skin-not-owned' });
    expect(canWearBoatSkin(seed({ boat: 0, boatSkins: ['angler-raft'] }), 'angler-raft')).toEqual({ ok: false, reason: 'boat-skin-requires-boat' });
  });
});

describe('거절 문구', () => {
  it('새 사유에 유저 문구가 있다', () => {
    expect(REJECT_TEXT['hat-owned']).toBeTruthy();
    expect(REJECT_TEXT['hat-not-owned']).toBeTruthy();
    expect(REJECT_TEXT['boat-skin-not-owned']).toBe('아직 가지지 않은 배 스킨이에요.');
    expect(REJECT_TEXT['boat-skin-requires-boat']).toBe('조각배(1단계)를 먼저 구매해야 배 스킨을 적용할 수 있어요.');
  });
});
