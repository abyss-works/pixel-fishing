// 우편함 파생 모델 — 우편 목록에서 할 일이 남은 우편과 받을 보상을 가린다.
import type { MailImageAttachment, MailItem } from '../../../platform/api';
import {
  boatSkinLabelOrFallback,
  costumeLabelOrFallback,
  hatLabelOrFallback,
  outfitLabelOrFallback,
  stackableItemNameOrFallback,
} from '../../../game/content/catalogLabels';
import { findStackableItem } from '../../../game/content/itemCatalog';
import { normalizeStoredMailCosmetics } from '../../../game/content/wardrobe';
import type { NormalizedMailCosmetics } from '../../../game/content/wardrobe';
import { formatItemQtyText } from '../../inventory/model/items';

export type { MailImageAttachment, MailItem, NormalizedMailCosmetics };

type MailCosmeticsInput = Pick<MailItem, 'hats' | 'outfits' | 'costumes' | 'boatSkins'> & Partial<Pick<MailItem, 'claimedAt'>>;
type MailReward = Pick<MailItem, 'gold' | 'items' | 'hats' | 'outfits' | 'costumes' | 'boatSkins'> & Partial<Pick<MailItem, 'claimedAt'>>;
type MailWithAttachment = MailReward & Pick<MailItem, 'imageAttachment'>;

const isClaimed = (m: Partial<Pick<MailItem, 'claimedAt'>>): boolean =>
  m.claimedAt !== null && m.claimedAt !== undefined;

/** 저장된 우편의 외형 첨부를 수령 여부에 맞게 정규화한다(대체 중복 제거 및 미수령 비활성 ID 정리) */
export function normalizedMailCosmetics(m: MailCosmeticsInput): NormalizedMailCosmetics {
  return normalizeStoredMailCosmetics({
    hats: m.hats ?? [],
    outfits: m.outfits ?? [],
    costumes: m.costumes ?? [],
    boatSkins: m.boatSkins ?? [],
    claimed: isClaimed(m),
  });
}

/** 받을 보상(골드, 아이템, 모자, 의상, 코스튬 또는 배 스킨)이 있는 우편인가 */
export const hasReward = (m: MailReward): boolean => {
  const { hats, outfits, costumes, boatSkins } = normalizedMailCosmetics(m);
  const hasItems = isClaimed(m)
    ? m.items.length > 0
    : m.items.some(it => Boolean(findStackableItem(it.id)) && it.qty > 0);
  return m.gold > 0
    || hasItems
    || hats.length > 0
    || outfits.length > 0
    || costumes.length > 0
    || boatSkins.length > 0;
};

/** 기프티콘 이미지 첨부가 있는 우편인가 */
export const hasImageAttachment = (m: Pick<MailItem, 'imageAttachment'>): boolean =>
  Boolean(m.imageAttachment);

/** 첨부 파일 크기 표기 */
export function formatMailAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
}

/** 인게임 보상 또는 기프티콘 이미지 첨부가 있는 우편인가 */
export const hasAttachment = (m: MailWithAttachment): boolean =>
  hasReward(m) || hasImageAttachment(m);

/** 보상을 받을 수 있는 우편인가 */
export const isClaimable = (m: MailReward & Pick<MailItem, 'claimedAt'>): boolean =>
  hasReward(m) && m.claimedAt === null;

/** 할 일이 남은 우편인가 — 보상 우편은 받기 전, 글 우편은 읽기 전 */
export const isPending = (m: MailReward & Pick<MailItem, 'readAt' | 'claimedAt'>): boolean =>
  (hasReward(m) ? m.claimedAt === null : m.readAt === null);

/** 할 일이 남은 우편 수 */
export const pendingCount = (mails: readonly MailItem[]): number => mails.filter(isPending).length;

/** 목록 표의 보상 칸 요약 문구 */
export function mailRewardSummary(m: MailWithAttachment): string {
  const { hats, outfits, costumes, boatSkins } = normalizedMailCosmetics(m);
  const extraCount = m.items.length + hats.length + outfits.length + costumes.length + boatSkins.length;
  const goldText = m.gold > 0 ? `${m.gold.toLocaleString('ko-KR')}G` : '';
  let base = '';
  if (extraCount === 0) {
    base = goldText;
  } else if (goldText) {
    base = `${goldText} 외 ${extraCount}종`;
  } else if (m.items.length > 0) {
    const firstName = stackableItemNameOrFallback(m.items[0].id);
    base = m.items.length === 1 && extraCount === 1
      ? `${firstName} ×${m.items[0].qty.toLocaleString('ko-KR')}`
      : `${firstName} 외 ${extraCount - 1}종`;
  } else if (hats.length > 0) {
    const firstHat = hatLabelOrFallback(hats[0]);
    base = hats.length === 1 && extraCount === 1 ? firstHat : `${firstHat} 외 ${extraCount - 1}종`;
  } else if (outfits.length > 0) {
    const firstName = outfitLabelOrFallback(outfits[0]);
    base = extraCount === 1 ? firstName : `${firstName} 외 ${extraCount - 1}종`;
  } else if (costumes.length > 0) {
    const firstCostume = costumeLabelOrFallback(costumes[0]);
    base = extraCount === 1 ? firstCostume : `${firstCostume} 외 ${extraCount - 1}종`;
  } else {
    const firstBoatSkin = boatSkinLabelOrFallback(boatSkins[0]);
    base = extraCount === 1 ? firstBoatSkin : `${firstBoatSkin} 외 ${extraCount - 1}종`;
  }
  if (!hasImageAttachment(m)) return base;
  return base ? `${base} + 사진` : '기프티콘 사진';
}

/** 우편 수령 안내 문구 */
export function claimMailNoticeText(m: MailReward): string {
  const parts: string[] = [];
  if (m.gold > 0) parts.push(`${m.gold.toLocaleString('ko-KR')}G`);
  for (const att of m.items) parts.push(formatItemQtyText(att.id, att.qty));
  const { hats, outfits, costumes, boatSkins } = normalizedMailCosmetics(m);
  const wardrobeNames = [
    ...hats.map(hatLabelOrFallback),
    ...outfits.map(outfitLabelOrFallback),
    ...costumes.map(costumeLabelOrFallback),
    ...boatSkins.map(boatSkinLabelOrFallback),
  ];
  if (wardrobeNames.length > 0) {
    if (parts.length === 0) {
      return `${wardrobeNames.join(', ')} 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.`;
    }
    return `우편에서 ${[...parts, ...wardrobeNames].join(', ')}를 받았어요! 집의 옷장에서 쓸 수 있어요.`;
  }
  if (parts.length === 0) return '우편 보상을 받았어요!';
  return `우편에서 ${parts.join(', ')}를 받았어요!`;
}

/** 우편 수령 토스트 짧은 문구 */
export function claimMailToastText(m: MailReward): string {
  const { hats, outfits, costumes, boatSkins } = normalizedMailCosmetics(m);
  const wardrobeNames = [
    ...hats.map(hatLabelOrFallback),
    ...outfits.map(outfitLabelOrFallback),
    ...costumes.map(costumeLabelOrFallback),
    ...boatSkins.map(boatSkinLabelOrFallback),
  ];
  const wardrobeCount = hats.length + outfits.length + costumes.length + boatSkins.length;
  const extraCount = m.items.length + wardrobeCount;
  if (m.gold === 0 && m.items.length === 0 && extraCount > 0) {
    return `${wardrobeNames.join(', ')} 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.`;
  }
  if (m.gold > 0 && extraCount === 0) return `우편 ${m.gold.toLocaleString('ko-KR')}G 수령!`;
  if (m.gold === 0 && m.items.length === 1 && extraCount === 1) return `우편 ${formatItemQtyText(m.items[0].id, m.items[0].qty)} 수령!`;
  if (m.gold > 0 && extraCount > 0) {
    if (wardrobeCount > 0 && m.items.length === 0) {
      return extraCount === 1
        ? `우편 ${m.gold.toLocaleString('ko-KR')}G, ${wardrobeNames[0]} 수령!`
        : `우편 ${m.gold.toLocaleString('ko-KR')}G 외 옷가지 ${extraCount}종 수령!`;
    }
    return m.items.length > 0 && wardrobeCount === 0
      ? `우편 ${m.gold.toLocaleString('ko-KR')}G 외 아이템 ${m.items.length}종 수령!`
      : `우편 ${m.gold.toLocaleString('ko-KR')}G 외 보상 ${extraCount}종 수령!`;
  }
  if (m.items.length > 0 && wardrobeCount > 0) {
    return `우편 ${formatItemQtyText(m.items[0].id, m.items[0].qty)} 외 ${extraCount - 1}종 수령!`;
  }
  if (m.items.length > 1) return `우편 아이템 ${m.items.length}종 수령!`;
  return '우편 보상 수령!';
}
