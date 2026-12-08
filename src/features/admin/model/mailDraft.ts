// 관리자 우편 작성 — 받는 사람 입력을 보내기 요청의 대상으로 읽는다.
// 한 줄에 한 사람이고 "계정 id 골드"(공백 또는 쉼표 구분)다. 골드를 생략하면 0이다. 빈 줄은 건너뛴다.
// 검색으로 고른 계정도 같은 입력에 한 줄로 더해진다.
import type { MailItemAttachment } from '../../../platform/api';
import { hatLabelOrFallback } from '../../../game/content/catalogLabels';
import {
  BOAT_SKINS, COSTUMES, HATS, boatSkinById, costumeById, hatById,
  type BoatSkin, type BoatSkinSource, type Costume, type CostumeSource, type Hat, type HatSource,
} from '../../../game/content/wardrobe';
import {
  STACKABLE_ITEMS,
  STACKABLE_ITEM_KIND_LABEL,
  findStackableItem,
  formatItemQtyText,
  itemNameOrFallback,
  maxAttachableQty,
  type StackableItem,
} from '../../inventory/model/items';
import { boatSkinName, costumeName, resolveHatDisplay } from '../../wardrobe/model/wardrobe';
import { filterAdminUsers } from './adminViews';
import type { AdminUserRow } from './types';

export { STACKABLE_ITEM_KIND_LABEL, findStackableItem, formatItemQtyText, itemNameOrFallback, resolveHatDisplay };
export type { BoatSkin, BoatSkinSource, Costume, CostumeSource, Hat, HatSource, MailItemAttachment };

export const HAT_SOURCE_LABEL: Record<HatSource, string> = {
  gold: '상점',
  achievement: '업적',
  event: '이벤트',
};

export const COSTUME_SOURCE_LABEL: Record<CostumeSource, string> = {
  event: '이벤트',
};

export const BOAT_SKIN_SOURCE_LABEL: Record<BoatSkinSource, string> = {
  event: '이벤트',
};

/** 우편·쿠폰 단건 최대 골드 상한 */
export const MAIL_GOLD_MAX = 1_000_000_000;

/** 한 번의 우편 보내기로 지급할 수 있는 총 골드 상한 */
export const MAX_MAIL_BATCH_TOTAL_GOLD = 500_000_000;

/** 기프티콘 이미지 첨부 최대 크기 (2MB) */
export const MAIL_ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;

/** 기프티콘 이미지 첨부 허용 accept 속성 */
export const MAIL_ATTACHMENT_ACCEPT = 'image/png,image/jpeg,image/webp';

const MAIL_ATTACHMENT_MIME_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];

/** 클라이언트 기프티콘 이미지 파일 사전 검증 — 통과 시 null, 실패 시 안내 문구 반환 */
export function validateMailAttachmentFile(file: Pick<File, 'type' | 'size'>): string | null {
  if (!MAIL_ATTACHMENT_MIME_TYPES.includes(file.type)) {
    return 'PNG, JPG, WebP 형식의 이미지 파일만 첨부할 수 있어요.';
  }
  if (file.size <= 0) {
    return '비어 있는 파일은 첨부할 수 없어요.';
  }
  if (file.size > MAIL_ATTACHMENT_MAX_BYTES) {
    return '이미지는 장당 2MB 이하만 첨부할 수 있어요.';
  }
  return null;
}

/** 첨부 파일 크기 표기 */
export function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
}

export interface RecipientParse {
  recipients: { userId: string; gold: number }[];
  /** 형태가 틀린 줄 번호(1부터) */
  badLines: number[];
  /** 중복 입력된 계정 id 목록(소문자 정규화) */
  duplicates: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRecipients(text: string): RecipientParse {
  const recipients: RecipientParse['recipients'] = [];
  const badLines: number[] = [];
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const dupSet = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const [userId, goldText, ...rest] = line.split(/[\s,]+/);
    const gold = goldText === undefined ? 0 : Number(goldText);
    if (rest.length > 0 || !UUID.test(userId) || !Number.isSafeInteger(gold) || gold < 0) {
      badLines.push(i + 1);
      return;
    }
    const norm = userId.toLowerCase();
    if (seen.has(norm)) {
      if (!dupSet.has(norm)) {
        dupSet.add(norm);
        duplicates.push(norm);
      }
    } else {
      seen.add(norm);
    }
    recipients.push({ userId, gold });
  });
  return { recipients, badLines, duplicates };
}

/** 받는 사람 입력에 계정 하나를 지정 골드(기본 0)인 줄로 더한다. 이미 있는 계정이면 입력을 그대로 둔다 */
export function addRecipient(text: string, userId: string, gold = 0): string {
  const id = userId.toLowerCase();
  const present = text.split(/\r?\n/).some(line => line.trim().split(/[\s,]+/)[0].toLowerCase() === id);
  if (present) return text;
  const safeGold = Number.isSafeInteger(gold) && gold >= 0 ? gold : 0;
  const kept = text.trimEnd();
  return kept ? `${kept}\n${userId} ${safeGold}` : `${userId} ${safeGold}`;
}

/** 받는 사람 입력에서 특정 계정 id 줄을 제거한다 */
export function removeRecipient(text: string, userId: string): string {
  const target = userId.toLowerCase();
  return text
    .split(/\r?\n/)
    .filter(line => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      return trimmed.split(/[\s,]+/)[0].toLowerCase() !== target;
    })
    .join('\n');
}

/** 받는 사람 검색 결과의 최대 수 */
const SEARCH_LIMIT = 8;

/** 이메일·닉네임·계정 id의 부분 일치로 받는 사람 후보를 찾는다. 빈 검색어는 아무도 찾지 않는다 */
export function searchRecipients(users: readonly AdminUserRow[], query: string): AdminUserRow[] {
  if (!query.trim()) return [];
  return filterAdminUsers(users, query).slice(0, SEARCH_LIMIT);
}

/** 아이템 검색 결과의 최대 수 */
const ITEM_SEARCH_LIMIT = 10;

/** 이름·종류·id의 부분 일치로 첨부 가능한 아이템을 찾는다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchAttachableItems(query: string): StackableItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return STACKABLE_ITEMS.filter(item => {
    if (!item.attachable) return false;
    const kindLabel = STACKABLE_ITEM_KIND_LABEL[item.kind].toLowerCase();
    return item.name.toLowerCase().includes(needle)
      || item.id.toLowerCase().includes(needle)
      || kindLabel.includes(needle);
  }).slice(0, ITEM_SEARCH_LIMIT);
}

/** 첨부 목록에 아이템을 넣거나 수량을 바꾼다. 잘못된 아이템·수량이면 오류 문구를 돌려준다 */
export function upsertMailAttachment(
  list: readonly MailItemAttachment[],
  id: string,
  qty: number,
): { items: MailItemAttachment[]; error: string | null } {
  const item = findStackableItem(id);
  if (!item || !item.attachable) {
    return { items: [...list], error: '첨부할 수 없는 아이템이에요.' };
  }
  const cap = maxAttachableQty(id);
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > cap) {
    return { items: [...list], error: `수량은 1~${cap.toLocaleString('ko-KR')} 사이 정수여야 해요.` };
  }
  const exists = list.some(entry => entry.id === id);
  const items = exists
    ? list.map(entry => (entry.id === id ? { id, qty } : entry))
    : [...list, { id, qty }];
  return { items, error: null };
}

/** 첨부 목록에서 특정 아이템을 뺀다 */
export function removeMailAttachment(
  list: readonly MailItemAttachment[],
  id: string,
): MailItemAttachment[] {
  return list.filter(entry => entry.id !== id);
}

/** 첨부 아이템 목록 요약 문구 */
export function formatMailItemsSummary(items: readonly MailItemAttachment[]): string {
  return items.map(att => formatItemQtyText(att.id, att.qty)).join(' 및 ');
}

const HAT_SEARCH_LIMIT = 10;

/** 이름·출처·id의 부분 일치로 첨부할 모자를 찾는다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchAttachableHats(query: string): Hat[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return HATS.filter(hat => {
    const sourceLabel = HAT_SOURCE_LABEL[hat.source].toLowerCase();
    return hat.name.toLowerCase().includes(needle)
      || hat.id.toLowerCase().includes(needle)
      || sourceLabel.includes(needle);
  }).slice(0, HAT_SEARCH_LIMIT);
}

/** 첨부 목록에 모자를 넣는다. 잘못된 id나 중복은 오류 문구를 돌려준다 */
export function addMailHat(
  list: readonly string[],
  id: string,
): { hats: string[]; error: string | null } {
  const hat = hatById(id);
  if (!hat) {
    return { hats: [...list], error: '첨부할 수 없는 모자예요.' };
  }
  if (list.includes(id)) {
    return { hats: [...list], error: '이미 첨부된 모자예요.' };
  }
  return { hats: [...list, id], error: null };
}

/** 첨부 목록에서 특정 모자를 뺀다 */
export function removeMailHat(list: readonly string[], id: string): string[] {
  return list.filter(entry => entry !== id);
}

/** 첨부 모자 목록 요약 문구 */
export function formatMailHatsSummary(hats: readonly string[]): string {
  return hats.map(hatLabelOrFallback).join(' 및 ');
}

const COSTUME_SEARCH_LIMIT = 10;

/** 이름·출처·id의 부분 일치로 첨부할 코스튬을 찾는다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchAttachableCostumes(query: string): Costume[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return COSTUMES.filter(costume => {
    const sourceLabel = COSTUME_SOURCE_LABEL[costume.source].toLowerCase();
    return costume.name.toLowerCase().includes(needle)
      || costume.id.toLowerCase().includes(needle)
      || sourceLabel.includes(needle);
  }).slice(0, COSTUME_SEARCH_LIMIT);
}

/** 첨부 목록에 코스튬을 넣는다. 잘못된 id나 중복은 오류 문구를 돌려준다 */
export function addMailCostume(
  list: readonly string[],
  id: string,
): { costumes: string[]; error: string | null } {
  if (!costumeById(id)) {
    return { costumes: [...list], error: '첨부할 수 없는 코스튬이에요.' };
  }
  if (list.includes(id)) {
    return { costumes: [...list], error: '이미 첨부된 코스튬이에요.' };
  }
  return { costumes: [...list, id], error: null };
}

/** 첨부 목록에서 특정 코스튬을 뺀다 */
export function removeMailCostume(list: readonly string[], id: string): string[] {
  return list.filter(entry => entry !== id);
}

/** 코스튬 id의 표시 이름 — 은퇴한 눈사람 세트 id는 과거 기록용 이름으로 푼다 */
export function costumeDisplayName(id: string): string {
  return costumeName(id);
}

/** 첨부 코스튬 목록 요약 문구 */
export function formatMailCostumesSummary(costumes: readonly string[]): string {
  return costumes.map(costumeDisplayName).join(' 및 ');
}

const BOAT_SKIN_SEARCH_LIMIT = 10;

/** 이름·출처·id의 부분 일치로 첨부할 배 스킨을 찾는다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchAttachableBoatSkins(query: string): BoatSkin[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return BOAT_SKINS.filter(skin => {
    const sourceLabel = BOAT_SKIN_SOURCE_LABEL[skin.source].toLowerCase();
    return skin.name.toLowerCase().includes(needle)
      || skin.id.toLowerCase().includes(needle)
      || sourceLabel.includes(needle);
  }).slice(0, BOAT_SKIN_SEARCH_LIMIT);
}

/** 첨부 목록에 배 스킨을 넣는다. 잘못된 id나 중복은 오류 문구를 돌려준다 */
export function addMailBoatSkin(
  list: readonly string[],
  id: string,
): { boatSkins: string[]; error: string | null } {
  if (!boatSkinById(id)) {
    return { boatSkins: [...list], error: '첨부할 수 없는 배 스킨이에요.' };
  }
  if (list.includes(id)) {
    return { boatSkins: [...list], error: '이미 첨부된 배 스킨이에요.' };
  }
  return { boatSkins: [...list, id], error: null };
}

/** 첨부 목록에서 특정 배 스킨을 뺀다 */
export function removeMailBoatSkin(list: readonly string[], id: string): string[] {
  return list.filter(entry => entry !== id);
}

/** 배 스킨 id의 표시 이름 */
export function boatSkinDisplayName(id: string): string {
  return boatSkinName(id);
}

/** 첨부 배 스킨 목록 요약 문구 */
export function formatMailBoatSkinsSummary(boatSkins: readonly string[]): string {
  return boatSkins.map(boatSkinDisplayName).join(' 및 ');
}

/** 미리보기·보내기에서 서버가 돌려준 형태 문제를 안내 문장으로 바꾼다 */
export const MAIL_PROBLEM_TEXT: Record<string, string> = {
  title: '제목은 1~60자여야 해요.',
  body: '본문은 1~2,000자여야 해요.',
  gold: '골드는 0 이상 10억 이하의 정수여야 해요.',
  items: '첨부 아이템 종류나 수량(상한 초과 포함)이 올바르지 않아요.',
  hats: '첨부 모자 정보가 올바르지 않아요.',
  outfits: '첨부 의상 정보가 올바르지 않아요.',
  costumes: '첨부 코스튬 정보가 올바르지 않아요.',
  boatSkins: '첨부 배 스킨 정보가 올바르지 않아요.',
  empty: '골드, 아이템, 모자, 코스튬, 배 스킨, 기프티콘 사진 중 하나 이상을 보내야 해요.',
  attachment: '기프티콘 사진 첨부 정보가 올바르지 않아요.',
  attachmentTarget: '기프티콘 사진은 특정 1명에게 보낼 때만 첨부할 수 있어요.',
  recipients: '받는 사람이 없거나 계정 id 형식이 틀렸어요.',
  duplicate: '같은 계정이 두 번 이상 들어 있어요.',
  totalGold: '총 지급 골드가 일괄 발송 상한(5억 G)을 초과했어요.',
};
