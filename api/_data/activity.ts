// 활동 기록(play_sessions·user_active_days·daily_stats·user_catch_daily·user_zone_visits) 쓰기 소유 모듈.
// 접속 세션은 실시간 채널이 연결이 끝날 때, 활동일은 액션 확정의 후속 쓰기가, 일별 집계는 매일 예약 작업이 쓴다.
// 날짜는 모두 KST 하루 축이다.
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import { at } from './json.js';
import { isCatchEventSql } from './telemetry.js';

/** 이 시간 안에 같은 사람이 다시 연결하면(새로고침·재배포) 새 세션 대신 앞 세션을 늘린다 */
const SESSION_JOIN_GAP = sql`interval '2 minutes'`;

/**
 * 연결이 열릴 때 세션을 시작한다. 끝난 세션이 2분 안쪽에서 끝났으면 그 세션을 다시 열고, 아니면 새 행을 넣는다.
 * 최근에 열려 있는 세션은 다른 연결이 살아 있을 수 있어 건드리지 않는다. 돌려주는 시각은 이 연결이 이어받은 세션의 시작 시각이다.
 */
export async function startSession(db: Executor, uid: string, startedISO: string, nowISO: string): Promise<string> {
  const started = at(startedISO);
  const now = at(nowISO);
  // 서버가 비정상 종료돼 남은 오래된 열린 행은 마지막 확인 시각에서 닫는다. 최근 열린 행은 다른 연결이
  // 아직 살아 있을 수 있으므로 건드리지 않고 새 행을 만든다.
  await db.execute(sql`update public.play_sessions
    set ended_at = last_seen_at,
        duration_sec = extract(epoch from last_seen_at - started_at)::int
    where user_id = ${uid} and ended_at is null and last_seen_at < ${started} - ${SESSION_JOIN_GAP}`);
  const { rows } = await db.execute<{ started_at: string }>(sql`with prev as (
      select id, started_at from public.play_sessions
      where user_id = ${uid} and started_at <= ${started}
        and ended_at is not null and ended_at >= ${started} - ${SESSION_JOIN_GAP}
      order by started_at desc
      limit 1
      for update
    ),
    reopened as (
      update public.play_sessions s
      set ended_at = null, duration_sec = null, last_seen_at = ${now}
      from prev where s.id = prev.id
      returning s.started_at
    ),
    inserted as (
      insert into public.play_sessions (user_id, started_at, ended_at, duration_sec, last_seen_at)
      select ${uid}, ${started}, null, null, ${now}
      where not exists (select 1 from prev)
      returning started_at
    )
    select started_at::text as started_at from reopened union all select started_at::text from inserted`);
  return rows[0]?.started_at ?? startedISO;
}

/** 연결이 살아 있는 동안 마지막 확인 시각을 남긴다. 서버가 갑자기 내려가도 이 시각까지는 세션 길이로 센다 */
export async function touchSession(db: Executor, uid: string, startedISO: string, nowISO: string): Promise<void> {
  await db.execute(sql`update public.play_sessions
    set last_seen_at = greatest(last_seen_at, ${at(nowISO)})
    where user_id = ${uid} and started_at = ${at(startedISO)} and ended_at is null`);
}

/**
 * 끝난 연결의 세션을 닫는다. 시작할 때 만든 행을 끝 시각과 길이로 채우고, 없으면 예전처럼
 * 2분 안쪽의 앞 세션에 이어 붙이거나 새 행을 만든다.
 */
export async function recordSession(db: Executor, uid: string, startedISO: string, endedISO: string): Promise<void> {
  const started = at(startedISO);
  const ended = at(endedISO);
  const closed = await db.execute(sql`update public.play_sessions
    set ended_at = greatest(coalesce(ended_at, ${ended}), ${ended}),
        duration_sec = extract(epoch from greatest(coalesce(ended_at, ${ended}), ${ended}) - started_at)::int,
        last_seen_at = greatest(last_seen_at, ${ended})
    where user_id = ${uid} and started_at = ${started} and ended_at is null`);
  if ((closed.rowCount ?? 0) > 0) return;
  await db.execute(sql`with prev as (
      select id from public.play_sessions
      where user_id = ${uid} and started_at <= ${started} and ended_at >= ${started} - ${SESSION_JOIN_GAP}
      order by ended_at desc
      limit 1
      for update
    ),
    extended as (
      update public.play_sessions s
      set ended_at = greatest(s.ended_at, ${ended}),
          duration_sec = extract(epoch from greatest(s.ended_at, ${ended}) - s.started_at)::int,
          last_seen_at = greatest(s.last_seen_at, ${ended})
      from prev where s.id = prev.id
      returning s.id
    )
    insert into public.play_sessions (user_id, started_at, ended_at, duration_sec, last_seen_at)
    select ${uid}, ${started}, ${ended}, extract(epoch from ${ended} - ${started})::int, ${ended}
    where not exists (select 1 from extended)`);
}

/** 사용자별 수집 원장 — 그 KST 날짜의 수동·방치 포획 수를 더한다 */
export function catchDailyUpsert(uid: string, atISO: string, manual: number, idle: number): SQL | null {
  if (manual <= 0 && idle <= 0) return null;
  return sql`insert into public.user_catch_daily (user_id, day, manual, idle)
    values (${uid}, (${at(atISO)} at time zone 'Asia/Seoul')::date, ${manual}, ${idle})
    on conflict (user_id, day) do update set
      manual = public.user_catch_daily.manual + excluded.manual,
      idle = public.user_catch_daily.idle + excluded.idle`;
}

/** 사용자별 수집 원장 — 해역 첫 방문과 마지막 방문, 방문 횟수를 남긴다 */
export async function recordZoneVisit(db: Executor, uid: string, zone: string, atISO: string): Promise<void> {
  const atSQL = at(atISO);
  await db.execute(sql`insert into public.user_zone_visits (user_id, zone, first_at, last_at, visits)
    values (${uid}, ${zone}, ${atSQL}, ${atSQL}, 1)
    on conflict (user_id, zone) do update set
      first_at = least(public.user_zone_visits.first_at, excluded.first_at),
      last_at = greatest(public.user_zone_visits.last_at, excluded.last_at),
      visits = public.user_zone_visits.visits + 1`);
}

/** 액션을 처리한 KST 날짜를 그 사용자의 활동일로 남기는 문장. 이미 있으면 아무것도 하지 않는다 */
export function activeDayUpsert(uid: string, atISO: string): SQL {
  return sql`insert into public.user_active_days (user_id, day)
    values (${uid}, (${at(atISO)} at time zone 'Asia/Seoul')::date)
    on conflict do nothing`;
}

/** KST 날짜 열 식의 하루 범위 조건. 그날 KST 0시부터 다음 날 0시 전까지다 */
const onDay = (column: SQL, day: SQL): SQL =>
  sql`${column} >= (${day})::timestamp at time zone 'Asia/Seoul' and ${column} < (${day} + 1)::timestamp at time zone 'Asia/Seoul'`;

/**
 * 일별 집계를 갱신하고 계산한 날짜(오름차순)를 돌려준다. 콜드 아카이브가 events를 옮기기 전에 실행한다.
 * 먼저 남아 있는 events로 활동일을 채운다(관리자 조치 이벤트와 인증 계정이 없는 행은 뺀다).
 * 그다음 events가 남아 있는 KST 날짜 가운데 집계 행이 없거나 어제·오늘인 날을 다시 계산해 덮어쓴다.
 * events가 없는 날은 계산하지 않아 행이 없는 채로 남는다.
 * 골드 유입(sell·coupon·claimMail의 gold)과 유출(upgradeRod·buyBoat·buyBait·buyHat의 cost)은 관리자 경제 일계와 같은 정의다.
 */
export async function refreshDailyStats(db: Executor, nowISO: string): Promise<string[]> {
  await db.execute(sql`insert into public.user_active_days (user_id, day)
    select distinct e.user_id, (e.created_at at time zone 'Asia/Seoul')::date
    from public.events e
    where e.type not like 'admin%' and exists (select 1 from auth.users u where u.id = e.user_id)
    on conflict do nothing`);
  const { rows } = await db.execute<{ day: string }>(sql`with today as (
      select (${at(nowISO)} at time zone 'Asia/Seoul')::date as d
    ),
    pick as (
      select distinct (e.created_at at time zone 'Asia/Seoul')::date as day
      from public.events e
    )
    insert into public.daily_stats (day, dau, new_users, new_accounts, sessions, session_minutes, median_session_minutes,
      catches, gold_in, gold_out, actions, computed_at)
    select p.day,
           (select count(*) from public.user_active_days a where a.day = p.day)::int,
           (select count(*) from auth.users u where ${onDay(sql`u.created_at`, sql`p.day`)})::int,
           (select count(*) from auth.users u where not u.is_anonymous and ${onDay(sql`u.created_at`, sql`p.day`)})::int,
           s.n, s.minutes, s.median,
           ev.catches, ev.gold_in, ev.gold_out, ev.actions,
           ${at(nowISO)}
    from pick p
    cross join today t
    cross join lateral (
      select count(*)::int as n,
             coalesce(round(sum(coalesce(ps.duration_sec, extract(epoch from ps.last_seen_at - ps.started_at))) / 60.0), 0)::int as minutes,
             round((percentile_cont(0.5) within group (order by coalesce(ps.duration_sec, extract(epoch from ps.last_seen_at - ps.started_at))))::numeric / 60, 1) as median
      from public.play_sessions ps
      where ${onDay(sql`ps.started_at`, sql`p.day`)}
    ) s
    cross join lateral (
      select count(*) filter (where ${isCatchEventSql(sql`e.type`)})::int as catches,
             coalesce(sum((e.payload->>'gold')::numeric) filter (where e.type in ('sell', 'coupon', 'claimMail')), 0)::bigint as gold_in,
             coalesce(sum((e.payload->>'cost')::numeric) filter (where e.type in ('upgradeRod', 'buyBoat', 'buyBait', 'buyHat')), 0)::bigint as gold_out,
             count(*) filter (where e.type not like 'admin%')::int as actions
      from public.events e
      where ${onDay(sql`e.created_at`, sql`p.day`)}
    ) ev
    where p.day >= t.d - 1 or not exists (select 1 from public.daily_stats d where d.day = p.day)
    on conflict (day) do update set
      dau = excluded.dau, new_users = excluded.new_users, new_accounts = excluded.new_accounts,
      sessions = excluded.sessions, session_minutes = excluded.session_minutes,
      median_session_minutes = excluded.median_session_minutes, catches = excluded.catches,
      gold_in = excluded.gold_in, gold_out = excluded.gold_out, actions = excluded.actions,
      computed_at = excluded.computed_at
    returning day::text as day`);
  return rows.map(r => r.day).sort();
}

/** 계정 정리에서 사용자의 세션과 활동일을 지운다. 일별 집계는 사용자 행이 아니라 남긴다 */
export async function deleteUserActivity(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.play_sessions where user_id = ${uid}`);
  await db.execute(sql`delete from public.user_active_days where user_id = ${uid}`);
  await db.execute(sql`delete from public.user_catch_daily where user_id = ${uid}`);
  await db.execute(sql`delete from public.user_zone_visits where user_id = ${uid}`);
}
