import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '../_db/client.js';
import { catalogFishById } from '../../src/game/content/catalog.js';
import { RARITY_ORDER, rarityShareOf } from '../../src/game/rules/logic.js';
import type { RarityId } from '../../src/game/rules/logic.js';
import type { SpotId } from '../../src/game/content/spots.js';
import { emptyIntegrityState, parseIntegrityConfig, sanitizeIntegrityState } from '../../src/game/rules/integrity.js';
import type { IntegrityEvaluation, IntegrityState, ZoneDispersionSignal } from '../../src/game/rules/integrity.js';
import { at } from './json.js';
import { isCatchEventSql } from './telemetry.js';

/** 계정의 현재 가중치 상태를 읽는다. 행이 없으면 빈 상태다 */
export async function readIntegrityState(db: Executor, uid: string): Promise<IntegrityState> {
  const { rows } = await db.execute<{ pressure: number; samples: unknown }>(
    sql`select pressure, samples from public.integrity_states where user_id = ${uid}`,
  );
  if (rows.length === 0) return emptyIntegrityState();
  return sanitizeIntegrityState({ pressure: Number(rows[0].pressure), samples: rows[0].samples });
}

export function integrityStateFragment(guard: SQL, uid: string, evaluation: IntegrityEvaluation, nowISO: string): SQL {
  return sql`insert into public.integrity_states (user_id, pressure, stage, samples, updated_at)
    select ${uid}, ${evaluation.pressureAfter}, ${evaluation.stageAfter}, ${JSON.stringify(evaluation.state.samples)}::jsonb, ${at(nowISO)}
    where ${guard}
    on conflict (user_id) do update set
      pressure = excluded.pressure,
      stage = excluded.stage,
      samples = excluded.samples,
      updated_at = excluded.updated_at
    where public.integrity_states.pressure = ${evaluation.stateBefore.pressure}
      and public.integrity_states.samples = ${JSON.stringify(evaluation.stateBefore.samples)}::jsonb`;
}

export function integrityEventFragment(
  guard: SQL,
  uid: string,
  evaluation: IntegrityEvaluation,
  nowISO: string,
  guardState: IntegrityState = evaluation.stateBefore,
): SQL | null {
  const stageChanged = evaluation.stageBefore !== evaluation.stageAfter;
  if ((!evaluation.triggered || !evaluation.signal) && !stageChanged) return null;
  const detector = evaluation.signal?.detector ?? 'decay';
  const signal = evaluation.signal ?? { kind: 'leak' };
  return sql`insert into public.integrity_events
      (user_id, detector, signal, pressure_before, pressure_after, stage_before, stage_after, created_at)
    select ${uid}, ${detector}, ${JSON.stringify(signal)}::jsonb,
      ${evaluation.pressureBefore}, ${evaluation.pressureAfter}, ${evaluation.stageBefore}, ${evaluation.stageAfter}, ${at(nowISO)}
    where ${guard}
      and (
        not exists (select 1 from public.integrity_states s where s.user_id = ${uid})
        or exists (select 1 from public.integrity_states s
          where s.user_id = ${uid}
            and s.pressure = ${guardState.pressure}
            and s.samples = ${JSON.stringify(guardState.samples)}::jsonb)
      )`;
}

export interface ZonePressureUpdate {
  pressureBefore: number;
  pressureAfter: number;
  stageBefore: number;
  stageAfter: number;
}

export async function applyZoneDispersion(
  tx: Executor,
  uid: string,
  signal: ZoneDispersionSignal,
  pressureStep: number,
  stageOf: (pressure: number) => number,
  nowISO: string,
): Promise<ZonePressureUpdate | null> {
  await tx.execute(sql`insert into public.integrity_states (user_id, pressure, stage, samples, updated_at)
    values (${uid}, 0, 0, '[]'::jsonb, ${at(nowISO)})
    on conflict (user_id) do nothing`);
  const { rows } = await tx.execute<{ pressure: number; stage: number }>(
    sql`select pressure, stage from public.integrity_states where user_id = ${uid} for update`,
  );
  const { rows: resetRows } = await tx.execute<{ reset_after: boolean }>(sql`
    select coalesce(max(created_at) >= ${at(signal.lastSampleAt)}, false) as reset_after
    from public.integrity_events
    where user_id = ${uid} and detector = 'manual' and signal->>'reason' = 'reset'`);
  if (resetRows[0]?.reset_after) return null;
  const pressureBefore = rows.length > 0 ? Number(rows[0].pressure) : 0;
  const stageBefore = rows.length > 0 ? Number(rows[0].stage) : 0;
  if (stageBefore >= 2) return null;
  const pressureAfter = pressureBefore + pressureStep;
  const stageAfter = stageOf(pressureAfter);
  const applied = await tx.execute(sql`insert into public.integrity_states (user_id, pressure, stage, samples, updated_at)
    values (${uid}, ${pressureAfter}, ${stageAfter}, '[]'::jsonb, ${at(nowISO)})
    on conflict (user_id) do update set
      pressure = excluded.pressure,
      stage = excluded.stage,
      updated_at = excluded.updated_at
    where public.integrity_states.pressure = ${pressureBefore}`);
  if ((applied.rowCount ?? 0) === 0) return null;
  await tx.execute(sql`insert into public.integrity_events
      (user_id, detector, signal, pressure_before, pressure_after, stage_before, stage_after, created_at)
    values (${uid}, 'zone-delta-dispersion', ${JSON.stringify(signal)}::jsonb,
      ${pressureBefore}, ${pressureAfter}, ${stageBefore}, ${stageAfter}, ${at(nowISO)})`);
  return { pressureBefore, pressureAfter, stageBefore, stageAfter };
}

export async function resetIntegrityState(db: Executor, uid: string, nowISO: string): Promise<void> {
  const { rows } = await db.execute<{ pressure: number; stage: number }>(
    sql`select pressure, stage from public.integrity_states where user_id = ${uid}`);
  const pressureBefore = rows.length > 0 ? Number(rows[0].pressure) : 0;
  const stageBefore = rows.length > 0 ? Number(rows[0].stage) : 0;
  await db.execute(sql`insert into public.integrity_states (user_id, pressure, stage, samples, updated_at)
    values (${uid}, 0, 0, '[]'::jsonb, ${at(nowISO)})
    on conflict (user_id) do update set pressure = 0, stage = 0, samples = '[]'::jsonb, updated_at = excluded.updated_at`);
  await db.execute(sql`insert into public.integrity_events
      (user_id, detector, signal, pressure_before, pressure_after, stage_before, stage_after, created_at)
    values (${uid}, 'manual', ${JSON.stringify({ kind: 'manual', reason: 'reset' })}::jsonb,
      ${pressureBefore}, 0, ${stageBefore}, 0, ${at(nowISO)})`);
}

/** 계정 정리에서 사용자의 가중치 상태와 변화 이력을 모두 지운다 */
export async function deleteUserIntegrity(db: Executor, uid: string): Promise<void> {
  await db.execute(sql`delete from public.integrity_events where user_id = ${uid}`);
  await db.execute(sql`delete from public.integrity_states where user_id = ${uid}`);
}

/** 개발 전용 — 계정의 현재 가중치 단계·압력·표본 수를 읽는다 */
export async function devGetIntegrity(
  db: Executor,
  uid: string,
): Promise<{ stage: number; pressure: number; samples: number }> {
  const { rows } = await db.execute<{ stage: number; pressure: number; samples: unknown }>(
    sql`select stage, pressure, samples from public.integrity_states where user_id = ${uid}`,
  );
  if (rows.length === 0) return { stage: 0, pressure: 0, samples: 0 };
  const row = rows[0];
  return {
    stage: Number(row.stage),
    pressure: Number(row.pressure),
    samples: Array.isArray(row.samples) ? row.samples.length : 0,
  };
}

/** 개발 전용 — 계정의 가중치 구간(0·1·2)과 해당 구간의 압력을 즉시 설정한다 */
export async function devSetIntegrityStage(
  db: Executor,
  uid: string,
  stage: 0 | 1 | 2,
  nowISO: string,
): Promise<void> {
  const config = parseIntegrityConfig(process.env.DRAW_WEIGHTING_CONFIG);
  const pressure = stage === 0
    ? 0
    : stage === 1
      ? (config ? config.midPressure : 1)
      : (config ? config.highPressure : 2);
  await db.execute(sql`insert into public.integrity_states (user_id, pressure, stage, samples, updated_at)
    values (${uid}, ${pressure}, ${stage}, '[]'::jsonb, ${at(nowISO)})
    on conflict (user_id) do update set
      pressure = excluded.pressure,
      stage = excluded.stage,
      samples = '[]'::jsonb,
      updated_at = excluded.updated_at`);
}

/** 개발 전용 — 계정의 가중치 상태와 이력을 단일 문장으로 초기화하는 SQL 조각 */
export function devResetIntegrityFragment(uid: string): SQL {
  return sql`with cleared_events as (
    delete from public.integrity_events where user_id = ${uid}
  )
  delete from public.integrity_states where user_id = ${uid}`;
}

/** 개발 전용 — 계정의 가중치 상태와 이력을 초기화한다 */
export async function devResetIntegrity(db: Executor, uid: string): Promise<void> {
  await db.execute(devResetIntegrityFragment(uid));
}

export interface IntegrityStageAccount {
  userId: string;
  pressure: number;
  stage: number;
  modifier: number | null;
  updatedAt: unknown;
}

export interface IntegrityStageSummary {
  stage: number;
  count: number;
  accounts: IntegrityStageAccount[];
}

export async function listIntegrityStages(
  db: Executor,
  modifierForStage: (stage: number) => number | null = () => null,
): Promise<IntegrityStageSummary[]> {
  const { rows } = await db.execute<{ user_id: string; pressure: number; stage: number; updated_at: unknown }>(sql`
    select user_id, pressure, stage, updated_at
    from public.integrity_states
    order by stage, user_id`);
  const grouped = new Map<number, IntegrityStageAccount[]>();
  for (const r of rows) {
    const stage = Number(r.stage);
    const accounts = grouped.get(stage) ?? [];
    accounts.push({
      userId: r.user_id,
      pressure: Number(r.pressure),
      stage,
      modifier: modifierForStage(stage),
      updatedAt: r.updated_at,
    });
    grouped.set(stage, accounts);
  }
  return [...grouped.entries()].sort((a, b) => a[0] - b[0])
    .map(([stage, accounts]) => ({ stage, count: accounts.length, accounts }));
}

export interface IntegrityEventRow {
  id: number;
  userId: string;
  detector: string;
  signal: unknown;
  pressureBefore: number;
  pressureAfter: number;
  stageBefore: number;
  stageAfter: number;
  createdAt: unknown;
}

/** 변화 이력 — 최신 순. user를 주면 그 계정만 본다 */
export async function listIntegrityEvents(db: Executor, user: string | null, limit: number): Promise<IntegrityEventRow[]> {
  const filter = user === null ? sql`true` : sql`user_id = ${user}`;
  const { rows } = await db.execute<{
    id: number; user_id: string; detector: string; signal: unknown;
    pressure_before: number; pressure_after: number; stage_before: number; stage_after: number; created_at: unknown;
  }>(sql`select id, user_id, detector, signal, pressure_before, pressure_after, stage_before, stage_after, created_at
    from public.integrity_events
    where ${filter}
    order by id desc
    limit ${limit}`);
  return rows.map(r => ({
    id: Number(r.id), userId: r.user_id, detector: r.detector, signal: r.signal,
    pressureBefore: Number(r.pressure_before), pressureAfter: Number(r.pressure_after),
    stageBefore: Number(r.stage_before), stageAfter: Number(r.stage_after), createdAt: r.created_at,
  }));
}

interface CohortAcc {
  total: number;
  /** `${weighting}|${spot}` → 캐치 수 */
  spotWeights: Map<string, { spot: string; weighting: number; n: number }>;
  counts: Record<RarityId, number>;
}

const emptyCounts = (): Record<RarityId, number> => ({ common: 0, rare: 0, epic: 0, legendary: 0 });
const emptyCohort = (): CohortAcc => ({ total: 0, spotWeights: new Map(), counts: emptyCounts() });

const sharesOf = (counts: Record<RarityId, number>, total: number): Record<RarityId, number> => ({
  common: total > 0 ? counts.common / total : 0,
  rare: total > 0 ? counts.rare / total : 0,
  epic: total > 0 ? counts.epic / total : 0,
  legendary: total > 0 ? counts.legendary / total : 0,
});

function expectedShares(acc: CohortAcc): Record<RarityId, number> {
  const out = emptyCounts();
  if (acc.total === 0) return out;
  for (const { spot, weighting, n } of acc.spotWeights.values()) {
    for (const rarity of RARITY_ORDER) {
      const highMult = rarity === 'common'
        ? 1
        : weighting * (rarity === 'legendary' ? weighting : 1);
      try { out[rarity] += rarityShareOf(spot as SpotId, rarity) * highMult * (n / acc.total); } catch { /* 알 수 없는 수역은 기준에서 뺀다 */ }
    }
  }
  const sum = RARITY_ORDER.reduce((s, r) => s + out[r], 0);
  return sum > 0
    ? { common: out.common / sum, rare: out.rare / sum, epic: out.epic / sum, legendary: out.legendary / sum }
    : out;
}

export async function integrityValidationMetrics(db: Executor, days: number): Promise<unknown> {
  const { rows } = await db.execute<{ cohort: string; weighting: number; fish_id: string | null; spot: string | null; n: number }>(sql`
    select case when e.weighting < 1 then 'pressured' else 'clean' end as cohort,
      e.weighting,
      e.payload->>'fishId' as fish_id, e.payload->>'spot' as spot, count(*)::int as n
    from public.events e
    where ${isCatchEventSql(sql`e.type`)} and e.weighting is not null
      and e.created_at >= now() - (${days}::int * interval '1 day')
    group by 1, 2, 3, 4`);
  const cohorts = { clean: emptyCohort(), pressured: emptyCohort() };
  for (const row of rows) {
    const acc = row.cohort === 'pressured' ? cohorts.pressured : cohorts.clean;
    const fish = row.fish_id ? catalogFishById(row.fish_id) : undefined;
    if (!fish) continue;
    const n = Number(row.n);
    const weighting = Number(row.weighting);
    acc.total += n;
    acc.counts[fish.rarity] += n;
    if (row.spot) {
      const key = `${weighting}|${row.spot}`;
      const cur = acc.spotWeights.get(key) ?? { spot: row.spot, weighting, n: 0 };
      cur.n += n;
      acc.spotWeights.set(key, cur);
    }
  }
  const project = (acc: CohortAcc) => ({
    total: acc.total,
    counts: acc.counts,
    shares: sharesOf(acc.counts, acc.total),
    expectedShares: expectedShares(acc),
  });
  return { days, clean: project(cohorts.clean), pressured: project(cohorts.pressured) };
}

export interface ClaimConsistencyRow {
  userId: string;
  total: number;
  ok: number;
  mismatch: number;
  missingPos: number;
  mismatchRate: number;
}

export async function claimConsistencyByUser(db: Executor, sinceISO: string): Promise<ClaimConsistencyRow[]> {
  const { rows } = await db.execute<{
    user_id: string;
    total: number;
    ok: number;
    mismatch: number;
    missing_pos: number;
  }>(sql`
    select
      e.user_id,
      count(*)::int as total,
      count(*) filter (where e.payload->>'claimCheck' = 'ok')::int as ok,
      count(*) filter (where e.payload->>'claimCheck' = 'mismatch')::int as mismatch,
      count(*) filter (where e.payload->>'claimCheck' = 'missing-pos')::int as missing_pos
    from public.events e
    where ${isCatchEventSql(sql`e.type`)}
      and e.payload->>'claimCheck' is not null
      and e.created_at >= ${at(sinceISO)}
    group by e.user_id
    order by mismatch desc, total desc, e.user_id`);
  return rows.map(r => {
    const total = Number(r.total);
    const ok = Number(r.ok);
    const mismatch = Number(r.mismatch);
    const missingPos = Number(r.missing_pos);
    return {
      userId: r.user_id,
      total,
      ok,
      mismatch,
      missingPos,
      mismatchRate: total > 0 ? mismatch / total : 0,
    };
  });
}
