// 현상금 표(bounty_accepts·bounty_clears·bounty_progress·bounty_tickets·bounty_licenses) 쓰기 소유 모듈.
// 액션 확정과 함께 쓰는 행은 핵심 쓰기에 들어가는 조각으로 만든다. 조각은 guard가 참일 때만 쓴다.
// bounty_licenses에는 서버의 쓰기 경로가 없고, 이 모듈에는 계정 정리의 삭제만 있다.
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import type { DebugTablePlan } from '../action.js';
import type { BountyKind, BountyQuest, BountyZone } from '../../src/game/content/bounties.js';
import { BOUNTIES, bountyById, bountyKindOf, isBountyKind, portOfZone } from '../../src/game/content/bounties.js';
import { gameDayStartISO, previousGameDayISO } from '../../src/game/rules/time.js';
import type {
  BountyClearSnapshot, BountyProgressSnapshot, BountyTicketSnapshot, DevBountySnapshot,
} from '../../src/game/rules/debug.js';
import { at, jsonParam, textArray } from './json.js';

/** 납품할 진행 행을 찾는 질의 — 액션 확정의 선행 조건(gate)이다 */
export function deliveryGate(uid: string, questId: string): SQL {
  return sql`select 1 from public.bounty_progress where user_id = ${uid} and quest_id = ${questId}`;
}

/** 납품 소비 조각 — 액션 확정 문장 안에서 진행 행을 지운다. 낙관 락을 통과한 요청만 지우고, 확정이 어긋나면 행이 남는다 */
export function consumeDeliveryFragment(guard: SQL, uid: string, questId: string): SQL {
  return sql`delete from public.bounty_progress where user_id = ${uid} and quest_id = ${questId} and ${guard}`;
}

/** 포기할 미완료 진행 행을 찾는 질의 — 수주 중이며 아직 목표 수량을 채우지 않은 행만 통과한다 */
export function abandonGate(uid: string, questId: string, dayStartISO?: string): SQL {
  const quest = bountyById(questId);
  if (!quest) return sql`select 1 where false`;
  const liveFilter = dayStartISO ? sql` and started_at >= ${at(dayStartISO)}` : sql``;
  return sql`select 1 from public.bounty_progress
    where user_id = ${uid} and quest_id = ${questId} and progress < ${quest.count}${liveFilter}`;
}

/** 진행 행이 목표 수량을 채워 완료 상태인지 확인한다 — 포기 경합 시 거부 사유 구분에 쓴다 */
export async function isQuestProgressComplete(
  db: Executor, uid: string, questId: string, count: number,
): Promise<boolean> {
  const { rows } = await db.execute<{ complete: boolean }>(sql`select exists (
    select 1 from public.bounty_progress
    where user_id = ${uid} and quest_id = ${questId} and progress >= ${count}
  ) as complete`);
  return rows[0].complete;
}

/** 의뢰 포기 조각 — 낙관 락과 미완료 조건(gate)을 통과한 요청만 진행 행과 해당 의뢰의 도전권을 지운다.
 *  수주 기록(bounty_accepts)은 이력이고 클리어 기록(bounty_clears)은 건드리지 않는다. */
export function abandonFragments(guard: SQL, uid: string, questId: string): SQL[] {
  return [
    sql`delete from public.bounty_progress where user_id = ${uid} and quest_id = ${questId} and ${guard}`,
    sql`delete from public.bounty_tickets where user_id = ${uid} and quest_id = ${questId} and ${guard}`,
  ];
}

/** 수주 — 수주 기록 행, 진행 행, 같은 의뢰의 묵은 도전권 삭제. 모두 서버 시각으로 쓴다.
 *  수주 기록은 이력일 뿐 하루 한도는 클리어 기록이 센다. 진행 행의 시작 시각이 만료의 기준이다.
 *  같은 의뢰의 행이 이미 남아 있으면 그것은 만료된 이전 수주의 잔재다(살아 있는 같은 갈래의 수주가 있으면
 *  리듀서가 거부한다). 진행도 0, 새 시작 시각으로 되돌리되 하루의 시작 이후에 수주해 살아 있는 행은 건드리지 않는다.
 *  묵은 도전권은 새 수주의 도전권이 아니므로 함께 지운다. */
export function acceptFragments(guard: SQL, uid: string, quest: BountyQuest, port: string, nowISO: string, dayStartISO: string): SQL[] {
  return [
    sql`insert into public.bounty_accepts (user_id, zone, port, quest_id, accepted_at)
      select ${uid}, ${quest.zone}, ${port}, ${quest.id}, ${at(nowISO)} where ${guard}`,
    sql`insert into public.bounty_progress (user_id, zone, quest_id, progress, started_at, updated_at)
      select ${uid}, ${quest.zone}, ${quest.id}, 0, ${at(nowISO)}, ${at(nowISO)} where ${guard}
      on conflict (user_id, quest_id) do update
        set progress = 0, started_at = excluded.started_at, updated_at = excluded.updated_at
        where bounty_progress.started_at < ${at(dayStartISO)} and bounty_progress.progress < ${quest.count}`,
    sql`delete from public.bounty_tickets where user_id = ${uid} and quest_id = ${quest.id} and ${guard}`,
  ];
}

/** 클리어 기록 — 보상을 받는 납품·토벌과 같은 확정 문장에서 쓴다. 하루 한도가 이 행의 수로 정해진다 */
export function clearFragment(guard: SQL, uid: string, quest: BountyQuest, nowISO: string): SQL {
  return sql`insert into public.bounty_clears (user_id, kind, quest_id, cleared_at)
    select ${uid}, ${bountyKindOf(quest)}, ${quest.id}, ${at(nowISO)} where ${guard}`;
}

/** 네임드 토벌 기록 일괄 추가 — 개발 도구 named.unlock용 */
export function namedClearInsertFragment(guard: SQL, uid: string, questIds: readonly string[], nowISO: string): SQL | null {
  if (questIds.length === 0) return null;
  return sql`insert into public.bounty_clears (user_id, kind, quest_id, cleared_at)
    select ${uid}, 'named', q, ${at(nowISO)} from unnest(${textArray(questIds)}) as q where ${guard}`;
}

/** 네임드 토벌 기록 선택 삭제 — 개발 도구 named.reset·dex.reset용 */
export function namedClearDeleteFragment(guard: SQL, uid: string, questIds: readonly string[]): SQL | null {
  if (questIds.length === 0) return null;
  return sql`delete from public.bounty_clears
    where user_id = ${uid} and kind = 'named' and quest_id = any(${textArray(questIds)}) and ${guard}`;
}

/** 네임드 토벌 기록 원자적 복원 — 기존 kind='named' 행을 지우고 스냅샷 목록으로 채운다 */
export function namedClearReplaceFragments(guard: SQL, uid: string, questIds: readonly string[], nowISO: string): SQL[] {
  const out: SQL[] = [
    sql`delete from public.bounty_clears where user_id = ${uid} and kind = 'named' and ${guard}`,
  ];
  const ins = namedClearInsertFragment(guard, uid, questIds, nowISO);
  if (ins) out.push(ins);
  return out;
}

/** 만료된 의뢰의 정리 — 진행 행과 도전권. 응답 뒤 후속 쓰기다(만료 판정은 읽을 때 끝나 있어 정리가 늦어도 판정은 같다).
 *  만료 조건을 SQL에도 그대로 걸어, 그 사이 새로 수주해 살아난 행은 지우지 않는다. */
export function expiredCleanup(uid: string, quests: readonly { id: string; count: number }[], dayStartISO: string): SQL[] {
  if (quests.length === 0) return [];
  const counts = jsonParam(quests.map(q => ({ quest_id: q.id, count: q.count })));
  const expired = sql`p.user_id = ${uid} and p.quest_id = q.quest_id
    and p.started_at < ${at(dayStartISO)} and p.progress < q.count`;
  return [
    sql`delete from public.bounty_tickets t
      using public.bounty_progress p, json_to_recordset(${counts}) as q(quest_id text, count int)
      where t.user_id = ${uid} and t.quest_id = p.quest_id and ${expired}`,
    sql`delete from public.bounty_progress p
      using json_to_recordset(${counts}) as q(quest_id text, count int)
      where ${expired}`,
  ];
}

/** 도전권 발급 — 의뢰당 1행이라 재조우면 발급 시각만 갱신된다 */
export function ticketFragment(guard: SQL, uid: string, questIds: readonly string[], nowISO: string): SQL | null {
  if (questIds.length === 0) return null;
  return sql`insert into public.bounty_tickets (user_id, quest_id, issued_at)
    select ${uid}, q, ${at(nowISO)} from unnest(${textArray(questIds)}) as q where ${guard}
    on conflict (user_id, quest_id) do update set issued_at = excluded.issued_at`;
}

/** 추정 포획 시각별 도전권 발급 조각 — 방치 일괄 소모에서 각 도전권의 만료 기준 시각을 보전한다 */
export function ticketRowsFragment(
  guard: SQL,
  uid: string,
  rows: readonly { questId: string; issuedAt: string }[],
): SQL | null {
  if (rows.length === 0) return null;
  const payload = rows.map(r => ({ quest_id: r.questId, issued_at: r.issuedAt }));
  return sql`insert into public.bounty_tickets (user_id, quest_id, issued_at)
    select ${uid}, x.quest_id, x.issued_at
    from json_to_recordset(${jsonParam(payload)}) as x(quest_id text, issued_at timestamptz)
    where ${guard}
    on conflict (user_id, quest_id) do update set issued_at = excluded.issued_at`;
}

/** 결투 결과 확정 — 성공·실패 모두 도전권 행을 지우고, 성공만 진행도를 1 올린다 */
export function challengeFragments(guard: SQL, uid: string, questId: string, success: boolean, nowISO: string): SQL[] {
  const out = [sql`delete from public.bounty_tickets where user_id = ${uid} and quest_id = ${questId} and ${guard}`];
  if (success) {
    out.push(sql`update public.bounty_progress set progress = progress + 1, updated_at = ${at(nowISO)}
      where user_id = ${uid} and quest_id = ${questId} and ${guard}`);
  }
  return out;
}

const DEBUG_TABLES = new Set(['bounty_tickets', 'bounty_clears', 'bounty_progress']);
const DEBUG_COLUMNS = new Set(['issued_at', 'cleared_at']);

/** 개발 도구 표 명령 — 본인 행에 대한 쓰기 계획을 조각으로 만든다 */
export function debugFragment(guard: SQL, uid: string, plan: DebugTablePlan): SQL {
  if (!DEBUG_TABLES.has(plan.table)) throw new Error(`debug table not allowed: ${plan.table}`);
  const table = sql.raw(`public.${plan.table}`);
  if (plan.op === 'update') {
    const sets = Object.entries(plan.values).map(([col, value]) => {
      if (!DEBUG_COLUMNS.has(col)) throw new Error(`debug column not allowed: ${col}`);
      return sql`${sql.raw(col)} = ${at(String(value))}`;
    });
    return sql`update ${table} set ${sql.join(sets, sql`, `)} where user_id = ${uid} and ${guard}`;
  }
  if (plan.since && !DEBUG_COLUMNS.has(plan.since.column)) throw new Error(`debug column not allowed: ${plan.since.column}`);
  if (plan.kind && !isBountyKind(plan.kind)) throw new Error(`debug kind not allowed: ${plan.kind}`);
  const since = plan.since ? sql` and ${sql.raw(plan.since.column)} >= ${at(plan.since.iso)}` : sql``;
  const kindSql = plan.kind ? sql` and kind = ${plan.kind}` : sql``;
  return sql`delete from ${table} where user_id = ${uid}${since}${kindSql} and ${guard}`;
}

/** 스냅샷 저장용 — 사용자의 수배 클리어·진행·도전권 행 전체를 원본 시각 그대로 읽는다 */
export async function readSnapshotBounty(db: Executor, uid: string): Promise<DevBountySnapshot> {
  const { rows } = await db.execute<{
    clears: { kind: BountyKind; quest_id: string; cleared_at: string }[];
    progress: { zone: BountyProgressSnapshot['zone']; quest_id: string; progress: number; started_at: string }[];
    tickets: { quest_id: string; issued_at: string }[];
  }>(sql`select
    (select coalesce(json_agg(c order by c.id), '[]') from (select id, kind, quest_id, cleared_at
      from public.bounty_clears where user_id = ${uid}) c) as clears,
    (select coalesce(json_agg(p), '[]') from (select zone, quest_id, progress, started_at
      from public.bounty_progress where user_id = ${uid}) p) as progress,
    (select coalesce(json_agg(t), '[]') from (select quest_id, issued_at
      from public.bounty_tickets where user_id = ${uid}) t) as tickets`);
  const r = rows[0];
  return {
    clears: r.clears.map((c): BountyClearSnapshot => ({
      kind: c.kind, questId: c.quest_id, clearedAt: c.cleared_at,
    })),
    progress: r.progress.map((p): BountyProgressSnapshot => ({
      zone: p.zone, questId: p.quest_id, progress: Number(p.progress), startedAt: p.started_at,
    })),
    tickets: r.tickets.map((t): BountyTicketSnapshot => ({
      questId: t.quest_id, issuedAt: t.issued_at,
    })),
  };
}

/** 스냅샷 복원용 — bounty_clears(일반/네임드 원본 시각 포함)·bounty_progress·bounty_tickets를 원자적으로 교체한다 */
export function bountyRestoreFragments(guard: SQL, uid: string, bounty: DevBountySnapshot): SQL[] {
  const out: SQL[] = [
    sql`delete from public.bounty_clears where user_id = ${uid} and ${guard}`,
    sql`delete from public.bounty_progress where user_id = ${uid} and ${guard}`,
    sql`delete from public.bounty_tickets where user_id = ${uid} and ${guard}`,
  ];
  if (bounty.clears.length > 0) {
    const clearRows = bounty.clears.map(c => ({ kind: c.kind, quest_id: c.questId, cleared_at: c.clearedAt }));
    out.push(sql`insert into public.bounty_clears (user_id, kind, quest_id, cleared_at)
      select ${uid}, kind, quest_id, cleared_at
      from json_to_recordset(${jsonParam(clearRows)}) as x(kind text, quest_id text, cleared_at timestamptz)
      where ${guard}`);
  }
  if (bounty.progress.length > 0) {
    const progressRows = bounty.progress.map(p => ({
      zone: p.zone, quest_id: p.questId, progress: p.progress, started_at: p.startedAt,
    }));
    out.push(sql`insert into public.bounty_progress (user_id, zone, quest_id, progress, started_at, updated_at)
      select ${uid}, zone, quest_id, progress, started_at, started_at
      from json_to_recordset(${jsonParam(progressRows)}) as x(zone text, quest_id text, progress int, started_at timestamptz)
      where ${guard}`);
  }
  if (bounty.tickets.length > 0) {
    const ticketRows = bounty.tickets.map(t => ({ quest_id: t.questId, issued_at: t.issuedAt }));
    out.push(sql`insert into public.bounty_tickets (user_id, quest_id, issued_at)
      select ${uid}, quest_id, issued_at
      from json_to_recordset(${jsonParam(ticketRows)}) as x(quest_id text, issued_at timestamptz)
      where ${guard}`);
  }
  return out;
}

/** 캐치가 진전시킨 일반 의뢰의 진행도 +1 — 대상이 없으면 문장을 만들지 않는다 */
export function advanceProgress(uid: string, questIds: readonly string[], nowISO: string): SQL | null {
  if (questIds.length === 0) return null;
  return sql`update public.bounty_progress set progress = progress + 1, updated_at = ${at(nowISO)}
    where user_id = ${uid} and quest_id = any(${textArray(questIds)})`;
}

/** 캐치 확정 직후 의뢰 진행도를 반영하고 실제로 바뀐 행 수를 돌려준다. 대상이 없으면 DB를 호출하지 않는다 */
export async function runAdvanceProgress(db: Executor, uid: string, questIds: readonly string[], nowISO: string): Promise<number> {
  const stmt = advanceProgress(uid, questIds, nowISO);
  if (!stmt) return 0;
  return (await db.execute(stmt)).rowCount ?? 0;
}

/** 방치 일괄 소모에서 일반 의뢰 진행도를 델타만큼 한 번에 올린다 */
export async function runAdvanceProgressDeltas(
  db: Executor,
  uid: string,
  deltas: Readonly<Record<string, number>>,
  nowISO: string,
): Promise<number> {
  const rows = Object.entries(deltas)
    .filter(([, delta]) => Number.isInteger(delta) && delta > 0)
    .map(([quest_id, delta]) => ({ quest_id, delta }));
  if (rows.length === 0) return 0;
  const res = await db.execute(sql`update public.bounty_progress bp
    set progress = bp.progress + x.delta, updated_at = ${at(nowISO)}
    from json_to_recordset(${jsonParam(rows)}) as x(quest_id text, delta int)
    where bp.user_id = ${uid} and bp.quest_id = x.quest_id`);
  return res.rowCount ?? 0;
}

/** 사용자의 수배 관련 표(도전권·진행·수주·클리어·라이선스) 전체 삭제 SQL 조각을 돌려준다 */
export function bountyClearAllFragments(uid: string): SQL[] {
  return [
    sql`delete from public.bounty_tickets where user_id = ${uid}`,
    sql`delete from public.bounty_progress where user_id = ${uid}`,
    sql`delete from public.bounty_accepts where user_id = ${uid}`,
    sql`delete from public.bounty_clears where user_id = ${uid}`,
    sql`delete from public.bounty_licenses where user_id = ${uid}`,
  ];
}

/** 계정 정리에서 사용자의 도전권·진행·수주·라이선스 행을 모두 지운다 */
export async function deleteUserBounty(db: Executor, uid: string): Promise<void> {
  for (const frag of bountyClearAllFragments(uid)) await db.execute(frag);
}

const DAY_MS = 86_400_000;

/** 전날 게임 날짜 경계(KST 06:00) 이전 시각을 돌려준다 */
function expiredBountyISO(nowISO: string): string {
  return new Date(Date.parse(gameDayStartISO(nowISO)) - DAY_MS - 60_000).toISOString();
}

export type DevBountyProgressMode = 'zero' | 'almost' | 'complete' | 'expire';

/** 개발 전용 — 기존 진행 중인 일반 의뢰를 교체하고 지정 일반 의뢰를 즉시 수주한다 */
export async function devBountyAcceptGeneral(
  db: Executor,
  uid: string,
  zone: BountyZone,
  questId: string,
  nowISO: string,
): Promise<void> {
  const port = portOfZone(zone) ?? zone;
  await db.execute(sql`delete from public.bounty_progress
    where user_id = ${uid} and quest_id not like '%-named-%'`);
  await db.execute(sql`insert into public.bounty_accepts (user_id, zone, port, quest_id, accepted_at)
    values (${uid}, ${zone}, ${port}, ${questId}, ${at(nowISO)})`);
  await db.execute(sql`insert into public.bounty_progress (user_id, zone, quest_id, progress, started_at, updated_at)
    values (${uid}, ${zone}, ${questId}, 0, ${at(nowISO)}, ${at(nowISO)})
    on conflict (user_id, quest_id) do update
      set zone = excluded.zone, progress = 0, started_at = excluded.started_at, updated_at = excluded.updated_at`);
}

/** 개발 전용 — 진행 중인 의뢰의 진행도를 설정하거나 시작 시각을 전날 경계 이전으로 밀어 만료시킨다 */
export async function devBountySetProgress(
  db: Executor,
  uid: string,
  questId: string,
  mode: DevBountyProgressMode,
  targetCount: number,
  nowISO: string,
): Promise<boolean> {
  if (mode === 'expire') {
    const expiredISO = expiredBountyISO(nowISO);
    const res = await db.execute(sql`update public.bounty_progress
      set started_at = ${at(expiredISO)}, updated_at = ${at(nowISO)}
      where user_id = ${uid} and quest_id = ${questId}`);
    return (res.rowCount ?? 0) > 0;
  }
  const safeTarget = Math.max(0, Number.isFinite(targetCount) ? Math.floor(targetCount) : 0);
  const nextProgress = mode === 'zero'
    ? 0
    : mode === 'almost'
      ? Math.max(0, safeTarget - 1)
      : safeTarget;
  const res = await db.execute(sql`update public.bounty_progress
    set progress = ${nextProgress}, updated_at = ${at(nowISO)}
    where user_id = ${uid} and quest_id = ${questId}`);
  return (res.rowCount ?? 0) > 0;
}

/** 개발 전용 — 오늘 네임드 일일 한도를 풀고 기존 네임드 진행·도전권을 정리한 뒤 지정 네임드 도전권을 즉시 발급한다 */
export async function devBountyIssueNamedTicket(
  db: Executor,
  uid: string,
  zone: BountyZone,
  questId: string,
  nowISO: string,
): Promise<void> {
  const dayStartISO = gameDayStartISO(nowISO);
  await db.execute(sql`delete from public.bounty_clears
    where user_id = ${uid} and kind = 'named' and cleared_at >= ${at(dayStartISO)}`);
  await db.execute(sql`delete from public.bounty_tickets where user_id = ${uid}`);
  await db.execute(sql`delete from public.bounty_progress
    where user_id = ${uid} and (quest_id like '%-named-%' or quest_id = ${questId})`);
  await db.execute(sql`insert into public.bounty_progress (user_id, zone, quest_id, progress, started_at, updated_at)
    values (${uid}, ${zone}, ${questId}, 0, ${at(nowISO)}, ${at(nowISO)})
    on conflict (user_id, quest_id) do update
      set zone = excluded.zone, progress = 0, started_at = excluded.started_at, updated_at = excluded.updated_at`);
  await db.execute(sql`insert into public.bounty_tickets (user_id, quest_id, issued_at)
    values (${uid}, ${questId}, ${at(nowISO)})
    on conflict (user_id, quest_id) do update set issued_at = excluded.issued_at`);
}

/** 개발 전용 — 지정 네임드의 기존 클리어 기록을 교체해 직전 게임 날짜 시각으로 정확히 count건(0..20)을 채운다 */
export async function devBountySetNamedClearCount(
  db: Executor,
  uid: string,
  questId: string,
  count: number,
  nowISO: string,
): Promise<void> {
  const clamped = Math.max(0, Math.min(20, Number.isFinite(count) ? Math.floor(count) : 0));
  await db.execute(sql`delete from public.bounty_clears
    where user_id = ${uid} and kind = 'named' and quest_id = ${questId}`);
  if (clamped === 0) return;
  const baseMs = Date.parse(previousGameDayISO(nowISO));
  const values = Array.from({ length: clamped }, (_, i) => {
    const clearedAt = new Date(baseMs - i * 1000).toISOString();
    return sql`(${uid}, 'named', ${questId}, ${at(clearedAt)})`;
  });
  await db.execute(sql`insert into public.bounty_clears (user_id, kind, quest_id, cleared_at)
    values ${sql.join(values, sql`, `)}`);
}

/** 개발 전용 — 오늘 클리어 이력을 비우고 미완료 진행 의뢰와 도전권을 전날 경계 이전으로 이동한다 */
export async function devBountyShiftDailyReset(
  db: Executor,
  uid: string,
  nowISO: string,
): Promise<void> {
  const dayStartISO = gameDayStartISO(nowISO);
  const expiredISO = expiredBountyISO(nowISO);
  const questCounts = jsonParam(BOUNTIES.map(q => ({ quest_id: q.id, count: q.count })));
  await db.execute(sql`delete from public.bounty_clears
    where user_id = ${uid} and cleared_at >= ${at(dayStartISO)}`);
  await db.execute(sql`update public.bounty_progress p
    set started_at = ${at(expiredISO)}, updated_at = ${at(nowISO)}
    from json_to_recordset(${questCounts}) as q(quest_id text, count int)
    where p.user_id = ${uid} and p.quest_id = q.quest_id and p.progress < q.count`);
  await db.execute(sql`update public.bounty_tickets
    set issued_at = ${at(expiredISO)}
    where user_id = ${uid}`);
}
