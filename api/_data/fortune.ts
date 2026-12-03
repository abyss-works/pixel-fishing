// 일일 운세 이력(daily_fortunes) 쓰기 소유 모듈.
// 로그인 계정의 게임 날짜별 운세를 멱등 저장하고, 월 단위 이력·최초 기록 월·오늘 운세를 읽는다.
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import { FORTUNE_CATALOG, fortuneScoreOf } from '../../src/game/rules/fortune.js';
import type { DailyFortune, FortuneKind } from '../../src/game/rules/fortune.js';
import { gameDayOf } from '../../src/game/rules/time.js';
import { textArray, uuidArray } from './json.js';

export interface FortuneDiscoveredEntry {
  kind: FortuneKind;
  index: 3 | 5;
  count: number;
  firstDay: string;
}

export interface FortuneMonthData {
  firstMonth: string | null;
  today: DailyFortune | null;
  days: DailyFortune[];
  discovered: FortuneDiscoveredEntry[];
}

type RawDailyFortuneRow = {
  day: string;
  kind: FortuneKind;
  index: number;
  score: number | null;
};

function normalizeFortuneRow(r: RawDailyFortuneRow): DailyFortune & { score: number } {
  const index = Number(r.index) as 3 | 5;
  const score = fortuneScoreOf({
    day: r.day,
    kind: r.kind,
    index,
    score: typeof r.score === 'number' ? r.score : undefined,
  });
  return { day: r.day, kind: r.kind, index, score };
}

/** 확정 가드와 함께 로그인 계정의 당일 운세를 기록한다. 같은 계정·날짜가 이미 있으면 덮어쓰지 않는다 */
export function recordDailyFortuneFragment(guard: SQL, uid: string, fortune: DailyFortune): SQL {
  const score = fortuneScoreOf(fortune);
  return sql`insert into public.daily_fortunes (user_id, day, kind, index, score)
    select ${uid}, ${fortune.day}, ${fortune.kind}, ${fortune.index}, ${score}
    where ${guard}
    on conflict (user_id, day) do nothing`;
}

/** 개발 도구 fortune.set 전용 — 확정 가드와 함께 로그인 계정의 당일 운세 이력을 덮어써서 저장한다 */
export function upsertDailyFortuneFragment(guard: SQL, uid: string, fortune: DailyFortune): SQL {
  const score = fortuneScoreOf(fortune);
  return sql`insert into public.daily_fortunes (user_id, day, kind, index, score)
    select ${uid}, ${fortune.day}, ${fortune.kind}, ${fortune.index}, ${score}
    where ${guard}
    on conflict (user_id, day) do update set kind = excluded.kind, index = excluded.index, score = excluded.score`;
}

/** 지정 월 구간([fromDay, toDay), 상한 null이면 9999-12-31 이하)의 일별 운세(오름차순), 최초 기록 월, 오늘(currentDay) 운세, 전체 누적 발견 집계를 조회한다 */
export async function loadFortuneMonth(
  db: Executor,
  uid: string,
  fromDay: string,
  toDay: string | null,
  currentDay: string,
): Promise<FortuneMonthData> {
  const monthFilter = toDay === null
    ? sql`day >= ${fromDay} and day <= '9999-12-31'`
    : sql`day >= ${fromDay} and day < ${toDay}`;
  const { rows } = await db.execute<{
    first_month: string | null;
    today: RawDailyFortuneRow | null;
    days: RawDailyFortuneRow[];
    discovered: FortuneDiscoveredEntry[];
  }>(sql`select
    (select substr(min(day), 1, 7) from public.daily_fortunes where user_id = ${uid}) as first_month,
    (select json_build_object('day', day, 'kind', kind, 'index', index, 'score', score)
      from public.daily_fortunes
      where user_id = ${uid} and day = ${currentDay}) as today,
    (select coalesce(json_agg(json_build_object('day', day, 'kind', kind, 'index', index, 'score', score) order by day asc), '[]')
      from public.daily_fortunes
      where user_id = ${uid} and ${monthFilter}) as days,
    (select coalesce(json_agg(json_build_object('kind', kind, 'index', index, 'count', cnt, 'firstDay', first_day)
        order by first_day asc, kind asc, index asc), '[]')
      from (
        select kind, index, count(*)::int as cnt, min(day) as first_day
        from public.daily_fortunes
        where user_id = ${uid}
        group by kind, index
      ) d) as discovered`);
  const row = rows[0];
  return {
    firstMonth: row.first_month,
    today: row.today ? normalizeFortuneRow(row.today) : null,
    days: row.days.map(normalizeFortuneRow),
    discovered: row.discovered.map(d => ({
      kind: d.kind,
      index: Number(d.index) as 3 | 5,
      count: Number(d.count),
      firstDay: d.firstDay,
    })),
  };
}

/** 계정 정리에서 사용자의 일일 운세 이력을 모두 지운다 */
export async function deleteUserFortunes(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.daily_fortunes where user_id = ${uid}`);
}

const DAY_MS = 86_400_000;

function shiftGameDay(day: string, offsetDays: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

async function upsertDevFortunes(
  db: Executor,
  uid: string,
  entries: readonly { day: string; kind: FortuneKind; index: 3 | 5; score: number }[],
): Promise<number> {
  if (entries.length === 0) return 0;
  const values = entries.map(e => sql`(${uid}, ${e.day}, ${e.kind}, ${e.index}, ${e.score})`);
  await db.execute(sql`insert into public.daily_fortunes (user_id, day, kind, index, score)
    values ${sql.join(values, sql`, `)}
    on conflict (user_id, day) do update
      set kind = excluded.kind, index = excluded.index, score = excluded.score`);
  return entries.length;
}

/** 개발 전용 — 오늘 이전 days일치(0..31) 일일 운세를 카탈로그 순환으로 upsert한다 */
export async function devSeedFortuneMonth(
  db: Executor,
  uid: string,
  days: number,
  nowISO: string,
): Promise<number> {
  const count = Math.max(0, Math.min(31, Number.isFinite(days) ? Math.floor(days) : 0));
  if (count === 0) return 0;
  const today = gameDayOf(nowISO);
  const rows = Array.from({ length: count }, (_, i) => {
    const day = shiftGameDay(today, -(i + 1));
    const entry = FORTUNE_CATALOG[i % FORTUNE_CATALOG.length];
    return {
      day,
      kind: entry.kind,
      index: entry.index,
      score: fortuneScoreOf({ day, kind: entry.kind, index: entry.index }, uid),
    };
  });
  return upsertDevFortunes(db, uid, rows);
}

/** 개발 전용 — 최근 21일치(오늘 이전)에 21종 운세 카탈로그 전체를 1종씩 upsert한다 */
export async function devSeedFortuneAll21(
  db: Executor,
  uid: string,
  nowISO: string,
): Promise<number> {
  const today = gameDayOf(nowISO);
  const rows = FORTUNE_CATALOG.map((entry, i) => {
    const day = shiftGameDay(today, -(i + 1));
    return {
      day,
      kind: entry.kind,
      index: entry.index,
      score: fortuneScoreOf({ day, kind: entry.kind, index: entry.index }, uid),
    };
  });
  return upsertDevFortunes(db, uid, rows);
}

/** 개발 전용 — 사용자의 일일 운세 이력 전체 삭제 SQL 조각 */
export function devClearFortunesFragment(uid: string): SQL {
  return sql`delete from public.daily_fortunes where user_id = ${uid}`;
}

/** 개발 전용 — 사용자의 일일 운세 이력 전체 삭제 */
export async function devClearFortunes(db: Executor, uid: string): Promise<void> {
  await db.execute(devClearFortunesFragment(uid));
}

/** 개발 전용 — 사용자의 지정 게임 날짜 운세 이력 행 삭제 */
export async function devClearTodayFortune(db: Executor, uid: string, today: string): Promise<void> {
  await db.execute(sql`delete from public.daily_fortunes where user_id = ${uid} and day = ${today}`);
}

/** 개발 전용 — 행운왕(draw) 테스트 이벤트의 단계별 출석·점수와 더미 응모자 운세를 시딩한다 */
export async function devSeedDrawEventFortunes(
  db: Executor,
  uid: string,
  botIds: readonly string[],
  days: readonly string[],
  complete: boolean,
  nowISO: string,
): Promise<{ attendedDays: number; totalDays: number }> {
  const today = gameDayOf(nowISO);
  const visible = [...new Set(days.filter(d => d <= today))].sort();
  const visibleDays = visible.length > 0 ? visible : [today];
  const dummies = [...new Set(botIds.filter(id => id !== uid))].slice(0, 4);

  await db.execute(sql`delete from public.daily_fortunes
    where user_id = any(${uuidArray([uid, ...dummies])})
      and day = any(${textArray(visibleDays)})`);

  const highCatalog = FORTUNE_CATALOG.filter(e => e.index === 5);
  const midCatalog = FORTUNE_CATALOG.filter(e => e.index === 3);

  const uidDays = complete
    ? visibleDays
    : (visibleDays.length > 1 ? visibleDays.slice(0, visibleDays.length - 1) : visibleDays);
  const uidPool = complete ? highCatalog : FORTUNE_CATALOG;
  const uidRows = uidDays.map((day, i) => {
    const entry = uidPool[i % uidPool.length];
    return {
      day,
      kind: entry.kind,
      index: entry.index,
      score: fortuneScoreOf({ day, kind: entry.kind, index: entry.index }, uid),
    };
  });
  await upsertDevFortunes(db, uid, uidRows);

  const botCompleteDays = visibleDays.length > 1 ? visibleDays.slice(0, visibleDays.length - 1) : visibleDays;
  for (let bIdx = 0; bIdx < dummies.length; bIdx++) {
    const botId = dummies[bIdx];
    const botDays = complete
      ? botCompleteDays
      : visibleDays.slice(0, Math.min(visibleDays.length, Math.max(1, visibleDays.length - (bIdx % 2 === 0 ? 1 : 2))));
    const botPool = complete ? midCatalog : FORTUNE_CATALOG;
    const botRows = botDays.map((day, i) => {
      const entry = botPool[(bIdx * 3 + i) % botPool.length];
      return {
        day,
        kind: entry.kind,
        index: entry.index,
        score: fortuneScoreOf({ day, kind: entry.kind, index: entry.index }, botId),
      };
    });
    await upsertDevFortunes(db, botId, botRows);
  }

  return { attendedDays: uidDays.length, totalDays: days.length };
}
