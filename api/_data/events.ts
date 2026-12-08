// 라이브 이벤트(live_events·event_trio_progress·event_championship_scores·event_draws·event_reveals) 소유 모듈.
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { EVENT1_TRIO_TARGETS, EVENT_FISH } from '../../src/game/content/eventFish.js';
import type { EventTrioTarget } from '../../src/game/content/eventFish.js';
import { fishById } from '../../src/game/content/fish.js';
import { isAttachableItemId, itemStorageAmount } from '../../src/game/content/itemCatalog.js';
import { boatSkinById, costumeById, hatById, safeLook } from '../../src/game/content/wardrobe.js';
import type { Look } from '../../src/game/content/wardrobe.js';
import { fortuneScoreOf } from '../../src/game/rules/fortune.js';
import type { FortuneKind } from '../../src/game/rules/fortune.js';
import { ITEM_CAP } from '../../src/game/rules/logic.js';
import { gameDayOf } from '../../src/game/rules/time.js';
import { inTransaction } from '../_db/client.js';
import type { Database, Executor } from '../_db/client.js';
import { at, textArray, uuidArray } from './json.js';
import { DEV_DRAW_EVENT_DAYS, devClearDrawEventFortunes, devSeedDrawEventFortunes } from './fortune.js';
import { MAIL_BODY_MAX, MAIL_GOLD_MAX, sendMails } from './mailbox.js';
import type { MailItemAttachment } from './mailbox.js';

export type LiveEventKind = 'trio' | 'championship' | 'draw';

export type EventDrawRewardKind = 'none' | 'gold' | 'item' | 'hat' | 'costume' | 'boatSkin';

export interface LiveEventDrawPoolConfig {
  winnerCount: number;
  rewardKind: EventDrawRewardKind;
  rewardId: string | null;
  rewardQty: number;
  gold: number;
  mailTitle?: string | null;
  mailBody?: string | null;
}

export type EventRevealOutcome = 'won' | 'missed' | 'ranked';

export interface EventMyDrawReward {
  readonly kind: EventDrawRewardKind;
  readonly id: string | null;
  readonly qty: number;
  readonly gold: number;
}

export interface EventPersonalReveal {
  outcome: EventRevealOutcome;
  rank: number | null;
  reward: EventMyDrawReward | null;
  mailId: number | null;
  revealedAt: string;
}

export interface EventRevealResponse {
  eventId: string;
  reveal: EventPersonalReveal;
  snapshot: EventsSnapshot;
}

export interface LiveEventSummary {
  id: string;
  kind: LiveEventKind;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  config: Record<string, unknown>;
}

export interface EventPublicWinner {
  rank: number;
  nickname: string;
  look: Look;
  me: boolean;
  score?: number;
  attendedDays?: number;
}

export interface EventTrioSlotStatus {
  fishId: string;
  form: 'normal' | 'variant';
  completed: boolean;
  completedAt: string | null;
}

export interface EventTrioState {
  eventId: string;
  slots: EventTrioSlotStatus[];
  completedAt: string | null;
  claimedAt: string | null;
  won: boolean;
  readonly myDrawReward: EventMyDrawReward | null;
  eligibleCount: number;
  drawn: boolean;
  drawnAt: string | null;
  winners: EventPublicWinner[];
  resultReady: boolean;
  canReveal: boolean;
  reveal: EventPersonalReveal | null;
  legacyPreDrawn: boolean;
}

export interface EventLeaderboardRow {
  rank: number;
  userId: string;
  nickname: string | null;
  score: number;
  catches?: number;
  look?: Look | null;
  me: boolean;
}

export interface EventChampionshipState {
  eventId: string;
  score: number;
  bestFishId: string | null;
  bestFishScore: number;
  catches: number;
  dex: Record<string, { normal: number; variant: number }>;
  hatsGranted: string[];
  pendingGold: number;
  pendingFame: number;
  rank: number | null;
  readonly participantCount: number;
  top: EventLeaderboardRow[];
  resultReady: boolean;
  canReveal: boolean;
  reveal: EventPersonalReveal | null;
  legacyPreDrawn: boolean;
}

export interface EventLuckDayStamp {
  day: string;
  kind: FortuneKind | null;
  index: 3 | 5 | null;
  score: number | null;
}

export interface EventDrawDayBoardRow {
  rank: number;
  userId: string;
  nickname: string | null;
  look: Look;
  kind: FortuneKind;
  index: 3 | 5;
  score: number;
  me: boolean;
}

export interface EventDrawDayBoardMy {
  rank: number;
  nickname: string | null;
  score: number;
  kind: FortuneKind;
  index: 3 | 5;
}

export interface EventDrawDayBoard {
  day: string;
  attendedCount: number;
  upcoming: boolean;
  rows: EventDrawDayBoardRow[];
  my: EventDrawDayBoardMy | null;
}

export interface EventDrawState {
  eventId: string;
  totalScore: number;
  attendedDays: number;
  days: EventLuckDayStamp[];
  dayBoards: EventDrawDayBoard[];
  rank: number | null;
  top: EventLeaderboardRow[];
  won: boolean;
  eligibleCount: number;
  drawn: boolean;
  drawnAt: string | null;
  tieCount: number;
  winners: EventPublicWinner[];
  claimedAt: string | null;
  readonly myDrawReward: EventMyDrawReward | null;
  resultReady: boolean;
  canReveal: boolean;
  reveal: EventPersonalReveal | null;
  legacyPreDrawn: boolean;
}

export interface EventDexAppearance {
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
}

export interface EventDexSnapshot {
  counts: Record<string, { normal: number; variant: number }>;
  appearances: Record<string, EventDexAppearance[]>;
}

export interface EventsSnapshot {
  readonly now: string;
  readonly events: readonly LiveEventSummary[];
  readonly trioById: Readonly<Record<string, EventTrioState>>;
  readonly championshipById: Readonly<Record<string, EventChampionshipState>>;
  readonly drawById: Readonly<Record<string, EventDrawState>>;
  /** 롤링 배포 중 구버전 클라이언트 하위 호환용 대표 슬롯(진행 중 우선, 없으면 가장 최근 종료, 게스트·없으면 null) */
  readonly trio?: EventTrioState | null;
  readonly championship?: EventChampionshipState | null;
  readonly draw?: EventDrawState | null;
  readonly eventDex: EventDexSnapshot;
}

export interface AdminLiveEventEmissionSummary {
  emittedCount: number;
  targetCount: number | null;
  revealedCount: number;
  eligibleCount: number;
  expired: boolean;
  legacyPreDrawn: boolean;
}

export interface AdminChampionshipPodiumWinner {
  rank: 1 | 2 | 3;
  userId: string;
  nickname: string;
  score: number;
}

export interface AdminLiveEventRow extends LiveEventSummary {
  createdAt: string;
  updatedAt: string;
  drawPool: LiveEventDrawPoolConfig | null;
  emission?: AdminLiveEventEmissionSummary;
}

export interface AdminEventDrawRow {
  id: number;
  eventId: string;
  userId: string;
  nickname: string | null;
  rewardKind: EventDrawRewardKind;
  rewardId: string | null;
  rewardQty: number;
  gold: number;
  mailId: number | null;
  seed: string;
  drawnBy: string | null;
  createdAt: string;
}

export interface AdminLiveEventDrawsResponse {
  draws: AdminEventDrawRow[];
  emission?: AdminLiveEventEmissionSummary;
  podiumWinners?: AdminChampionshipPodiumWinner[];
}

export const EVENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
export const EVENT_TITLE_MAX = 100;
export const EVENT_DESC_MAX = 2000;
export const DRAW_POOL_WINNER_MAX = 100;
const DAY_MS = 86_400_000;
const REVEAL_WINDOW_DAYS = 14;
const REVEAL_WINDOW_MS = REVEAL_WINDOW_DAYS * DAY_MS;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TOP_LIMIT = 10;
const RANDOM_UINT48_RANGE = 2 ** 48;

function isMissingTableError(err: unknown): boolean {
  if (err === null || typeof err !== 'object') return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return e.code === '42P01' || e.cause?.code === '42P01';
}

/** 직접 뽑기 당첨 정원(1~100)과 6종 인게임 보상 설정을 검증·정규화한다 */
export function parseDrawPool(raw: unknown): LiveEventDrawPoolConfig | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;

  const winnerCount = b.winnerCount;
  if (
    typeof winnerCount !== 'number'
    || !Number.isSafeInteger(winnerCount)
    || winnerCount < 1
    || winnerCount > DRAW_POOL_WINNER_MAX
  ) return null;

  const gold = b.gold === undefined ? 0 : b.gold;
  if (typeof gold !== 'number' || !Number.isSafeInteger(gold) || gold < 0 || gold > MAIL_GOLD_MAX) return null;

  const rewardKind = b.rewardKind === undefined ? (gold > 0 ? 'gold' : 'none') : b.rewardKind;
  if (
    rewardKind !== 'none'
    && rewardKind !== 'gold'
    && rewardKind !== 'item'
    && rewardKind !== 'hat'
    && rewardKind !== 'costume'
    && rewardKind !== 'boatSkin'
  ) return null;

  let rewardId: string | null = b.rewardId === undefined || b.rewardId === null ? null : (typeof b.rewardId === 'string' ? b.rewardId.trim() : '');
  if (b.rewardId !== undefined && b.rewardId !== null && typeof b.rewardId !== 'string') return null;
  if (rewardId === '') rewardId = null;

  const rawRewardQty = b.rewardQty === undefined ? (rewardId ? 1 : 0) : b.rewardQty;
  if (typeof rawRewardQty !== 'number' || !Number.isSafeInteger(rawRewardQty) || rawRewardQty < 0) return null;
  let rewardQty = rawRewardQty;

  if (rewardKind === 'none') {
    rewardId = null;
    rewardQty = 0;
  } else if (rewardKind === 'gold') {
    if (gold < 1) return null;
    rewardId = null;
    rewardQty = 0;
  } else if (rewardKind === 'item') {
    if (!rewardId || !isAttachableItemId(rewardId) || rewardQty < 1) return null;
    const amount = itemStorageAmount(rewardId, rewardQty);
    if (amount < 1 || amount > ITEM_CAP) return null;
  } else if (rewardKind === 'hat') {
    if (!rewardId || !hatById(rewardId)) return null;
    rewardQty = 1;
  } else if (rewardKind === 'costume') {
    if (!rewardId || !costumeById(rewardId)) return null;
    rewardQty = 1;
  } else if (rewardKind === 'boatSkin') {
    if (!rewardId || !boatSkinById(rewardId)) return null;
    rewardQty = 1;
  }

  let mailTitle: string | undefined;
  if (b.mailTitle !== undefined && b.mailTitle !== null) {
    if (typeof b.mailTitle !== 'string') return null;
    const trimmed = b.mailTitle.trim();
    if (trimmed.length > EVENT_TITLE_MAX) return null;
    if (trimmed.length > 0) mailTitle = trimmed;
  }

  let mailBody: string | undefined;
  if (b.mailBody !== undefined && b.mailBody !== null) {
    if (typeof b.mailBody !== 'string') return null;
    const trimmed = b.mailBody.trim();
    if (trimmed.length > MAIL_BODY_MAX) return null;
    if (trimmed.length > 0) mailBody = trimmed;
  }

  return {
    winnerCount,
    rewardKind,
    rewardId,
    rewardQty,
    gold,
    ...(mailTitle !== undefined ? { mailTitle } : {}),
    ...(mailBody !== undefined ? { mailBody } : {}),
  };
}

/** 이벤트 config에서 유효한 drawPool 설정을 추출한다 */
export function extractDrawPool(config: Record<string, unknown> | null | undefined): LiveEventDrawPoolConfig | null {
  if (!config || !Object.hasOwn(config, 'drawPool')) return null;
  if (config.drawPool === undefined || config.drawPool === null) return null;
  return parseDrawPool(config.drawPool);
}

/** 무편향 초기하 분포(잔여 당첨 wRem / 잔여 제비 nRem) 단일 개봉 판정과 감사 시드를 생성한다 */
export function drawHypergeometric(
  wRem: number,
  nRem: number,
  randomUnit?: () => number,
): { won: boolean; seed: string } {
  const salt = randomBytes(8).toString('hex');
  const raw = randomBytes(6).readUIntBE(0, 6);
  const seed = `${salt}${raw.toString(16).padStart(12, '0')}`;
  const safeNRem = Math.max(1, nRem);
  const safeWRem = Math.max(0, wRem);
  if (safeWRem === 0) return { won: false, seed };
  if (safeWRem >= safeNRem) return { won: true, seed };
  const u = randomUnit ? randomUnit() : raw / RANDOM_UINT48_RANGE;
  return { won: u * safeNRem < safeWRem, seed };
}

const isoOf = (column: string) =>
  sql.raw(`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);

const nullableIsoOf = (column: string) =>
  sql.raw(`case when ${column} is null then null else to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end`);

type RawLiveEventRow = {
  id: string;
  kind: LiveEventKind;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  active: boolean;
  config: unknown;
  created_at: string;
  updated_at: string;
};

const asConfig = (raw: unknown): Record<string, unknown> =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};

const toSummary = (r: RawLiveEventRow): LiveEventSummary => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  description: r.description,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  active: Boolean(r.active),
  config: asConfig(r.config),
});

const toAdminRow = (r: RawLiveEventRow, emission?: AdminLiveEventEmissionSummary): AdminLiveEventRow => {
  const summary = toSummary(r);
  return {
    ...summary,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    drawPool: extractDrawPool(summary.config),
    ...(emission ? { emission } : {}),
  };
};

/** 포획형 이벤트 목표 어종 슬롯(1~5종)을 config.targets에서 읽거나 기본 3종 목표를 돌려준다 */
export function trioTargetsOf(config: Record<string, unknown> | null | undefined): readonly EventTrioTarget[] {
  const raw = config?.targets;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 5) return EVENT1_TRIO_TARGETS;
  const parsed: EventTrioTarget[] = [];
  const seen = new Set<string>();
  for (const el of raw) {
    if (typeof el !== 'object' || el === null) return EVENT1_TRIO_TARGETS;
    const { fishId, form } = el as { fishId?: unknown; form?: unknown };
    if (typeof fishId !== 'string' || !fishById(fishId)) return EVENT1_TRIO_TARGETS;
    if (form !== 'normal' && form !== 'variant') return EVENT1_TRIO_TARGETS;
    const key = `${fishId}:${form}`;
    if (seen.has(key)) return EVENT1_TRIO_TARGETS;
    seen.add(key);
    parsed.push({ fishId, form });
  }
  return parsed;
}

/** 이벤트 기간([startsAt, endsAt))에 해당하는 KST 06:00 경계 게임 날짜 목록을 오름차순으로 계산한다 */
export function eventDaysInRange(
  startsAt: string,
  endsAt: string,
  config?: Record<string, unknown> | null,
): string[] {
  const rawDays = config?.days;
  if (Array.isArray(rawDays) && rawDays.length > 0 && rawDays.every(d => typeof d === 'string' && DATE_RE.test(d))) {
    return [...new Set(rawDays as string[])].sort();
  }
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const startDay = gameDayOf(new Date(startMs).toISOString());
  const endDay = gameDayOf(new Date(Math.max(startMs, endMs - 1)).toISOString());
  const out: string[] = [];
  let curMs = Date.parse(`${startDay}T00:00:00.000Z`);
  const stopMs = Date.parse(`${endDay}T00:00:00.000Z`);
  for (let i = 0; i < 366 && curMs <= stopMs; i++, curMs += DAY_MS) {
    out.push(new Date(curMs).toISOString().slice(0, 10));
  }
  return out;
}

const EVENT_COLS = sql`id,
  kind,
  title,
  description,
  ${isoOf('starts_at')} as starts_at,
  ${isoOf('ends_at')} as ends_at,
  active,
  config,
  ${isoOf('created_at')} as created_at,
  ${isoOf('updated_at')} as updated_at`;

const toSummaryAt = (r: RawLiveEventRow, nowMs: number): LiveEventSummary => {
  const summary = toSummary(r);
  const startMs = Date.parse(summary.startsAt);
  const endMs = Date.parse(summary.endsAt);
  return {
    ...summary,
    active: summary.active && Number.isFinite(nowMs) && startMs <= nowMs && nowMs < endMs,
  };
};

/** 현재 시각에 진행 중인 특정 종류의 라이브 이벤트를 모두 조회한다 */
export async function activeEventsOfKind(
  db: Executor,
  kind: LiveEventKind,
  nowISO: string,
): Promise<LiveEventSummary[]> {
  const { rows } = await db.execute<RawLiveEventRow>(sql`select ${EVENT_COLS}
    from public.live_events
    where kind = ${kind}
      and active
      and starts_at <= ${at(nowISO)}
      and ends_at > ${at(nowISO)}
    order by starts_at desc, created_at desc`);
  const nowMs = Date.parse(nowISO);
  return rows.map(r => toSummaryAt(r, nowMs));
}

/** 현재 시각에 진행 중인 특정 종류의 대표 이벤트 1건을 조회한다 */
export async function activeEventOfKind(
  db: Executor,
  kind: LiveEventKind,
  nowISO: string,
): Promise<LiveEventSummary | null> {
  const list = await activeEventsOfKind(db, kind, nowISO);
  return list[0] ?? null;
}

/** 플레이어에게 노출할 활성·예정·최근 종료(14일 이내) 라이브 이벤트 목록을 조회한다 */
export async function listVisibleLiveEvents(
  db: Executor,
  nowISO: string,
): Promise<LiveEventSummary[]> {
  const nowSql = at(nowISO);
  const { rows } = await db.execute<RawLiveEventRow>(sql`select ${EVENT_COLS}
    from public.live_events
    where active
      and ends_at > ${nowSql} - interval '14 days'
    order by
      case
        when starts_at <= ${nowSql} and ends_at > ${nowSql} then 0
        when starts_at > ${nowSql} then 1
        else 2
      end asc,
      starts_at desc,
      created_at desc`);
  const nowMs = Date.parse(nowISO);
  return rows.map(r => toSummaryAt(r, nowMs));
}

const UNATTACHED_MAIL_READ_SQL = `case
  when m.id is not null
    and m.gold = 0
    and jsonb_array_length(m.items) = 0
    and jsonb_array_length(m.hats) = 0
    and jsonb_array_length(m.outfits) = 0
    and jsonb_array_length(m.costumes) = 0
    and jsonb_array_length(m.boat_skins) = 0
  then m.read_at
  else null
end`;

interface EventDrawMeta {
  emittedCount: number;
  drawnAt: string | null;
  hasNonSelfDraw: boolean;
}

type RawPersonalRevealRow = {
  event_id?: string;
  outcome: EventRevealOutcome;
  rank: number | null;
  mail_id: number | string | null;
  revealed_at: string;
  reward_kind: EventDrawRewardKind | null;
  reward_id: string | null;
  reward_qty: number | string | null;
  gold: number | string | null;
};

function toPersonalReveal(r: RawPersonalRevealRow): EventPersonalReveal {
  const reward: EventMyDrawReward | null = r.reward_kind
    ? {
        kind: r.reward_kind,
        id: r.reward_id ?? null,
        qty: Number(r.reward_qty ?? 0),
        gold: Number(r.gold ?? 0),
      }
    : null;
  return {
    outcome: r.outcome,
    rank: r.rank === null ? null : Number(r.rank),
    reward,
    mailId: r.mail_id === null ? null : Number(r.mail_id),
    revealedAt: r.revealed_at,
  };
}

/** 노출 이벤트 집합의 event_draws 요약(배출 수·최초 시각·타인 추첨 여부)을 일괄 조회한다 */
async function loadEventDrawMetaMap(
  db: Executor,
  eventIds: readonly string[],
): Promise<Map<string, EventDrawMeta>> {
  if (eventIds.length === 0) return new Map();
  const { rows } = await db.execute<{
    event_id: string;
    emitted_count: number;
    drawn_at: string | null;
    has_non_self_draw: boolean;
  }>(sql`select
      event_id,
      count(*)::int as emitted_count,
      ${nullableIsoOf('min(created_at)')} as drawn_at,
      coalesce(bool_or(drawn_by is distinct from user_id), false) as has_non_self_draw
    from public.event_draws
    where event_id = any(${textArray(eventIds)})
    group by event_id`);
  const map = new Map<string, EventDrawMeta>();
  for (const r of rows) {
    map.set(r.event_id, {
      emittedCount: Number(r.emitted_count),
      drawnAt: r.drawn_at,
      hasNonSelfDraw: Boolean(r.has_non_self_draw),
    });
  }
  return map;
}

/** 특정 사용자의 event_reveals 기록을 일괄 조회한다(롤아웃 레이스 42P01 시 빈 맵 폴백) */
async function loadMyEventRevealsMap(
  db: Executor,
  uid: string,
  eventIds: readonly string[],
): Promise<Map<string, EventPersonalReveal>> {
  if (eventIds.length === 0) return new Map();
  try {
    const { rows } = await db.execute<RawPersonalRevealRow & { event_id: string }>(sql`select
        r.event_id,
        r.outcome,
        r.rank,
        r.mail_id,
        ${isoOf('r.revealed_at')} as revealed_at,
        d.reward_kind,
        d.reward_id,
        d.reward_qty,
        d.gold
      from public.event_reveals r
      left join public.event_draws d on d.id = r.draw_id
      where r.user_id = ${uid}::uuid
        and r.event_id = any(${textArray(eventIds)})`);
    const map = new Map<string, EventPersonalReveal>();
    for (const r of rows) {
      map.set(r.event_id, toPersonalReveal(r));
    }
    return map;
  } catch (e) {
    if (isMissingTableError(e)) return new Map();
    throw e;
  }
}

/** 이벤트별 event_reveals 총 개봉 건수를 일괄 조회한다(롤아웃 레이스 42P01 시 빈 맵 폴백) */
async function loadEventRevealCountsMap(
  db: Executor,
  eventIds: readonly string[],
): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  try {
    const { rows } = await db.execute<{ event_id: string; revealed_count: number }>(sql`select
        event_id,
        count(*)::int as revealed_count
      from public.event_reveals
      where event_id = any(${textArray(eventIds)})
      group by event_id`);
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.event_id, Number(r.revealed_count));
    return map;
  } catch (e) {
    if (isMissingTableError(e)) return new Map();
    throw e;
  }
}

function isLegacyPreDrawnEvent(
  event: Pick<LiveEventSummary, 'kind' | 'config'>,
  drawMeta: EventDrawMeta | undefined,
  revealedCount: number,
): boolean {
  if (extractDrawPool(event.config) !== null) return false;
  if (!drawMeta || drawMeta.emittedCount <= 0) return false;
  if (event.kind !== 'draw') return true;
  return drawMeta.hasNonSelfDraw || drawMeta.emittedCount > revealedCount;
}

// ---------- 이벤트 1: 삼총사를 낚아라 ----------

/** 확정 가드와 함께 일반 해역 어획이 이벤트 1 목표와 일치하면 진행도와 완료 시각을 원자적으로 갱신한다 */
export function upsertTrioProgressFragment(
  guard: SQL,
  uid: string,
  eventId: string,
  targets: readonly EventTrioTarget[],
  fishId: string,
  form: 'normal' | 'variant',
  nowISO: string,
): SQL | null {
  if (!targets.some(t => t.fishId === fishId && t.form === form)) return null;
  const slotKey = `${fishId}:${form}`;
  const slotAtKey = `${slotKey}:at`;
  const nowMs = Date.parse(nowISO);
  const requiredKeys = [...new Set(targets.map(t => `${t.fishId}:${t.form}`))];
  const reqArr = textArray(requiredKeys);
  return sql`insert into public.event_trio_progress (event_id, user_id, counts, completed_at, updated_at)
    select
      ${eventId}::text,
      ${uid}::uuid,
      jsonb_build_object(${slotKey}::text, 1, ${slotAtKey}::text, ${nowMs}::bigint),
      case when ${requiredKeys.length <= 1}::boolean then ${at(nowISO)} else null end,
      ${at(nowISO)}
    where ${guard}
    on conflict (event_id, user_id) do update set
      counts = event_trio_progress.counts
        || jsonb_build_object(${slotKey}::text, coalesce((event_trio_progress.counts->>${slotKey}::text)::int, 0) + 1)
        || case
          when event_trio_progress.counts ? ${slotAtKey}::text then '{}'::jsonb
          else jsonb_build_object(${slotAtKey}::text, ${nowMs}::bigint)
        end,
      completed_at = coalesce(
        event_trio_progress.completed_at,
        case when (
          (event_trio_progress.counts || jsonb_build_object(${slotKey}::text, coalesce((event_trio_progress.counts->>${slotKey}::text)::int, 0) + 1)) ?& ${reqArr}
        ) then ${at(nowISO)} else null end
      ),
      updated_at = ${at(nowISO)}`;
}

/** 방치 일괄 소모에서 일치한 트리오 목표 슬롯 여러 개를 단일 UPSERT로 합산 반영한다 */
export function upsertTrioProgressBatchFragment(
  guard: SQL,
  uid: string,
  eventId: string,
  targets: readonly EventTrioTarget[],
  catches: readonly { fishId: string; form: 'normal' | 'variant'; count: number; lastAt: string }[],
  nowISO: string,
): SQL | null {
  const targetKeys = new Set(targets.map(t => `${t.fishId}:${t.form}`));
  const matched = catches.filter(c => c.count > 0 && targetKeys.has(`${c.fishId}:${c.form}`));
  if (matched.length === 0) return null;

  const requiredKeys = [...targetKeys];
  const reqArr = textArray(requiredKeys);
  const initialCounts: Record<string, number> = {};
  for (const c of matched) {
    const k = `${c.fishId}:${c.form}`;
    initialCounts[k] = (initialCounts[k] ?? 0) + c.count;
    initialCounts[`${k}:at`] = Date.parse(c.lastAt) || Date.parse(nowISO);
  }
  const initialComplete = requiredKeys.every(k => Object.hasOwn(initialCounts, k));

  let updateExpr: SQL = sql`event_trio_progress.counts`;
  for (const c of matched) {
    const slotKey = `${c.fishId}:${c.form}`;
    const slotAtKey = `${slotKey}:at`;
    const atMs = Date.parse(c.lastAt) || Date.parse(nowISO);
    updateExpr = sql`(${updateExpr}
      || jsonb_build_object(${slotKey}::text, coalesce((event_trio_progress.counts->>${slotKey}::text)::int, 0) + ${c.count}::int)
      || case
        when event_trio_progress.counts ? ${slotAtKey}::text then '{}'::jsonb
        else jsonb_build_object(${slotAtKey}::text, ${atMs}::bigint)
      end)`;
  }

  return sql`insert into public.event_trio_progress (event_id, user_id, counts, completed_at, updated_at)
    select
      ${eventId}::text,
      ${uid}::uuid,
      ${JSON.stringify(initialCounts)}::jsonb,
      case when ${initialComplete}::boolean then ${at(nowISO)} else null end,
      ${at(nowISO)}
    where ${guard}
    on conflict (event_id, user_id) do update set
      counts = ${updateExpr},
      completed_at = coalesce(
        event_trio_progress.completed_at,
        case when (${updateExpr}) ?& ${reqArr} then ${at(nowISO)} else null end
      ),
      updated_at = ${at(nowISO)}`;
}

async function loadTrioState(
  db: Executor,
  uid: string,
  event: LiveEventSummary,
  nowMs: number,
  myRestricted: boolean,
  reveal: EventPersonalReveal | null,
  drawMeta: EventDrawMeta | undefined,
): Promise<EventTrioState> {
  const [mineRes, eligibleRes] = await Promise.all([
    db.execute<{
      counts: Record<string, number> | null;
      completed_at: string | null;
      claimed_at: string | null;
      updated_at: string | null;
      reward_kind: EventDrawRewardKind | null;
      reward_id: string | null;
      reward_qty: number | null;
      gold: number | null;
      has_draw: boolean;
    }>(sql`select
        p.counts,
        ${nullableIsoOf('p.completed_at')} as completed_at,
        ${nullableIsoOf(`coalesce(p.claimed_at, m.claimed_at, ${UNATTACHED_MAIL_READ_SQL})`)} as claimed_at,
        ${nullableIsoOf('p.updated_at')} as updated_at,
        d.reward_kind,
        d.reward_id,
        d.reward_qty,
        d.gold,
        (d.id is not null) as has_draw
      from (select 1) dummy
      left join public.event_trio_progress p on p.event_id = ${event.id} and p.user_id = ${uid}::uuid
      left join lateral (
        select id, mail_id, reward_kind, reward_id, reward_qty, gold
        from public.event_draws
        where event_id = ${event.id} and user_id = ${uid}::uuid
        order by created_at desc, id desc
        limit 1
      ) d on true
      left join public.mails m on m.id = d.mail_id`),
    db.execute<{ count: number }>(sql`select count(*)::int as count
      from public.event_trio_progress p
      join auth.users u on u.id = p.user_id and not u.is_anonymous
      left join public.saves_current sc on sc.user_id = p.user_id
      where p.event_id = ${event.id}
        and p.completed_at is not null
        and not coalesce(sc.restricted, false)`),
  ]);
  const r = mineRes.rows[0];
  const counts = r?.counts && typeof r.counts === 'object' ? r.counts : {};
  const targets = trioTargetsOf(event.config);
  const slots: EventTrioSlotStatus[] = targets.map(t => {
    const key = `${t.fishId}:${t.form}`;
    const cnt = Number(counts[key] ?? 0);
    const completed = cnt > 0;
    const rawAt = counts[`${key}:at`];
    const completedAt = !completed
      ? null
      : typeof rawAt === 'number' && Number.isFinite(rawAt)
        ? new Date(rawAt).toISOString()
        : (r?.completed_at ?? r?.updated_at ?? null);
    return { fishId: t.fishId, form: t.form, completed, completedAt };
  });

  const endMs = Date.parse(event.endsAt);
  const isEnded = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs;
  const isExpired = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs + REVEAL_WINDOW_MS;
  const drawPool = extractDrawPool(event.config);
  const legacyPreDrawn = isLegacyPreDrawnEvent(event, drawMeta, 0);
  const resultReady = isEnded && (drawPool !== null || legacyPreDrawn);
  const isEligible = Boolean(r?.completed_at) || (legacyPreDrawn && Boolean(r?.has_draw));
  const canReveal = resultReady && !isExpired && !myRestricted && isEligible && reveal === null;

  const won = reveal ? reveal.outcome === 'won' : (legacyPreDrawn ? Boolean(r?.has_draw) : false);
  const myDrawReward: EventMyDrawReward | null = reveal
    ? reveal.reward
    : (legacyPreDrawn && won && r?.reward_kind
        ? {
            kind: r.reward_kind,
            id: r.reward_id ?? null,
            qty: Number(r.reward_qty ?? 0),
            gold: Number(r.gold ?? 0),
          }
        : null);

  return {
    eventId: event.id,
    slots,
    completedAt: r?.completed_at ?? null,
    claimedAt: won ? (r?.claimed_at ?? null) : null,
    won,
    myDrawReward,
    eligibleCount: Number(eligibleRes.rows[0]?.count ?? 0),
    drawn: reveal !== null || legacyPreDrawn,
    drawnAt: reveal ? reveal.revealedAt : (legacyPreDrawn ? (drawMeta?.drawnAt ?? null) : null),
    winners: [],
    resultReady,
    canReveal,
    reveal,
    legacyPreDrawn,
  };
}

// ---------- 이벤트 2: 강태공 선수권 대회 ----------

export interface ChampionshipScoreRow {
  eventId: string;
  score: number;
  bestFishId: string | null;
  bestFishScore: number;
  catches: number;
  dex: Record<string, { normal: number; variant: number }>;
  hatsGranted: string[];
  pendingGold: number;
  pendingFame: number;
}

function parseChampDex(raw: unknown): Record<string, { normal: number; variant: number }> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, { normal: number; variant: number }> = {};
  for (const [fishId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const e = entry as { normal?: unknown; variant?: unknown };
    const normal = typeof e.normal === 'number' && Number.isFinite(e.normal) ? Math.max(0, Math.floor(e.normal)) : 0;
    const variant = typeof e.variant === 'number' && Number.isFinite(e.variant) ? Math.max(0, Math.floor(e.variant)) : 0;
    out[fishId] = { normal, variant };
  }
  return out;
}

function parseHatsGranted(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === 'string'))];
}

/** 플레이어의 특정 챔피언십 이벤트 참여 행을 읽는다 */
export async function readChampionshipRow(
  db: Executor,
  uid: string,
  eventId: string,
): Promise<ChampionshipScoreRow | null> {
  const { rows } = await db.execute<{
    event_id: string;
    score: number;
    best_fish_id: string | null;
    best_fish_score: number;
    catches: number;
    dex: unknown;
    hats_granted: unknown;
    pending_gold: number;
    pending_fame: number;
  }>(sql`select event_id, score, best_fish_id, best_fish_score, catches, dex, hats_granted, pending_gold, pending_fame
    from public.event_championship_scores
    where event_id = ${eventId} and user_id = ${uid}::uuid`);
  const r = rows[0];
  if (!r) return null;
  return {
    eventId: r.event_id,
    score: Number(r.score),
    bestFishId: r.best_fish_id,
    bestFishScore: Number(r.best_fish_score),
    catches: Number(r.catches),
    dex: parseChampDex(r.dex),
    hatsGranted: parseHatsGranted(r.hats_granted),
    pendingGold: Number(r.pending_gold),
    pendingFame: Number(r.pending_fame),
  };
}

/** 정산할 수 있는 미정산 저금통이 있는 챔피언십 행을 찾는다 */
export async function findSettleableChampionshipRow(
  db: Executor,
  uid: string,
  preferredEventId?: string,
): Promise<{ eventId: string; gold: number; fame: number } | null> {
  const { rows } = await db.execute<{ event_id: string; pending_gold: number; pending_fame: number }>(
    preferredEventId
      ? sql`select event_id, pending_gold, pending_fame
          from public.event_championship_scores
          where event_id = ${preferredEventId} and user_id = ${uid}::uuid
            and (pending_gold > 0 or pending_fame > 0)`
      : sql`select event_id, pending_gold, pending_fame
          from public.event_championship_scores
          where user_id = ${uid}::uuid and (pending_gold > 0 or pending_fame > 0)
          order by updated_at desc
          limit 1`,
  );
  const r = rows[0];
  if (!r) return null;
  return { eventId: r.event_id, gold: Number(r.pending_gold), fame: Number(r.pending_fame) };
}

/** 확정 가드와 함께 챔피언십 어획 점수·전용 도감·미정산 저금통·한정 모자 지급 이력을 원자적으로 갱신한다 */
export function upsertChampionshipCatchFragment(
  guard: SQL,
  uid: string,
  eventId: string,
  catchData: {
    fishId: string;
    form: 'normal' | 'variant';
    score: number;
    pendingGold: number;
    pendingFame: number;
    hatsToGrant: readonly string[];
  },
  nowISO: string,
): SQL {
  const { fishId, form, score, pendingGold, pendingFame, hatsToGrant } = catchData;
  const initDex = { [fishId]: { normal: form === 'normal' ? 1 : 0, variant: form === 'variant' ? 1 : 0 } };
  const addNormal = form === 'normal' ? 1 : 0;
  const addVariant = form === 'variant' ? 1 : 0;
  const hatsJson = JSON.stringify(hatsToGrant);
  const hatsUpdate = hatsToGrant.length > 0
    ? sql`(select coalesce(jsonb_agg(distinct val), '[]'::jsonb) from jsonb_array_elements_text(event_championship_scores.hats_granted || ${hatsJson}::jsonb) as val)`
    : sql`event_championship_scores.hats_granted`;

  return sql`insert into public.event_championship_scores (
      event_id, user_id, score, best_fish_id, best_fish_score, catches, dex, hats_granted, pending_gold, pending_fame, updated_at
    )
    select
      ${eventId}::text,
      ${uid}::uuid,
      ${score}::int,
      ${fishId}::text,
      ${score}::int,
      1,
      ${JSON.stringify(initDex)}::jsonb,
      ${hatsJson}::jsonb,
      ${pendingGold}::int,
      ${pendingFame}::int,
      ${at(nowISO)}
    where ${guard}
    on conflict (event_id, user_id) do update set
      score = event_championship_scores.score + ${score}::int,
      best_fish_id = case
        when ${score}::int > event_championship_scores.best_fish_score or event_championship_scores.best_fish_id is null
          then ${fishId}::text
        else event_championship_scores.best_fish_id
      end,
      best_fish_score = greatest(event_championship_scores.best_fish_score, ${score}::int),
      catches = event_championship_scores.catches + 1,
      dex = event_championship_scores.dex || jsonb_build_object(
        ${fishId}::text,
        jsonb_build_object(
          'normal', coalesce((event_championship_scores.dex->${fishId}::text->>'normal')::int, 0) + ${addNormal}::int,
          'variant', coalesce((event_championship_scores.dex->${fishId}::text->>'variant')::int, 0) + ${addVariant}::int
        )
      ),
      hats_granted = ${hatsUpdate},
      pending_gold = event_championship_scores.pending_gold + ${pendingGold}::int,
      pending_fame = event_championship_scores.pending_fame + ${pendingFame}::int,
      updated_at = ${at(nowISO)}`;
}

/** 수시 정산 선행 게이트 — 미정산 저금통 잔액이 남아 있을 때만 참이다 */
export function championshipSettleGate(uid: string, eventId: string): SQL {
  return sql`select 1 from public.event_championship_scores
    where event_id = ${eventId} and user_id = ${uid}::uuid and (pending_gold > 0 or pending_fame > 0)`;
}

/** 확정 가드와 함께 저금통 미정산 잔액을 0으로 정산한다(점수·도감·모자·동점 도달 시각은 유지) */
export function settleChampionshipFragment(guard: SQL, uid: string, eventId: string, nowISO: string): SQL {
  return sql`update public.event_championship_scores
    set pending_gold = 0, pending_fame = 0, settled_at = ${at(nowISO)}
    where event_id = ${eventId} and user_id = ${uid}::uuid
      and (pending_gold > 0 or pending_fame > 0)
      and ${guard}`;
}

async function loadChampionshipState(
  db: Executor,
  uid: string,
  event: LiveEventSummary,
  nowMs: number,
  myRestricted: boolean,
  reveal: EventPersonalReveal | null,
  drawMeta: EventDrawMeta | undefined,
): Promise<EventChampionshipState> {
  const { rows } = await db.execute<{
    mine: {
      score: number;
      best_fish_id: string | null;
      best_fish_score: number;
      catches: number;
      dex: unknown;
      hats_granted: unknown;
      pending_gold: number;
      pending_fame: number;
    } | null;
    my_rank: number | null;
    participant_count: number;
    has_my_draw: boolean;
    top: Array<{
      rank: number;
      user_id: string;
      nickname: string | null;
      score: number;
      catches: number;
      look: unknown;
    }>;
  }>(sql`with ranked as (
      select
        s.user_id,
        p.nickname,
        s.score,
        s.catches,
        sc.data->'look' as look,
        row_number() over (order by s.score desc, s.updated_at asc, s.user_id asc)::int as rank
      from public.event_championship_scores s
      join auth.users u on u.id = s.user_id and not u.is_anonymous
      left join public.saves_current sc on sc.user_id = s.user_id
      left join public.profiles p on p.user_id = s.user_id
      where s.event_id = ${event.id}
        and (s.score > 0 or s.catches >= 1)
        and not coalesce(sc.restricted, false)
    )
    select
      (select row_to_json(m) from (
        select score, best_fish_id, best_fish_score, catches, dex, hats_granted, pending_gold, pending_fame
        from public.event_championship_scores
        where event_id = ${event.id} and user_id = ${uid}::uuid
      ) m) as mine,
      (select rank from ranked where user_id = ${uid}::uuid) as my_rank,
      (select count(*)::int from ranked) as participant_count,
      exists(select 1 from public.event_draws where event_id = ${event.id} and user_id = ${uid}::uuid) as has_my_draw,
      (select coalesce(json_agg(t order by t.rank asc), '[]'::json) from (
        select rank, user_id::text as user_id, nickname, score, catches, look
        from ranked
        where rank <= ${TOP_LIMIT}
      ) t) as top`);
  const r = rows[0];
  const mine = r?.mine;
  const top: EventLeaderboardRow[] = (r?.top ?? []).map(row => ({
    rank: Number(row.rank),
    userId: row.user_id,
    nickname: row.nickname,
    score: Number(row.score),
    catches: Number(row.catches),
    look: safeLook(row.look),
    me: row.user_id === uid,
  }));
  const endMs = Date.parse(event.endsAt);
  const isEnded = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs;
  const isExpired = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs + REVEAL_WINDOW_MS;
  const legacyPreDrawn = isLegacyPreDrawnEvent(event, drawMeta, 0);
  const isEligible = Boolean(mine && (Number(mine.catches) >= 1 || Number(mine.score) > 0))
    || (legacyPreDrawn && Boolean(r?.has_my_draw));
  const resultReady = isEnded;
  const canReveal = resultReady && !isExpired && !myRestricted && isEligible && reveal === null;
  return {
    eventId: event.id,
    score: mine ? Number(mine.score) : 0,
    bestFishId: mine?.best_fish_id ?? null,
    bestFishScore: mine ? Number(mine.best_fish_score) : 0,
    catches: mine ? Number(mine.catches) : 0,
    dex: parseChampDex(mine?.dex),
    hatsGranted: parseHatsGranted(mine?.hats_granted),
    pendingGold: mine ? Number(mine.pending_gold) : 0,
    pendingFame: mine ? Number(mine.pending_fame) : 0,
    rank: r?.my_rank ?? null,
    participantCount: Number(r?.participant_count ?? 0),
    top,
    resultReady,
    canReveal,
    reveal,
    legacyPreDrawn,
  };
}

// ---------- 이벤트 3: 천하제일 행운왕 ----------

type LuckDayRow = { day: string; kind: FortuneKind; index: 3 | 5; score: number };

type LuckAggregateRow = {
  userId: string;
  nickname: string | null;
  look: Look;
  totalScore: number;
  attendedDays: number;
  firstReachedMs: number;
  dayRows: LuckDayRow[];
};

async function computeLuckRankings(
  db: Executor,
  days: readonly string[],
): Promise<LuckAggregateRow[]> {
  if (days.length === 0) return [];
  const { rows } = await db.execute<{
    user_id: string;
    nickname: string | null;
    look: unknown;
    known_score: number;
    attended_days: number;
    first_reached: string;
    null_rows: Array<{ day: string; kind: FortuneKind; index: number }>;
    day_rows: Array<{ day: string; kind: FortuneKind; index: number; score: number | null }>;
  }>(sql`select
      df.user_id::text as user_id,
      p.nickname,
      sc.data->'look' as look,
      coalesce(sum(df.score), 0)::int as known_score,
      count(*)::int as attended_days,
      ${isoOf('max(df.created_at)')} as first_reached,
      coalesce(json_agg(json_build_object('day', df.day, 'kind', df.kind, 'index', df.index))
        filter (where df.score is null), '[]'::json) as null_rows,
      coalesce(json_agg(json_build_object('day', df.day, 'kind', df.kind, 'index', df.index, 'score', df.score)), '[]'::json) as day_rows
    from public.daily_fortunes df
    join auth.users u on u.id = df.user_id and not u.is_anonymous
    left join public.saves_current sc on sc.user_id = df.user_id
    left join public.profiles p on p.user_id = df.user_id
    where df.day = any(${textArray(days)})
      and not coalesce(sc.restricted, false)
    group by df.user_id, p.nickname, sc.data`);

  const entries: LuckAggregateRow[] = rows.map(r => {
    let fallbackSum = 0;
    for (const nr of r.null_rows ?? []) {
      fallbackSum += fortuneScoreOf({ day: nr.day, kind: nr.kind, index: Number(nr.index) as 3 | 5 });
    }
    return {
      userId: r.user_id,
      nickname: r.nickname,
      look: safeLook(r.look),
      totalScore: Number(r.known_score) + fallbackSum,
      attendedDays: Number(r.attended_days),
      firstReachedMs: Date.parse(r.first_reached),
      dayRows: (r.day_rows ?? []).map(dr => {
        const index = Number(dr.index) as 3 | 5;
        return {
          day: dr.day,
          kind: dr.kind,
          index,
          score: typeof dr.score === 'number'
            ? dr.score
            : fortuneScoreOf({ day: dr.day, kind: dr.kind, index }),
        };
      }),
    };
  });

  entries.sort((a, b) =>
    (b.totalScore - a.totalScore)
    || (b.attendedDays - a.attendedDays)
    || (a.firstReachedMs - b.firstReachedMs)
    || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));

  return entries;
}

/** 기간 날짜마다 그날 기록 인원과 상위 10명·내 줄을 만든다. 아직 오지 않은 날짜는 예정으로 둔다. */
function buildLuckDayBoards(
  allDays: readonly string[],
  currentDay: string,
  rankings: readonly LuckAggregateRow[],
  uid: string,
): EventDrawDayBoard[] {
  const byDay = new Map<string, Array<{ row: LuckAggregateRow; entry: LuckDayRow }>>();
  for (const row of rankings) {
    for (const entry of row.dayRows) {
      const list = byDay.get(entry.day);
      if (list) list.push({ row, entry });
      else byDay.set(entry.day, [{ row, entry }]);
    }
  }

  return allDays.map(day => {
    if (day > currentDay) return { day, attendedCount: 0, upcoming: true, rows: [], my: null };
    const list = (byDay.get(day) ?? []).sort((a, b) =>
      (b.entry.score - a.entry.score)
      || (b.row.totalScore - a.row.totalScore)
      || (b.row.attendedDays - a.row.attendedDays)
      || (a.row.firstReachedMs - b.row.firstReachedMs)
      || (a.row.userId < b.row.userId ? -1 : a.row.userId > b.row.userId ? 1 : 0));
    const myIndex = list.findIndex(item => item.row.userId === uid);
    const rows: EventDrawDayBoardRow[] = list.slice(0, TOP_LIMIT).map((item, idx) => ({
      rank: idx + 1,
      userId: item.row.userId,
      nickname: item.row.nickname,
      look: item.row.look,
      kind: item.entry.kind,
      index: item.entry.index,
      score: item.entry.score,
      me: item.row.userId === uid,
    }));
    const myRow = myIndex >= TOP_LIMIT ? list[myIndex] : null;
    return {
      day,
      attendedCount: list.length,
      upcoming: false,
      rows,
      my: myRow
        ? {
            rank: myIndex + 1,
            nickname: myRow.row.nickname,
            score: myRow.entry.score,
            kind: myRow.entry.kind,
            index: myRow.entry.index,
          }
        : null,
    };
  });
}

async function loadDrawState(
  db: Executor,
  uid: string,
  event: LiveEventSummary,
  nowISO: string,
  nowMs: number,
  myRestricted: boolean,
  reveal: EventPersonalReveal | null,
  drawMeta: EventDrawMeta | undefined,
  revealedCount: number,
): Promise<EventDrawState> {
  const allDays = eventDaysInRange(event.startsAt, event.endsAt, event.config);
  const currentDay = gameDayOf(nowISO);
  const visibleDays = allDays.filter(d => d <= currentDay);

  const [rankings, myRowsRes, myDrawRes] = await Promise.all([
    computeLuckRankings(db, visibleDays),
    visibleDays.length > 0
      ? db.execute<{ day: string; kind: FortuneKind; index: number; score: number | null }>(sql`select
          day, kind, index, score
        from public.daily_fortunes
        where user_id = ${uid}::uuid and day = any(${textArray(visibleDays)})`)
      : Promise.resolve({ rows: [] }),
    db.execute<{
      has_draw: boolean;
      reward_kind: EventDrawRewardKind | null;
      reward_id: string | null;
      reward_qty: number | null;
      gold: number | null;
      claimed_at: string | null;
    }>(sql`select
        (d.id is not null) as has_draw,
        d.reward_kind,
        d.reward_id,
        d.reward_qty,
        d.gold,
        ${nullableIsoOf(`coalesce(m.claimed_at, ${UNATTACHED_MAIL_READ_SQL})`)} as claimed_at
      from (select 1) dummy
      left join lateral (
        select id, mail_id, reward_kind, reward_id, reward_qty, gold
        from public.event_draws
        where event_id = ${event.id} and user_id = ${uid}::uuid
        order by created_at desc, id desc
        limit 1
      ) d on true
      left join public.mails m on m.id = d.mail_id`),
  ]);

  const byDay = new Map(myRowsRes.rows.map(r => [r.day, r]));
  const days: EventLuckDayStamp[] = visibleDays.map(day => {
    const r = byDay.get(day);
    if (!r) return { day, kind: null, index: null, score: null };
    const index = Number(r.index) as 3 | 5;
    const score = fortuneScoreOf({ day, kind: r.kind, index, score: typeof r.score === 'number' ? r.score : undefined });
    return { day, kind: r.kind, index, score };
  });

  const tieCount = rankings.length === 0
    ? 0
    : rankings.filter(r => r.totalScore === rankings[0].totalScore && r.attendedDays === rankings[0].attendedDays).length;

  const myIndex = rankings.findIndex(r => r.userId === uid);
  const myRank = myIndex >= 0 ? myIndex + 1 : null;
  const totalScore = myIndex >= 0
    ? rankings[myIndex].totalScore
    : days.reduce((sum, d) => sum + (d.score ?? 0), 0);
  const attendedDays = myIndex >= 0
    ? rankings[myIndex].attendedDays
    : days.filter(d => d.score !== null).length;

  const top: EventLeaderboardRow[] = rankings.slice(0, TOP_LIMIT).map((row, idx) => ({
    rank: idx + 1,
    userId: row.userId,
    nickname: row.nickname,
    score: row.totalScore,
    look: row.look,
    me: row.userId === uid,
  }));

  const endMs = Date.parse(event.endsAt);
  const isEnded = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs;
  const isExpired = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs + REVEAL_WINDOW_MS;
  const legacyPreDrawn = isLegacyPreDrawnEvent(event, drawMeta, revealedCount);
  const resultReady = isEnded;
  const myDraw = myDrawRes.rows[0];
  const isEligible = attendedDays >= 1 || (legacyPreDrawn && Boolean(myDraw?.has_draw));
  const canReveal = resultReady && !isExpired && !myRestricted && isEligible && reveal === null;

  const won = reveal ? reveal.outcome === 'won' : (legacyPreDrawn ? Boolean(myDraw?.has_draw) : false);
  const myDrawReward: EventMyDrawReward | null = reveal
    ? reveal.reward
    : (legacyPreDrawn && won && myDraw?.reward_kind
        ? {
            kind: myDraw.reward_kind,
            id: myDraw.reward_id ?? null,
            qty: Number(myDraw.reward_qty ?? 0),
            gold: Number(myDraw.gold ?? 0),
          }
        : null);

  return {
    eventId: event.id,
    totalScore,
    attendedDays,
    days,
    dayBoards: buildLuckDayBoards(allDays, currentDay, rankings, uid),
    rank: myRank,
    top,
    won,
    eligibleCount: rankings.length,
    drawn: reveal !== null || legacyPreDrawn,
    drawnAt: reveal ? reveal.revealedAt : (legacyPreDrawn ? (drawMeta?.drawnAt ?? null) : null),
    tieCount,
    winners: [],
    claimedAt: won ? (myDraw?.claimed_at ?? null) : null,
    myDrawReward,
    resultReady,
    canReveal,
    reveal,
    legacyPreDrawn,
  };
}

/** 이벤트 2 전 회차 누적 도감과 어종별 등장 이력(최신순, 미래 회차 제외)을 조회한다 */
export async function loadEventDexSnapshot(
  db: Executor,
  uid: string | null,
  isGuest: boolean,
  nowISO: string,
): Promise<EventDexSnapshot> {
  const eventsPromise = db.execute<{
    id: string;
    title: string;
    starts_at: string;
    ends_at: string;
  }>(sql`select
      id,
      title,
      ${isoOf('starts_at')} as starts_at,
      ${isoOf('ends_at')} as ends_at
    from public.live_events
    where kind = 'championship'
      and starts_at <= ${at(nowISO)}
    order by starts_at desc, created_at desc`);

  const dexPromise = uid && !isGuest
    ? db.execute<{ dex: unknown }>(sql`select dex
        from public.event_championship_scores
        where user_id = ${uid}::uuid`)
    : Promise.resolve({ rows: [] as Array<{ dex: unknown }> });

  const [eventsRes, dexRes] = await Promise.all([eventsPromise, dexPromise]);

  const list: EventDexAppearance[] = eventsRes.rows.map(r => ({
    eventId: r.id,
    title: r.title,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
  }));
  const appearances: Record<string, EventDexAppearance[]> = {};
  for (const fish of EVENT_FISH) {
    appearances[fish.id] = list.map(item => ({ ...item }));
  }

  const counts: Record<string, { normal: number; variant: number }> = {};
  for (const row of dexRes.rows) {
    const parsed = parseChampDex(row.dex);
    for (const [fishId, entry] of Object.entries(parsed)) {
      const prev = counts[fishId];
      if (prev) {
        prev.normal += entry.normal;
        prev.variant += entry.variant;
      } else {
        counts[fishId] = { normal: entry.normal, variant: entry.variant };
      }
    }
  }

  return { counts, appearances };
}

function pickRepresentativeEvent(
  events: readonly LiveEventSummary[],
  kind: LiveEventKind,
  nowISO: string,
): LiveEventSummary | null {
  const nowMs = Date.parse(nowISO);
  const ofKind = events.filter(e => e.kind === kind);
  const active = ofKind.find(e => e.active && Date.parse(e.startsAt) <= nowMs && nowMs < Date.parse(e.endsAt));
  if (active) return active;
  let latestEnded: LiveEventSummary | null = null;
  let latestEndedMs = -Infinity;
  for (const ev of ofKind) {
    const endMs = Date.parse(ev.endsAt);
    if (endMs <= nowMs && endMs > latestEndedMs) {
      latestEnded = ev;
      latestEndedMs = endMs;
    }
  }
  return latestEnded;
}

/** GET /api/events 응답용 전체 스냅샷을 조회한다. 게스트는 활성 요약 목록만 받고 개인·순위·당첨 첨부 정보는 숨긴다 */
export async function loadEventsSnapshot(
  db: Executor,
  uid: string | null,
  isGuest: boolean,
  nowISO: string = new Date().toISOString(),
): Promise<EventsSnapshot> {
  if (!uid || isGuest) {
    const [events, eventDex] = await Promise.all([
      listVisibleLiveEvents(db, nowISO),
      loadEventDexSnapshot(db, uid, isGuest, nowISO),
    ]);
    return {
      now: nowISO,
      events,
      trioById: {},
      championshipById: {},
      drawById: {},
      trio: null,
      championship: null,
      draw: null,
      eventDex,
    };
  }
  const events = await listVisibleLiveEvents(db, nowISO);
  const nowMs = Date.parse(nowISO);
  const eventIds = events.map(e => e.id);
  const drawEventIds = events.filter(e => e.kind === 'draw').map(e => e.id);
  const [restrictRes, myReveals, drawMetaMap, drawRevealCounts] = await Promise.all([
    db.execute<{ restricted: boolean }>(sql`select coalesce(restricted, false) as restricted
      from public.saves_current
      where user_id = ${uid}::uuid`),
    loadMyEventRevealsMap(db, uid, eventIds),
    loadEventDrawMetaMap(db, eventIds),
    loadEventRevealCountsMap(db, drawEventIds),
  ]);
  const myRestricted = Boolean(restrictRes.rows[0]?.restricted);

  const trioEvents = events.filter(e => e.kind === 'trio');
  const champEvents = events.filter(e => e.kind === 'championship');
  const drawEvents = events.filter(e => e.kind === 'draw');
  const [trioList, champList, drawList, eventDex] = await Promise.all([
    Promise.all(trioEvents.map(ev => loadTrioState(db, uid, ev, nowMs, myRestricted, myReveals.get(ev.id) ?? null, drawMetaMap.get(ev.id)))),
    Promise.all(champEvents.map(ev => loadChampionshipState(db, uid, ev, nowMs, myRestricted, myReveals.get(ev.id) ?? null, drawMetaMap.get(ev.id)))),
    Promise.all(drawEvents.map(ev => loadDrawState(db, uid, ev, nowISO, nowMs, myRestricted, myReveals.get(ev.id) ?? null, drawMetaMap.get(ev.id), drawRevealCounts.get(ev.id) ?? 0))),
    loadEventDexSnapshot(db, uid, isGuest, nowISO),
  ]);
  const trioById: Record<string, EventTrioState> = {};
  for (const state of trioList) trioById[state.eventId] = state;
  const championshipById: Record<string, EventChampionshipState> = {};
  for (const state of champList) championshipById[state.eventId] = state;
  const drawById: Record<string, EventDrawState> = {};
  for (const state of drawList) drawById[state.eventId] = state;
  const repTrio = pickRepresentativeEvent(events, 'trio', nowISO);
  const repChamp = pickRepresentativeEvent(events, 'championship', nowISO);
  const repDraw = pickRepresentativeEvent(events, 'draw', nowISO);
  return {
    now: nowISO,
    events,
    trioById,
    championshipById,
    drawById,
    trio: repTrio ? (trioById[repTrio.id] ?? null) : null,
    championship: repChamp ? (championshipById[repChamp.id] ?? null) : null,
    draw: repDraw ? (drawById[repDraw.id] ?? null) : null,
    eventDex,
  };
}

// ---------- 플레이어 직접 뽑기·개봉 원자 엔진 ----------

export type EventRevealFailureReason =
  | 'account-only'
  | 'restricted'
  | 'not-found'
  | 'event-not-ended'
  | 'reveal-expired'
  | 'not-eligible'
  | 'pool-not-configured';

export type EventRevealResult =
  | { ok: true; reveal: EventPersonalReveal; notifyMail: boolean }
  | { ok: false; reason: EventRevealFailureReason };

type LuckLightweightRow = {
  userId: string;
  totalScore: number;
  attendedDays: number;
  firstReachedMs: number;
};

async function computeLuckScoresLightweight(
  tx: Executor,
  days: readonly string[],
): Promise<LuckLightweightRow[]> {
  if (days.length === 0) return [];
  const { rows } = await tx.execute<{
    user_id: string;
    known_score: number;
    attended_days: number;
    first_reached: string;
    null_rows: Array<{ day: string; kind: FortuneKind; index: number }>;
  }>(sql`select
      df.user_id::text as user_id,
      coalesce(sum(df.score), 0)::int as known_score,
      count(*)::int as attended_days,
      ${isoOf('max(df.created_at)')} as first_reached,
      coalesce(json_agg(json_build_object('day', df.day, 'kind', df.kind, 'index', df.index))
        filter (where df.score is null), '[]'::json) as null_rows
    from public.daily_fortunes df
    join auth.users u on u.id = df.user_id and not u.is_anonymous
    left join public.saves_current sc on sc.user_id = df.user_id
    where df.day = any(${textArray(days)})
      and not coalesce(sc.restricted, false)
    group by df.user_id`);

  const entries: LuckLightweightRow[] = rows.map(r => {
    let fallbackSum = 0;
    for (const nr of r.null_rows ?? []) {
      fallbackSum += fortuneScoreOf({ day: nr.day, kind: nr.kind, index: Number(nr.index) as 3 | 5 });
    }
    return {
      userId: r.user_id,
      totalScore: Number(r.known_score) + fallbackSum,
      attendedDays: Number(r.attended_days),
      firstReachedMs: Date.parse(r.first_reached),
    };
  });

  entries.sort((a, b) =>
    (b.totalScore - a.totalScore)
    || (b.attendedDays - a.attendedDays)
    || (a.firstReachedMs - b.firstReachedMs)
    || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));

  return entries;
}

async function emitWinnerDrawAndMail(
  tx: Executor,
  event: LiveEventSummary,
  uid: string,
  pool: LiveEventDrawPoolConfig,
  seed: string,
  nowISO: string,
): Promise<{ drawId: number; mailId: number | null; reward: EventMyDrawReward }> {
  const mailItems: MailItemAttachment[] = pool.rewardKind === 'item' && pool.rewardId && pool.rewardQty > 0
    ? [{ id: pool.rewardId, qty: pool.rewardQty }]
    : [];
  const mailHats: string[] = pool.rewardKind === 'hat' && pool.rewardId ? [pool.rewardId] : [];
  const mailCostumes: string[] = pool.rewardKind === 'costume' && pool.rewardId ? [pool.rewardId] : [];
  const mailBoatSkins: string[] = pool.rewardKind === 'boatSkin' && pool.rewardId ? [pool.rewardId] : [];
  const hasInGameReward = pool.gold > 0 || pool.rewardKind !== 'none';
  const mailTitle = (pool.mailTitle?.trim() || `[이벤트 당첨] ${event.title}`).trim();
  const mailBody = resolveEventMailBody(event, pool.mailBody?.trim() || undefined, hasInGameReward);

  const sent = await sendMails(tx, {
    title: mailTitle,
    body: mailBody,
    recipients: [{
      userId: uid,
      gold: pool.gold,
      items: mailItems,
      ...(mailHats.length > 0 ? { hats: mailHats } : {}),
      costumes: mailCostumes,
      boatSkins: mailBoatSkins,
    }],
  }, nowISO);

  let mailId: number | null = null;
  if (sent > 0) {
    const { rows: mailRows } = await tx.execute<{ id: number | string }>(sql`select id
      from public.mails
      where user_id = ${uid}::uuid and title = ${mailTitle} and created_at = ${at(nowISO)}
      order by id desc
      limit 1`);
    mailId = mailRows[0] ? Number(mailRows[0].id) : null;
  }

  const { rows: drawRows } = await tx.execute<{ id: number | string }>(sql`insert into public.event_draws (
      event_id, user_id, reward_kind, reward_id, reward_qty, gold, reward_pin, reward_expires_at, mail_id, seed, drawn_by, created_at
    )
    values (
      ${event.id},
      ${uid}::uuid,
      ${pool.rewardKind},
      ${pool.rewardId},
      ${pool.rewardQty},
      ${pool.gold},
      null,
      null,
      ${mailId},
      ${seed},
      ${uid}::uuid,
      ${at(nowISO)}
    )
    returning id`);

  return {
    drawId: Number(drawRows[0].id),
    mailId,
    reward: {
      kind: pool.rewardKind,
      id: pool.rewardId,
      qty: pool.rewardQty,
      gold: pool.gold,
    },
  };
}

async function insertRevealRow(
  tx: Executor,
  params: {
    eventId: string;
    uid: string;
    outcome: EventRevealOutcome;
    rank: number | null;
    drawId: number | null;
    mailId: number | null;
    seed: string;
    reward: EventMyDrawReward | null;
    nowISO: string;
  },
): Promise<EventPersonalReveal> {
  const { rows } = await tx.execute<{ revealed_at: string }>(sql`insert into public.event_reveals (
      event_id, user_id, outcome, rank, draw_id, mail_id, seed, revealed_at
    )
    values (
      ${params.eventId},
      ${params.uid}::uuid,
      ${params.outcome},
      ${params.rank},
      ${params.drawId},
      ${params.mailId},
      ${params.seed},
      ${at(params.nowISO)}
    )
    returning ${isoOf('revealed_at')} as revealed_at`);
  return {
    outcome: params.outcome,
    rank: params.rank,
    reward: params.reward,
    mailId: params.mailId,
    revealedAt: rows[0]?.revealed_at ?? params.nowISO,
  };
}

/**
 * 종료된 라이브 이벤트의 본인 결과를 단일 트랜잭션(live_events FOR UPDATE)으로 멱등 개봉·직접 추첨한다.
 * saves_current.version을 건드리지 않아 게임 액션 낙관 락과 충돌하지 않는다.
 */
export async function revealEventResult(
  db: Executor,
  uid: string,
  isAnonymous: boolean,
  eventId: string,
  nowISO: string = new Date().toISOString(),
): Promise<EventRevealResult> {
  if (isAnonymous) return { ok: false, reason: 'account-only' };

  const { rows: restrictRows } = await db.execute<{ restricted: boolean }>(sql`select coalesce(restricted, false) as restricted
    from public.saves_current
    where user_id = ${uid}::uuid`);
  if (restrictRows[0]?.restricted) return { ok: false, reason: 'restricted' };

  return inTransaction(db, async tx => {
    const { rows: evRows } = await tx.execute<RawLiveEventRow>(sql`select ${EVENT_COLS}
      from public.live_events
      where id = ${eventId}
      for update`);
    const evRaw = evRows[0];
    if (!evRaw || !evRaw.active) return { ok: false, reason: 'not-found' };

    const event = toSummary(evRaw);
    const nowMs = Date.parse(nowISO);
    const endMs = Date.parse(event.endsAt);
    if (!Number.isFinite(nowMs) || !Number.isFinite(endMs) || nowMs < endMs) {
      return { ok: false, reason: 'event-not-ended' };
    }

    const { rows: existingRevealRows } = await tx.execute<RawPersonalRevealRow>(sql`select
        r.outcome,
        r.rank,
        r.mail_id,
        ${isoOf('r.revealed_at')} as revealed_at,
        d.reward_kind,
        d.reward_id,
        d.reward_qty,
        d.gold
      from public.event_reveals r
      left join public.event_draws d on d.id = r.draw_id
      where r.event_id = ${eventId} and r.user_id = ${uid}::uuid`);
    if (existingRevealRows[0]) {
      return { ok: true, reveal: toPersonalReveal(existingRevealRows[0]), notifyMail: false };
    }

    if (nowMs >= endMs + REVEAL_WINDOW_MS) {
      return { ok: false, reason: 'reveal-expired' };
    }

    const drawPool = extractDrawPool(event.config);
    const { rows: drawCheckRows } = await tx.execute<{
      emitted_count: number;
      has_non_self_draw: boolean;
      revealed_count: number;
      my_draw: {
        id: number;
        reward_kind: EventDrawRewardKind;
        reward_id: string | null;
        reward_qty: number;
        gold: number;
        mail_id: number | null;
        seed: string;
      } | null;
    }>(sql`select
        (select count(*)::int from public.event_draws where event_id = ${eventId}) as emitted_count,
        coalesce((select bool_or(drawn_by is distinct from user_id) from public.event_draws where event_id = ${eventId}), false) as has_non_self_draw,
        (select count(*)::int from public.event_reveals where event_id = ${eventId}) as revealed_count,
        (select row_to_json(d) from (
          select id, reward_kind, reward_id, reward_qty, gold, mail_id, seed
          from public.event_draws
          where event_id = ${eventId} and user_id = ${uid}::uuid
          order by id asc
          limit 1
        ) d) as my_draw`);
    const drawCheck = drawCheckRows[0];
    const emittedCount = Number(drawCheck?.emitted_count ?? 0);
    const drawMeta: EventDrawMeta | undefined = emittedCount > 0
      ? {
          emittedCount,
          drawnAt: null,
          hasNonSelfDraw: Boolean(drawCheck?.has_non_self_draw),
        }
      : undefined;
    const revealedCount = Number(drawCheck?.revealed_count ?? 0);
    const myDraw = drawCheck?.my_draw ?? null;
    const legacyPreDrawn = isLegacyPreDrawnEvent(event, drawMeta, revealedCount);

    if (event.kind === 'trio') {
      const { rows: trioMine } = await tx.execute<{ completed: boolean }>(sql`select (completed_at is not null) as completed
        from public.event_trio_progress
        where event_id = ${eventId} and user_id = ${uid}::uuid`);
      const completed = Boolean(trioMine[0]?.completed);
      if (!completed && !myDraw) return { ok: false, reason: 'not-eligible' };

      if (legacyPreDrawn) {
        if (myDraw) {
          const reward: EventMyDrawReward = {
            kind: myDraw.reward_kind,
            id: myDraw.reward_id ?? null,
            qty: Number(myDraw.reward_qty ?? 0),
            gold: Number(myDraw.gold ?? 0),
          };
          const reveal = await insertRevealRow(tx, {
            eventId,
            uid,
            outcome: 'won',
            rank: null,
            drawId: Number(myDraw.id),
            mailId: myDraw.mail_id === null ? null : Number(myDraw.mail_id),
            seed: myDraw.seed ?? '',
            reward,
            nowISO,
          });
          return { ok: true, reveal, notifyMail: false };
        }
        const reveal = await insertRevealRow(tx, {
          eventId,
          uid,
          outcome: 'missed',
          rank: null,
          drawId: null,
          mailId: null,
          seed: '',
          reward: null,
          nowISO,
        });
        return { ok: true, reveal, notifyMail: false };
      }

      if (!drawPool) return { ok: false, reason: 'pool-not-configured' };

      const { rows: countRows } = await tx.execute<{ n_total: number; n_pulled: number; w_won: number }>(sql`select
          (select count(*)::int
           from public.event_trio_progress p
           join auth.users u on u.id = p.user_id and not u.is_anonymous
           left join public.saves_current sc on sc.user_id = p.user_id
           where p.event_id = ${eventId}
             and p.completed_at is not null
             and not coalesce(sc.restricted, false)) as n_total,
          (select count(*)::int
           from public.event_reveals r
           join public.event_trio_progress p on p.event_id = r.event_id and p.user_id = r.user_id and p.completed_at is not null
           join auth.users u on u.id = r.user_id and not u.is_anonymous
           left join public.saves_current sc on sc.user_id = r.user_id
           where r.event_id = ${eventId}
             and not coalesce(sc.restricted, false)) as n_pulled,
          (select count(*)::int
           from public.event_draws d
           where d.event_id = ${eventId}) as w_won`);
      const nTotal = Number(countRows[0]?.n_total ?? 0);
      const nPulled = Number(countRows[0]?.n_pulled ?? 0);
      const wWon = Number(countRows[0]?.w_won ?? 0);
      const wTarget = Math.min(drawPool.winnerCount, nTotal);
      const nRem = Math.max(1, nTotal - nPulled);
      const wRem = Math.max(0, wTarget - wWon);
      const { won, seed } = drawHypergeometric(wRem, nRem);

      if (won) {
        const emitted = await emitWinnerDrawAndMail(tx, event, uid, drawPool, seed, nowISO);
        const reveal = await insertRevealRow(tx, {
          eventId,
          uid,
          outcome: 'won',
          rank: null,
          drawId: emitted.drawId,
          mailId: emitted.mailId,
          seed,
          reward: emitted.reward,
          nowISO,
        });
        return { ok: true, reveal, notifyMail: emitted.mailId !== null };
      }

      const reveal = await insertRevealRow(tx, {
        eventId,
        uid,
        outcome: 'missed',
        rank: null,
        drawId: null,
        mailId: null,
        seed,
        reward: null,
        nowISO,
      });
      return { ok: true, reveal, notifyMail: false };
    }

    if (event.kind === 'championship') {
      const { rows: champMineRows } = await tx.execute<{
        score: number;
        catches: number;
        updated_at: string;
      }>(sql`select score, catches, ${isoOf('updated_at')} as updated_at
        from public.event_championship_scores
        where event_id = ${eventId} and user_id = ${uid}::uuid`);
      const champMine = champMineRows[0];
      const participated = Boolean(champMine && (Number(champMine.catches) >= 1 || Number(champMine.score) > 0));
      if (!participated && !myDraw) return { ok: false, reason: 'not-eligible' };

      let myRank: number | null = null;
      if (participated && champMine) {
        const { rows: rankRows } = await tx.execute<{ my_rank: number }>(sql`select
            1 + count(*)::int as my_rank
          from public.event_championship_scores s
          join auth.users u on u.id = s.user_id and not u.is_anonymous
          left join public.saves_current sc on sc.user_id = s.user_id
          where s.event_id = ${eventId}
            and (s.score > 0 or s.catches >= 1)
            and not coalesce(sc.restricted, false)
            and (
              s.score > ${Number(champMine.score)}::int
              or (s.score = ${Number(champMine.score)}::int and s.updated_at < ${at(champMine.updated_at)})
              or (s.score = ${Number(champMine.score)}::int and s.updated_at = ${at(champMine.updated_at)} and s.user_id < ${uid}::uuid)
            )`);
        myRank = Number(rankRows[0]?.my_rank ?? 1);
      }

      if (legacyPreDrawn && myDraw) {
        const reward: EventMyDrawReward = {
          kind: myDraw.reward_kind,
          id: myDraw.reward_id ?? null,
          qty: Number(myDraw.reward_qty ?? 0),
          gold: Number(myDraw.gold ?? 0),
        };
        const reveal = await insertRevealRow(tx, {
          eventId,
          uid,
          outcome: 'won',
          rank: myRank,
          drawId: Number(myDraw.id),
          mailId: myDraw.mail_id === null ? null : Number(myDraw.mail_id),
          seed: myDraw.seed ?? '',
          reward,
          nowISO,
        });
        return { ok: true, reveal, notifyMail: false };
      }

      if (myRank === 1 && drawPool && (drawPool.gold > 0 || drawPool.rewardKind !== 'none') && !myDraw) {
        const seed = randomBytes(8).toString('hex');
        const emitted = await emitWinnerDrawAndMail(tx, event, uid, drawPool, seed, nowISO);
        const reveal = await insertRevealRow(tx, {
          eventId,
          uid,
          outcome: 'ranked',
          rank: 1,
          drawId: emitted.drawId,
          mailId: emitted.mailId,
          seed,
          reward: emitted.reward,
          nowISO,
        });
        return { ok: true, reveal, notifyMail: emitted.mailId !== null };
      }

      const reveal = await insertRevealRow(tx, {
        eventId,
        uid,
        outcome: 'ranked',
        rank: myRank,
        drawId: null,
        mailId: null,
        seed: '',
        reward: null,
        nowISO,
      });
      return { ok: true, reveal, notifyMail: false };
    }

    // event.kind === 'draw'
    const allDays = eventDaysInRange(event.startsAt, event.endsAt, event.config);
    const rankings = await computeLuckScoresLightweight(tx, allDays);
    const myIndex = rankings.findIndex(r => r.userId === uid);
    const mine = myIndex >= 0 ? rankings[myIndex] : null;
    if ((!mine || mine.attendedDays < 1) && !myDraw) {
      return { ok: false, reason: 'not-eligible' };
    }

    const topScore = rankings[0]?.totalScore ?? 0;
    const topDays = rankings[0]?.attendedDays ?? 0;
    const topGroup = rankings.filter(r => r.totalScore === topScore && r.attendedDays === topDays);
    const inTopGroup = Boolean(mine && mine.totalScore === topScore && mine.attendedDays === topDays);
    const myRank = inTopGroup ? 1 : (myIndex >= 0 ? myIndex + 1 : null);

    if (legacyPreDrawn) {
      if (myDraw) {
        const reward: EventMyDrawReward = {
          kind: myDraw.reward_kind,
          id: myDraw.reward_id ?? null,
          qty: Number(myDraw.reward_qty ?? 0),
          gold: Number(myDraw.gold ?? 0),
        };
        const reveal = await insertRevealRow(tx, {
          eventId,
          uid,
          outcome: 'won',
          rank: myRank,
          drawId: Number(myDraw.id),
          mailId: myDraw.mail_id === null ? null : Number(myDraw.mail_id),
          seed: myDraw.seed ?? '',
          reward,
          nowISO,
        });
        return { ok: true, reveal, notifyMail: false };
      }
      if (!inTopGroup) {
        const reveal = await insertRevealRow(tx, {
          eventId,
          uid,
          outcome: 'ranked',
          rank: myRank,
          drawId: null,
          mailId: null,
          seed: '',
          reward: null,
          nowISO,
        });
        return { ok: true, reveal, notifyMail: false };
      }
      const reveal = await insertRevealRow(tx, {
        eventId,
        uid,
        outcome: 'missed',
        rank: 1,
        drawId: null,
        mailId: null,
        seed: '',
        reward: null,
        nowISO,
      });
      return { ok: true, reveal, notifyMail: false };
    }

    if (!inTopGroup) {
      const reveal = await insertRevealRow(tx, {
        eventId,
        uid,
        outcome: 'ranked',
        rank: myRank,
        drawId: null,
        mailId: null,
        seed: '',
        reward: null,
        nowISO,
      });
      return { ok: true, reveal, notifyMail: false };
    }

    const effectivePool: LiveEventDrawPoolConfig = drawPool ?? {
      winnerCount: 1,
      rewardKind: 'none',
      rewardId: null,
      rewardQty: 0,
      gold: 0,
    };
    const topGroupIds = topGroup.map(r => r.userId);
    const { rows: countRows } = await tx.execute<{ n_pulled: number; w_won: number }>(sql`select
        (select count(*)::int
         from public.event_reveals r
         where r.event_id = ${eventId}
           and r.user_id = any(${uuidArray(topGroupIds)})) as n_pulled,
        (select count(*)::int
         from public.event_draws d
         where d.event_id = ${eventId}) as w_won`);
    const nPulled = Number(countRows[0]?.n_pulled ?? 0);
    const wWon = Number(countRows[0]?.w_won ?? 0);
    const wTarget = Math.min(effectivePool.winnerCount, topGroup.length);
    const nRem = Math.max(1, topGroup.length - nPulled);
    const wRem = Math.max(0, wTarget - wWon);
    const { won, seed } = drawHypergeometric(wRem, nRem);

    if (won) {
      const emitted = await emitWinnerDrawAndMail(tx, event, uid, effectivePool, seed, nowISO);
      const reveal = await insertRevealRow(tx, {
        eventId,
        uid,
        outcome: 'won',
        rank: 1,
        drawId: emitted.drawId,
        mailId: emitted.mailId,
        seed,
        reward: emitted.reward,
        nowISO,
      });
      return { ok: true, reveal, notifyMail: emitted.mailId !== null };
    }

    const reveal = await insertRevealRow(tx, {
      eventId,
      uid,
      outcome: 'missed',
      rank: 1,
      drawId: null,
      mailId: null,
      seed,
      reward: null,
      nowISO,
    });
    return { ok: true, reveal, notifyMail: false };
  });
}

/** 계정 정리에서 사용자의 라이브 이벤트 진행·점수·개봉·당첨 이력을 모두 지운다 */
export async function deleteUserEventRows(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.event_reveals where user_id = ${uid}::uuid`);
  await db.execute(sql`delete from public.event_trio_progress where user_id = ${uid}::uuid`);
  await db.execute(sql`delete from public.event_championship_scores where user_id = ${uid}::uuid`);
  await db.execute(sql`delete from public.event_draws where user_id = ${uid}::uuid`);
}

// ---------- 관리자 라이브 이벤트 CRUD 및 추첨 ----------

export interface EventCreateDraft {
  id: string;
  kind: LiveEventKind;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  config: Record<string, unknown>;
}

export interface EventUpdateDraft {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  config: Record<string, unknown>;
}

function validTrioConfigTargets(raw: unknown): boolean {
  if (raw === undefined) return true;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 5) return false;
  const seen = new Set<string>();
  for (const el of raw) {
    if (typeof el !== 'object' || el === null) return false;
    const { fishId, form } = el as { fishId?: unknown; form?: unknown };
    if (typeof fishId !== 'string' || fishById(fishId) === undefined) return false;
    if (form !== 'normal' && form !== 'variant') return false;
    const key = `${fishId}:${form}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(v => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

async function hasChampionshipOverlap(
  db: Executor,
  excludeId: string,
  startsAt: string,
  endsAt: string,
): Promise<boolean> {
  const { rows } = await db.execute<{ id: string }>(sql`select id
    from public.live_events
    where kind = 'championship'
      and active = true
      and id <> ${excludeId}
      and starts_at < ${at(endsAt)}
      and ends_at > ${at(startsAt)}
    limit 1`);
  return rows.length > 0;
}

function parseIso(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function mergeValidatedDrawPool(
  baseConfig: Record<string, unknown>,
  topLevelDrawPool: unknown,
  hasTopLevelDrawPool: boolean,
): Record<string, unknown> | null {
  const nextConfig: Record<string, unknown> = { ...baseConfig };
  const rawPool = hasTopLevelDrawPool ? topLevelDrawPool : baseConfig.drawPool;
  const hasPool = hasTopLevelDrawPool || Object.hasOwn(baseConfig, 'drawPool');
  if (!hasPool || rawPool === undefined || rawPool === null) {
    delete nextConfig.drawPool;
    return nextConfig;
  }
  const parsed = parseDrawPool(rawPool);
  if (!parsed) return null;
  nextConfig.drawPool = parsed;
  return nextConfig;
}

export function parseEventCreateDraft(raw: unknown): EventCreateDraft | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.id !== 'string' || !EVENT_ID_PATTERN.test(b.id.trim())) return null;
  if (b.kind !== 'trio' && b.kind !== 'championship' && b.kind !== 'draw') return null;
  if (typeof b.title !== 'string') return null;
  const title = b.title.trim();
  if (title.length === 0 || title.length > EVENT_TITLE_MAX) return null;
  if (typeof b.description !== 'string' || b.description.length > EVENT_DESC_MAX) return null;
  const startsAt = parseIso(b.startsAt);
  const endsAt = parseIso(b.endsAt);
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) return null;
  const active = b.active === undefined ? true : b.active;
  if (typeof active !== 'boolean') return null;
  const rawConfig = b.config === undefined ? {} : b.config;
  if (typeof rawConfig !== 'object' || rawConfig === null || Array.isArray(rawConfig)) return null;
  const baseConfig = rawConfig as Record<string, unknown>;
  if (b.kind === 'trio' && !validTrioConfigTargets(baseConfig.targets)) return null;
  const config = mergeValidatedDrawPool(baseConfig, b.drawPool, Object.hasOwn(b, 'drawPool'));
  if (!config) return null;
  return {
    id: b.id.trim(),
    kind: b.kind,
    title,
    description: b.description.trim(),
    startsAt,
    endsAt,
    active,
    config,
  };
}

export function parseEventUpdateDraft(raw: unknown): EventUpdateDraft | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.id !== 'string' || !EVENT_ID_PATTERN.test(b.id.trim())) return null;
  if (typeof b.title !== 'string') return null;
  const title = b.title.trim();
  if (title.length === 0 || title.length > EVENT_TITLE_MAX) return null;
  if (typeof b.description !== 'string' || b.description.length > EVENT_DESC_MAX) return null;
  const startsAt = parseIso(b.startsAt);
  const endsAt = parseIso(b.endsAt);
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) return null;
  if (typeof b.active !== 'boolean') return null;
  if (typeof b.config !== 'object' || b.config === null || Array.isArray(b.config)) return null;
  const baseConfig = b.config as Record<string, unknown>;
  if (!validTrioConfigTargets(baseConfig.targets)) return null;
  const config = mergeValidatedDrawPool(baseConfig, b.drawPool, Object.hasOwn(b, 'drawPool'));
  if (!config) return null;
  return {
    id: b.id.trim(),
    title,
    description: b.description.trim(),
    startsAt,
    endsAt,
    active: b.active,
    config,
  };
}

/** 관리자용 이벤트 목록의 실시간 당첨 배출·개봉·적격 참여자 현황을 일괄 계산한다 */
async function buildEventEmissionMap(
  db: Executor,
  events: readonly LiveEventSummary[],
  nowISO: string,
): Promise<Map<string, AdminLiveEventEmissionSummary>> {
  const out = new Map<string, AdminLiveEventEmissionSummary>();
  if (events.length === 0) return out;

  const eventIds = events.map(e => e.id);
  const trioIds = events.filter(e => e.kind === 'trio').map(e => e.id);
  const champIds = events.filter(e => e.kind === 'championship').map(e => e.id);
  const drawEvents = events.filter(e => e.kind === 'draw');

  const [drawMetaMap, revealCountMap, trioEligibleRes, champEligibleRes, drawEligibleList] = await Promise.all([
    loadEventDrawMetaMap(db, eventIds),
    loadEventRevealCountsMap(db, eventIds),
    trioIds.length > 0
      ? db.execute<{ event_id: string; count: number }>(sql`select p.event_id, count(*)::int as count
          from public.event_trio_progress p
          join auth.users u on u.id = p.user_id and not u.is_anonymous
          left join public.saves_current sc on sc.user_id = p.user_id
          where p.event_id = any(${textArray(trioIds)})
            and p.completed_at is not null
            and not coalesce(sc.restricted, false)
          group by p.event_id`)
      : Promise.resolve({ rows: [] as Array<{ event_id: string; count: number }> }),
    champIds.length > 0
      ? db.execute<{ event_id: string; count: number }>(sql`select s.event_id, count(*)::int as count
          from public.event_championship_scores s
          join auth.users u on u.id = s.user_id and not u.is_anonymous
          left join public.saves_current sc on sc.user_id = s.user_id
          where s.event_id = any(${textArray(champIds)})
            and (s.score > 0 or s.catches >= 1)
            and not coalesce(sc.restricted, false)
          group by s.event_id`)
      : Promise.resolve({ rows: [] as Array<{ event_id: string; count: number }> }),
    Promise.all(drawEvents.map(async ev => {
      const days = eventDaysInRange(ev.startsAt, ev.endsAt, ev.config);
      if (days.length === 0) return { eventId: ev.id, count: 0 };
      const { rows } = await db.execute<{ count: number }>(sql`select count(distinct df.user_id)::int as count
        from public.daily_fortunes df
        join auth.users u on u.id = df.user_id and not u.is_anonymous
        left join public.saves_current sc on sc.user_id = df.user_id
        where df.day = any(${textArray(days)})
          and not coalesce(sc.restricted, false)`);
      return { eventId: ev.id, count: Number(rows[0]?.count ?? 0) };
    })),
  ]);

  const eligibleMap = new Map<string, number>();
  for (const r of trioEligibleRes.rows) eligibleMap.set(r.event_id, Number(r.count));
  for (const r of champEligibleRes.rows) eligibleMap.set(r.event_id, Number(r.count));
  for (const r of drawEligibleList) eligibleMap.set(r.eventId, r.count);

  const nowMs = Date.parse(nowISO);
  for (const ev of events) {
    const drawPool = extractDrawPool(ev.config);
    const drawMeta = drawMetaMap.get(ev.id);
    const emittedCount = drawMeta?.emittedCount ?? 0;
    const revealedCount = revealCountMap.get(ev.id) ?? 0;
    const eligibleCount = eligibleMap.get(ev.id) ?? 0;
    const endMs = Date.parse(ev.endsAt);
    const expired = Number.isFinite(nowMs) && Number.isFinite(endMs) && nowMs >= endMs + REVEAL_WINDOW_MS;
    const legacyPreDrawn = isLegacyPreDrawnEvent(ev, drawMeta, revealedCount);
    const targetCount = drawPool
      ? drawPool.winnerCount
      : legacyPreDrawn
        ? emittedCount
        : ev.kind === 'draw'
          ? 1
          : null;
    out.set(ev.id, {
      emittedCount,
      targetCount,
      revealedCount,
      eligibleCount,
      expired,
      legacyPreDrawn,
    });
  }
  return out;
}

/** 관리자용 라이브 이벤트 전체 목록과 실시간 배출 현황을 조회한다 */
export async function listAdminEvents(
  db: Executor,
  nowISO: string = new Date().toISOString(),
): Promise<AdminLiveEventRow[]> {
  const { rows } = await db.execute<RawLiveEventRow>(sql`select ${EVENT_COLS}
    from public.live_events
    order by created_at desc, id asc`);
  const summaries = rows.map(toSummary);
  const emissionMap = await buildEventEmissionMap(db, summaries, nowISO);
  return rows.map(r => toAdminRow(r, emissionMap.get(r.id)));
}

/** 관리자용 라이브 이벤트를 생성한다. 이미 있는 id면 'duplicate', 선수권 활성 기간 중복이면 'championship-overlap'이다 */
export async function createAdminEvent(
  db: Executor,
  input: EventCreateDraft,
  now: Date = new Date(),
): Promise<AdminLiveEventRow | 'duplicate' | 'championship-overlap'> {
  return inTransaction(db, async tx => {
    if (input.kind === 'championship' && input.active) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('live_events:championship'))`);
      if (await hasChampionshipOverlap(tx, input.id, input.startsAt, input.endsAt)) {
        return 'championship-overlap';
      }
    }
    const nowSql = at(now.toISOString());
    const { rows } = await tx.execute<RawLiveEventRow>(sql`insert into public.live_events
        (id, kind, title, description, starts_at, ends_at, active, config, created_at, updated_at)
      values (
        ${input.id},
        ${input.kind},
        ${input.title},
        ${input.description},
        ${at(input.startsAt)},
        ${at(input.endsAt)},
        ${input.active},
        ${JSON.stringify(input.config)}::jsonb,
        ${nowSql},
        ${nowSql}
      )
      on conflict (id) do nothing
      returning ${EVENT_COLS}`);
    return rows[0] ? toAdminRow(rows[0]) : 'duplicate';
  });
}

/** 관리자용 라이브 이벤트를 수정한다. 없으면 null, 추첨 완료 후 기간·설정 변경이면 'already-drawn', 선수권 기간 중복이면 'championship-overlap'이다 */
export async function updateAdminEvent(
  db: Executor,
  input: EventUpdateDraft,
  now: Date = new Date(),
): Promise<AdminLiveEventRow | 'already-drawn' | 'championship-overlap' | null> {
  return inTransaction(db, async tx => {
    if (input.active) {
      const { rows: kindRows } = await tx.execute<{ kind: LiveEventKind }>(sql`select kind
        from public.live_events
        where id = ${input.id}`);
      if (!kindRows[0]) return null;
      if (kindRows[0].kind === 'championship') {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('live_events:championship'))`);
      }
    }
    const { rows: existingRows } = await tx.execute<RawLiveEventRow>(sql`select ${EVENT_COLS}
      from public.live_events
      where id = ${input.id}
      for update`);
    const existingRaw = existingRows[0];
    if (!existingRaw) return null;
    const existing = toSummary(existingRaw);

    const startsChanged = Date.parse(existing.startsAt) !== Date.parse(input.startsAt);
    const endsChanged = Date.parse(existing.endsAt) !== Date.parse(input.endsAt);
    const configChanged = canonicalJson(existing.config) !== canonicalJson(input.config);
    if (startsChanged || endsChanged || configChanged) {
      const { rows: lockRows } = await tx.execute<{ locked: boolean }>(sql`select (
          exists(select 1 from public.event_draws where event_id = ${input.id})
          or exists(select 1 from public.event_reveals where event_id = ${input.id})
        ) as locked`);
      if (lockRows[0]?.locked) return 'already-drawn';
    }

    if (existing.kind === 'championship' && input.active) {
      if (await hasChampionshipOverlap(tx, input.id, input.startsAt, input.endsAt)) {
        return 'championship-overlap';
      }
    }

    const { rows } = await tx.execute<RawLiveEventRow>(sql`update public.live_events
      set
        title = ${input.title},
        description = ${input.description},
        starts_at = ${at(input.startsAt)},
        ends_at = ${at(input.endsAt)},
        active = ${input.active},
        config = ${JSON.stringify(input.config)}::jsonb,
        updated_at = ${at(now.toISOString())}
      where id = ${input.id}
      returning ${EVENT_COLS}`);
    return rows[0] ? toAdminRow(rows[0]) : null;
  });
}

/** 라이브 이벤트를 즉시 마감한다. 시작 전 예약 이벤트도 ends_at > starts_at 제약을 지키며 마감한다. 없으면 null이다 */
export async function endAdminEventNow(
  db: Executor,
  id: string,
  now: Date = new Date(),
): Promise<AdminLiveEventRow | null> {
  const nowSql = at(now.toISOString());
  const { rows } = await db.execute<RawLiveEventRow>(sql`update public.live_events
    set
      starts_at = least(starts_at, ${nowSql} - interval '1 millisecond'),
      ends_at = ${nowSql},
      updated_at = ${nowSql}
    where id = ${id}
    returning ${EVENT_COLS}`);
  return rows[0] ? toAdminRow(rows[0]) : null;
}

/** 라이브 이벤트를 삭제한다. 없으면 false다 */
export async function deleteAdminEvent(db: Executor, id: string): Promise<boolean> {
  const res = await db.execute(sql`delete from public.live_events where id = ${id}`);
  return (res.rowCount ?? 0) > 0;
}

type RawDrawRow = {
  id: number;
  event_id: string;
  user_id: string;
  nickname: string | null;
  reward_kind: EventDrawRewardKind;
  reward_id: string | null;
  reward_qty: number;
  gold: number;
  mail_id: number | null;
  seed: string;
  drawn_by: string | null;
  created_at: string;
};

const toAdminDrawRow = (r: RawDrawRow): AdminEventDrawRow => ({
  id: Number(r.id),
  eventId: r.event_id,
  userId: r.user_id,
  nickname: r.nickname,
  rewardKind: r.reward_kind,
  rewardId: r.reward_id,
  rewardQty: Number(r.reward_qty),
  gold: Number(r.gold),
  mailId: r.mail_id === null ? null : Number(r.mail_id),
  seed: r.seed ?? '',
  drawnBy: r.drawn_by ?? null,
  createdAt: r.created_at,
});

/** 특정 이벤트의 추첨·당첨 결과 목록을 조회한다 */
export async function listEventDraws(db: Executor, eventId: string): Promise<AdminEventDrawRow[]> {
  const { rows } = await db.execute<RawDrawRow>(sql`select
      d.id,
      d.event_id,
      d.user_id::text as user_id,
      p.nickname,
      d.reward_kind,
      d.reward_id,
      d.reward_qty,
      d.gold,
      d.mail_id,
      d.seed,
      d.drawn_by::text as drawn_by,
      ${isoOf('d.created_at')} as created_at
    from public.event_draws d
    left join public.profiles p on p.user_id = d.user_id
    where d.event_id = ${eventId}
    order by d.id asc`);
  return rows.map(toAdminDrawRow);
}

/** 특정 이벤트의 배출 당첨자 목록·실시간 배출 현황·종료 선수권 1~3위 입상자를 조회한다 */
export async function loadAdminEventDraws(
  db: Executor,
  eventId: string,
  nowISO: string = new Date().toISOString(),
): Promise<AdminLiveEventDrawsResponse> {
  const [evRes, draws] = await Promise.all([
    db.execute<RawLiveEventRow>(sql`select ${EVENT_COLS}
      from public.live_events
      where id = ${eventId}`),
    listEventDraws(db, eventId),
  ]);
  const evRaw = evRes.rows[0];
  if (!evRaw) return { draws, podiumWinners: [] };

  const event = toSummary(evRaw);
  const isEndedChamp = event.kind === 'championship' && Date.parse(nowISO) >= Date.parse(event.endsAt);
  const [emissionMap, podiumRes] = await Promise.all([
    buildEventEmissionMap(db, [event], nowISO),
    isEndedChamp
      ? db.execute<{ user_id: string; nickname: string | null; score: number }>(sql`select
          s.user_id::text as user_id,
          p.nickname,
          s.score
        from public.event_championship_scores s
        join auth.users u on u.id = s.user_id and not u.is_anonymous
        left join public.saves_current sc on sc.user_id = s.user_id
        left join public.profiles p on p.user_id = s.user_id
        where s.event_id = ${eventId}
          and (s.score > 0 or s.catches >= 1)
          and not coalesce(sc.restricted, false)
        order by s.score desc, s.updated_at asc, s.user_id asc
        limit 3`)
      : Promise.resolve({ rows: [] as Array<{ user_id: string; nickname: string | null; score: number }> }),
  ]);

  const podiumWinners: AdminChampionshipPodiumWinner[] = podiumRes.rows.map((r, idx) => ({
    rank: (idx + 1) as 1 | 2 | 3,
    userId: r.user_id,
    nickname: r.nickname?.trim() || '낚시꾼',
    score: Number(r.score),
  }));

  return {
    draws,
    emission: emissionMap.get(event.id),
    podiumWinners,
  };
}

function defaultEventMailBody(
  event: Pick<LiveEventSummary, 'title'>,
  hasInGameReward: boolean,
): string {
  return [
    `[${event.title}] 이벤트 당첨을 축하드립니다.`,
    hasInGameReward
      ? '우편함에 지급된 당첨 보상을 확인해 주세요.'
      : '추가 경품이 있는 이벤트는 운영자가 확인 후 별도 우편으로 보내드려요.',
  ].join('\n');
}

export function resolveEventMailBody(
  event: Pick<LiveEventSummary, 'title'>,
  customBody: string | undefined,
  hasInGameReward: boolean,
): string {
  if (customBody) return customBody;
  return defaultEventMailBody(event, hasInGameReward);
}

// ---------- 개발 샌드박스 전용 헬퍼 ----------

const DEV_EVENT_META: Readonly<Record<LiveEventKind, { id: string; title: string; description: string }>> = {
  trio: {
    id: 'qa-trio',
    title: '[QA] 삼총사를 낚아라',
    description: '개발 샌드박스 테스트 트리오 이벤트입니다.',
  },
  championship: {
    id: 'qa-championship',
    title: '[QA] 강태공 선수권 대회',
    description: '개발 샌드박스 테스트 선수권 이벤트입니다.',
  },
  draw: {
    id: 'qa-draw',
    title: '[QA] 천하제일 행운왕',
    description: '개발 샌드박스 테스트 행운왕 이벤트입니다.',
  },
};

const DEV_CHAMP_DUMMY_SCORES = [4_200, 2_800, 1_900, 950, 450] as const;
const DEV_DRAW_START_ISO = '2000-01-01T00:00:00.000Z';
const DEV_TRIO_DRAW_POOL: LiveEventDrawPoolConfig = {
  winnerCount: 1,
  rewardKind: 'gold',
  rewardId: null,
  rewardQty: 0,
  gold: 50_000,
};

async function clearQaEventRecords(tx: Executor, qaId: string): Promise<void> {
  await tx.execute(sql`delete from public.event_reveals where event_id = ${qaId}`);
  await tx.execute(sql`delete from public.event_trio_progress where event_id = ${qaId}`);
  await tx.execute(sql`delete from public.event_championship_scores where event_id = ${qaId}`);
  await tx.execute(sql`delete from public.event_draws where event_id = ${qaId}`);
  if (qaId === DEV_EVENT_META.draw.id) {
    await devClearDrawEventFortunes(tx);
  }
}

async function upsertDevEvent(tx: Executor, kind: LiveEventKind, nowISO: string): Promise<LiveEventSummary> {
  const meta = DEV_EVENT_META[kind];
  const nowMs = Date.parse(nowISO);
  const startsAt = kind === 'draw' ? DEV_DRAW_START_ISO : new Date(nowMs - DAY_MS).toISOString();
  const endsAt = new Date(nowMs + (kind === 'draw' ? 2 * DAY_MS : 7 * DAY_MS)).toISOString();
  const config = kind === 'draw'
    ? { days: [...DEV_DRAW_EVENT_DAYS] }
    : kind === 'trio'
      ? { drawPool: DEV_TRIO_DRAW_POOL }
      : {};
  const { rows } = await tx.execute<RawLiveEventRow>(sql`
    insert into public.live_events (id, kind, title, description, starts_at, ends_at, active, config, created_at, updated_at)
    values (
      ${meta.id},
      ${kind},
      ${meta.title},
      ${meta.description},
      ${at(startsAt)},
      ${at(endsAt)},
      true,
      ${JSON.stringify(config)}::jsonb,
      ${at(nowISO)},
      ${at(nowISO)}
    )
    on conflict (id) do update set
      title = excluded.title,
      description = excluded.description,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      active = true,
      config = excluded.config,
      updated_at = excluded.updated_at
    returning ${EVENT_COLS}`);
  return toSummaryAt(rows[0], nowMs);
}

/** 개발 샌드박스용 — 라이브 이벤트 생성·종료·진행/도감/랭커/운세 시딩·정리를 수행한다 */
export async function devManageEvent(
  withTransaction: Database['withTransaction'],
  uid: string,
  botIds: string[],
  kind: 'trio' | 'championship' | 'draw',
  action: 'create' | 'end' | 'seedAlmost' | 'seedComplete' | 'clear',
  nowISO: string,
  opts?: { reuseActive?: boolean },
): Promise<{ msg: string; eventId?: string }> {
  const nowMs = Date.parse(nowISO);
  const qaId = DEV_EVENT_META[kind].id;

  return withTransaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dev-event:${kind}`}))`);

    if (action === 'create') {
      if (opts?.reuseActive) {
        const active = await activeEventOfKind(tx, kind, nowISO);
        if (active) {
          return { msg: `진행 중인 ${kind} 이벤트를 재사용합니다.`, eventId: active.id };
        }
      }
      await tx.execute<RawLiveEventRow>(sql`
        select ${EVENT_COLS} from public.live_events where id = ${qaId} and kind = ${kind} for update`);
      await clearQaEventRecords(tx, qaId);
      const ev = await upsertDevEvent(tx, kind, nowISO);
      return { msg: `${kind} 테스트 이벤트를 생성·활성화했습니다.`, eventId: ev.id };
    }

    if (action === 'end') {
      const { rows } = await tx.execute<RawLiveEventRow>(sql`
        select ${EVENT_COLS} from public.live_events where id = ${qaId} and kind = ${kind} for update`);
      const existing = rows[0];
      if (!existing) {
        return { msg: `종료할 ${kind} 테스트 이벤트가 없습니다.` };
      }
      if (Date.parse(existing.ends_at) <= nowMs) {
        return { msg: `${kind} 테스트 이벤트는 이미 종료 상태입니다.`, eventId: qaId };
      }
      const endedAt = nowISO;
      await tx.execute(sql`update public.live_events
        set
          starts_at = least(starts_at, ${at(endedAt)} - interval '1 second'),
          ends_at = ${at(endedAt)},
          updated_at = ${at(nowISO)}
        where id = ${qaId} and kind = ${kind}`);

      await tx.execute(sql`update public.event_trio_progress
        set
          completed_at = case
            when completed_at is not null and completed_at >= ${at(endedAt)} then ${at(endedAt)} - interval '1 millisecond'
            else completed_at
          end,
          updated_at = case
            when updated_at >= ${at(endedAt)} then ${at(endedAt)} - interval '1 millisecond'
            else updated_at
          end
        where event_id = ${qaId}
          and (completed_at >= ${at(endedAt)} or updated_at >= ${at(endedAt)})`);

      const { rows: trioRows } = await tx.execute<{ user_id: string; counts: Record<string, unknown> | null }>(sql`
        select user_id::text as user_id, counts
        from public.event_trio_progress
        where event_id = ${qaId}`);
      for (const row of trioRows) {
        if (!row.counts || typeof row.counts !== 'object' || Array.isArray(row.counts)) continue;
        let mutated = false;
        const nextCounts: Record<string, unknown> = { ...row.counts };
        for (const [k, v] of Object.entries(nextCounts)) {
          if (k.endsWith(':at') && typeof v === 'number' && Number.isFinite(v) && v >= nowMs) {
            nextCounts[k] = nowMs - 1;
            mutated = true;
          }
        }
        if (mutated) {
          await tx.execute(sql`update public.event_trio_progress
            set counts = ${JSON.stringify(nextCounts)}::jsonb
            where event_id = ${qaId} and user_id = ${row.user_id}::uuid`);
        }
      }

      await tx.execute(sql`update public.event_championship_scores
        set updated_at = ${at(endedAt)} - interval '1 millisecond'
        where event_id = ${qaId} and updated_at >= ${at(endedAt)}`);

      return { msg: `${kind} 테스트 이벤트를 종료·정산 상태로 전환했습니다.`, eventId: qaId };
    }

    if (action === 'clear') {
      await clearQaEventRecords(tx, qaId);
      await tx.execute(sql`delete from public.live_events where id = ${qaId} and kind = ${kind}`);
      return { msg: `${kind} 테스트 이벤트와 진행 기록을 정리했습니다.` };
    }

    // seedAlmost | seedComplete
    const { rows: existingRows } = await tx.execute<RawLiveEventRow>(sql`
      select ${EVENT_COLS} from public.live_events where id = ${qaId} and kind = ${kind} for update`);
    const existing = existingRows[0];
    const isExistingActive = Boolean(
      existing
      && existing.active
      && Date.parse(existing.starts_at) <= nowMs
      && nowMs < Date.parse(existing.ends_at),
    );
    let event: LiveEventSummary;
    if (isExistingActive && existing) {
      let activeSummary = toSummaryAt(existing, nowMs);
      if (kind === 'draw') {
        const rawDays = activeSummary.config.days;
        const matchesDrawDays = Array.isArray(rawDays)
          && rawDays.length === DEV_DRAW_EVENT_DAYS.length
          && DEV_DRAW_EVENT_DAYS.every((d, i) => rawDays[i] === d);
        if (!matchesDrawDays) {
          const expandedConfig = { days: [...DEV_DRAW_EVENT_DAYS] };
          const { rows: updatedRows } = await tx.execute<RawLiveEventRow>(sql`
            update public.live_events
            set
              starts_at = least(starts_at, ${at(DEV_DRAW_START_ISO)}),
              config = ${JSON.stringify(expandedConfig)}::jsonb,
              updated_at = ${at(nowISO)}
            where id = ${qaId} and kind = ${kind}
            returning ${EVENT_COLS}`);
          activeSummary = toSummaryAt(updatedRows[0] ?? existing, nowMs);
        }
      } else if (kind === 'trio' && extractDrawPool(activeSummary.config) === null) {
        const nextConfig = { ...activeSummary.config, drawPool: DEV_TRIO_DRAW_POOL };
        const { rows: updatedRows } = await tx.execute<RawLiveEventRow>(sql`
          update public.live_events
          set
            config = ${JSON.stringify(nextConfig)}::jsonb,
            updated_at = ${at(nowISO)}
          where id = ${qaId} and kind = ${kind}
          returning ${EVENT_COLS}`);
        activeSummary = toSummaryAt(updatedRows[0] ?? existing, nowMs);
      }
      await tx.execute(sql`delete from public.event_reveals where event_id = ${qaId}`);
      await tx.execute(sql`delete from public.event_draws where event_id = ${qaId}`);
      event = activeSummary;
    } else {
      await clearQaEventRecords(tx, qaId);
      event = await upsertDevEvent(tx, kind, nowISO);
    }

    const complete = action === 'seedComplete';
    const startBoundMs = Date.parse(event.startsAt);
    const seedMs = Math.min(nowMs - 1, Math.max(startBoundMs, nowMs - 1_000));
    const seedISO = new Date(seedMs).toISOString();

    if (kind === 'trio') {
      const targets = trioTargetsOf(event.config);
      const selected = complete ? targets : targets.slice(0, Math.max(0, targets.length - 1));
      const counts: Record<string, number> = {};
      for (const t of selected) {
        const k = `${t.fishId}:${t.form}`;
        counts[k] = 1;
        counts[`${k}:at`] = seedMs;
      }
      const completedAtSql = complete ? at(seedISO) : sql`null::timestamptz`;
      await tx.execute(sql`
        insert into public.event_trio_progress (event_id, user_id, counts, completed_at, claimed_at, updated_at)
        values (${event.id}, ${uid}::uuid, ${JSON.stringify(counts)}::jsonb, ${completedAtSql}, null, ${at(seedISO)})
        on conflict (event_id, user_id) do update set
          counts = excluded.counts,
          completed_at = excluded.completed_at,
          claimed_at = null,
          updated_at = excluded.updated_at`);
      return {
        msg: complete ? '트리오 목표 3/3 완료 상태를 주입했습니다.' : '트리오 목표 2/3 진행 상태를 주입했습니다.',
        eventId: event.id,
      };
    }

    if (kind === 'championship') {
      const speciesList = complete ? EVENT_FISH : EVENT_FISH.slice(0, Math.max(1, EVENT_FISH.length - 1));
      const dex: Record<string, { normal: number; variant: number }> = {};
      for (const fish of speciesList) {
        dex[fish.id] = { normal: complete ? 2 : 1, variant: complete ? 1 : 0 };
      }
      const bestFish = speciesList[speciesList.length - 1];
      const myScore = complete ? 3_500 : 1_200;
      const myBestScore = complete ? bestFish.variant.score : bestFish.score;
      const myCatches = complete ? 35 : 16;
      const pendingGold = complete ? 45_000 : 15_000;
      const pendingFame = complete ? 1_400 : 480;

      await tx.execute(sql`
        insert into public.event_championship_scores (
          event_id, user_id, score, best_fish_id, best_fish_score, catches, dex, hats_granted, pending_gold, pending_fame, settled_at, updated_at
        )
        values (
          ${event.id},
          ${uid}::uuid,
          ${myScore},
          ${bestFish.id},
          ${myBestScore},
          ${myCatches},
          ${JSON.stringify(dex)}::jsonb,
          '[]'::jsonb,
          ${pendingGold},
          ${pendingFame},
          null,
          ${at(seedISO)}
        )
        on conflict (event_id, user_id) do update set
          score = excluded.score,
          best_fish_id = excluded.best_fish_id,
          best_fish_score = excluded.best_fish_score,
          catches = excluded.catches,
          dex = excluded.dex,
          pending_gold = excluded.pending_gold,
          pending_fame = excluded.pending_fame,
          settled_at = null,
          updated_at = excluded.updated_at`);

      const dummies = [...new Set(botIds.filter(id => id !== uid))].slice(0, DEV_CHAMP_DUMMY_SCORES.length);
      for (let i = 0; i < dummies.length; i++) {
        const botId = dummies[i];
        const botScore = DEV_CHAMP_DUMMY_SCORES[i];
        const botUpdated = new Date(Math.max(startBoundMs, seedMs - (dummies.length - i) * 1_000)).toISOString();
        const botDex = { [EVENT_FISH[0].id]: { normal: 3, variant: 0 } };
        await tx.execute(sql`
          insert into public.event_championship_scores (
            event_id, user_id, score, best_fish_id, best_fish_score, catches, dex, hats_granted, pending_gold, pending_fame, updated_at
          )
          values (
            ${event.id},
            ${botId}::uuid,
            ${botScore},
            ${EVENT_FISH[0].id},
            ${EVENT_FISH[0].score},
            ${10 + i * 3},
            ${JSON.stringify(botDex)}::jsonb,
            '[]'::jsonb,
            0,
            0,
            ${at(botUpdated)}
          )
          on conflict (event_id, user_id) do update set
            score = excluded.score,
            best_fish_id = excluded.best_fish_id,
            best_fish_score = excluded.best_fish_score,
            catches = excluded.catches,
            dex = excluded.dex,
            updated_at = excluded.updated_at`);
      }

      return {
        msg: complete
          ? '챔피언십 9/9 도감·점수·저금통 및 더미 랭커를 주입했습니다.'
          : '챔피언십 8/9 도감·점수·저금통 및 더미 랭커를 주입했습니다.',
        eventId: event.id,
      };
    }

    const seeded = await devSeedDrawEventFortunes(tx, uid, botIds, complete);
    return {
      msg: complete
        ? `행운왕 ${seeded.attendedDays}/${seeded.totalDays}일 만근·1위 및 더미 응모자를 주입했습니다.`
        : `행운왕 ${seeded.attendedDays}/${seeded.totalDays}일 출석 진행 및 더미 응모자를 주입했습니다.`,
      eventId: event.id,
    };
  });
}

/** 개발 샌드박스용 — 사용자의 라이브 이벤트 진행·점수·당첨 이력을 모두 지운다 */
export async function devClearUserEvents(db: Executor, uid: string): Promise<void> {
  await deleteUserEventRows(db, uid);
}
