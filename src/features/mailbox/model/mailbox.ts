// 우편함 파생 모델 — 우편 목록에서 할 일이 남은 우편과 받을 보상을 가린다.
import type { MailItem } from '../../../platform/api';
import { hatById, outfitById } from '../../../game/content/wardrobe';
import { findStackableItem, formatItemQtyText } from '../../inventory/model/items';

export type { MailItem };

const mailHats = (m: Pick<MailItem, 'hats'>): readonly string[] => m.hats ?? [];
const mailOutfits = (m: Pick<MailItem, 'outfits'>): readonly string[] => m.outfits ?? [];
const hatDisplayName = (id: string): string => hatById(id)?.name ?? id;
const outfitDisplayName = (id: string): string => outfitById(id)?.name ?? id;

type MailReward = Pick<MailItem, 'gold' | 'items' | 'hats' | 'outfits'>;

/** 받을 보상(골드, 아이템, 모자 또는 의상)이 있는 우편인가 */
export const hasReward = (m: MailReward): boolean =>
  m.gold > 0 || m.items.length > 0 || mailHats(m).length > 0 || mailOutfits(m).length > 0;

/** 보상을 받을 수 있는 우편인가 */
export const isClaimable = (m: MailReward & Pick<MailItem, 'claimedAt'>): boolean =>
  hasReward(m) && m.claimedAt === null;

/** 할 일이 남은 우편인가 — 보상 우편은 받기 전, 글 우편은 읽기 전 */
export const isPending = (m: MailReward & Pick<MailItem, 'readAt' | 'claimedAt'>): boolean =>
  (hasReward(m) ? m.claimedAt === null : m.readAt === null);

/** 할 일이 남은 우편 수 */
export const pendingCount = (mails: readonly MailItem[]): number => mails.filter(isPending).length;

/** 목록 표의 보상 칸 요약 문구 */
export function mailRewardSummary(m: MailReward): string {
  const hats = mailHats(m);
  const outfits = mailOutfits(m);
  const extraCount = m.items.length + hats.length + outfits.length;
  const goldText = m.gold > 0 ? `${m.gold.toLocaleString('ko-KR')}G` : '';
  if (extraCount === 0) return goldText;
  if (goldText) return `${goldText} 외 ${extraCount}종`;
  if (m.items.length > 0) {
    const firstName = findStackableItem(m.items[0].id)?.name ?? m.items[0].id;
    if (m.items.length === 1 && extraCount === 1) return `${firstName} ×${m.items[0].qty.toLocaleString('ko-KR')}`;
    return `${firstName} 외 ${extraCount - 1}종`;
  }
  if (hats.length > 0) {
    const firstHat = hatDisplayName(hats[0]);
    if (hats.length === 1 && extraCount === 1) return firstHat;
    return `${firstHat} 외 ${extraCount - 1}종`;
  }
  const firstName = outfitDisplayName(outfits[0]);
  if (extraCount === 1) return firstName;
  return `${firstName} 외 ${extraCount - 1}종`;
}

/** 우편 수령 안내 문구 */
export function claimMailNoticeText(m: MailReward): string {
  const parts: string[] = [];
  if (m.gold > 0) parts.push(`${m.gold.toLocaleString('ko-KR')}G`);
  for (const att of m.items) parts.push(formatItemQtyText(att.id, att.qty));
  const hats = mailHats(m);
  const outfits = mailOutfits(m);
  const wardrobeNames = [...hats.map(hatDisplayName), ...outfits.map(outfitDisplayName)];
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
  const hats = mailHats(m);
  const outfits = mailOutfits(m);
  const hatNames = [...hats.map(hatDisplayName), ...outfits.map(outfitDisplayName)];
  const extraCount = m.items.length + hats.length + outfits.length;
  if (m.gold === 0 && m.items.length === 0 && extraCount > 0) {
    return `${hatNames.join(', ')} 선물을 받았어요! 집의 옷장에서 쓸 수 있어요.`;
  }
  if (m.gold > 0 && extraCount === 0) return `우편 ${m.gold.toLocaleString('ko-KR')}G 수령!`;
  if (m.gold === 0 && m.items.length === 1 && extraCount === 1) return `우편 ${formatItemQtyText(m.items[0].id, m.items[0].qty)} 수령!`;
  if (m.gold > 0 && extraCount > 0) {
    if (hats.length + outfits.length > 0 && m.items.length === 0) {
      return extraCount === 1
        ? `우편 ${m.gold.toLocaleString('ko-KR')}G, ${hatNames[0]} 수령!`
        : `우편 ${m.gold.toLocaleString('ko-KR')}G 외 옷가지 ${extraCount}종 수령!`;
    }
    return m.items.length > 0 && hats.length + outfits.length === 0
      ? `우편 ${m.gold.toLocaleString('ko-KR')}G 외 아이템 ${m.items.length}종 수령!`
      : `우편 ${m.gold.toLocaleString('ko-KR')}G 외 보상 ${extraCount}종 수령!`;
  }
  if (m.items.length > 0 && hats.length + outfits.length > 0) {
    return `우편 ${formatItemQtyText(m.items[0].id, m.items[0].qty)} 외 ${extraCount - 1}종 수령!`;
  }
  if (m.items.length > 1) return `우편 아이템 ${m.items.length}종 수령!`;
  return '우편 보상 수령!';
}
