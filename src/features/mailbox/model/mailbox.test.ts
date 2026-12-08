import { describe, expect, it } from 'vitest';
import type { MailItem } from '../../../platform/api';
import {
  claimMailNoticeText,
  claimMailToastText,
  hasAttachment,
  hasImageAttachment,
  hasReward,
  isClaimable,
  isPending,
  mailRewardSummary,
  normalizedMailCosmetics,
  pendingCount,
} from './mailbox';

const mail = (over: Partial<MailItem>): MailItem => ({
  id: 1, title: 't', body: 'b', gold: 0, items: [], createdAt: '2026-10-23T00:00:00.000Z', readAt: null, claimedAt: null, ...over,
});
const AT = '2026-10-23T01:00:00.000Z';

describe('우편함 모델', () => {
  it('골드·아이템·모자 우편은 받기 전까지, 글 우편은 읽기 전까지 할 일이 남아 있다', () => {
    expect(isPending(mail({ gold: 100, readAt: AT }))).toBe(true);
    expect(isPending(mail({ gold: 100, readAt: AT, claimedAt: AT }))).toBe(false);
    expect(isPending(mail({ items: [{ id: 'luck-small', qty: 2 }], readAt: AT }))).toBe(true);
    expect(isPending(mail({ items: [{ id: 'luck-small', qty: 2 }], readAt: AT, claimedAt: AT }))).toBe(false);
    expect(isPending(mail({ hats: ['santa-hat'], readAt: AT }))).toBe(true);
    expect(isPending(mail({ hats: ['santa-hat'], readAt: AT, claimedAt: AT }))).toBe(false);
    expect(isPending(mail({}))).toBe(true);
    expect(isPending(mail({ readAt: AT }))).toBe(false);
  });

  it('받을 수 있는 우편은 골드·아이템·모자 중 하나 이상이 있고 아직 받지 않은 우편이다', () => {
    expect(hasReward(mail({ items: [{ id: 'luck-small', qty: 1 }] }))).toBe(true);
    expect(hasReward(mail({ hats: ['santa-hat'] }))).toBe(true);
    expect(hasReward(mail({ hats: [] }))).toBe(false);
    expect(hasReward(mail({}))).toBe(false);
    expect(isClaimable(mail({ gold: 100 }))).toBe(true);
    expect(isClaimable(mail({ items: [{ id: 'luck-small', qty: 2 }] }))).toBe(true);
    expect(isClaimable(mail({ hats: ['santa-hat'] }))).toBe(true);
    expect(isClaimable(mail({ hats: ['santa-hat'], claimedAt: AT }))).toBe(false);
    expect(isClaimable(mail({ items: [{ id: 'luck-small', qty: 2 }], claimedAt: AT }))).toBe(false);
    expect(isClaimable(mail({ gold: 100, claimedAt: AT }))).toBe(false);
    expect(isClaimable(mail({}))).toBe(false);
  });

  it('목록 요약 문구는 골드, 아이템, 모자, 복합 보상을 구분한다', () => {
    expect(mailRewardSummary(mail({ hats: ['santa-hat'] }))).toBe('산타모자');
    expect(mailRewardSummary(mail({ hats: ['santa-hat', 'cap-red'] }))).toBe('산타모자 외 1종');
    expect(mailRewardSummary(mail({ gold: 500, hats: ['santa-hat'] }))).toBe('500G 외 1종');
    expect(mailRewardSummary(mail({ items: [{ id: 'luck-small', qty: 2 }], hats: ['santa-hat'] }))).toBe('작은 바다 영약 외 1종');
  });

  it('수령 안내 문구와 토스트 문구는 골드, 아이템, 모자, 복합 보상을 구분한다', () => {
    expect(claimMailNoticeText(mail({ gold: 6309483 }))).toBe('우편에서 6,309,483G를 받았어요!');
    expect(claimMailNoticeText(mail({ items: [{ id: 'luck-small', qty: 2 }] }))).toBe('우편에서 작은 바다 영약 2개를 받았어요!');
    expect(claimMailNoticeText(mail({ gold: 500, items: [{ id: 'luck-small', qty: 2 }] }))).toBe(
      '우편에서 500G, 작은 바다 영약 2개를 받았어요!',
    );
    expect(claimMailNoticeText(mail({ hats: ['santa-hat'] }))).toBe(
      '산타모자 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailToastText(mail({ hats: ['santa-hat'] }))).toBe(
      '산타모자 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailNoticeText(mail({ gold: 500, hats: ['santa-hat'] }))).toBe(
      '우편에서 500G, 산타모자를 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailToastText(mail({ gold: 500, hats: ['santa-hat'] }))).toBe('우편 500G, 산타모자 수령!');
  });

  it('코스튬 단독·혼합 우편도 보상 판정과 요약·안내에 포함한다', () => {
    expect(hasReward(mail({ costumes: ['snowman'] }))).toBe(true);
    expect(hasReward(mail({ costumes: [] }))).toBe(false);
    expect(isClaimable(mail({ costumes: ['snowman'] }))).toBe(true);
    expect(isClaimable(mail({ costumes: ['snowman'], claimedAt: AT }))).toBe(false);
    expect(isPending(mail({ costumes: ['snowman'], readAt: AT }))).toBe(true);
    expect(isPending(mail({ costumes: ['snowman'], readAt: AT, claimedAt: AT }))).toBe(false);
    expect(mailRewardSummary(mail({ costumes: ['snowman'] }))).toBe('눈사람');
    expect(mailRewardSummary(mail({ hats: ['santa-hat'], costumes: ['snowman'] }))).toBe('산타모자 외 1종');
    expect(mailRewardSummary(mail({ gold: 500, costumes: ['snowman'] }))).toBe('500G 외 1종');
    expect(claimMailNoticeText(mail({ costumes: ['snowman'] }))).toBe(
      '눈사람 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailToastText(mail({ costumes: ['snowman'] }))).toBe(
      '눈사람 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailNoticeText(mail({ gold: 500, costumes: ['snowman'] }))).toBe(
      '우편에서 500G, 눈사람를 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailToastText(mail({ gold: 500, costumes: ['snowman'] }))).toBe('우편 500G, 눈사람 수령!');
  });

  it('배 스킨 단독·혼합 우편도 보상 판정과 요약·안내에 포함한다', () => {
    expect(hasReward(mail({ boatSkins: ['angler-raft'] }))).toBe(true);
    expect(hasReward(mail({ boatSkins: [] }))).toBe(false);
    expect(isClaimable(mail({ boatSkins: ['angler-raft'] }))).toBe(true);
    expect(isClaimable(mail({ boatSkins: ['angler-raft'], claimedAt: AT }))).toBe(false);
    expect(isPending(mail({ boatSkins: ['angler-raft'], readAt: AT }))).toBe(true);
    expect(isPending(mail({ boatSkins: ['angler-raft'], readAt: AT, claimedAt: AT }))).toBe(false);
    expect(mailRewardSummary(mail({ boatSkins: ['angler-raft'] }))).toBe('강태공 뗏목');
    expect(mailRewardSummary(mail({ costumes: ['angler-champion'], boatSkins: ['angler-raft'] }))).toBe('강태공 세트 외 1종');
    expect(mailRewardSummary(mail({ gold: 500, boatSkins: ['angler-raft'] }))).toBe('500G 외 1종');
    expect(claimMailNoticeText(mail({ boatSkins: ['angler-raft'] }))).toBe(
      '강태공 뗏목 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailToastText(mail({ boatSkins: ['angler-raft'] }))).toBe(
      '강태공 뗏목 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailNoticeText(mail({ gold: 500, boatSkins: ['angler-raft'] }))).toBe(
      '우편에서 500G, 강태공 뗏목를 받았어요! 집의 옷장에서 쓸 수 있어요.',
    );
    expect(claimMailToastText(mail({ gold: 500, boatSkins: ['angler-raft'] }))).toBe('우편 500G, 강태공 뗏목 수령!');
  });

  it('할 일이 남은 우편 수를 센다', () => {
    expect(pendingCount([
      mail({ gold: 5 }),
      mail({ items: [{ id: 'luck-small', qty: 1 }] }),
      mail({ hats: ['santa-hat'] }),
      mail({ readAt: AT }),
      mail({}),
    ])).toBe(4);
  });

  it('기프티콘 사진 첨부 우편의 첨부 판정, 대기 상태, 목록 요약을 처리한다', () => {
    const photo = {
      id: 'att-1',
      mimeType: 'image/png' as const,
      filename: 'coffee.png',
      sizeBytes: 12345,
    };
    const photoOnly = mail({ imageAttachment: photo });
    const photoOnlyRead = mail({ imageAttachment: photo, readAt: AT });
    const photoWithGold = mail({ gold: 500, imageAttachment: photo });
    const photoWithGoldClaimed = mail({ gold: 500, imageAttachment: photo, readAt: AT, claimedAt: AT });

    expect(hasImageAttachment(photoOnly)).toBe(true);
    expect(hasImageAttachment(mail({}))).toBe(false);
    expect(hasAttachment(photoOnly)).toBe(true);
    expect(hasAttachment(mail({ gold: 100 }))).toBe(true);
    expect(hasAttachment(mail({}))).toBe(false);

    expect(hasReward(photoOnly)).toBe(false);
    expect(isClaimable(photoOnly)).toBe(false);
    expect(isPending(photoOnly)).toBe(true);
    expect(isPending(photoOnlyRead)).toBe(false);

    expect(hasReward(photoWithGold)).toBe(true);
    expect(isClaimable(photoWithGold)).toBe(true);
    expect(isPending(photoWithGold)).toBe(true);
    expect(isPending(photoWithGoldClaimed)).toBe(false);

    expect(mailRewardSummary(photoOnly)).toBe('기프티콘 사진');
    expect(mailRewardSummary(photoWithGold)).toBe('500G + 사진');
    expect(mailRewardSummary(mail({ hats: ['santa-hat'], imageAttachment: photo }))).toBe('산타모자 + 사진');
    expect(mailRewardSummary(mail({ gold: 500, hats: ['santa-hat'], imageAttachment: photo }))).toBe('500G 외 1종 + 사진');
  });

  it('은퇴·미등록 외형과 아이템 ID는 정규화와 안전 한글 폴백으로 원시 영문 ID를 노출하지 않는다', () => {
    const supersededUnclaimed = mail({
      hats: ['event-hat-angler-champion'],
      outfits: ['angler-champion-vest'],
      costumes: ['angler-champion'],
    });
    expect(normalizedMailCosmetics(supersededUnclaimed)).toEqual({
      hats: [],
      outfits: [],
      costumes: ['angler-champion'],
      boatSkins: [],
    });
    expect(mailRewardSummary(supersededUnclaimed)).toBe('강태공 세트');
    expect(claimMailNoticeText(supersededUnclaimed)).toBe('강태공 세트 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.');
    expect(claimMailToastText(supersededUnclaimed)).toBe('강태공 세트 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.');

    const snowmanPromotedUnclaimed = mail({ hats: ['snowman-head'], outfits: ['snowman-body'] });
    expect(normalizedMailCosmetics(snowmanPromotedUnclaimed)).toEqual({
      hats: [],
      outfits: [],
      costumes: ['snowman'],
      boatSkins: [],
    });
    expect(hasReward(snowmanPromotedUnclaimed)).toBe(true);
    expect(isClaimable(snowmanPromotedUnclaimed)).toBe(true);

    const retiredOnlyUnclaimed = mail({ hats: ['event-hat-angler-champion'], outfits: ['unknown-outfit'] });
    expect(hasReward(retiredOnlyUnclaimed)).toBe(false);
    expect(isClaimable(retiredOnlyUnclaimed)).toBe(false);

    const retiredStandaloneClaimed = mail({
      hats: ['snowman-head'],
      outfits: ['unknown-outfit'],
      costumes: ['unknown-costume'],
      boatSkins: ['unknown-boat-skin'],
      claimedAt: AT,
    });
    expect(mailRewardSummary(retiredStandaloneClaimed)).toBe('눈사람 머리 외 3종');
    const notice = claimMailNoticeText(retiredStandaloneClaimed);
    expect(notice).toContain('눈사람 머리');
    expect(notice).toContain('알 수 없는 의상');
    expect(notice).toContain('알 수 없는 코스튬');
    expect(notice).toContain('알 수 없는 배 스킨');
    expect(notice).not.toMatch(/snowman-head|unknown-outfit|unknown-costume|unknown-boat-skin/);

    const unknownItemMail = mail({ items: [{ id: 'retired-potion-99', qty: 2 }] });
    expect(hasReward(unknownItemMail)).toBe(false);
    expect(isClaimable(unknownItemMail)).toBe(false);
    expect(hasReward(mail({ items: [{ id: 'luck-small', qty: 0 }] }))).toBe(false);
    expect(isClaimable(mail({ items: [{ id: 'luck-small', qty: 0 }] }))).toBe(false);
    expect(hasReward(mail({ items: [{ id: 'retired-potion-99', qty: 2 }], claimedAt: AT }))).toBe(true);
    expect(isClaimable(mail({ items: [{ id: 'retired-potion-99', qty: 2 }], claimedAt: AT }))).toBe(false);
    expect(mailRewardSummary(unknownItemMail)).toBe('알 수 없는 아이템 ×2');
    expect(claimMailNoticeText(unknownItemMail)).toBe('우편에서 알 수 없는 아이템 2개를 받았어요!');
    expect(claimMailToastText(unknownItemMail)).toBe('우편 알 수 없는 아이템 2개 수령!');
  });
});
