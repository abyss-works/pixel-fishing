// 우편(mails) 소유 모듈 — 운영자가 플레이어에게 보내는 제목·본문·골드·첨부 아이템·첨부 모자.
// 플레이어 쪽은 목록·읽음과 받기 확정 조각, 운영 쪽은 보내기 미리보기와 보내기를 맡는다.
// 보내기는 관리자 서버 함수와 운영 스크립트가 같은 함수를 쓴다.
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { findStackableItem, isAttachableItemId, itemStorageAmount } from '../../src/game/content/itemCatalog.js';
import { boatSkinById, costumeById, hatById, normalizeStoredMailCosmetics, outfitById } from '../../src/game/content/wardrobe.js';
import { ITEM_CAP } from '../../src/game/rules/logic.js';
import { inTransaction } from '../_db/client.js';
import type { Executor } from '../_db/client.js';
import { at, jsonParam } from './json.js';
import {
  hasUnlinkedMailAttachment,
  linkMailAttachment,
  toMailImageAttachment,
} from './mailAttachments.js';
import type { JoinedAttachmentColumns, MailImageAttachmentMeta } from './mailAttachments.js';

export const MAIL_TITLE_MAX = 60;
export const MAIL_BODY_MAX = 2000;
/** 한 통에 붙일 수 있는 골드 상한 — 입력 실수(자릿수)를 막는 상한일 뿐 밸런스 값이 아니다 */
export const MAIL_GOLD_MAX = 1_000_000_000;
/** 한 번의 우편 보내기로 지급할 수 있는 총 골드 상한 */
export const MAX_MAIL_BATCH_TOTAL_GOLD = 500_000_000;
/** 멱등 키와 최근 동일 우편 중복 차단 창(10분) */
export const MAIL_IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
/** 목록 상한 — 할 일이 끝난 우편은 최근 순으로 이만큼만 돌려준다. 할 일이 남은 우편은 상한과 상관없이 모두 돌려준다 */
export const MAIL_LIST_LIMIT = 100;

export interface MailItemAttachment {
  id: string;
  qty: number;
}

export interface MailRow {
  id: number;
  title: string;
  body: string;
  gold: number;
  items: MailItemAttachment[];
  hats: string[];
  outfits: string[];
  costumes: string[];
  boatSkins: string[];
  imageAttachment: MailImageAttachmentMeta | null;
  createdAt: string;
  readAt: string | null;
  claimedAt: string | null;
}

export interface ClaimableMail {
  gold: number;
  items: MailItemAttachment[];
  hats: string[];
  outfits: string[];
  costumes: string[];
  boatSkins: string[];
}

export type RawMail = {
  id: string | number;
  title: string;
  body: string;
  gold: string | number;
  items: unknown;
  hats: unknown;
  outfits: unknown;
  costumes: unknown;
  boat_skins: unknown;
  created_at: Date | string;
  read_at: Date | string | null;
  claimed_at: Date | string | null;
} & Partial<JoinedAttachmentColumns>;

const iso = (v: Date | string | null): string | null => (v === null ? null : new Date(v).toISOString());

function parseStoredItems(raw: unknown, opts?: { activeOnly?: boolean }): MailItemAttachment[] {
  if (!Array.isArray(raw)) return [];
  const activeOnly = opts?.activeOnly === true;
  const out: MailItemAttachment[] = [];
  for (const el of raw) {
    if (typeof el !== 'object' || el === null) continue;
    const { id, qty } = el as { id?: unknown; qty?: unknown };
    if (typeof id !== 'string' || id.length === 0 || typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
      continue;
    }
    if (activeOnly && (!findStackableItem(id) || itemStorageAmount(id, qty) < 1)) continue;
    out.push({ id, qty });
  }
  return out;
}

function parseStoredStringIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const el of raw) {
    if (typeof el === 'string' && el.length > 0 && !seen.has(el)) {
      seen.add(el);
      out.push(el);
    }
  }
  return out;
}

function parseStoredHats(raw: unknown): string[] {
  return parseStoredStringIds(raw);
}

function parseStoredOutfits(raw: unknown): string[] {
  return parseStoredStringIds(raw);
}

function parseStoredCostumes(raw: unknown): string[] {
  return parseStoredStringIds(raw);
}

function parseStoredBoatSkins(raw: unknown): string[] {
  return parseStoredStringIds(raw);
}

/** DB 우편 행을 읽기 모델로 변환한다.
 *  전신 코스튬과 중복되는 은퇴 모자·의상은 수령 여부와 무관하게 제거하고,
 *  미수령 우편에서는 승격 대상 파츠를 코스튬으로 승격한 뒤 지급 불가한 은퇴·미등록 외형/아이템을 걸러 유령 수령을 막는다. */
export function parseMailRow(r: RawMail): MailRow {
  const claimed = r.claimed_at !== null;
  const cosmetics = normalizeStoredMailCosmetics({
    hats: parseStoredHats(r.hats),
    outfits: parseStoredOutfits(r.outfits),
    costumes: parseStoredCostumes(r.costumes),
    boatSkins: parseStoredBoatSkins(r.boat_skins),
    claimed,
  });
  return {
    id: Number(r.id),
    title: r.title,
    body: r.body,
    gold: Number(r.gold),
    items: parseStoredItems(r.items, { activeOnly: !claimed }),
    hats: cosmetics.hats,
    outfits: cosmetics.outfits,
    costumes: cosmetics.costumes,
    boatSkins: cosmetics.boatSkins,
    imageAttachment: toMailImageAttachment(r),
    createdAt: iso(r.created_at)!,
    readAt: iso(r.read_at),
    claimedAt: iso(r.claimed_at),
  };
}

function normalizeClaimableMail(row: {
  gold: string | number;
  items: unknown;
  hats: unknown;
  outfits: unknown;
  costumes: unknown;
  boat_skins: unknown;
}): ClaimableMail | null {
  const rawGold = Number(row.gold);
  const gold = Number.isFinite(rawGold) && rawGold > 0 ? rawGold : 0;
  const items = parseStoredItems(row.items, { activeOnly: true });
  const cosmetics = normalizeStoredMailCosmetics({
    hats: parseStoredHats(row.hats),
    outfits: parseStoredOutfits(row.outfits),
    costumes: parseStoredCostumes(row.costumes),
    boatSkins: parseStoredBoatSkins(row.boat_skins),
    claimed: false,
  });
  const hasReward = gold > 0
    || items.length > 0
    || cosmetics.hats.length > 0
    || cosmetics.outfits.length > 0
    || cosmetics.costumes.length > 0
    || cosmetics.boatSkins.length > 0;
  if (!hasReward) return null;
  return {
    gold,
    items,
    hats: cosmetics.hats,
    outfits: cosmetics.outfits,
    costumes: cosmetics.costumes,
    boatSkins: cosmetics.boatSkins,
  };
}

/**
 * 본인 우편 목록(최근 순). 할 일이 남은 우편(골드·아이템·모자·의상·코스튬·배 스킨 첨부는 받기 전, 글은 읽기 전)과
 * 기프티콘 이미지가 첨부된 우편은 모두 넣고, 그 밖의 우편은 최근 MAIL_LIST_LIMIT통만 넣는다.
 */
export async function listMails(db: Executor, uid: string): Promise<MailRow[]> {
  const { rows } = await db.execute<RawMail>(sql`select
      m.id, m.title, m.body, m.gold, m.items, m.hats, m.outfits, m.costumes, m.boat_skins,
      m.created_at, m.read_at, m.claimed_at,
      a.id::text as att_id, a.mime_type as att_mime, a.filename as att_filename, a.size_bytes as att_size
    from public.mails m
    left join public.mail_attachments a on a.mail_id = m.id
    where m.user_id = ${uid}
      and (((m.gold > 0 or jsonb_array_length(m.items) > 0 or jsonb_array_length(m.hats) > 0 or jsonb_array_length(m.outfits) > 0 or jsonb_array_length(m.costumes) > 0 or jsonb_array_length(m.boat_skins) > 0) and m.claimed_at is null)
        or (m.gold = 0 and jsonb_array_length(m.items) = 0 and jsonb_array_length(m.hats) = 0 and jsonb_array_length(m.outfits) = 0 and jsonb_array_length(m.costumes) = 0 and jsonb_array_length(m.boat_skins) = 0 and m.read_at is null)
        or a.id is not null
        or m.id in (select r.id from public.mails r where r.user_id = ${uid}
                    order by r.created_at desc, r.id desc limit ${MAIL_LIST_LIMIT}))
    order by m.created_at desc, m.id desc`);
  return rows.map(parseMailRow);
}

/** 처음 열어 본 시각을 남긴다. 이미 읽었거나 본인 우편이 아니면 바꾸지 않는다 */
export async function markMailRead(db: Executor, uid: string, id: number, nowISO: string): Promise<void> {
  await db.execute(sql`update public.mails set read_at = ${at(nowISO)}
    where id = ${id} and user_id = ${uid} and read_at is null`);
}

/** 받을 수 있는 우편 보상 — 본인 우편이고 지급 가능한 활성 첨부가 있으며 아직 받지 않았을 때만 반환, 아니면 null */
export async function claimableMail(db: Executor, uid: string, id: number): Promise<ClaimableMail | null> {
  const { rows } = await db.execute<{ gold: string | number; items: unknown; hats: unknown; outfits: unknown; costumes: unknown; boat_skins: unknown }>(sql`select gold, items, hats, outfits, costumes, boat_skins from public.mails
    where id = ${id} and user_id = ${uid} and claimed_at is null
      and (gold > 0 or jsonb_array_length(items) > 0 or jsonb_array_length(hats) > 0 or jsonb_array_length(outfits) > 0 or jsonb_array_length(costumes) > 0 or jsonb_array_length(boat_skins) > 0)`);
  if (!rows[0]) return null;
  return normalizeClaimableMail(rows[0]);
}

/**
 * 우편 받기 확정 조각 — 액션 확정 문장(낙관 락)과 같은 문장에서 받은 시각을 남긴다.
 * 같은 버전을 읽은 두 요청 중 확정되는 것은 하나뿐이고, 이후 요청은 claimableMail이 null이라 거부된다.
 */
export function claimMailFragment(guard: SQL, uid: string, id: number, nowISO: string): SQL {
  return sql`update public.mails set claimed_at = ${at(nowISO)}, read_at = coalesce(read_at, ${at(nowISO)})
    where id = ${id} and user_id = ${uid} and claimed_at is null and ${guard}`;
}

/** 분지 호수 첫 입장 선물 우편의 멱등 키 — 계정당 한 번만 보낸다 */
export const SNOWMAN_GIFT_MAIL_KEY = 'snowman-gift-first-visit';
export const SNOWMAN_GIFT_MAIL_TITLE = '눈사람 코스튬 선물';
export const SNOWMAN_GIFT_MAIL_BODY = '분지 호수에 처음 와 주셔서 눈사람 코스튬을 보냈어요. 우편함에서 받아 옷장에서 입어 보세요.';

/** 눈사람 선물 우편 — 액션 확정 문장과 같은 트랜잭션에서 멱등 삽입한다. 이미 보낸 계정에는 아무것도 넣지 않는다 */
export function snowmanGiftMailFragment(guard: SQL, uid: string, nowISO: string): SQL {
  return sql`insert into public.mails (user_id, idempotency_key, title, body, gold, items, hats, outfits, costumes, created_at)
    select ${uid}::uuid, ${SNOWMAN_GIFT_MAIL_KEY}, ${SNOWMAN_GIFT_MAIL_TITLE}, ${SNOWMAN_GIFT_MAIL_BODY},
      0, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, ${JSON.stringify(['snowman'])}::jsonb, ${at(nowISO)}
    where ${guard}
    on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing`;
}

/** 계정 정리 — 이 계정의 우편을 지운다 */
export async function deleteUserMails(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.mails where user_id = ${uid}`);
}

// ---------- 보내기 ----------

export interface MailRecipient {
  userId: string;
  gold?: number;
  items?: readonly MailItemAttachment[];
  hats?: readonly string[];
  outfits?: readonly string[];
  costumes?: readonly string[];
  boatSkins?: readonly string[];
}
export interface MailDraft {
  title: string;
  body: string;
  recipients: readonly MailRecipient[];
  items?: readonly MailItemAttachment[];
  hats?: readonly string[];
  outfits?: readonly string[];
  costumes?: readonly string[];
  boatSkins?: readonly string[];
  attachmentId?: string;
}

export type DraftProblem = 'title' | 'body' | 'gold' | 'items' | 'hats' | 'outfits' | 'costumes' | 'boatSkins' | 'attachment' | 'attachmentTarget' | 'empty' | 'recipients' | 'duplicate' | 'totalGold';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mergeMailItems(items: readonly MailItemAttachment[] | undefined): MailItemAttachment[] {
  if (!items || items.length === 0) return [];
  const merged = new Map<string, number>();
  for (const item of items) {
    merged.set(item.id, (merged.get(item.id) ?? 0) + item.qty);
  }
  return [...merged.entries()].map(([id, qty]) => ({ id, qty }));
}

/** 첨부 아이템 배열을 id 오름차순으로 정규화한다(중복 id는 합산). */
export function normalizeMailItems(items: readonly MailItemAttachment[] | undefined): MailItemAttachment[] {
  return mergeMailItems(items).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function dedupeMailHats(hats: readonly string[] | undefined): string[] {
  if (!hats || hats.length === 0) return [];
  return Array.from(new Set(hats));
}

/** 첨부 모자 id 배열을 오름차순으로 정규화한다(중복 id는 제거). */
export function normalizeMailHats(hats: readonly string[] | undefined): string[] {
  return dedupeMailHats(hats).sort();
}

/** 첨부 의상 id 배열을 오름차순으로 정규화한다(중복 id는 제거). */
export function normalizeMailOutfits(outfits: readonly string[] | undefined): string[] {
  return outfits && outfits.length > 0 ? Array.from(new Set(outfits)).sort() : [];
}

/** 첨부 코스튬 id 배열을 오름차순으로 정규화한다(중복 id는 제거). */
export function normalizeMailCostumes(costumes: readonly string[] | undefined): string[] {
  return costumes && costumes.length > 0 ? Array.from(new Set(costumes)).sort() : [];
}

/** 첨부 배 스킨 id 배열을 오름차순으로 정규화한다(중복 id는 제거). */
export function normalizeMailBoatSkins(boatSkins: readonly string[] | undefined): string[] {
  return boatSkins && boatSkins.length > 0 ? Array.from(new Set(boatSkins)).sort() : [];
}

function itemsValid(items: readonly MailItemAttachment[]): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item.id !== 'string' || !isAttachableItemId(item.id)) return false;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    if (!Number.isSafeInteger(item.qty) || item.qty < 1) return false;
    const storage = itemStorageAmount(item.id, item.qty);
    if (storage < 1 || storage > ITEM_CAP) return false;
  }
  return true;
}

function hatsValid(hats: readonly string[]): boolean {
  for (const id of hats) {
    if (typeof id !== 'string' || !hatById(id)) return false;
  }
  return true;
}

function outfitsValid(outfits: readonly string[]): boolean {
  for (const id of outfits) {
    const outfit = outfitById(id);
    if (!outfit || outfit.source === 'starter') return false;
  }
  return true;
}

function costumesValid(costumes: readonly string[]): boolean {
  for (const id of costumes) {
    if (typeof id !== 'string' || !costumeById(id)) return false;
  }
  return true;
}

function boatSkinsValid(boatSkins: readonly string[]): boolean {
  for (const id of boatSkins) {
    if (typeof id !== 'string' || !boatSkinById(id)) return false;
  }
  return true;
}

const recipientGold = (r: MailRecipient): number => r.gold ?? 0;
const recipientItems = (r: MailRecipient, draftItems?: readonly MailItemAttachment[]): readonly MailItemAttachment[] =>
  r.items ?? draftItems ?? [];
const recipientHats = (r: MailRecipient, draftHats?: readonly string[]): readonly string[] =>
  r.hats ?? draftHats ?? [];
const recipientOutfits = (r: MailRecipient, draftOutfits?: readonly string[]): readonly string[] =>
  r.outfits ?? draftOutfits ?? [];
const recipientCostumes = (r: MailRecipient, draftCostumes?: readonly string[]): readonly string[] =>
  r.costumes ?? draftCostumes ?? [];
const recipientBoatSkins = (r: MailRecipient, draftBoatSkins?: readonly string[]): readonly string[] =>
  r.boatSkins ?? draftBoatSkins ?? [];

/** 정규화된 중복 수신자 uid 목록을 반환한다 */
export function duplicateRecipientIds(recipients: readonly MailRecipient[]): string[] {
  const seen = new Set<string>();
  const dupes: string[] = [];
  const added = new Set<string>();
  for (const r of recipients) {
    const id = r.userId.trim().toLowerCase();
    if (seen.has(id)) {
      if (!added.has(id)) {
        added.add(id);
        dupes.push(id);
      }
    } else {
      seen.add(id);
    }
  }
  return dupes;
}

/** 형태 검증 — 문제가 없으면 빈 배열 */
export function draftProblems(draft: MailDraft): DraftProblem[] {
  const out: DraftProblem[] = [];
  const title = draft.title.trim();
  const body = draft.body.trim();
  if (title.length === 0 || title.length > MAIL_TITLE_MAX) out.push('title');
  if (body.length === 0 || body.length > MAIL_BODY_MAX) out.push('body');
  if (draft.recipients.some(r => {
    const gold = recipientGold(r);
    return !Number.isSafeInteger(gold) || gold < 0 || gold > MAIL_GOLD_MAX;
  })) out.push('gold');
  const invalidDraftItems = draft.items !== undefined && !itemsValid(draft.items);
  const invalidRecipientItems = draft.recipients.some(r => !itemsValid(recipientItems(r, draft.items)));
  if (invalidDraftItems || invalidRecipientItems) out.push('items');
  const invalidDraftHats = draft.hats !== undefined && !hatsValid(draft.hats);
  const invalidRecipientHats = draft.recipients.some(r => !hatsValid(recipientHats(r, draft.hats)));
  if (invalidDraftHats || invalidRecipientHats) out.push('hats');
  const invalidDraftOutfits = draft.outfits !== undefined && !outfitsValid(draft.outfits);
  const invalidRecipientOutfits = draft.recipients.some(r => !outfitsValid(recipientOutfits(r, draft.outfits)));
  if (invalidDraftOutfits || invalidRecipientOutfits) out.push('outfits');
  const invalidDraftCostumes = draft.costumes !== undefined && !costumesValid(draft.costumes);
  const invalidRecipientCostumes = draft.recipients.some(r => !costumesValid(recipientCostumes(r, draft.costumes)));
  if (invalidDraftCostumes || invalidRecipientCostumes) out.push('costumes');
  const invalidDraftBoatSkins = draft.boatSkins !== undefined && !boatSkinsValid(draft.boatSkins);
  const invalidRecipientBoatSkins = draft.recipients.some(r => !boatSkinsValid(recipientBoatSkins(r, draft.boatSkins)));
  if (invalidDraftBoatSkins || invalidRecipientBoatSkins) out.push('boatSkins');
  const hasAttachment = draft.attachmentId !== undefined;
  if (hasAttachment) {
    if (!UUID.test(draft.attachmentId!)) out.push('attachment');
    if (draft.recipients.length !== 1) out.push('attachmentTarget');
  }
  if (!hasAttachment && draft.recipients.some(r =>
    recipientGold(r) === 0
    && recipientItems(r, draft.items).length === 0
    && recipientHats(r, draft.hats).length === 0
    && recipientOutfits(r, draft.outfits).length === 0
    && recipientCostumes(r, draft.costumes).length === 0
    && recipientBoatSkins(r, draft.boatSkins).length === 0
  )) {
    out.push('empty');
  }
  if (draft.recipients.length === 0 || draft.recipients.some(r => !UUID.test(r.userId))) out.push('recipients');
  if (duplicateRecipientIds(draft.recipients).length > 0) out.push('duplicate');
  return out;
}

export interface SendPreview {
  /** 실제로 받을 계정 수 */
  count: number;
  recipientCount: number;
  totalGold: number;
  capExceeded: boolean;
  maxTotalGold: number;
  /** 계정이 없어 빠지는 대상 */
  missing: string[];
}

function recipientRows(draft: MailDraft): { userId: string; gold: number; items: MailItemAttachment[]; hats: string[]; outfits: string[]; costumes: string[]; boatSkins: string[] }[] {
  return draft.recipients.map(r => ({
    userId: r.userId,
    gold: recipientGold(r),
    items: normalizeMailItems(recipientItems(r, draft.items)),
    hats: normalizeMailHats(recipientHats(r, draft.hats)),
    outfits: normalizeMailOutfits(recipientOutfits(r, draft.outfits)),
    costumes: normalizeMailCostumes(recipientCostumes(r, draft.costumes)),
    boatSkins: normalizeMailBoatSkins(recipientBoatSkins(r, draft.boatSkins)),
  }));
}

/** 보내기 미리보기 — 쓰지 않는다 */
export async function previewMails(db: Executor, draft: MailDraft): Promise<SendPreview> {
  const payload = recipientRows(draft);
  const { rows } = await db.execute<{ id: string }>(sql`select r."userId"::text as id
    from json_to_recordset(${jsonParam(payload)}) as r("userId" uuid, gold bigint, items jsonb, hats jsonb, outfits jsonb, costumes jsonb, "boatSkins" jsonb)
    join auth.users u on u.id = r."userId"`);
  const found = new Set(rows.map(r => r.id.toLowerCase()));
  const present = draft.recipients.filter(r => found.has(r.userId.toLowerCase()));
  const totalGold = present.reduce((sum, r) => sum + recipientGold(r), 0);
  return {
    count: present.length,
    recipientCount: present.length,
    totalGold,
    capExceeded: totalGold > MAX_MAIL_BATCH_TOTAL_GOLD,
    maxTotalGold: MAX_MAIL_BATCH_TOTAL_GOLD,
    missing: draft.recipients.filter(r => !found.has(r.userId.toLowerCase())).map(r => r.userId),
  };
}

/** 보낸다 — 계정이 있는 대상에게만 넣고 넣은 수를 돌려준다. 형태 검증은 호출자가 먼저 한다 */
export async function sendMails(db: Executor, draft: MailDraft, nowISO: string): Promise<number> {
  const payload = recipientRows(draft);
  const { rows } = await db.execute<{ n: number }>(sql`with ins as (
      insert into public.mails (user_id, title, body, gold, items, hats, outfits, costumes, boat_skins, created_at)
      select r."userId", ${draft.title.trim()}, ${draft.body.trim()}, r.gold, r.items, r.hats, r.outfits, r.costumes, r."boatSkins", ${at(nowISO)}
      from json_to_recordset(${jsonParam(payload)}) as r("userId" uuid, gold bigint, items jsonb, hats jsonb, outfits jsonb, costumes jsonb, "boatSkins" jsonb)
      join auth.users u on u.id = r."userId"
      returning 1)
    select count(*)::int as n from ins`);
  return rows[0].n;
}

/** 단건 우편을 삽입하고 생성된 우편 id를 돌려준다(이미지 첨부 원자 연결용) */
async function sendMailsReturningIds(db: Executor, draft: MailDraft, nowISO: string): Promise<number[]> {
  const payload = recipientRows(draft);
  const { rows } = await db.execute<{ id: number | string }>(sql`
    insert into public.mails (user_id, title, body, gold, items, hats, outfits, costumes, boat_skins, created_at)
    select r."userId", ${draft.title.trim()}, ${draft.body.trim()}, r.gold, r.items, r.hats, r.outfits, r.costumes, r."boatSkins", ${at(nowISO)}
    from json_to_recordset(${jsonParam(payload)}) as r("userId" uuid, gold bigint, items jsonb, hats jsonb, outfits jsonb, costumes jsonb, "boatSkins" jsonb)
    join auth.users u on u.id = r."userId"
    returning id
  `);
  return rows.map(r => Number(r.id));
}

export interface IdempotentMailRequest {
  userId: string;
  idempotencyKey: string;
  title: string;
  body: string;
  gold: number;
  items: readonly MailItemAttachment[];
  hats?: readonly string[];
  outfits?: readonly string[];
  costumes?: readonly string[];
  boatSkins?: readonly string[];
}

/** 멱등 키 기준으로 단건 우편을 발송한다. 이미 같은 (user_id, idempotency_key)가 있으면 건너뛰고 실제 삽입 여부를 반환한다 */
export async function sendIdempotentMail(
  db: Executor,
  req: IdempotentMailRequest,
  nowISO: string,
): Promise<boolean> {
  const idempotencyKey = typeof req.idempotencyKey === 'string' ? req.idempotencyKey.trim() : '';
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new Error('invalid idempotencyKey');
  }
  const hasInvalidRawItem = req.items.some(
    item => typeof item.id !== 'string'
      || !isAttachableItemId(item.id)
      || !Number.isSafeInteger(item.qty)
      || item.qty < 1,
  );
  const items = hasInvalidRawItem ? [] : mergeMailItems(req.items);
  const rawHats = req.hats ?? [];
  const hasInvalidRawHat = rawHats.some(id => typeof id !== 'string' || !hatById(id));
  const hats = hasInvalidRawHat ? [] : dedupeMailHats(rawHats);
  const rawOutfits = req.outfits ?? [];
  const hasInvalidRawOutfit = rawOutfits.some(id => {
    const outfit = outfitById(id);
    return typeof id !== 'string' || !outfit || outfit.source === 'starter';
  });
  const outfits = hasInvalidRawOutfit ? [] : Array.from(new Set(rawOutfits));
  const rawCostumes = req.costumes ?? [];
  const hasInvalidRawCostume = rawCostumes.some(id => typeof id !== 'string' || !costumeById(id));
  const costumes = hasInvalidRawCostume ? [] : Array.from(new Set(rawCostumes));
  const rawBoatSkins = req.boatSkins ?? [];
  const hasInvalidRawBoatSkin = rawBoatSkins.some(id => typeof id !== 'string' || !boatSkinById(id));
  const boatSkins = hasInvalidRawBoatSkin ? [] : Array.from(new Set(rawBoatSkins));
  const problems = draftProblems({
    title: req.title,
    body: req.body,
    recipients: [{
      userId: req.userId,
      gold: req.gold,
      items: hasInvalidRawItem ? req.items : items,
      ...(rawHats.length > 0 ? { hats: hasInvalidRawHat ? rawHats : hats } : {}),
      ...(rawOutfits.length > 0 ? { outfits: hasInvalidRawOutfit ? rawOutfits : outfits } : {}),
      ...(rawCostumes.length > 0 ? { costumes: hasInvalidRawCostume ? rawCostumes : costumes } : {}),
      ...(rawBoatSkins.length > 0 ? { boatSkins: hasInvalidRawBoatSkin ? rawBoatSkins : boatSkins } : {}),
    }],
  });
  if (problems.length > 0) {
    throw new Error(`invalid idempotent mail: ${problems.join(', ')}`);
  }
  const { rows } = await db.execute<{ id: string | number }>(sql`
    insert into public.mails (user_id, idempotency_key, title, body, gold, items, hats, outfits, costumes, boat_skins, created_at)
    values (${req.userId}::uuid, ${idempotencyKey}, ${req.title.trim()}, ${req.body.trim()}, ${req.gold}, ${JSON.stringify(items)}::jsonb, ${JSON.stringify(hats)}::jsonb, ${JSON.stringify(outfits)}::jsonb, ${JSON.stringify(costumes)}::jsonb, ${JSON.stringify(boatSkins)}::jsonb, ${at(nowISO)})
    on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing
    returning id
  `);
  return rows.length > 0;
}

/** 최근 중복 발송 창(10분) 안에 같은 제목·본문·골드·첨부·수신자가 이미 발송됐는지 확인한다 */
export async function hasRecentDuplicateMail(db: Executor, draft: MailDraft, nowISO: string): Promise<boolean> {
  const payload = recipientRows(draft);
  const { rows } = await db.execute<{ found: boolean }>(sql`select exists (
      select 1
      from json_to_recordset(${jsonParam(payload)}) as r("userId" uuid, gold bigint, items jsonb, hats jsonb, outfits jsonb, costumes jsonb, "boatSkins" jsonb)
      where exists (
        select 1 from public.mails m
        where m.user_id = r."userId"
          and m.title = ${draft.title.trim()}
          and m.body = ${draft.body.trim()}
          and m.gold = r.gold
          and m.items = r.items
          and m.hats = r.hats
          and m.outfits = r.outfits
          and m.costumes = r.costumes
          and m.boat_skins = r."boatSkins"
          and m.created_at >= ${at(nowISO)} - interval '10 minutes'
          and m.created_at <= ${at(nowISO)}
      )
    ) as found`);
  return rows[0].found;
}

/** 최근 동일 우편 중복 차단 오류 */
export class DuplicateMailError extends Error {
  constructor() {
    super('duplicate-mail');
    this.name = 'DuplicateMailError';
  }
}

/** 이미지 첨부 미존재·중복 연결 실패 오류 */
export class AttachmentLinkError extends Error {
  constructor() {
    super('invalid-attachment');
    this.name = 'AttachmentLinkError';
  }
}

/** 전체 대상 — 저장 상태가 있는 제재되지 않은 계정 */
export async function allPlayerIds(db: Executor): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`select user_id::text as id from public.saves_current
    where not restricted order by user_id`);
  return rows.map(r => r.id);
}

/** 보낼 대상 — 지정한 계정마다 금액·첨부, 또는 전체 플레이어에게 같은 금액·첨부 */
export type MailTarget =
  | { kind: 'users'; recipients: readonly MailRecipient[] }
  | { kind: 'all'; gold?: number; items?: readonly MailItemAttachment[]; hats?: readonly string[]; outfits?: readonly string[]; costumes?: readonly string[]; boatSkins?: readonly string[] };

export interface MailRequest {
  title: string;
  body: string;
  target: MailTarget;
  items?: readonly MailItemAttachment[];
  hats?: readonly string[];
  outfits?: readonly string[];
  costumes?: readonly string[];
  boatSkins?: readonly string[];
  attachmentId?: string;
  idempotencyKey?: string;
}

export interface MailPlan {
  problems: DraftProblem[];
  duplicates?: string[];
  preview: SendPreview | null;
  idempotent?: boolean;
}

/** 테스트용 DB 멱등 키 초기화 */
export async function clearMailIdempotencyCache(db?: Executor): Promise<void> {
  if (db) await db.execute(sql`delete from public.admin_mail_idempotency`);
}

function mailFingerprint(req: MailRequest): string {
  const target = req.target.kind === 'all'
    ? {
      kind: 'all',
      gold: req.target.gold ?? 0,
      items: normalizeMailItems(req.target.items ?? req.items),
      hats: normalizeMailHats(req.target.hats ?? req.hats),
      outfits: normalizeMailOutfits(req.target.outfits ?? req.outfits),
      costumes: normalizeMailCostumes(req.target.costumes ?? req.costumes),
      boatSkins: normalizeMailBoatSkins(req.target.boatSkins ?? req.boatSkins),
    }
    : {
      kind: 'users',
      recipients: req.target.recipients.map(r => ({
        userId: r.userId.trim().toLowerCase(),
        gold: recipientGold(r),
        items: normalizeMailItems(recipientItems(r, req.items)),
        hats: normalizeMailHats(recipientHats(r, req.hats)),
        outfits: normalizeMailOutfits(recipientOutfits(r, req.outfits)),
        costumes: normalizeMailCostumes(recipientCostumes(r, req.costumes)),
        boatSkins: normalizeMailBoatSkins(recipientBoatSkins(r, req.boatSkins)),
      })),
    };
  return JSON.stringify({
    title: req.title.trim(),
    body: req.body.trim(),
    target,
    ...(req.attachmentId !== undefined ? { attachmentId: req.attachmentId.trim().toLowerCase() } : {}),
  });
}

function quickRequestProblems(req: MailRequest): { problems: DraftProblem[]; duplicates?: string[] } | null {
  if (req.target.kind === 'users') {
    const draft: MailDraft = {
      title: req.title,
      body: req.body,
      recipients: req.target.recipients,
      ...(req.items !== undefined ? { items: req.items } : {}),
      ...(req.hats !== undefined ? { hats: req.hats } : {}),
      ...(req.outfits !== undefined ? { outfits: req.outfits } : {}),
      ...(req.costumes !== undefined ? { costumes: req.costumes } : {}),
      ...(req.boatSkins !== undefined ? { boatSkins: req.boatSkins } : {}),
      ...(req.attachmentId !== undefined ? { attachmentId: req.attachmentId } : {}),
    };
    const problems = draftProblems(draft);
    if (problems.length > 0) {
      const duplicates = duplicateRecipientIds(draft.recipients);
      return { problems, ...(duplicates.length > 0 ? { duplicates } : {}) };
    }
    return null;
  }
  const items = req.target.items ?? req.items;
  const hats = req.target.hats ?? req.hats;
  const outfits = req.target.outfits ?? req.outfits;
  const costumes = req.target.costumes ?? req.costumes;
  const boatSkins = req.target.boatSkins ?? req.boatSkins;
  const problems = draftProblems({
    title: req.title,
    body: req.body,
    recipients: [{
      userId: '00000000-0000-4000-8000-000000000000',
      gold: req.target.gold ?? 0,
      ...(items !== undefined ? { items } : {}),
      ...(hats !== undefined ? { hats } : {}),
      ...(outfits !== undefined ? { outfits } : {}),
      ...(costumes !== undefined ? { costumes } : {}),
      ...(boatSkins !== undefined ? { boatSkins } : {}),
    }],
    ...(req.items !== undefined ? { items: req.items } : {}),
    ...(req.hats !== undefined ? { hats: req.hats } : {}),
    ...(req.outfits !== undefined ? { outfits: req.outfits } : {}),
    ...(req.costumes !== undefined ? { costumes: req.costumes } : {}),
    ...(req.boatSkins !== undefined ? { boatSkins: req.boatSkins } : {}),
    ...(req.attachmentId !== undefined ? { attachmentId: req.attachmentId } : {}),
  });
  if (req.attachmentId !== undefined && !problems.includes('attachmentTarget')) {
    problems.push('attachmentTarget');
  }
  return problems.length > 0 ? { problems } : null;
}

async function draftOf(db: Executor, req: MailRequest): Promise<MailDraft> {
  if (req.target.kind === 'all') {
    const gold = req.target.gold ?? 0;
    const items = req.target.items ?? req.items;
    const hats = req.target.hats ?? req.hats;
    const outfits = req.target.outfits ?? req.outfits;
    const costumes = req.target.costumes ?? req.costumes;
    const boatSkins = req.target.boatSkins ?? req.boatSkins;
    const recipients = (await allPlayerIds(db)).map(userId => ({
      userId,
      gold,
      ...(items !== undefined ? { items } : {}),
      ...(hats !== undefined ? { hats } : {}),
      ...(outfits !== undefined ? { outfits } : {}),
      ...(costumes !== undefined ? { costumes } : {}),
      ...(boatSkins !== undefined ? { boatSkins } : {}),
    }));
    return {
      title: req.title,
      body: req.body,
      recipients,
      ...(items !== undefined ? { items } : {}),
      ...(hats !== undefined ? { hats } : {}),
      ...(outfits !== undefined ? { outfits } : {}),
      ...(costumes !== undefined ? { costumes } : {}),
      ...(boatSkins !== undefined ? { boatSkins } : {}),
    };
  }
  return {
    title: req.title,
    body: req.body,
    recipients: req.target.recipients,
    ...(req.items !== undefined ? { items: req.items } : {}),
    ...(req.hats !== undefined ? { hats: req.hats } : {}),
    ...(req.outfits !== undefined ? { outfits: req.outfits } : {}),
    ...(req.costumes !== undefined ? { costumes: req.costumes } : {}),
    ...(req.boatSkins !== undefined ? { boatSkins: req.boatSkins } : {}),
    ...(req.attachmentId !== undefined ? { attachmentId: req.attachmentId } : {}),
  };
}

/**
 * 보내기 미리보기 — 관리자 서버 함수와 운영 스크립트가 같은 함수를 쓴다. 쓰지 않는다.
 * 형태 문제가 있으면 미리보기 없이 문제만 돌려주고, 상한 초과는 preview(capExceeded=true)와 totalGold 문제를 함께 돌려준다.
 */
export async function planMail(db: Executor, req: MailRequest): Promise<MailPlan> {
  const quick = quickRequestProblems(req);
  if (quick) return { ...quick, preview: null };
  const draft = await draftOf(db, req);
  const problems = draftProblems(draft);
  if (problems.length > 0) {
    const duplicates = duplicateRecipientIds(draft.recipients);
    return { problems, ...(duplicates.length > 0 ? { duplicates } : {}), preview: null };
  }
  if (req.attachmentId !== undefined && !(await hasUnlinkedMailAttachment(db, req.attachmentId))) {
    return { problems: ['attachment'], preview: null };
  }
  const preview = await previewMails(db, draft);
  if (preview.capExceeded) return { problems: ['totalGold'], preview };
  if (preview.count === 0) return { problems: ['recipients'], preview };
  return { problems: [], preview };
}

async function runSend(db: Executor, req: MailRequest, nowISO: string): Promise<MailPlan & { sent: number }> {
  const draft = await draftOf(db, req);
  const problems = draftProblems(draft);
  if (problems.length > 0) {
    const duplicates = duplicateRecipientIds(draft.recipients);
    return { problems, ...(duplicates.length > 0 ? { duplicates } : {}), preview: null, sent: 0 };
  }
  const preview = await previewMails(db, draft);
  if (preview.capExceeded) return { problems: ['totalGold'], preview, sent: 0 };
  if (preview.count === 0) return { problems: ['recipients'], preview, sent: 0 };
  if (await hasRecentDuplicateMail(db, draft, nowISO)) throw new DuplicateMailError();
  if (req.attachmentId !== undefined) {
    const ids = await sendMailsReturningIds(db, draft, nowISO);
    if (ids.length !== 1) throw new AttachmentLinkError();
    const linked = await linkMailAttachment(db, req.attachmentId, ids[0], nowISO);
    if (!linked) throw new AttachmentLinkError();
    return { problems: [], preview, sent: ids.length };
  }
  const sent = await sendMails(db, draft, nowISO);
  return { problems: [], preview, sent };
}

type IdempotencyRow = {
  fingerprint: string;
  result: (MailPlan & { sent: number }) | null;
  expires_at: Date | string;
};

/** 보내기 — 형태 문제와 상한 초과·중복 발송이 없을 때만 넣는다. 넣은 수(sent)와 넣기 직전 미리보기를 돌려준다 */
export async function deliverMail(db: Executor, req: MailRequest, nowISO: string): Promise<MailPlan & { sent: number }> {
  const quick = quickRequestProblems(req);
  if (quick) return { ...quick, preview: null, sent: 0 };

  const key = req.idempotencyKey;
  if (!key) {
    if (req.attachmentId !== undefined) {
      return inTransaction(db, tx => runSend(tx, req, nowISO));
    }
    return runSend(db, req, nowISO);
  }

  const fingerprint = mailFingerprint(req);
  const nowMs = Date.now();
  const expiresAtISO = new Date(nowMs + MAIL_IDEMPOTENCY_TTL_MS).toISOString();

  return inTransaction(db, async tx => {
    let occupied = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const inserted = await tx.execute<{ key: string }>(sql`
        insert into public.admin_mail_idempotency (key, fingerprint, result, expires_at)
        values (${key}, ${fingerprint}, null, ${at(expiresAtISO)})
        on conflict (key) do nothing
        returning key
      `);
      if (inserted.rows.length > 0) {
        occupied = true;
        break;
      }

      const existing = await tx.execute<IdempotencyRow>(sql`
        select fingerprint, result, expires_at
        from public.admin_mail_idempotency
        where key = ${key}
        for update
      `);
      const row = existing.rows[0];
      if (!row) continue;

      if (new Date(row.expires_at).getTime() <= nowMs) {
        await tx.execute(sql`delete from public.admin_mail_idempotency where key = ${key}`);
        continue;
      }

      if (row.fingerprint !== fingerprint) throw new DuplicateMailError();
      if (!row.result) throw new DuplicateMailError();
      return row.result.problems.length > 0 ? row.result : { ...row.result, sent: 0, idempotent: true };
    }
    if (!occupied) throw new Error('admin-mail-idempotency-lock-failed');

    const result = await runSend(tx, req, nowISO);
    if (result.problems.length > 0) {
      await tx.execute(sql`delete from public.admin_mail_idempotency where key = ${key}`);
      return result;
    }
    await tx.execute(sql`
      update public.admin_mail_idempotency
      set result = ${JSON.stringify(result)}::jsonb, expires_at = ${at(expiresAtISO)}
      where key = ${key}
    `);
    return result;
  });
}

function parseRawItems(raw: unknown): MailItemAttachment[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MailItemAttachment[] = [];
  for (const el of raw) {
    if (typeof el !== 'object' || el === null) return null;
    const { id, qty } = el as Record<string, unknown>;
    if (typeof id !== 'string' || typeof qty !== 'number') return null;
    out.push({ id, qty });
  }
  return out;
}

function parseRawHats(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const el of raw) {
    if (typeof el !== 'string') return null;
    out.push(el);
  }
  return out;
}

function parseRawOutfits(raw: unknown): string[] | null {
  return parseRawHats(raw);
}

/** 요청 본문을 보내기 요청으로 읽는다. 형태가 틀리면 null — 값의 범위 검증은 draftProblems가 한다 */
export function parseMailRequest(raw: unknown): MailRequest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { title, body, target, idempotencyKey, items, hats, outfits, costumes, boatSkins, attachmentId } = raw as Record<string, unknown>;
  if (typeof title !== 'string' || typeof body !== 'string' || typeof target !== 'object' || target === null) return null;
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length === 0 || idempotencyKey.length > 128)) {
    return null;
  }
  if (attachmentId !== undefined && (typeof attachmentId !== 'string' || attachmentId.trim().length === 0 || attachmentId.length > 64)) {
    return null;
  }
  let topItemsProp: { items: MailItemAttachment[] } | Record<string, never> = {};
  if (items !== undefined) {
    const parsed = parseRawItems(items);
    if (!parsed) return null;
    topItemsProp = { items: parsed };
  }
  let topHatsProp: { hats: string[] } | Record<string, never> = {};
  if (hats !== undefined) {
    const parsed = parseRawHats(hats);
    if (!parsed) return null;
    topHatsProp = { hats: parsed };
  }
  let topOutfitsProp: { outfits: string[] } | Record<string, never> = {};
  if (outfits !== undefined) {
    const parsed = parseRawOutfits(outfits);
    if (!parsed) return null;
    topOutfitsProp = { outfits: parsed };
  }
  let topCostumesProp: { costumes: string[] } | Record<string, never> = {};
  if (costumes !== undefined) {
    const parsed = parseRawOutfits(costumes);
    if (!parsed) return null;
    topCostumesProp = { costumes: parsed };
  }
  let topBoatSkinsProp: { boatSkins: string[] } | Record<string, never> = {};
  if (boatSkins !== undefined) {
    const parsed = parseRawOutfits(boatSkins);
    if (!parsed) return null;
    topBoatSkinsProp = { boatSkins: parsed };
  }
  const keyProp = typeof idempotencyKey === 'string' ? { idempotencyKey: idempotencyKey.trim() } : {};
  const attachmentProp = typeof attachmentId === 'string' ? { attachmentId: attachmentId.trim() } : {};
  const t = target as Record<string, unknown>;
  if (t.kind === 'all') {
    if (t.gold !== undefined && typeof t.gold !== 'number') return null;
    let targetItemsProp: { items: MailItemAttachment[] } | Record<string, never> = {};
    if (t.items !== undefined) {
      const parsed = parseRawItems(t.items);
      if (!parsed) return null;
      targetItemsProp = { items: parsed };
    }
    let targetHatsProp: { hats: string[] } | Record<string, never> = {};
    if (t.hats !== undefined) {
      const parsed = parseRawHats(t.hats);
      if (!parsed) return null;
      targetHatsProp = { hats: parsed };
    }
    let targetOutfitsProp: { outfits: string[] } | Record<string, never> = {};
    if (t.outfits !== undefined) {
      const parsed = parseRawOutfits(t.outfits);
      if (!parsed) return null;
      targetOutfitsProp = { outfits: parsed };
    }
    let targetCostumesProp: { costumes: string[] } | Record<string, never> = {};
    if (t.costumes !== undefined) {
      const parsed = parseRawOutfits(t.costumes);
      if (!parsed) return null;
      targetCostumesProp = { costumes: parsed };
    }
    let targetBoatSkinsProp: { boatSkins: string[] } | Record<string, never> = {};
    if (t.boatSkins !== undefined) {
      const parsed = parseRawOutfits(t.boatSkins);
      if (!parsed) return null;
      targetBoatSkinsProp = { boatSkins: parsed };
    }
    return {
      title, body,
      target: { kind: 'all', gold: t.gold ?? 0, ...targetItemsProp, ...targetHatsProp, ...targetOutfitsProp, ...targetCostumesProp, ...targetBoatSkinsProp },
      ...topItemsProp, ...topHatsProp, ...topOutfitsProp, ...topCostumesProp, ...topBoatSkinsProp, ...attachmentProp, ...keyProp,
    };
  }
  if (t.kind !== 'users' || !Array.isArray(t.recipients)) return null;
  const recipients: MailRecipient[] = [];
  for (const r of t.recipients) {
    if (typeof r !== 'object' || r === null) return null;
    const { userId, gold, items: rItemsRaw, hats: rHatsRaw, outfits: rOutfitsRaw, costumes: rCostumesRaw, boatSkins: rBoatSkinsRaw } = r as Record<string, unknown>;
    if (typeof userId !== 'string') return null;
    if (gold !== undefined && typeof gold !== 'number') return null;
    let rItemsProp: { items: MailItemAttachment[] } | Record<string, never> = {};
    if (rItemsRaw !== undefined) {
      const parsed = parseRawItems(rItemsRaw);
      if (!parsed) return null;
      rItemsProp = { items: parsed };
    }
    let rHatsProp: { hats: string[] } | Record<string, never> = {};
    if (rHatsRaw !== undefined) {
      const parsed = parseRawHats(rHatsRaw);
      if (!parsed) return null;
      rHatsProp = { hats: parsed };
    }
    let rOutfitsProp: { outfits: string[] } | Record<string, never> = {};
    if (rOutfitsRaw !== undefined) {
      const parsed = parseRawOutfits(rOutfitsRaw);
      if (!parsed) return null;
      rOutfitsProp = { outfits: parsed };
    }
    let rCostumesProp: { costumes: string[] } | Record<string, never> = {};
    if (rCostumesRaw !== undefined) {
      const parsed = parseRawOutfits(rCostumesRaw);
      if (!parsed) return null;
      rCostumesProp = { costumes: parsed };
    }
    let rBoatSkinsProp: { boatSkins: string[] } | Record<string, never> = {};
    if (rBoatSkinsRaw !== undefined) {
      const parsed = parseRawOutfits(rBoatSkinsRaw);
      if (!parsed) return null;
      rBoatSkinsProp = { boatSkins: parsed };
    }
    recipients.push({ userId, gold: gold ?? 0, ...rItemsProp, ...rHatsProp, ...rOutfitsProp, ...rCostumesProp, ...rBoatSkinsProp });
  }
  return {
    title, body, target: { kind: 'users', recipients },
    ...topItemsProp, ...topHatsProp, ...topOutfitsProp, ...topCostumesProp, ...topBoatSkinsProp, ...attachmentProp, ...keyProp,
  };
}

// ---------- 관리자 조회 ----------

export interface SentMailRow extends MailRow { userId: string }

/** 최근 보낸 우편(관리자) */
export async function recentSentMails(db: Executor, limit = 200): Promise<SentMailRow[]> {
  const { rows } = await db.execute<RawMail & { user_id: string }>(sql`select
      m.id, m.user_id::text as user_id, m.title, m.body, m.gold, m.items, m.hats, m.outfits, m.costumes, m.boat_skins,
      m.created_at, m.read_at, m.claimed_at,
      a.id::text as att_id, a.mime_type as att_mime, a.filename as att_filename, a.size_bytes as att_size
    from public.mails m
    left join public.mail_attachments a on a.mail_id = m.id
    order by m.created_at desc, m.id desc limit ${limit}`);
  return rows.map(r => ({ ...parseMailRow(r), userId: r.user_id }));
}

// ---------- 개발 샌드박스 전용 헬퍼 ----------

/** 개발 샌드박스용 — 프리셋(공지·보상·코스메틱·배 스킨) 테스트 우편 1통을 발송한다 */
export async function devSendTestMail(
  db: Executor,
  uid: string,
  preset: 'notice' | 'rewards' | 'cosmetics' | 'boatSkin',
  nowISO: string,
): Promise<{ id: string }> {
  const spec = preset === 'notice'
    ? {
        title: '[QA] 테스트 공지 우편',
        body: '개발 샌드박스에서 발송한 텍스트 전용 테스트 우편입니다.',
        gold: 0,
        items: [] as MailItemAttachment[],
        hats: [] as string[],
        outfits: [] as string[],
        costumes: [] as string[],
        boatSkins: [] as string[],
      }
    : preset === 'rewards'
      ? {
          title: '[QA] 테스트 보상 우편',
          body: '골드, 생명의 기운, 요리, 작은 바다 영약이 첨부된 테스트 우편입니다.',
          gold: 50_000,
          items: [
            { id: 'energy-common', qty: 5 },
            { id: 'cook-lunch-bite', qty: 2 },
            { id: 'luck-small', qty: 2 },
          ] as MailItemAttachment[],
          hats: [] as string[],
          outfits: [] as string[],
          costumes: [] as string[],
          boatSkins: [] as string[],
        }
      : preset === 'cosmetics'
        ? {
            title: '[QA] 테스트 코스메틱 우편',
            body: '이벤트 모자, 의상, 전신 코스튬이 첨부된 테스트 우편입니다.',
            gold: 0,
            items: [] as MailItemAttachment[],
            hats: ['event-hat-basin-conical'],
            outfits: ['vest'],
            costumes: ['angler-champion'],
            boatSkins: [] as string[],
          }
        : {
            title: '[QA] 테스트 배 스킨 우편',
            body: '이벤트 배 스킨이 첨부된 테스트 우편입니다.',
            gold: 0,
            items: [] as MailItemAttachment[],
            hats: [] as string[],
            outfits: [] as string[],
            costumes: [] as string[],
            boatSkins: ['angler-raft'],
          };

  const problems = draftProblems({
    title: spec.title,
    body: spec.body,
    recipients: [{
      userId: uid,
      gold: spec.gold,
      items: spec.items,
      hats: spec.hats,
      outfits: spec.outfits,
      costumes: spec.costumes,
      boatSkins: spec.boatSkins,
    }],
  }).filter(p => !(preset === 'notice' && p === 'empty'));
  if (problems.length > 0) {
    throw new Error(`invalid dev test mail (${preset}): ${problems.join(', ')}`);
  }

  const { rows } = await db.execute<{ id: string }>(sql`
    insert into public.mails (user_id, title, body, gold, items, hats, outfits, costumes, boat_skins, created_at)
    values (
      ${uid}::uuid,
      ${spec.title},
      ${spec.body},
      ${spec.gold},
      ${JSON.stringify(spec.items)}::jsonb,
      ${JSON.stringify(spec.hats)}::jsonb,
      ${JSON.stringify(spec.outfits)}::jsonb,
      ${JSON.stringify(spec.costumes)}::jsonb,
      ${JSON.stringify(spec.boatSkins)}::jsonb,
      ${at(nowISO)}
    )
    returning id::text as id`);
  return { id: rows[0].id };
}

/** 개발 샌드박스용 — 사용자의 우편 전체 삭제 SQL 조각을 돌려준다 */
export function devClearUserMailsFragment(uid: string): SQL {
  return sql`delete from public.mails where user_id = ${uid}`;
}

/** 개발 샌드박스용 — 사용자의 우편을 모두 지우고 삭제 건수를 돌려준다 */
export async function devClearUserMails(db: Executor, uid: string): Promise<number> {
  const res = await db.execute(devClearUserMailsFragment(uid));
  return res.rowCount ?? 0;
}
