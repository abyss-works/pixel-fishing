// 액션 처리에 필요한 읽기 — 표를 가리지 않고 읽기만 한다(쓰기는 표의 소유 모듈이 한다).
// 행은 Postgres JSON 직렬화로 받는다. 시각은 '2030-01-01T00:00:00+00:00' 형식의 문자열, bigint는 수다.
import { sql } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import { guildEnhanceRanksJson, guildRanksJson, guildTotal } from './guilds.js';
import type { GuildBonusId } from '../../src/game/rules/guild.js';
import { at, jsonParam, textArray } from './json.js';

export type StateRow = {
  data: unknown; version: number; gold: number; fame: number; boat: number; rod: number;
  restricted?: boolean | null; updated_at?: string | null;
  last_catch_at?: string | null; active_client?: string | null; active_client_at?: string | null;
};
export type InstanceRow = {
  uid: string; fish_id: string; form: string; size: number | null; caught_at: string | null;
  spot: string | null; judgment: string | null; slot: number | null; locked: boolean | null;
};
export type RecordRow = { fish_id: string; form: string; count: number; max_size: number | null; first_caught: string | null };
export interface BountyRows {
  clears: { kind: string; cleared_at: string }[];
  progress: { quest_id: string; progress: number; started_at: string }[];
  tickets: { quest_id: string; issued_at: string }[];
}

export interface ActionContext {
  nickname: string | null;
  row: StateRow | null;
  /** 개체·도감 — 읽지 않았으면 null */
  instances: InstanceRow[] | null;
  records: RecordRow[] | null;
  /** 수배 행 — 읽지 않았으면 null */
  bounty: BountyRows | null;
  /** 지금 속한 길드와 그 길드의 누적 기여도, 저장된 보너스별 단계·자유 강화 단계. 길드가 없거나 읽지 않았으면 null */
  guild: {
    id: string; total: number;
    ranks: Partial<Record<GuildBonusId, number>>;
    enhanceRanks: Partial<Record<GuildBonusId, number>>;
  } | null;
  /** 업적 카운터 누적(키 → 누적값). 행이 없으면 빈 객체다 */
  counters: Record<string, number>;
  /** 토벌한 네임드 의뢰 id 목록(bounty_clears의 kind='named' 행) */
  clearedNamed: string[];
}

const INSTANCE_COLS = sql`uid, fish_id, form, size, caught_at, spot, judgment, slot, locked`;
const RECORD_COLS = sql`fish_id, form, count, max_size, first_caught`;

/** 개체·도감 행을 JSON 배열로 읽는 하위 쿼리 */
export const instancesJson = (uid: string) =>
  sql`(select coalesce(json_agg(i), '[]') from (select ${INSTANCE_COLS} from public.fish_instances where user_id = ${uid}) i)`;
export const recordsJson = (uid: string) =>
  sql`(select coalesce(json_agg(r), '[]') from (select ${RECORD_COLS} from public.records where user_id = ${uid}) r)`;
export const stateJson = (uid: string) =>
  sql`(select row_to_json(c) from (select data, version, gold, fame, boat, rod, restricted, updated_at,
       last_catch_at, active_client, active_client_at
       from public.saves_current where user_id = ${uid}) c)`;
/** 업적 카운터 누적 — 사용자별, 키별 누적값. 행이 없으면 빈 객체 */
export const countersJson = (uid: string) =>
  sql`(select coalesce(json_object_agg(key, value), '{}') from public.achievement_counters where user_id = ${uid})`;
/** 토벌한 네임드 의뢰 id — bounty_clears에서 kind='named'인 행 전부 */
export const clearedNamedJson = (uid: string) =>
  sql`(select coalesce(json_agg(quest_id), '[]') from public.bounty_clears where user_id = ${uid} and kind = 'named')`;

/**
 * 프로필·저장 상태와, 필요하면 개체·도감·수배 행을 한 번에 읽는다.
 * skipDetailType: 개체·도감 없이 처리할 수 있는 액션인가. 저장 상태가 없거나 다음 버전이 스냅샷 경계면 그래도 읽는다.
 * guild: 소속 길드와 누적 기여도·보너스 단계(길드 보너스 효과·기여 기록)가 필요한 액션인가.
 */
export async function loadContext(db: Executor, uid: string, opts: {
  skipDetailType: boolean; snapshotEvery: number; bountyDayStart: string | null; guild?: boolean;
}): Promise<ActionContext> {
  const wantDetail = sql`not (${opts.skipDetailType} and exists (select 1 from public.saves_current
    where user_id = ${uid} and (version + 1) % ${opts.snapshotEvery} <> 0))`;
  const day = opts.bountyDayStart;
  const { rows } = await db.execute<{
    nickname: string | null; cur: StateRow | null; instances: InstanceRow[] | null; records: RecordRow[] | null;
    clears: BountyRows['clears'] | null; progress: BountyRows['progress'] | null; tickets: BountyRows['tickets'] | null;
    guild: ActionContext['guild']; counters: ActionContext['counters']; clearedNamed: ActionContext['clearedNamed'];
  }>(sql`select
    (select nickname from public.profiles where user_id = ${uid}) as nickname,
    ${stateJson(uid)} as cur,
    case when ${wantDetail} then ${instancesJson(uid)} end as instances,
    case when ${wantDetail} then ${recordsJson(uid)} end as records,
    case when ${day !== null} then (select coalesce(json_agg(c), '[]') from (select kind, cleared_at
      from public.bounty_clears where user_id = ${uid} and cleared_at >= ${at(day ?? '1970-01-01T00:00:00Z')}) c) end as clears,
    case when ${day !== null} then (select coalesce(json_agg(p), '[]') from (select quest_id, progress, started_at
      from public.bounty_progress where user_id = ${uid}) p) end as progress,
    case when ${day !== null} then (select coalesce(json_agg(t), '[]') from (select quest_id, issued_at
      from public.bounty_tickets where user_id = ${uid}) t) end as tickets,
    case when ${opts.guild === true} then (select json_build_object('id', m.guild_id::text, 'total', ${guildTotal(sql`m.guild_id`)},
      'ranks', ${guildRanksJson(sql`m.guild_id`)},
      'enhanceRanks', ${guildEnhanceRanksJson(sql`m.guild_id`, uid)})
      from public.guild_members m where m.user_id = ${uid} and m.left_at is null) end as guild,
    ${countersJson(uid)} as counters,
    ${clearedNamedJson(uid)} as "clearedNamed"`);
  const r = rows[0];
  return {
    nickname: r.nickname,
    row: r.cur,
    instances: r.instances,
    records: r.records,
    bounty: day !== null ? { clears: r.clears ?? [], progress: r.progress ?? [], tickets: r.tickets ?? [] } : null,
    guild: r.guild ? { ...r.guild, total: Number(r.guild.total) } : null,
    counters: r.counters,
    clearedNamed: r.clearedNamed,
  };
}

/** 사용자의 도감 기록 행 전부 — 개체를 건너뛴 처리에서 업적 재판정에 쓸 때 따로 읽는다 */
export async function loadRecords(db: Executor, uid: string): Promise<RecordRow[]> {
  const { rows } = await db.execute<{ records: RecordRow[] }>(sql`select ${recordsJson(uid)} as records`);
  return rows[0].records;
}

/** 정규화 이전 저장(구 saves)의 최신 본문 — 첫 액션 시딩의 원본 */
export async function latestLegacySave(db: Executor, uid: string): Promise<unknown> {
  const { rows } = await db.execute<{ data: unknown }>(sql`select data from public.saves
    where user_id = ${uid} order by updated_at desc limit 1`);
  return rows[0]?.data ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PrevAutoRow = { uid: string; fish_id: string; form: string; size: number | null; locked: boolean | null };

/** 캐치 판정용 — 잡힌 어종·폼의 도감 행과 가방(전시 제외) 개체 수.
 *  autoLock이 주어지면 같은 왕복 안에서 (1) 같은 어종·폼의 잠긴 가방 개체 최대 크기(null 크기는 -1)와
 *  (2) 직전 자동 잠금 개체(prevUid) 행을 함께 읽어 추가 DB 왕복 없이 토글식 자동 잠금을 판정한다 */
export async function catchLookup(
  db: Executor, uid: string, fishId: string, form: string,
  autoLock?: { prevUid: string | null },
): Promise<{
  dex: { count: number; max_size: number | null; first_caught: string | null } | null;
  bagCount: number;
  maxLockedSize: number | null;
  prevAuto: PrevAutoRow | null;
}> {
  const validPrevUid = autoLock?.prevUid && UUID_RE.test(autoLock.prevUid) ? autoLock.prevUid : null;
  const maxLockedSql = autoLock
    ? sql`(select max(coalesce(size, -1))::real from public.fish_instances
        where user_id = ${uid} and fish_id = ${fishId} and form = ${form} and slot is null and locked = true)`
    : sql`null::real`;
  const prevAutoSql = validPrevUid
    ? sql`(select row_to_json(p) from (select uid, fish_id, form, size, locked from public.fish_instances
        where user_id = ${uid} and uid = ${validPrevUid}::uuid and fish_id = ${fishId} and form = ${form} and slot is null) p)`
    : sql`null::json`;
  const { rows } = await db.execute<{
    dex: { count: number; max_size: number | null; first_caught: string | null } | null;
    bag: number;
    max_locked_size: number | null;
    prev_auto: PrevAutoRow | null;
  }>(sql`select
    (select row_to_json(d) from (select count, max_size, first_caught from public.records
      where user_id = ${uid} and fish_id = ${fishId} and form = ${form}) d) as dex,
    (select count(*)::int from public.fish_instances where user_id = ${uid} and slot is null) as bag,
    ${maxLockedSql} as max_locked_size,
    ${prevAutoSql} as prev_auto`);
  const r = rows[0];
  return {
    dex: r.dex,
    bagCount: r.bag,
    maxLockedSize: r.max_locked_size === null || r.max_locked_size === undefined ? null : Number(r.max_locked_size),
    prevAuto: r.prev_auto ?? null,
  };
}

/** 어종 천장 후보 가운데 일반 폼을 이미 가진 어종 — 후보가 있을 때만 부른다 */
export async function ownedNormalForms(db: Executor, uid: string, fishIds: readonly string[]): Promise<Set<string>> {
  const { rows } = await db.execute<{ fish_id: string }>(sql`select fish_id from public.records
    where user_id = ${uid} and form = 'normal' and count > 0 and fish_id = any(${textArray(fishIds)})`);
  return new Set(rows.map(r => r.fish_id));
}

export type VictimRow = { uid: string; fish_id: string; form: string; size: number | null };

/** 방생 순서의 개체 판매가 — 어종 x 폼 판매가표(게임 계층이 낸 행)를 조인하는 입력 */
export type EvictionPriceRow = { fishId: string; form: string; price: number };

/**
 * 가방이 가득 찼을 때의 방생 후보 — 묶음마다 잠기지 않은 가방 개체 중 가장 덜 특별한 1마리.
 * 첫 묶음은 등록되지 않은 어종(fish_id가 known에 없음), 나머지는 groups의 어종 목록 순서다.
 * 정렬은 판매가, 크기(null 먼저), uid 오름차순이다. 판매가는 prices(어종 x 폼)를 조인해 얻고,
 * 표에 없는 개체(삭제된 어종)의 판매가는 0이다.
 */
export async function evictionCandidates(db: Executor, uid: string, known: readonly string[],
  groups: readonly (readonly string[])[], prices: readonly EvictionPriceRow[]): Promise<(VictimRow | null)[]> {
  const priceTable = jsonParam(prices.map(p => ({ fish_id: p.fishId, form: p.form, price: p.price })));
  const pick = (g: number, filter: ReturnType<typeof sql>) => sql`(select ${g}::int as g, i.uid, i.fish_id, i.form, i.size
    from public.fish_instances i
    left join json_to_recordset(${priceTable}) as p(fish_id text, form text, price double precision)
      on p.fish_id = i.fish_id and p.form = i.form
    where i.user_id = ${uid} and i.slot is null and i.locked = false and ${filter}
    order by coalesce(p.price, 0) asc, i.size asc nulls first, i.uid asc limit 1)`;
  const parts = [
    pick(0, sql`i.fish_id <> all(${textArray(known)})`),
    ...groups.map((ids, i) => pick(i + 1, sql`i.fish_id = any(${textArray(ids)})`)),
  ];
  const { rows } = await db.execute<VictimRow & { g: number }>(sql.join(parts, sql` union all `));
  return parts.map((_, g) => {
    const row = rows.find(r => r.g === g);
    return row ? { uid: row.uid, fish_id: row.fish_id, form: row.form, size: row.size } : null;
  });
}
