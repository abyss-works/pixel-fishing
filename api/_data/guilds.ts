// 길드(guilds·guild_members·guild_join_requests·guild_contributions·guild_logs·guild_bonuses·guild_bonus_donations·guild_member_enhancements·guild_rejoin_cooldowns) 소유 모듈 —
// 만들기, 이름 바꾸기, 가입 방식 설정, 코드로 들어오기와 가입 신청, 신청 처리, 떠나기·내보내기, 길드장 위임, 기여와 항해일지 기록,
// 보너스 기부, 조회, 미리보기, 계정 정리.
// 인원과 역할을 보고 바꾸는 작업은 트랜잭션 안에서 길드 행을 잠가 같은 길드의 변경을 줄 세운다.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Executor } from '../_db/client.js';
import {
  DEFAULT_GUILD_PITCH, GUILD_BONUS_IDS, GUILD_BONUS_MAX_RANK, GUILD_DAILY_FAME_CAP, GUILD_ENHANCE_MAX_RANK,
  GUILD_INVITE_ACTIVE_LIMIT, GUILD_INVITE_KEY_TTL_MS, GUILD_LEVEL_FLOORS, GUILD_MAX_LEVEL, GUILD_RENAME_COST,
  bonusEffect, bonusRank, bonusRankCost, contributionDayOf, donationOutcome, enhanceOutcome, enhanceResetOutcome,
  guildBonusLevels, guildCode, GUILD_JOIN_REQUEST_TTL_MS, GUILD_MAX_MEMBERS, guildEffectsOf, guildLevelOf, guildProgress,
  handoverOutcome, joinOutcome, remainingEnhancePoints, removalOutcome, renameOutcome,
} from '../../src/game/rules/guild.js';
import type { EnhanceError, EnhanceResetError, PublicGuildSort, RenameError } from '../../src/game/rules/guild.js';
import type { GuildActor, GuildJoinVia, GuildBonusId, GuildEffects, GuildJoinMode, GuildLogKind, GuildRole } from '../../src/game/rules/guild.js';
import { at, textArray, uuidArray } from './json.js';
import { goldDebit, guildEnhanceResetDebit } from './save.js';

type Tx = Database['withTransaction'];

export interface GuildMember {
  uid: string;
  nick: string | null;
  role: GuildRole;
  joinedAt: string;
  /** 떠난 시각. 지금 길드원이면 null */
  leftAt: string | null;
  /** 이 길드에 쌓은 기여 — 누적과 오늘(게임 날짜) */
  contribution: { total: number; today: number };
}

/**
 * 항해일지 한 줄. detail은 전설 획득이면 어종 id, 네임드 토벌이면 의뢰 id, 기부·단계 상승이면 보너스 id다.
 * value는 기부면 골드, 단계 상승이면 새 단계이고 그 밖에는 null이다
 */
export interface GuildLog {
  id: number;
  kind: GuildLogKind;
  uid: string;
  nick: string | null;
  detail: string | null;
  value: number | null;
  at: string;
}

/**
 * 보너스 하나의 상태 — 해금 레벨, 기본 단계(열렸으면 최소 1), 자유 강화 단계(0~5), 합산 단계, 기본 상한(최대 5),
 * 다음 기본 단계를 향해 모인 골드와 비용, 합산 효과·다음 합산 효과, 내가 이 보너스에 기부한 골드
 */
export interface GuildBonusView {
  id: GuildBonusId;
  unlock: number;
  rank: number;
  enhanceRank: number;
  totalRank: number;
  cap: number;
  pool: number;
  /** 다음 기본 단계 비용. 기본 5단계이거나 열리지 않았으면 null */
  next: number | null;
  /** 지금 합산 단계의 효과와 다음 합산 단계의 효과(10단계면 null) */
  effect: number;
  nextEffect: number | null;
  mine: number;
}

/** 기부 순위 한 줄 — 보너스를 합친 사람별 전체 기부액. 지운 계정은 uid가 null이다 */
export interface GuildDonor { uid: string | null; nick: string | null; gold: number }

/** 가입 신청 한 줄 — 신청한 사람과 신청 시각 */
export interface GuildJoinRequest { uid: string; nick: string | null; requestedAt: string }

/** 조회에 싣는 항해일지 줄 수(최근 순) */
const LOGBOOK_LIMIT = 50;

export interface GuildView {
  id: string;
  name: string;
  createdAt: string;
  /** 마지막으로 이름을 바꾼 시각. 바꾼 적이 없으면 null */
  renamedAt: string | null;
  /** 내 역할 */
  role: GuildRole;
  /** 지금 길드원(길드장 먼저, 들어온 순)과 떠난 선원(최근에 떠난 순) */
  members: GuildMember[];
  /** 바뀌지 않는 고유 코드. 초대 링크와 코드 입력이 쓴다 */
  code: string;
  joinMode: GuildJoinMode;
  /** 초대 링크와 함께 복사하는 권유 문구. 비었으면 null이고 기본 문구를 쓴다 */
  pitch: string | null;
  /** 살아 있는 가입 신청(먼저 신청한 순). 길드장에게만 싣고, 길드원에게는 빈 목록이다 */
  requests: GuildJoinRequest[];
  /** 성장 — 누적 기여도, 레벨, 지금 레벨의 시작 문턱과 다음 문턱(최대 레벨이면 null) */
  growth: { level: number; total: number; floor: number; next: number | null };
  /** 보너스 다섯(해금 순)과, 그 단계로 서버가 액션에 적용하는 효과, 기부 순위(전체 기부액 많은 순) */
  bonuses: GuildBonusView[];
  effects: GuildEffects;
  /** 내 계정 기준 자유 강화 누적 초기화 횟수 — 다음 초기화 비용 산정의 정본이다 */
  enhanceResetCount: number;
  donors: GuildDonor[];
  /** 항해일지 — 최근 순 */
  logbook: GuildLog[];
}

const iso = (v: string | Date) => new Date(v).toISOString();

/** 지금 속한 길드의 id. 없으면 null */
export async function guildIdOf(db: Executor, uid: string): Promise<string | null> {
  const { rows } = await db.execute<{ id: string }>(sql`select guild_id::text as id from public.guild_members
    where user_id = ${uid} and left_at is null`);
  return rows[0]?.id ?? null;
}

/** 그 사용자가 지금 속한 길드의 이름. 없으면 null */
export async function guildNameOf(db: Executor, uid: string): Promise<string | null> {
  const { rows } = await db.execute<{ name: string }>(sql`select g.name from public.guild_members m
    join public.guilds g on g.id = m.guild_id where m.user_id = ${uid} and m.left_at is null`);
  return rows[0]?.name ?? null;
}

/** 내 길드와 길드원. 길드가 없으면 null */
export async function myGuild(db: Executor, uid: string, nowISO: string): Promise<GuildView | null> {
  const { rows: [g] } = await db.execute<{
    id: string; name: string; created_at: string | Date; renamed_at: string | Date | null; role: GuildRole; code: string;
    join_mode: GuildJoinMode; pitch: string | null; enhance_reset_count: number | string;
  }>(sql`
    select g.id::text as id, g.name, g.created_at, g.renamed_at, m.role, g.code, g.join_mode, g.pitch,
      coalesce(s.guild_enhance_reset_count, 0) as enhance_reset_count
    from public.guild_members m
    join public.guilds g on g.id = m.guild_id
    left join public.saves_current s on s.user_id = m.user_id
    where m.user_id = ${uid} and m.left_at is null`);
  if (!g) return null;
  const today = contributionDayOf(nowISO);
  const { rows } = await db.execute<{
    uid: string; nick: string | null; role: GuildRole; joined_at: string | Date; left_at: string | Date | null;
    total: number | string; today: number | string;
  }>(sql`
    select m.user_id::text as uid, p.nickname as nick, m.role, m.joined_at, m.left_at,
      coalesce(sum(c.fame + c.clears), 0) as total,
      coalesce(sum(c.fame + c.clears) filter (where c.day = ${today}::date), 0) as today
    from public.guild_members m left join public.profiles p on p.user_id = m.user_id
    left join public.guild_contributions c on c.guild_id = m.guild_id and c.user_id = m.user_id
    where m.guild_id = ${g.id}
    group by m.user_id, p.nickname, m.role, m.joined_at, m.left_at
    order by m.left_at is not null, m.role = 'leader' desc, m.left_at desc, m.joined_at, m.user_id`);
  const members = rows.map(r => ({ uid: r.uid, nick: r.nick, role: r.role, joinedAt: iso(r.joined_at),
    leftAt: r.left_at ? iso(r.left_at) : null, contribution: { total: Number(r.total), today: Number(r.today) } }));
  const { rows: [sum] } = await db.execute<{ total: number | string }>(sql`select ${guildTotal(sql`${g.id}::uuid`)} as total`);
  const progress = guildProgress(Number(sum.total));
  const { rows: logs } = await db.execute<{
    id: number | string; kind: GuildLogKind; uid: string; nick: string | null; detail: string | null;
    value: number | string | null; created_at: string | Date;
  }>(sql`
    select l.id, l.kind, l.user_id::text as uid, p.nickname as nick, l.detail, l.value, l.created_at
    from public.guild_logs l left join public.profiles p on p.user_id = l.user_id
    where l.guild_id = ${g.id} order by l.id desc limit ${LOGBOOK_LIMIT}`);
  const logbook = logs.map(l => ({ id: Number(l.id), kind: l.kind, uid: l.uid, nick: l.nick, detail: l.detail,
    value: l.value === null ? null : Number(l.value), at: iso(l.created_at) }));
  const { bonuses, effects, donors } = await bonusViews(db, g.id, uid, progress.level);
  const requests = g.role === 'leader' ? await joinRequests(db, g.id, nowISO) : [];
  return { id: g.id, name: g.name, createdAt: iso(g.created_at), renamedAt: g.renamed_at ? iso(g.renamed_at) : null, role: g.role, members, code: g.code, joinMode: g.join_mode,
    pitch: g.pitch, requests, growth: progress, bonuses, effects, enhanceResetCount: Number(g.enhance_reset_count), donors, logbook };
}

/** 보너스 다섯의 상태, 효과, 기부 순위 — 기부가 없던 보너스는 저장된 단계 0, 자유 강화 0, 모인 골드 0이다 */
async function bonusViews(db: Executor, guildId: string, uid: string, level: number):
  Promise<{ bonuses: GuildBonusView[]; effects: GuildEffects; donors: GuildDonor[] }> {
  const { rows: ranks } = await db.execute<{ bonus: GuildBonusId; rank: number; pool: number | string }>(sql`
    select bonus, rank, pool from public.guild_bonuses where guild_id = ${guildId}`);
  const { rows: enhancements } = await db.execute<{ bonus: GuildBonusId; rank: number }>(sql`
    select bonus, rank from public.guild_member_enhancements where guild_id = ${guildId} and user_id = ${uid}`);
  const { rows: mine } = await db.execute<{ bonus: GuildBonusId; gold: number | string }>(sql`
    select bonus, gold from public.guild_bonus_donations where guild_id = ${guildId} and user_id = ${uid}`);
  const { rows: totals } = await db.execute<{ uid: string | null; nick: string | null; gold: number | string }>(sql`
    select d.user_id::text as uid, p.nickname as nick, sum(d.gold) as gold
    from public.guild_bonus_donations d left join public.profiles p on p.user_id = d.user_id
    where d.guild_id = ${guildId} group by d.user_id, p.nickname order by sum(d.gold) desc, d.user_id`);
  const stored = Object.fromEntries(ranks.map(r => [r.bonus, r.rank])) as Partial<Record<GuildBonusId, number>>;
  const storedEnhance = Object.fromEntries(enhancements.map(r => [r.bonus, r.rank])) as Partial<Record<GuildBonusId, number>>;
  const maxTotalRank = GUILD_BONUS_MAX_RANK + GUILD_ENHANCE_MAX_RANK;
  const bonuses = guildBonusLevels(level).map(({ id, unlock, cap }) => {
    const rank = bonusRank(id, level, stored[id] ?? 0);
    const enhanceRank = cap > 0 ? (storedEnhance[id] ?? 0) : 0;
    const totalRank = rank + enhanceRank;
    return {
      id, unlock, rank, enhanceRank, totalRank, cap,
      pool: Number(ranks.find(r => r.bonus === id)?.pool ?? 0),
      next: rank > 0 ? bonusRankCost(rank + 1) : null,
      effect: bonusEffect(id, totalRank),
      nextEffect: totalRank < maxTotalRank ? bonusEffect(id, totalRank + 1) : null,
      mine: Number(mine.find(m => m.bonus === id)?.gold ?? 0),
    };
  });
  return { bonuses, effects: guildEffectsOf(level, stored, storedEnhance),
    donors: totals.map(t => ({ uid: t.uid, nick: t.nick, gold: Number(t.gold) })) };
}

export type DonateOutcome =
  | { ok: true; rank: number; pool: number; accepted: number; gold: number }
  | { ok: false; error: 'not-member' | 'restricted' | 'bonus-locked' | 'rank-maxed' | 'not-enough-gold' };

/**
 * 보너스 기부 — 기부한 사람의 저장 골드를 빼고, 그 보너스의 단계와 모인 골드, 기부 합계, 항해일지를 한 트랜잭션에 쓴다.
 * 길드 행을 잠가 같은 길드의 기부를 줄 세우고, 저장 행을 잠근 뒤 골드를 확인한다. 저장 버전을 올리므로
 * 기부 전에 상태를 읽은 액션은 낙관 락에서 거부되고(409) 최신 상태로 다시 시도한다 — 기부로 뺀 골드를 덮어쓰지 않는다.
 * 저장 행이 없으면 가진 골드가 0이다. 기부는 기여로 세지 않는다.
 */
export async function donateToBonus(withTransaction: Tx, uid: string, guildId: string, bonus: GuildBonusId,
  amount: number, nowISO: string): Promise<DonateOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    if (!members?.some(m => m.uid === uid)) return { ok: false, error: 'not-member' };
    const { rows: [sum] } = await tx.execute<{ total: number | string }>(sql`select ${guildTotal(sql`${guildId}::uuid`)} as total`);
    const { rows: [cur] } = await tx.execute<{ rank: number; pool: number | string }>(sql`select rank, pool
      from public.guild_bonuses where guild_id = ${guildId} and bonus = ${bonus}`);
    const { rows: [save] } = await tx.execute<{ gold: number | string; restricted: boolean | null }>(sql`select gold, restricted
      from public.saves_current where user_id = ${uid} for update`);
    if (save?.restricted) return { ok: false, error: 'restricted' };
    const gold = Number(save?.gold ?? 0);
    const level = guildLevelOf(Number(sum.total));
    const before = bonusRank(bonus, level, cur?.rank ?? 0);
    const r = donationOutcome(bonus, level, { rank: cur?.rank ?? 0, pool: Number(cur?.pool ?? 0) }, gold, amount);
    if (!r.ok) return r;
    await tx.execute(goldDebit(uid, r.accepted));
    await tx.execute(sql`insert into public.guild_bonuses (guild_id, bonus, rank, pool) values (${guildId}, ${bonus}, ${r.rank}, ${r.pool})
      on conflict (guild_id, bonus) do update set rank = excluded.rank, pool = excluded.pool`);
    await tx.execute(sql`insert into public.guild_bonus_donations (guild_id, user_id, bonus, gold)
      values (${guildId}, ${uid}, ${bonus}, ${r.accepted})
      on conflict (guild_id, user_id, bonus) do update set gold = public.guild_bonus_donations.gold + excluded.gold`);
    await tx.execute(sql`insert into public.guild_logs (guild_id, user_id, kind, detail, value, created_at)
      values (${guildId}, ${uid}, 'donate', ${bonus}, ${r.accepted}, ${at(nowISO)})`);
    if (r.rank > before) {
      await tx.execute(sql`insert into public.guild_logs (guild_id, user_id, kind, detail, value, created_at)
        values (${guildId}, ${uid}, 'bonus-up', ${bonus}, ${r.rank}, ${at(nowISO)})`);
    }
    return { ok: true, rank: r.rank, pool: r.pool, accepted: r.accepted, gold: gold - r.accepted };
  });
}

/** 길드의 저장된 보너스별 단계를 { 보너스: 단계 } JSON으로 읽는 하위 쿼리 — 액션 읽기가 효과를 계산할 때 쓴다 */
export const guildRanksJson = (guildId: SQL) =>
  sql`(select coalesce(json_object_agg(b.bonus, b.rank), '{}') from public.guild_bonuses b where b.guild_id = ${guildId})`;

/** 길드원의 개인 자유 강화 단계를 { 보너스: 단계 } JSON으로 읽는 하위 쿼리 — 액션 읽기가 개인 효과를 계산할 때 쓴다 */
export const guildEnhanceRanksJson = (guildId: SQL, uid: string | SQL) =>
  sql`(select coalesce(json_object_agg(e.bonus, e.rank), '{}') from public.guild_member_enhancements e
    where e.guild_id = ${guildId} and e.user_id = ${uid})`;

export type EnhanceOutcome =
  | { ok: true; enhanceRank: number; remainingPoints: number }
  | { ok: false; error: 'not-member' | EnhanceError };

/**
 * 개인 자유 강화 1단계 올리기(길드원 누구나). 길드 레벨로 열린 본인 포인트를 원하는 스킬에 투자한다.
 * 길드 행을 잠가 탈퇴·추방과 겹치지 않게 줄 세우고, 본인 개인 강화 행만 갱신한다. 공용 항해일지에는 남기지 않는다.
 */
export async function enhanceBonus(
  withTransaction: Tx, uid: string, guildId: string, bonus: GuildBonusId, nowISO: string,
): Promise<EnhanceOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    if (!members?.some(m => m.uid === uid)) return { ok: false, error: 'not-member' };
    const { rows: [sum] } = await tx.execute<{ total: number | string }>(
      sql`select ${guildTotal(sql`${guildId}::uuid`)} as total`,
    );
    const level = guildLevelOf(Number(sum.total));
    const { rows: currentRows } = await tx.execute<{ bonus: GuildBonusId; rank: number }>(
      sql`select bonus, rank from public.guild_member_enhancements where guild_id = ${guildId} and user_id = ${uid}`,
    );
    const enhanceRanks = Object.fromEntries(
      currentRows.map(r => [r.bonus, r.rank]),
    ) as Partial<Record<GuildBonusId, number>>;
    const r = enhanceOutcome(level, enhanceRanks, bonus);
    if (!r.ok) return r;
    await tx.execute(sql`insert into public.guild_member_enhancements (guild_id, user_id, bonus, rank, updated_at)
      values (${guildId}, ${uid}, ${bonus}, ${r.enhanceRank}, ${at(nowISO)})
      on conflict (guild_id, user_id, bonus) do update set rank = excluded.rank, updated_at = excluded.updated_at`);
    const nextRanks = { ...enhanceRanks, [bonus]: r.enhanceRank };
    return { ok: true, enhanceRank: r.enhanceRank, remainingPoints: remainingEnhancePoints(level, nextRanks) };
  });
}

export type EnhanceResetOutcome =
  | { ok: true; gold: number; recovered: number; enhanceResetCount: number }
  | { ok: false; error: 'not-member' | 'restricted' | EnhanceResetError };

/**
 * 개인 자유 강화 초기화(길드원 누구나). 실행한 길드원의 누적 초기화 횟수에 따른 개인 골드를 빼고
 * 계정 누적 초기화 횟수를 +1 한 뒤 본인의 자유 강화 행만 비운다.
 * 기본 기부 단계와 풀, 다른 길드원의 자유 강화는 건드리지 않으며 공용 항해일지에 남기지 않는다. 횟수 제한이 없다.
 */
export async function resetEnhancements(
  withTransaction: Tx, uid: string, guildId: string, _nowISO: string,
): Promise<EnhanceResetOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    if (!members?.some(m => m.uid === uid)) return { ok: false, error: 'not-member' };
    const { rows: currentRows } = await tx.execute<{ bonus: GuildBonusId; rank: number }>(
      sql`select bonus, rank from public.guild_member_enhancements where guild_id = ${guildId} and user_id = ${uid}`,
    );
    const enhanceRanks = Object.fromEntries(
      currentRows.map(r => [r.bonus, r.rank]),
    ) as Partial<Record<GuildBonusId, number>>;
    const { rows: [save] } = await tx.execute<{
      gold: number | string; restricted: boolean | null; guild_enhance_reset_count: number | string;
    }>(
      sql`select gold, restricted, guild_enhance_reset_count from public.saves_current where user_id = ${uid} for update`,
    );
    if (save?.restricted) return { ok: false, error: 'restricted' };
    const gold = Number(save?.gold ?? 0);
    const resetCount = Number(save?.guild_enhance_reset_count ?? 0);
    const r = enhanceResetOutcome(enhanceRanks, gold, resetCount);
    if (!r.ok) return { ok: false, error: r.error };
    const { rowCount } = await tx.execute(guildEnhanceResetDebit(uid, r.cost));
    if (!rowCount) return { ok: false, error: 'not-enough-gold' };
    await tx.execute(sql`delete from public.guild_member_enhancements where guild_id = ${guildId} and user_id = ${uid}`);
    return { ok: true, gold: gold - r.cost, recovered: r.recovered, enhanceResetCount: resetCount + 1 };
  });
}

/**
 * 길드의 누적 기여도 — 그 길드의 하루 기여 행(떠난 선원·지운 계정 포함)의 합.
 * ponytail: 읽을 때마다 합한다. 길드당 행은 길드원 수 × 날짜 수라 작다. 느려지면 길드 행에 합계 열을 두고 기여와 함께 갱신한다.
 */
export const guildTotal = (guildId: SQL) =>
  sql`(select coalesce(sum(c.fame + c.clears), 0)::bigint from public.guild_contributions c where c.guild_id = ${guildId})`;

/** 길드의 누적 기여도 합계를 읽는다. 길드가 없으면 0 */
export async function guildTotalOf(db: Executor, guildId: string): Promise<number> {
  const { rows: [r] } = await db.execute<{ total: number | string }>(
    sql`select ${guildTotal(sql`${guildId}::uuid`)} as total`,
  );
  return Number(r?.total ?? 0);
}

/** 항해일지 한 줄을 쓰는 문장 */
const logInsert = (guildId: string, uid: string, kind: GuildLogKind, nowISO: string) =>
  sql`insert into public.guild_logs (guild_id, user_id, kind, created_at) values (${guildId}, ${uid}, ${kind}, ${at(nowISO)})`;

/**
 * 액션 하나가 쌓은 기여를 그날(게임 날짜) 그 길드원의 행에 더하는 쓰기. 쌓을 것이 없으면 null.
 * 명성 기여는 그날 이미 쌓은 것과 합쳐 하루 상한(GUILD_DAILY_FAME_CAP)에서 멈춘다. 한 행의 갱신이라 동시에 써도 상한을 넘지 않는다.
 * 상한에 닿아 바뀔 것이 없으면 행을 건드리지 않는다. 그 사이 길드가 없어졌으면 쓰지 않는다.
 */
function contributionUpsert(guildId: string, uid: string, nowISO: string,
  add: { fame: number; clears: number }): SQL | null {
  if (add.fame <= 0 && add.clears <= 0) return null;
  return sql`insert into public.guild_contributions (guild_id, user_id, day, fame, clears)
    select g.id, ${uid}::uuid, ${contributionDayOf(nowISO)}::date, ${add.fame}::int, ${add.clears}::int
    from public.guilds g where g.id = ${guildId}
    on conflict (guild_id, user_id, day) do update set
      fame = least(${GUILD_DAILY_FAME_CAP}::int, public.guild_contributions.fame + excluded.fame),
      clears = public.guild_contributions.clears + excluded.clears
    where public.guild_contributions.fame < ${GUILD_DAILY_FAME_CAP}::int or excluded.clears > 0
    returning 1`;
}

/** 액션이 남긴 항해일지 줄(전설 획득·네임드 토벌)을 쓰는 쓰기. 없으면 null. 그 사이 길드가 없어졌으면 쓰지 않는다 */
function logbookInsert(guildId: string, uid: string, entries: readonly { kind: GuildLogKind; detail: string }[],
  nowISO: string): SQL | null {
  if (entries.length === 0) return null;
  const values = sql.join(entries.map(e => sql`(${e.kind}::text, ${e.detail}::text)`), sql`, `);
  return sql`insert into public.guild_logs (guild_id, user_id, kind, detail, created_at)
    select g.id, ${uid}::uuid, v.kind, v.detail, ${at(nowISO)} from public.guilds g, (values ${values}) as v(kind, detail)
    where g.id = ${guildId}
    returning 1`;
}

/**
 * 확정된 액션 하나의 기여와 항해일지를 한 문장으로 쓰고, 실제로 쓰인 행 수를 돌려준다(0이면 길드 상태가 그대로다).
 * 액션 확정과 따로 실행한다 — 실패해도 이미 확정된 액션을 되돌리지 않도록 호출자가 오류를 격리한다.
 */
export async function recordGuildActivity(db: Executor, guildId: string, uid: string, nowISO: string,
  add: { fame: number; clears: number }, entries: readonly { kind: GuildLogKind; detail: string }[]): Promise<number> {
  const parts = [contributionUpsert(guildId, uid, nowISO, add), logbookInsert(guildId, uid, entries, nowISO)]
    .filter((s): s is SQL => s !== null);
  if (parts.length === 0) return 0;
  const ctes = parts.map((s, i) => sql`${sql.raw(`g${i}`)} as (${s})`);
  const counts = parts.map((_, i) => sql`(select count(*) from ${sql.raw(`g${i}`)})`);
  const { rows: [r] } = await db.execute<{ n: number | string }>(
    sql`with ${sql.join(ctes, sql`, `)} select (${sql.join(counts, sql` + `)})::int as n`);
  return Number(r.n);
}

export type CreateOutcome =
  | { ok: true; id: string }
  | { ok: false; error: 'already-in-guild' | 'name-taken' | 'code-taken' };

/**
 * 길드를 만들고 만든 사람을 길드장으로 넣는다. 이름 형식은 호출자가 먼저 검사하고, 고유 코드는 호출자가 만들어 넘긴다.
 * 코드가 이미 쓰이고 있으면 code-taken이고, 호출자가 새 코드로 다시 시도한다. 가입 방식은 기본값(승인 가입)이다.
 * 다른 길드에 넣어 둔 가입 신청은 지운다.
 */
export async function createGuild(withTransaction: Tx, uid: string, name: string, code: string, nowISO: string): Promise<CreateOutcome> {
  return withTransaction(async tx => {
    if (await guildIdOf(tx, uid)) return { ok: false, error: 'already-in-guild' };
    const { rows: [g] } = await tx.execute<{ id: string }>(sql`insert into public.guilds (name, code, created_at)
      values (${name}, ${code}, ${at(nowISO)}) on conflict do nothing returning id::text as id`);
    if (!g) {
      const { rows: taken } = await tx.execute(sql`select 1 from public.guilds where lower(name) = lower(${name})`);
      return { ok: false, error: taken.length > 0 ? 'name-taken' : 'code-taken' };
    }
    await tx.execute(sql`insert into public.guild_members (guild_id, user_id, role, joined_at)
      values (${g.id}, ${uid}, 'leader', ${at(nowISO)})`);
    await tx.execute(sql`delete from public.guild_join_requests where user_id = ${uid}`);
    await tx.execute(logInsert(g.id, uid, 'join', nowISO));
    return { ok: true, id: g.id };
  });
}

/** 길드 행을 잠그고 그 길드의 지금 길드원을 읽는다. 길드가 없으면 null */
async function lockMembers(tx: Executor, guildId: string): Promise<GuildActor[] | null> {
  const { rows: lock } = await tx.execute(sql`select 1 from public.guilds where id = ${guildId} for update`);
  if (lock.length === 0) return null;
  const { rows } = await tx.execute<{ uid: string; role: GuildRole }>(sql`select user_id::text as uid, role
    from public.guild_members where guild_id = ${guildId} and left_at is null`);
  return rows;
}

/** 살아 있는 신청을 거르는 조건(신청 시각이 유효 기간 안) */
const requestAlive = (nowISO: string) =>
  sql`r.created_at > ${at(new Date(Date.parse(nowISO) - GUILD_JOIN_REQUEST_TTL_MS).toISOString())}`;

/** 그 길드에 들어온 살아 있는 가입 신청(먼저 신청한 순) */
async function joinRequests(db: Executor, guildId: string, nowISO: string): Promise<GuildJoinRequest[]> {
  const { rows } = await db.execute<{ uid: string; nick: string | null; created_at: string | Date }>(sql`
    select r.user_id::text as uid, p.nickname as nick, r.created_at from public.guild_join_requests r
    left join public.profiles p on p.user_id = r.user_id
    where r.guild_id = ${guildId} and ${requestAlive(nowISO)} order by r.created_at, r.user_id`);
  return rows.map(r => ({ uid: r.uid, nick: r.nick, requestedAt: iso(r.created_at) }));
}

/** 내가 넣어 둔 살아 있는 가입 신청. 없으면 null */
export async function myJoinRequest(db: Executor, uid: string, nowISO: string):
  Promise<{ code: string; name: string; requestedAt: string } | null> {
  const { rows: [r] } = await db.execute<{ code: string; name: string; created_at: string | Date }>(sql`
    select g.code, g.name, r.created_at from public.guild_join_requests r join public.guilds g on g.id = r.guild_id
    where r.user_id = ${uid} and ${requestAlive(nowISO)}`);
  return r ? { code: r.code, name: r.name, requestedAt: iso(r.created_at) } : null;
}

/** 초대 링크 미리보기 — 길드 이름, 레벨, 지금 길드원 수와 상한, 가입 방식. 길드원 이름은 싣지 않는다 */
export interface GuildPreview { code: string; name: string; level: number; members: number; cap: number; joinMode: GuildJoinMode }

/** 공개 길드 목록 한 줄 — 자유·승인·닫힘·만석 길드를 모두 담으며 고유 초대 코드(code)는 포함하지 않는다 */
export interface PublicGuildSummary {
  guildId: string;
  name: string;
  level: number;
  members: number;
  cap: number;
  joinMode: GuildJoinMode;
  pitch: string;
  lastActivityAt: string;
}

const PUBLIC_GUILD_LIMIT = 50;
const LEVEL_THRESHOLDS = GUILD_LEVEL_FLOORS.slice(1);

/** 전체 길드 목록을 검색·정렬해 반환한다 */
export async function publicGuilds(
  db: Executor,
  opts: { q?: string; sort?: PublicGuildSort; limit?: number } = {},
): Promise<PublicGuildSummary[]> {
  const trimmed = opts.q?.trim() ?? '';
  const qFilter = trimmed ? sql`where strpos(lower(g.name), lower(${trimmed})) > 0` : sql``;
  const levelExpr = sql`(select count(*)::int from unnest(array[${sql.join(LEVEL_THRESHOLDS.map(f => sql`${f}::bigint`), sql`, `)}]) as f where total >= f)`;
  const orderBy = opts.sort === 'level'
    ? sql`${levelExpr} desc, last_activity_at desc, total desc, guild_id`
    : opts.sort === 'slots'
      ? sql`(${GUILD_MAX_MEMBERS} - members) desc, total desc, last_activity_at desc, guild_id`
      : sql`last_activity_at desc, created_at desc, guild_id`;
  const limit = opts.limit ?? PUBLIC_GUILD_LIMIT;
  const { rows } = await db.execute<{
    guild_id: string; name: string; join_mode: GuildJoinMode; pitch: string | null; members: number | string;
    total: number | string; last_activity_at: string | Date;
  }>(sql`
    with base as (
      select g.id::text as guild_id, g.name, g.join_mode, g.created_at, g.pitch,
        (select count(*)::int from public.guild_members m where m.guild_id = g.id and m.left_at is null) as members,
        ${guildTotal(sql`g.id`)} as total,
        greatest(
          g.created_at,
          coalesce((select l.created_at from public.guild_logs l where l.guild_id = g.id order by l.id desc limit 1), g.created_at),
          coalesce((select c.created_at from public.chat_messages c where c.guild_id = g.id order by c.id desc limit 1), g.created_at)
        ) as last_activity_at
      from public.guilds g
      ${qFilter}
    )
    select guild_id, name, join_mode, pitch, members, total, last_activity_at
    from base
    order by ${orderBy}
    limit ${limit}`);
  return rows.map(r => ({
    guildId: r.guild_id,
    name: r.name,
    level: guildLevelOf(Number(r.total)),
    members: Number(r.members),
    cap: GUILD_MAX_MEMBERS,
    joinMode: r.join_mode,
    pitch: r.pitch && r.pitch.trim() !== '' ? r.pitch : DEFAULT_GUILD_PITCH,
    lastActivityAt: iso(r.last_activity_at),
  }));
}

/** 고유 코드의 길드 미리보기. 없는 코드면 null */
export async function guildPreview(db: Executor, code: string): Promise<GuildPreview | null> {
  const { rows: [g] } = await db.execute<{
    code: string; name: string; join_mode: GuildJoinMode; members: number | string; total: number | string;
  }>(sql`
    select g.code, g.name, g.join_mode,
      (select count(*) from public.guild_members m where m.guild_id = g.id and m.left_at is null) as members,
      ${guildTotal(sql`g.id`)} as total
    from public.guilds g where g.code = ${code}`);
  if (!g) return null;
  return { code: g.code, name: g.name, level: guildLevelOf(Number(g.total)), members: Number(g.members), cap: GUILD_MAX_MEMBERS,
    joinMode: g.join_mode };
}


export interface GuildInviteKeyView {
  id: string;
  uid: string;
  nick: string | null;
  createdAt: string;
  expiresAt: string;
}

const inviteCutoff = (nowISO: string) => new Date(Date.parse(nowISO) - GUILD_INVITE_KEY_TTL_MS).toISOString();
const inviteExpiry = (createdAtISO: string) => new Date(Date.parse(createdAtISO) + GUILD_INVITE_KEY_TTL_MS).toISOString();

/** 만료한 초대 키 행을 정리한다 */
async function cleanExpiredInvites(tx: Executor, guildId: string, nowISO: string): Promise<void> {
  await tx.execute(sql`delete from public.guild_invite_keys where guild_id = ${guildId} and created_at <= ${at(inviteCutoff(nowISO))}`);
}

/** 그 길드에서 이 해시의 초대 키가 지금 유효한가 — 만료·폐기·만든 사람의 탈퇴는 행이 없어진 것과 같다 */
async function guildInviteKeyValid(tx: Executor, guildId: string, keyHash: string, nowISO: string): Promise<boolean> {
  const { rows: [row] } = await tx.execute<{ ok: boolean }>(sql`
    select (m.user_id is not null and m.left_at is null) as ok
    from public.guild_invite_keys i
    left join public.guild_members m on m.guild_id = i.guild_id and m.user_id = i.user_id
    where i.guild_id = ${guildId} and i.key_hash = ${keyHash} and i.created_at > ${at(inviteCutoff(nowISO))}`);
  return row?.ok === true;
}

/** 로그인 없는 초대 미리보기가 쓰는 키 상태. 없거나 만료·폐기·만든 사람의 탈퇴는 모두 expired다 */
export async function guildInviteKeyState(db: Executor, code: string, keyHash: string, nowISO: string): Promise<'valid' | 'expired'> {
  const { rows: [row] } = await db.execute<{ ok: boolean }>(sql`
    select (m.user_id is not null and m.left_at is null) as ok
    from public.guild_invite_keys i
    join public.guilds g on g.id = i.guild_id
    left join public.guild_members m on m.guild_id = i.guild_id and m.user_id = i.user_id
    where g.code = ${code} and i.key_hash = ${keyHash} and i.created_at > ${at(inviteCutoff(nowISO))}`);
  return row?.ok === true ? 'valid' : 'expired';
}

export type InviteCreateOutcome =
  | { ok: true; id: string; createdAt: string; expiresAt: string }
  | { ok: false; error: 'not-member' | 'invite-limit' };

/** 활성 길드원의 초대 키를 발급한다. 키 평문은 받지 않고 해시만 저장한다 */
export async function createGuildInviteKey(withTransaction: Tx, uid: string, guildId: string, keyHash: string, nowISO: string): Promise<InviteCreateOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    if (!members?.some(m => m.uid === uid)) return { ok: false, error: 'not-member' };
    await cleanExpiredInvites(tx, guildId, nowISO);
    const { rows: [count] } = await tx.execute<{ count: number | string }>(sql`
      select count(*)::int as count from public.guild_invite_keys
      where guild_id = ${guildId} and user_id = ${uid} and created_at > ${at(inviteCutoff(nowISO))}`);
    if (Number(count.count) >= GUILD_INVITE_ACTIVE_LIMIT) return { ok: false, error: 'invite-limit' };
    const { rows: [row] } = await tx.execute<{ id: string; created_at: string | Date }>(sql`
      insert into public.guild_invite_keys (guild_id, user_id, key_hash, created_at)
      values (${guildId}, ${uid}, ${keyHash}, ${at(nowISO)})
      returning id::text as id, created_at`);
    const createdAt = iso(row.created_at);
    return { ok: true, id: row.id, createdAt, expiresAt: inviteExpiry(createdAt) };
  });
}

/** 내 길드의 유효 초대 키 목록. 길드장은 모두, 길드원은 자기 키만 본다. 키 해시와 평문은 응답에 싣지 않는다 */
export async function listGuildInviteKeys(db: Executor, uid: string, guildId: string, nowISO: string): Promise<GuildInviteKeyView[] | null> {
  const { rows: [me] } = await db.execute<{ role: GuildRole }>(sql`select role from public.guild_members
    where guild_id = ${guildId} and user_id = ${uid} and left_at is null`);
  if (!me) return null;
  const mineOnly = me.role === 'leader' ? sql`` : sql`and i.user_id = ${uid}`;
  const { rows } = await db.execute<{ id: string; uid: string; nick: string | null; created_at: string | Date }>(sql`
    select i.id::text as id, i.user_id::text as uid, p.nickname as nick, i.created_at
    from public.guild_invite_keys i
    join public.guild_members m on m.guild_id = i.guild_id and m.user_id = i.user_id and m.left_at is null
    left join public.profiles p on p.user_id = i.user_id
    where i.guild_id = ${guildId} and i.created_at > ${at(inviteCutoff(nowISO))} ${mineOnly}
    order by i.created_at desc, i.id`);
  return rows.map(r => {
    const createdAt = iso(r.created_at);
    return { id: r.id, uid: r.uid, nick: r.nick, createdAt, expiresAt: inviteExpiry(createdAt) };
  });
}

export type InviteRevokeOutcome = { ok: true } | { ok: false; error: 'not-member' | 'not-leader' | 'no-invite' };

/** 초대 키를 폐기한다. 만든 사람은 자기 키를, 길드장은 길드의 모든 키를 폐기할 수 있다 */
export async function revokeGuildInviteKey(withTransaction: Tx, uid: string, guildId: string, inviteId: string, _nowISO: string): Promise<InviteRevokeOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    const me = members?.find(m => m.uid === uid);
    if (!members || !me) return { ok: false, error: 'not-member' };
    const { rows: [invite] } = await tx.execute<{ user_id: string }>(sql`
      select user_id::text as user_id from public.guild_invite_keys where id = ${inviteId} and guild_id = ${guildId} for update`);
    if (!invite) return { ok: false, error: 'no-invite' };
    if (invite.user_id !== uid && me.role !== 'leader') return { ok: false, error: 'not-leader' };
    await tx.execute(sql`delete from public.guild_invite_keys where id = ${inviteId}`);
    return { ok: true };
  });
}

type JoinOutcomeFor<E extends 'not-found' | 'bad-code'> =
  | { ok: true; id: string; result: 'joined'; guild: string }
  | { ok: true; id: string; result: 'requested'; guild: string; leader: string; nick: string | null }
  | { ok: false; error: E | 'already-in-guild' | 'guild-full' | 'guild-closed' | 'invite-expired' };

export type JoinOutcome = JoinOutcomeFor<'bad-code'>;
export type JoinByGuildIdOutcome = JoinOutcomeFor<'not-found'>;

/** 길드 행을 잠근 뒤 가입 방식과 경로(via)에 따라 바로 가입하거나 가입 신청을 넣는다 */
async function joinGuildTx<E extends 'not-found' | 'bad-code'>(
  tx: Executor,
  uid: string,
  g: { id: string; name: string; join_mode: GuildJoinMode },
  nowISO: string,
  via: GuildJoinVia,
  notFoundError: E,
  inviteKeyHash: string | null = null,
): Promise<JoinOutcomeFor<E>> {
  const members = await lockMembers(tx, g.id);
  if (!members) return { ok: false, error: notFoundError };
  if (await guildIdOf(tx, uid)) return { ok: false, error: 'already-in-guild' };
  const base = joinOutcome(g.join_mode, members.length, via, false);
  if (base === 'closed') return { ok: false, error: 'guild-closed' };
  if (base === 'guild-full') return { ok: false, error: 'guild-full' };
  let inviteKeyValid = false;
  if (inviteKeyHash !== null) {
    inviteKeyValid = await guildInviteKeyValid(tx, g.id, inviteKeyHash, nowISO);
    if (!inviteKeyValid) return { ok: false, error: 'invite-expired' };
  }
  const outcome = joinOutcome(g.join_mode, members.length, via, inviteKeyValid);
  if (outcome === 'request') {
    await tx.execute(sql`insert into public.guild_join_requests (user_id, guild_id, created_at) values (${uid}, ${g.id}, ${at(nowISO)})
      on conflict (user_id) do update set guild_id = excluded.guild_id, created_at = excluded.created_at`);
    const leader = members.find(m => m.role === 'leader');
    const { rows: [p] } = await tx.execute<{ nickname: string }>(sql`select nickname from public.profiles where user_id = ${uid}`);
    return { ok: true, id: g.id, result: 'requested', guild: g.name, leader: leader?.uid ?? '', nick: p?.nickname ?? null };
  }
  await addMember(tx, g.id, uid, nowISO);
  return { ok: true, id: g.id, result: 'joined', guild: g.name };
}

/**
 * 전체 길드 목록의 guildId로 바로 가입하거나 승인 가입 신청을 넣는다.
 * 자유 가입이면 기존 대기 신청을 지우고, 승인 가입이면 기존 대기 신청을 대체한다.
 */
export async function joinByGuildId(withTransaction: Tx, uid: string, guildId: string, nowISO: string):
  Promise<JoinByGuildIdOutcome> {
  return withTransaction(async tx => {
    const { rows: [g] } = await tx.execute<{ id: string; name: string; join_mode: GuildJoinMode }>(sql`
      select id::text as id, name, join_mode from public.guilds where id = ${guildId} for update`);
    if (!g) return { ok: false, error: 'not-found' };
    return joinGuildTx(tx, uid, g, nowISO, 'code', 'not-found');
  });
}

/**
 * 고유 코드로 들어온다. 가입 방식과 경로(코드, 초대 링크)에 따라 바로 들어가거나(전에 떠났던 길드면 같은 행을 되살린다)
 * 가입 신청을 넣는다. 승인 가입 길드는 서버가 검증한 유효 초대 키가 있을 때만 바로 들어간다.
 * 신청은 한 사람에 하나라 다른 길드에 넣어 둔 신청은 이 신청으로 바뀐다. 들어가면 내 신청은 지운다.
 * 가입과 신청은 알림에 쓸 길드 이름을 함께 돌려준다. 신청은 길드장의 uid와 신청자의 닉네임도 포함한다.
 */
export async function joinByCode(withTransaction: Tx, uid: string, code: string, nowISO: string, via: GuildJoinVia = 'code', inviteKeyHash: string | null = null):
  Promise<JoinOutcome> {
  return withTransaction(async tx => {
    const { rows: [g] } = await tx.execute<{ id: string; name: string; join_mode: GuildJoinMode }>(sql`
      select id::text as id, name, join_mode from public.guilds where code = ${code} for update`);
    if (!g) return { ok: false, error: 'bad-code' };
    return joinGuildTx(tx, uid, g, nowISO, via, 'bad-code', inviteKeyHash);
  });
}

/** 길드원으로 넣는다(떠났던 행은 되살린다). 그 사람의 가입 신청을 지우고 항해일지에 남긴다 */
async function addMember(tx: Executor, guildId: string, uid: string, nowISO: string): Promise<void> {
  await tx.execute(sql`insert into public.guild_members (guild_id, user_id, role, joined_at)
    values (${guildId}, ${uid}, 'member', ${at(nowISO)})
    on conflict (guild_id, user_id) do update set role = 'member', joined_at = excluded.joined_at, left_at = null`);
  await tx.execute(sql`delete from public.guild_join_requests where user_id = ${uid}`);
  await tx.execute(logInsert(guildId, uid, 'join', nowISO));
}

export type DecideOutcome =
  | { ok: true; guild: string }
  | { ok: false; error: 'not-member' | 'not-leader' | 'no-request' | 'already-in-guild' | 'guild-full' };

/**
 * 가입 신청을 승인하거나 거절한다(길드장). 승인하면 길드원으로 넣고, 거절하면 신청만 지운다.
 * 신청한 사람이 그 사이 다른 길드에 들어갔으면 신청을 지우고 already-in-guild다. 인원이 가득 차면 신청을 남긴다.
 */
export async function decideJoinRequest(withTransaction: Tx, uid: string, guildId: string, target: string, approve: boolean,
  nowISO: string): Promise<DecideOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    const me = members?.find(m => m.uid === uid);
    if (!members || !me) return { ok: false, error: 'not-member' };
    if (me.role !== 'leader') return { ok: false, error: 'not-leader' };
    const { rows: [req] } = await tx.execute(sql`select 1 from public.guild_join_requests r
      where r.user_id = ${target} and r.guild_id = ${guildId} and ${requestAlive(nowISO)}`);
    if (!req) return { ok: false, error: 'no-request' };
    const { rows: [g] } = await tx.execute<{ name: string }>(sql`select name from public.guilds where id = ${guildId}`);
    if (!approve) {
      await tx.execute(sql`delete from public.guild_join_requests where user_id = ${target}`);
      return { ok: true, guild: g.name };
    }
    if (await guildIdOf(tx, target)) {
      await tx.execute(sql`delete from public.guild_join_requests where user_id = ${target}`);
      return { ok: false, error: 'already-in-guild' };
    }
    if (members.length >= GUILD_MAX_MEMBERS) return { ok: false, error: 'guild-full' };
    await addMember(tx, guildId, target, nowISO);
    return { ok: true, guild: g.name };
  });
}

/** 내가 넣어 둔 가입 신청을 거두고 해당 길드와 현재 길드장을 돌려준다. 신청이 없으면 null */
export async function cancelJoinRequest(db: Executor, uid: string): Promise<{ guildId: string; leaderId: string | null } | null> {
  const { rows: [r] } = await db.execute<{ guild_id: string; leader_id: string | null }>(sql`
    with deleted as (
      delete from public.guild_join_requests where user_id = ${uid} returning guild_id
    )
    select d.guild_id::text as guild_id, m.user_id::text as leader_id
    from deleted d
    left join public.guild_members m
      on m.guild_id = d.guild_id and m.role = 'leader' and m.left_at is null
    limit 1`);
  return r ? { guildId: r.guild_id, leaderId: r.leader_id } : null;
}

export type SettingsOutcome =
  | { ok: true; joinMode: GuildJoinMode; pitch: string | null }
  | { ok: false; error: 'not-member' | 'not-leader' };

/** 가입 방식과 권유 문구를 바꾼다(길드장). 넘기지 않은 값은 그대로 둔다. 닫아도 이미 들어온 신청은 남는다 */
export async function setJoinSettings(db: Executor, uid: string, guildId: string,
  change: { joinMode?: GuildJoinMode; pitch?: string | null }): Promise<SettingsOutcome> {
  const { rows: [me] } = await db.execute<{ role: GuildRole }>(sql`select role from public.guild_members
    where guild_id = ${guildId} and user_id = ${uid} and left_at is null`);
  if (!me) return { ok: false, error: 'not-member' };
  if (me.role !== 'leader') return { ok: false, error: 'not-leader' };
  const mode = change.joinMode === undefined ? sql`join_mode` : sql`${change.joinMode}`;
  const pitch = change.pitch === undefined ? sql`pitch` : sql`${change.pitch}`;
  const { rows: [g] } = await db.execute<{ join_mode: GuildJoinMode; pitch: string | null }>(sql`update public.guilds
    set join_mode = ${mode}, pitch = ${pitch} where id = ${guildId} returning join_mode, pitch`);
  return { ok: true, joinMode: g.join_mode, pitch: g.pitch };
}

export type RenameGuildOutcome =
  | { ok: true; name: string; gold: number; members: string[] }
  | { ok: false; error: RenameError | 'not-member' | 'restricted' };

/**
 * 길드 이름을 바꾼다(길드장). 길드장의 저장 골드를 빼고, 이름과 마지막 변경 시각, 항해일지(detail에 새 이름)를 한 트랜잭션에 쓴다.
 * 길드 행을 잠가 같은 길드의 변경을 줄 세우고, 저장 행을 잠근 뒤 골드를 확인한다. 저장 버전을 올리므로 이름을 바꾸기 전에
 * 상태를 읽은 액션은 낙관 락에서 거부되고(409) 최신 상태로 다시 시도한다. 저장 행이 없으면 가진 골드가 0이다.
 * ponytail: 다른 길드가 같은 이름으로 동시에 바꾸면 유일 인덱스 위반이 서버 오류가 된다. 잦아지면 위반을 name-taken으로 바꾼다.
 */
export async function renameGuild(withTransaction: Tx, uid: string, guildId: string, name: string, nowISO: string):
  Promise<RenameGuildOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    const me = members?.find(m => m.uid === uid);
    if (!members || !me) return { ok: false, error: 'not-member' };
    const { rows: [g] } = await tx.execute<{ name: string; renamed_at: string | Date | null }>(sql`select name, renamed_at
      from public.guilds where id = ${guildId}`);
    const { rows: taken } = await tx.execute(sql`select 1 from public.guilds where lower(name) = lower(${name}) and id <> ${guildId}`);
    const { rows: [save] } = await tx.execute<{ gold: number | string; restricted: boolean | null }>(sql`select gold, restricted
      from public.saves_current where user_id = ${uid} for update`);
    const gold = Number(save?.gold ?? 0);
    const r = renameOutcome(me, { current: g.name, next: name, taken: taken.length > 0,
      lastRenamedAt: g.renamed_at ? iso(g.renamed_at) : null, nowISO, gold });
    if (!r.ok) return r;
    if (save?.restricted) return { ok: false, error: 'restricted' };
    await tx.execute(goldDebit(uid, GUILD_RENAME_COST));
    await tx.execute(sql`update public.guilds set name = ${name}, renamed_at = ${at(nowISO)} where id = ${guildId}`);
    await tx.execute(sql`insert into public.guild_logs (guild_id, user_id, kind, detail, created_at)
      values (${guildId}, ${uid}, 'rename', ${name}, ${at(nowISO)})`);
    return { ok: true, name, gold: gold - GUILD_RENAME_COST, members: members.map(m => m.uid) };
  });
}

export type RemoveOutcome =
  | { ok: true; result: 'left' | 'dissolved' | 'kicked' }
  | { ok: false; error: 'not-member' | 'not-leader' | 'handover-first' };

/** 떠나기(자기 자신)와 내보내기(다른 길드원). 떠난 선원의 행은 남긴다. 길드장이 혼자 떠나면 길드를 없앤다 */
export async function removeMember(withTransaction: Tx, uid: string, guildId: string, target: string, nowISO: string): Promise<RemoveOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    const me = members?.find(m => m.uid === uid);
    const them = members?.find(m => m.uid === target);
    if (!members || !me || !them) return { ok: false, error: 'not-member' };
    const outcome = removalOutcome(me, them, members.length);
    if (outcome === 'not-leader' || outcome === 'handover-first') return { ok: false, error: outcome };
    if (outcome === 'dissolve') {
      await tx.execute(sql`delete from public.guilds where id = ${guildId}`);
      return { ok: true, result: 'dissolved' };
    }
    await tx.execute(sql`update public.guild_members set left_at = ${at(nowISO)}
      where guild_id = ${guildId} and user_id = ${target}`);
    await tx.execute(sql`delete from public.guild_member_enhancements where guild_id = ${guildId} and user_id = ${target}`);
    await tx.execute(sql`delete from public.guild_invite_keys where guild_id = ${guildId} and user_id = ${target}`);
    await tx.execute(logInsert(guildId, target, outcome === 'leave' ? 'leave' : 'kick', nowISO));
    return { ok: true, result: outcome === 'leave' ? 'left' : 'kicked' };
  });
}

export type HandoverOutcome = { ok: true } | { ok: false; error: 'not-member' | 'not-leader' | 'self' };

/** 길드장을 다른 길드원에게 넘긴다. 나는 일반 길드원이 된다 */
export async function handOver(withTransaction: Tx, uid: string, guildId: string, target: string): Promise<HandoverOutcome> {
  return withTransaction(async tx => {
    const members = await lockMembers(tx, guildId);
    const me = members?.find(m => m.uid === uid);
    if (!members || !me) return { ok: false, error: 'not-member' };
    const outcome = handoverOutcome(me, target);
    if (outcome !== 'ok') return { ok: false, error: outcome };
    if (!members.some(m => m.uid === target)) return { ok: false, error: 'not-member' };
    // 길드장은 길드마다 하나라 먼저 내려놓고 넘긴다
    await tx.execute(sql`update public.guild_members set role = 'member' where guild_id = ${guildId} and user_id = ${uid}`);
    await tx.execute(sql`update public.guild_members set role = 'leader' where guild_id = ${guildId} and user_id = ${target}`);
    return { ok: true };
  });
}

/**
 * 계정 정리에서 그 사용자의 가입 신청, 길드원 행과 항해일지 줄을 모두 지운다(떠난 길드의 기록 포함).
 * 기여 행과 기부 행은 사람 열만 비우고 남긴다 — 길드의 누적 기여도와 레벨, 보너스 기부 기록이 줄지 않는다.
 * 길드장이면 가장 먼저 들어온 길드원에게 길드장을 넘기고, 혼자면 길드를 없앤다.
 */
export async function deleteUserGuild(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.guild_rejoin_cooldowns where user_id = ${uid}`);
  await db.execute(sql`delete from public.guild_join_requests where user_id = ${uid}`);
  await db.execute(sql`delete from public.guild_member_enhancements where user_id = ${uid}`);
  await db.execute(sql`delete from public.guild_invite_keys where user_id = ${uid}`);
  await db.execute(sql`delete from public.guild_logs where user_id = ${uid}`);
  await db.execute(sql`update public.guild_contributions set user_id = null where user_id = ${uid}`);
  await db.execute(sql`update public.guild_bonus_donations set user_id = null where user_id = ${uid}`);
  const { rows: [led] } = await db.execute<{ id: string }>(sql`select guild_id::text as id from public.guild_members
    where user_id = ${uid} and role = 'leader'`);
  await db.execute(sql`delete from public.guild_members where user_id = ${uid}`);
  if (!led) return;
  const { rows: [next] } = await db.execute<{ uid: string }>(sql`select user_id::text as uid from public.guild_members
    where guild_id = ${led.id} and left_at is null order by joined_at, user_id limit 1`);
  if (next) {
    await db.execute(sql`update public.guild_members set role = 'leader' where guild_id = ${led.id} and user_id = ${next.uid}`);
  } else {
    await db.execute(sql`delete from public.guilds where id = ${led.id}`);
  }
}

// ---------- 개발 샌드박스 전용 헬퍼 ----------

const DEV_PUBLIC_GUILD_SPECS: readonly {
  id: string;
  name: string;
  fallbackPrefix: string;
  joinMode: GuildJoinMode;
  pitch: string;
  fillToCap?: boolean;
}[] = [
  { id: '00000000-0000-4000-8000-000000000201', name: '테스트자유단', fallbackPrefix: 'QA자유단', joinMode: 'open', pitch: '누구나 바로 가입할 수 있는 테스트 길드' },
  { id: '00000000-0000-4000-8000-000000000202', name: '테스트승인단', fallbackPrefix: 'QA승인단', joinMode: 'approval', pitch: '길드장 승인이 필요한 테스트 길드' },
  { id: '00000000-0000-4000-8000-000000000203', name: '테스트닫힘단', fallbackPrefix: 'QA닫힘단', joinMode: 'closed', pitch: '신규 가입이 닫힌 테스트 길드' },
  { id: '00000000-0000-4000-8000-000000000204', name: '테스트만석단', fallbackPrefix: 'QA만석단', joinMode: 'open', pitch: '인원이 가득 찬 테스트 길드', fillToCap: true },
];

const DEV_PUBLIC_GUILD_IDS: readonly string[] = DEV_PUBLIC_GUILD_SPECS.map(s => s.id);
const ALL_DEV_BOT_IDS: readonly string[] = Array.from(
  { length: 15 },
  (_, i) => `00000000-0000-4000-8000-0000000001${String(i + 1).padStart(2, '0')}`,
);
const DEV_SANDBOX_MEMBER_GUILD = '테스트함대';
const DEV_SANDBOX_LEADER_GUILD = '내테스트단';
const DEV_LEVEL_SENTINEL_DAY = '2000-01-01';

/** 호출자별 샌드박스 길드의 결정적 고정 UUID를 계산한다 */
function sandboxGuildIdFor(uid: string, kind: 'member' | 'leader'): string {
  const hex = createHash('sha256').update(`pf-dev-sandbox:${kind}:${uid}`).digest('hex');
  const prefix = kind === 'member' ? 'd3700001' : 'd3700002';
  return `${prefix}-${hex.slice(0, 4)}-4${hex.slice(5, 8)}-8${hex.slice(9, 12)}-${hex.slice(12, 24)}`;
}

/** 개발 샌드박스·공개 픽스처 길드 식별자인지 판별한다 */
function isDevFixtureGuildId(id: string): boolean {
  return DEV_PUBLIC_GUILD_IDS.includes(id) || id.startsWith('d3700001-') || id.startsWith('d3700002-');
}

/** 호출자가 소유한 샌드박스 길드인지 판별한다 */
function isOwnedSandboxGuildId(uid: string, guildId: string): boolean {
  return guildId === sandboxGuildIdFor(uid, 'member') || guildId === sandboxGuildIdFor(uid, 'leader');
}

export type DevSandboxGuildError = 'no-guild' | 'not-sandbox-guild';

/** 호출자의 활성 길드가 본인 소유 샌드박스 길드인지 확인하고 길드 행을 잠근다 */
async function lockOwnedSandboxGuild(
  tx: Executor,
  uid: string,
): Promise<{ ok: true; guildId: string; members: GuildActor[] } | { ok: false; error: DevSandboxGuildError }> {
  const guildId = await guildIdOf(tx, uid);
  if (!guildId) return { ok: false, error: 'no-guild' };
  if (!isOwnedSandboxGuildId(uid, guildId)) return { ok: false, error: 'not-sandbox-guild' };
  const members = await lockMembers(tx, guildId);
  if (!members?.some(m => m.uid === uid)) return { ok: false, error: 'no-guild' };
  return { ok: true, guildId, members };
}

/** 개발용 길드 행을 고정 UUID로 삽입하며 이름 충돌 시 대체 이름으로 전환해 기존 길드를 보존한다 */
async function insertDevGuildRow(
  db: Executor,
  id: string,
  preferredName: string,
  fallbackNames: readonly string[],
  joinMode: GuildJoinMode,
  pitch: string | null,
  nowISO: string,
): Promise<{ id: string; name: string }> {
  const candidates = [preferredName, ...fallbackNames];
  for (const candidateName of candidates) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = guildCode(n => randomInt(n));
      const { rows } = await db.execute<{ id: string; name: string }>(sql`
        insert into public.guilds (id, name, code, join_mode, pitch, created_at)
        values (${id}::uuid, ${candidateName}, ${code}, ${joinMode}, ${pitch}, ${at(nowISO)})
        on conflict do nothing
        returning id::text as id, name`);
      if (rows[0]?.id) return rows[0];
      const { rows: taken } = await db.execute(sql`
        select 1 from public.guilds where lower(name) = lower(${candidateName})`);
      if (taken.length > 0) break;
    }
  }
  throw new Error(`failed to insert dev guild: ${preferredName}`);
}

/** 활성 길드에서 사용자를 안전히 분리한다(길드 행 잠금 후 다른 길드원이 있으면 위임 후 이탈, 단독이면 해산) */
async function detachUserFromActiveGuild(tx: Executor, uid: string, nowISO: string): Promise<void> {
  await tx.execute(sql`delete from public.guild_join_requests where user_id = ${uid}`);
  await tx.execute(sql`delete from public.guild_rejoin_cooldowns where user_id = ${uid}`);
  const { rows: [active] } = await tx.execute<{ id: string }>(sql`
    select guild_id::text as id from public.guild_members
    where user_id = ${uid} and left_at is null`);
  if (!active) return;

  const { rows: [locked] } = await tx.execute<{ id: string }>(sql`
    select id::text as id from public.guilds where id = ${active.id} for update`);
  if (!locked) return;

  const { rows: [member] } = await tx.execute<{ role: GuildRole }>(sql`
    select role from public.guild_members
    where guild_id = ${active.id} and user_id = ${uid} and left_at is null`);
  if (!member) return;

  await tx.execute(sql`delete from public.guild_member_enhancements where guild_id = ${active.id} and user_id = ${uid}`);
  await tx.execute(sql`delete from public.guild_invite_keys where guild_id = ${active.id} and user_id = ${uid}`);

  if (member.role === 'leader') {
    const { rows: [next] } = await tx.execute<{ uid: string }>(sql`
      select user_id::text as uid from public.guild_members
      where guild_id = ${active.id} and user_id <> ${uid} and left_at is null
      order by joined_at, user_id limit 1`);
    if (next) {
      await tx.execute(sql`update public.guild_members set role = 'member', left_at = ${at(nowISO)}
        where guild_id = ${active.id} and user_id = ${uid}`);
      await tx.execute(sql`update public.guild_members set role = 'leader'
        where guild_id = ${active.id} and user_id = ${next.uid}`);
    } else {
      await tx.execute(sql`delete from public.guilds where id = ${active.id}`);
    }
    return;
  }

  await tx.execute(sql`update public.guild_members set left_at = ${at(nowISO)}
    where guild_id = ${active.id} and user_id = ${uid}`);
}

/** 공개 픽스처 길드 행을 잠그고 일반 사용자가 활성 소속된 공개 픽스처 길드 ID 집합을 반환한다 */
async function occupiedPublicFixtureIds(tx: Executor): Promise<Set<string>> {
  await tx.execute(sql`select id::text as id from public.guilds
    where id = any(${uuidArray(DEV_PUBLIC_GUILD_IDS)}) for update`);
  const { rows } = await tx.execute<{ id: string }>(sql`
    select distinct m.guild_id::text as id
    from public.guild_members m
    where m.guild_id = any(${uuidArray(DEV_PUBLIC_GUILD_IDS)})
      and m.left_at is null
      and not (m.user_id = any(${uuidArray(ALL_DEV_BOT_IDS)}))`);
  return new Set(rows.map(r => r.id));
}

/** 봇이 픽스처 길드에만 속한 경우 회수해 사용 가능 상태로 만들고 일반 길드·실사용자 소속 공개 길드이면 건드리지 않는다 */
async function reclaimFixtureBot(tx: Executor, botId: string, nowISO: string): Promise<boolean> {
  const currentGuildId = await guildIdOf(tx, botId);
  if (!currentGuildId) return true;
  if (!isDevFixtureGuildId(currentGuildId)) return false;
  if (DEV_PUBLIC_GUILD_IDS.includes(currentGuildId)) {
    const { rows } = await tx.execute(sql`
      select 1 from public.guild_members
      where guild_id = ${currentGuildId}
        and left_at is null
        and not (user_id = any(${uuidArray(ALL_DEV_BOT_IDS)}))
      limit 1`);
    if (rows.length > 0) return false;
  }
  await detachUserFromActiveGuild(tx, botId, nowISO);
  return true;
}

/** 주어진 후보 봇 중 현재 어떤 길드에도 소속되지 않은 id만 추려 반환한다 */
async function freeBotIds(db: Executor, candidates: readonly string[]): Promise<string[]> {
  if (candidates.length === 0) return [];
  const { rows } = await db.execute<{ uid: string }>(sql`
    select user_id::text as uid from public.guild_members
    where left_at is null and user_id = any(${uuidArray(candidates)})`);
  const busy = new Set(rows.map(r => r.uid));
  return candidates.filter(id => !busy.has(id));
}

/** 공개 길드 목록 QA용 테스트 길드 4종(자유·승인·닫힘·만석)을 고정 UUID 기준으로 시딩하거나 정리한다 */
export async function devSeedPublicGuilds(
  withTransaction: Tx,
  botIds: string[],
  clean = false,
): Promise<{ count: number }> {
  return withTransaction(async tx => {
    const occupied = await occupiedPublicFixtureIds(tx);
    const mutableIds = DEV_PUBLIC_GUILD_IDS.filter(id => !occupied.has(id));
    if (clean) {
      if (mutableIds.length === 0) return { count: 0 };
      const res = await tx.execute(sql`delete from public.guilds where id = any(${uuidArray(mutableIds)})`);
      return { count: res.rowCount ?? 0 };
    }

    if (mutableIds.length > 0) {
      await tx.execute(sql`delete from public.guilds where id = any(${uuidArray(mutableIds)})`);
    }
    const specsToSeed = DEV_PUBLIC_GUILD_SPECS.filter(s => !occupied.has(s.id));
    if (specsToSeed.length === 0) return { count: 0 };

    const uniqueBots = [...new Set(botIds)];
    const nowISO = new Date().toISOString();
    const needed = specsToSeed.reduce((sum, s) => sum + (s.fillToCap ? GUILD_MAX_MEMBERS : 1), 0);
    const free = await freeBotIds(tx, uniqueBots);
    const pool: string[] = [...free];
    if (pool.length < needed) {
      const poolSet = new Set(pool);
      for (const botId of uniqueBots) {
        if (pool.length >= needed) break;
        if (poolSet.has(botId)) continue;
        if (!await reclaimFixtureBot(tx, botId, nowISO)) continue;
        pool.push(botId);
        poolSet.add(botId);
      }
    }
    if (pool.length === 0) return { count: 0 };

    let cursor = 0;
    let created = 0;

    for (const spec of specsToSeed) {
      if (cursor >= pool.length) break;
      const leaderId = pool[cursor++];
      const fallbackNames = Array.from({ length: 8 }, (_, i) => `${spec.fallbackPrefix}${i + 1}`);
      const guild = await insertDevGuildRow(tx, spec.id, spec.name, fallbackNames, spec.joinMode, spec.pitch, nowISO);
      await tx.execute(sql`insert into public.guild_members (guild_id, user_id, role, joined_at)
        values (${guild.id}, ${leaderId}, 'leader', ${at(nowISO)})`);
      await tx.execute(sql`delete from public.guild_join_requests where user_id = ${leaderId}`);
      await tx.execute(logInsert(guild.id, leaderId, 'join', nowISO));

      if (spec.fillToCap) {
        const extraCount = Math.min(GUILD_MAX_MEMBERS - 1, pool.length - cursor);
        for (let i = 0; i < extraCount; i++) {
          const memberId = pool[cursor++];
          await tx.execute(sql`insert into public.guild_members (guild_id, user_id, role, joined_at)
            values (${guild.id}, ${memberId}, 'member', ${at(nowISO)})`);
          await tx.execute(sql`delete from public.guild_join_requests where user_id = ${memberId}`);
        }
      }
      created++;
    }

    return { count: created };
  });
}

/** 사용자를 비소속·일반 길드원·길드장 샌드박스 상태로 즉시 전환한다 */
export async function devJoinSandboxGuild(
  withTransaction: Tx,
  uid: string,
  botIds: string[],
  role: 'none' | 'member' | 'leader',
  memberCount?: number,
): Promise<{ guildId: string | null; guildName: string | null }> {
  return withTransaction(async tx => {
    const nowISO = new Date().toISOString();
    const ownFixtureIds = [sandboxGuildIdFor(uid, 'member'), sandboxGuildIdFor(uid, 'leader')];

    if (role === 'none') {
      await detachUserFromActiveGuild(tx, uid, nowISO);
      await tx.execute(sql`delete from public.guilds where id = any(${uuidArray(ownFixtureIds)})`);
      return { guildId: null, guildName: null };
    }

    const uniqueBots = [...new Set(botIds.filter(id => id !== uid))];
    const hex4 = createHash('sha256').update(uid).digest('hex').slice(0, 4);

    if (role === 'member') {
      if (uniqueBots.length === 0) return { guildId: null, guildName: null };
      const freeAll = await freeBotIds(tx, uniqueBots);
      let leaderBot: string | null = freeAll[0] ?? null;
      if (!leaderBot) {
        for (const botId of uniqueBots) {
          if (await reclaimFixtureBot(tx, botId, nowISO)) {
            leaderBot = botId;
            break;
          }
        }
      }
      if (!leaderBot) return { guildId: null, guildName: null };

      await detachUserFromActiveGuild(tx, uid, nowISO);
      await tx.execute(sql`delete from public.guilds where id = any(${uuidArray(ownFixtureIds)})`);

      const guildId = sandboxGuildIdFor(uid, 'member');
      const fallbackNames = [`함대${hex4}`, ...Array.from({ length: 8 }, (_, i) => `함대${hex4}_${i + 1}`)];
      const guild = await insertDevGuildRow(
        tx,
        guildId,
        DEV_SANDBOX_MEMBER_GUILD,
        fallbackNames,
        'open',
        '개발 샌드박스 테스트 함대입니다.',
        nowISO,
      );
      await tx.execute(sql`insert into public.guild_members (guild_id, user_id, role, joined_at)
        values (${guild.id}, ${leaderBot}, 'leader', ${at(nowISO)})`);
      await tx.execute(sql`delete from public.guild_join_requests where user_id = ${leaderBot}`);
      await tx.execute(logInsert(guild.id, leaderBot, 'join', nowISO));
      await addMember(tx, guild.id, uid, nowISO);

      const restBots = uniqueBots.filter(id => id !== leaderBot);
      const wantExtra = Math.min(GUILD_MAX_MEMBERS - 2, restBots.length, Math.max(1, (memberCount ?? 3) - 2));
      const free = await freeBotIds(tx, restBots);
      const chosen: string[] = [...free.slice(0, wantExtra)];
      if (chosen.length < wantExtra) {
        const chosenSet = new Set(chosen);
        for (const botId of restBots) {
          if (chosen.length >= wantExtra) break;
          if (chosenSet.has(botId)) continue;
          if (!await reclaimFixtureBot(tx, botId, nowISO)) continue;
          chosen.push(botId);
          chosenSet.add(botId);
        }
      }
      for (const botId of chosen) {
        await addMember(tx, guild.id, botId, nowISO);
      }

      return { guildId: guild.id, guildName: guild.name };
    }

    // role === 'leader'
    await detachUserFromActiveGuild(tx, uid, nowISO);
    await tx.execute(sql`delete from public.guilds where id = any(${uuidArray(ownFixtureIds)})`);

    const guildId = sandboxGuildIdFor(uid, 'leader');
    const fallbackNames = [`내단${hex4}`, ...Array.from({ length: 8 }, (_, i) => `내단${hex4}_${i + 1}`)];
    const guild = await insertDevGuildRow(
      tx,
      guildId,
      DEV_SANDBOX_LEADER_GUILD,
      fallbackNames,
      'approval',
      '개발 샌드박스 내 테스트 길드입니다.',
      nowISO,
    );
    await tx.execute(sql`insert into public.guild_members (guild_id, user_id, role, joined_at)
      values (${guild.id}, ${uid}, 'leader', ${at(nowISO)})`);
    await tx.execute(logInsert(guild.id, uid, 'join', nowISO));

    const wantMembers = Math.min(
      GUILD_MAX_MEMBERS - 1,
      uniqueBots.length,
      Math.max(1, (memberCount ?? 3) - 1),
    );
    const free = await freeBotIds(tx, uniqueBots);
    const chosen: string[] = [...free.slice(0, wantMembers)];
    if (chosen.length < wantMembers) {
      const chosenSet = new Set(chosen);
      for (const botId of uniqueBots) {
        if (chosen.length >= wantMembers) break;
        if (chosenSet.has(botId)) continue;
        if (!await reclaimFixtureBot(tx, botId, nowISO)) continue;
        chosen.push(botId);
        chosenSet.add(botId);
      }
    }
    for (const botId of chosen) {
      await addMember(tx, guild.id, botId, nowISO);
    }

    return { guildId: guild.id, guildName: guild.name };
  });
}

/** 현재 활성 샌드박스 길드에 더미 길드원을 추가하거나(양수) 제거한다(음수). 길드 행 잠금 안에서 10명 상한을 준수한다 */
export async function devAddDummyGuildMembers(
  withTransaction: Tx,
  uid: string,
  botIds: string[],
  count: number,
): Promise<{ ok: true; changed: number } | { ok: false; error: DevSandboxGuildError }> {
  return withTransaction(async tx => {
    const locked = await lockOwnedSandboxGuild(tx, uid);
    if (!locked.ok) return locked;

    const { guildId, members } = locked;
    if (!Number.isFinite(count) || Math.trunc(count) === 0) return { ok: true, changed: 0 };
    const uniqueBots = [...new Set(botIds.filter(id => id !== uid))];
    if (uniqueBots.length === 0) return { ok: true, changed: 0 };
    const nowISO = new Date().toISOString();

    if (count > 0) {
      const slots = Math.max(0, GUILD_MAX_MEMBERS - members.length);
      const want = Math.min(slots, Math.floor(count));
      if (want <= 0) return { ok: true, changed: 0 };

      let added = 0;
      for (const botId of uniqueBots) {
        if (added >= want) break;
        if (await guildIdOf(tx, botId)) continue;
        await addMember(tx, guildId, botId, nowISO);
        added++;
      }
      return { ok: true, changed: added };
    }

    const removeLimit = Math.abs(Math.trunc(count));
    const { rows: victims } = await tx.execute<{ uid: string }>(sql`
      select user_id::text as uid from public.guild_members
      where guild_id = ${guildId}
        and left_at is null
        and role = 'member'
        and user_id <> ${uid}
        and user_id = any(${uuidArray(uniqueBots)})
      order by joined_at desc, user_id desc
      limit ${removeLimit}`);
    if (victims.length === 0) return { ok: true, changed: 0 };

    const victimIds = victims.map(v => v.uid);
    await tx.execute(sql`update public.guild_members set left_at = ${at(nowISO)}
      where guild_id = ${guildId} and user_id = any(${uuidArray(victimIds)})`);
    await tx.execute(sql`delete from public.guild_member_enhancements
      where guild_id = ${guildId} and user_id = any(${uuidArray(victimIds)})`);
    await tx.execute(sql`delete from public.guild_invite_keys
      where guild_id = ${guildId} and user_id = any(${uuidArray(victimIds)})`);
    return { ok: true, changed: victimIds.length };
  });
}

/** 현재 활성 샌드박스 길드에 비소속 더미 봇의 가입 신청을 최대 count건 시딩한다 */
export async function devSeedGuildJoinRequests(
  withTransaction: Tx,
  uid: string,
  botIds: string[],
  count: number,
): Promise<{ ok: true; count: number } | { ok: false; error: DevSandboxGuildError }> {
  return withTransaction(async tx => {
    const locked = await lockOwnedSandboxGuild(tx, uid);
    if (!locked.ok) return locked;

    const { guildId } = locked;
    const want = Number.isFinite(count) ? Math.floor(count) : 0;
    if (want <= 0) return { ok: true, count: 0 };

    const uniqueBots = [...new Set(botIds.filter(id => id !== uid))];
    const free = await freeBotIds(tx, uniqueBots);
    if (free.length === 0) return { ok: true, count: 0 };

    const { rows: existing } = await tx.execute<{ uid: string }>(sql`
      select user_id::text as uid from public.guild_join_requests
      where guild_id = ${guildId} and user_id = any(${uuidArray(free)})`);
    const existingSet = new Set(existing.map(r => r.uid));
    const ordered = [
      ...free.filter(id => !existingSet.has(id)),
      ...free.filter(id => existingSet.has(id)),
    ].slice(0, want);

    const nowISO = new Date().toISOString();
    for (const botId of ordered) {
      await tx.execute(sql`insert into public.guild_join_requests (user_id, guild_id, created_at)
        values (${botId}, ${guildId}, ${at(nowISO)})
        on conflict (user_id) do update set guild_id = excluded.guild_id, created_at = excluded.created_at`);
    }
    return { ok: true, count: ordered.length };
  });
}

/** 현재 활성 샌드박스 길드의 누적 기여도를 지정 레벨(1~10)의 기준값으로 맞춘다 */
export async function devSetGuildLevel(
  withTransaction: Tx,
  uid: string,
  level: number,
): Promise<{ ok: true; level: number; total: number } | { ok: false; error: DevSandboxGuildError }> {
  return withTransaction(async tx => {
    const locked = await lockOwnedSandboxGuild(tx, uid);
    if (!locked.ok) return locked;

    const { guildId } = locked;
    const clamped = Math.max(1, Math.min(GUILD_MAX_LEVEL, Math.floor(Number.isFinite(level) ? level : 1)));
    const total = GUILD_LEVEL_FLOORS[clamped - 1];

    await tx.execute(sql`delete from public.guild_contributions where guild_id = ${guildId}`);
    if (total > 0) {
      await tx.execute(sql`insert into public.guild_contributions (guild_id, user_id, day, fame, clears)
        values (${guildId}, ${uid}, ${DEV_LEVEL_SENTINEL_DAY}::date, 0, ${total})`);
    }
    return { ok: true, level: clamped, total };
  });
}

/** 현재 활성 샌드박스 길드의 5대 보너스 기본 단계를 일괄 설정한다(rank <= 1이면 행 정리) */
export async function devSetGuildBonusRanks(
  withTransaction: Tx,
  uid: string,
  rank: number,
): Promise<{ ok: true; rank: number } | { ok: false; error: DevSandboxGuildError }> {
  return withTransaction(async tx => {
    const locked = await lockOwnedSandboxGuild(tx, uid);
    if (!locked.ok) return locked;

    const { guildId } = locked;
    const clamped = Math.max(0, Math.min(GUILD_BONUS_MAX_RANK, Math.floor(Number.isFinite(rank) ? rank : 1)));
    if (clamped <= 1) {
      await tx.execute(sql`delete from public.guild_bonuses where guild_id = ${guildId}`);
      return { ok: true, rank: clamped };
    }

    await tx.execute(sql`insert into public.guild_bonuses (guild_id, bonus, rank, pool)
      select ${guildId}::uuid, b, ${clamped}::smallint, 0::bigint
      from unnest(${textArray(GUILD_BONUS_IDS)}) as b
      on conflict (guild_id, bonus) do update set rank = excluded.rank, pool = 0`);
    return { ok: true, rank: clamped };
  });
}

/** 오늘 날짜의 본인 샌드박스 길드 기여 행을 지우고 활성 샌드박스 길드의 이름 변경 제한 시각을 초기화한다 */
export async function devResetGuildDailyLimits(tx: Executor, uid: string, today: string): Promise<void> {
  const ownedIds = [sandboxGuildIdFor(uid, 'member'), sandboxGuildIdFor(uid, 'leader')];
  await tx.execute(sql`delete from public.guild_contributions
    where user_id = ${uid} and day = ${today}::date and guild_id = any(${uuidArray(ownedIds)})`);
  const guildId = await guildIdOf(tx, uid);
  if (guildId && isOwnedSandboxGuildId(uid, guildId)) {
    await tx.execute(sql`select 1 from public.guilds where id = ${guildId} for update`);
    await tx.execute(sql`update public.guilds set renamed_at = null where id = ${guildId}`);
  }
}

/** 현재 활성 샌드박스 길드에 유효(또는 만료) 테스트 초대 키를 발급한다 */
export async function devCreateTestInvite(
  withTransaction: Tx,
  uid: string,
  expired = false,
): Promise<{ ok: true; code: string; key: string } | { ok: false; error: DevSandboxGuildError }> {
  return withTransaction(async tx => {
    const locked = await lockOwnedSandboxGuild(tx, uid);
    if (!locked.ok) return locked;

    const { guildId } = locked;
    const { rows: [g] } = await tx.execute<{ code: string }>(sql`
      select code from public.guilds where id = ${guildId}`);
    if (!g) return { ok: false, error: 'no-guild' };

    const key = randomBytes(16).toString('base64url');
    const keyHash = createHash('sha256').update(key).digest('hex');
    const createdAtISO = expired
      ? new Date(Date.now() - GUILD_INVITE_KEY_TTL_MS - 3_600_000).toISOString()
      : new Date().toISOString();

    await tx.execute(sql`insert into public.guild_invite_keys (guild_id, user_id, key_hash, created_at)
      values (${guildId}, ${uid}, ${keyHash}, ${at(createdAtISO)})`);
    return { ok: true, code: g.code, key };
  });
}

/** 계정 완전 초기화용 — 활성·과거 길드 소속, 가입 신청, 자유 강화, 초대 키를 정리한다 */
export async function devCleanUserGuildData(tx: Executor, uid: string): Promise<void> {
  await deleteUserGuild(tx, uid);
}
