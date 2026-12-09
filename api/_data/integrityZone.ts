import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Executor } from '../_db/client.js';
import { applyZoneDispersion } from './integrity.js';
import { isRegularCatchEventSql } from './telemetry.js';
import type { ZoneDispersionConfig } from '../../src/game/rules/integrity.js';

export interface ZoneDispersionSummary {
  examined: number;
  flagged: number;
  updated: number;
  skipped: number;
}

interface Candidate {
  userId: string;
  n: number;
  std: number;
  mean: number;
  lastSampleAt: string;
}

type AggregateRow = {
  user_id: string;
  n: number;
  std: number | null;
  mean: number | null;
  last_at: Date | string;
};

const sampleScope = (config: ZoneDispersionConfig): SQL => sql`
    from public.events e
    left join (
      select user_id, max(created_at) as reset_at
      from public.integrity_events
      where detector = 'manual' and signal->>'reason' = 'reset'
      group by user_id
    ) r on r.user_id = e.user_id
    where ${isRegularCatchEventSql(sql`e.type`, sql`e.payload`)}
      and e.payload->>'judgment' = 'perfect'
      and jsonb_typeof(e.payload->'pos') = 'number'
      and jsonb_typeof(e.payload->'redPos') = 'number'
      and e.created_at >= now() - (${config.zoneWindowDays}::int * interval '1 day')
      and (r.reset_at is null or e.created_at > r.reset_at)`;

async function candidatesOf(db: Executor, config: ZoneDispersionConfig): Promise<{ examined: number; candidates: Candidate[] }> {
  const { rows } = await db.execute<AggregateRow>(sql`
    select e.user_id,
      count(*)::int as n,
      stddev_samp((e.payload->>'pos')::float8 - (e.payload->>'redPos')::float8) as std,
      avg((e.payload->>'pos')::float8 - (e.payload->>'redPos')::float8) as mean,
      max(e.created_at) as last_at
    ${sampleScope(config)}
    group by e.user_id`);
  const candidates = rows.flatMap(row => {
    const n = Number(row.n);
    const std = row.std === null ? Number.NaN : Number(row.std);
    const mean = row.mean === null ? Number.NaN : Number(row.mean);
    if (!Number.isFinite(std) || !Number.isFinite(mean)) return [];
    if (n < config.zoneMinSamples || !(std < config.zoneStdMax)) return [];
    return [{ userId: row.user_id, n, std, mean, lastSampleAt: new Date(row.last_at).toISOString() }];
  });
  return { examined: rows.length, candidates };
}

export async function runZoneDispersion(
  { db, withTransaction }: Pick<Database, 'db' | 'withTransaction'>,
  config: ZoneDispersionConfig,
  stageOf: (pressure: number) => number,
  nowISO: string,
): Promise<ZoneDispersionSummary> {
  const { examined, candidates } = await candidatesOf(db, config);
  let updated = 0;
  let skipped = 0;
  for (const candidate of candidates) {
    const signal = {
      n: candidate.n,
      std: candidate.std,
      mean: candidate.mean,
      windowDays: config.zoneWindowDays,
      lastSampleAt: candidate.lastSampleAt,
    };
    const applied = await withTransaction(tx =>
      applyZoneDispersion(tx, candidate.userId, signal, config.zonePressureStep, stageOf, nowISO));
    if (applied) updated += 1;
    else skipped += 1;
  }
  return { examined, flagged: candidates.length, updated, skipped };
}

export interface ZoneStdQuantiles {
  accounts: number;
  p10: number | null;
  p50: number | null;
  p90: number | null;
}

export interface ZoneStdDistribution {
  windowDays: number;
  minSamples: number;
  clean: ZoneStdQuantiles;
  pressured: ZoneStdQuantiles;
}

type DistributionRow = {
  cohort: string;
  accounts: number;
  p10: number | null;
  p50: number | null;
  p90: number | null;
};

const emptyQuantiles = (): ZoneStdQuantiles => ({ accounts: 0, p10: null, p50: null, p90: null });
const quantileOf = (value: number | null): number | null => value === null ? null : Number(value);

export async function zoneStdDistribution(db: Executor, config: ZoneDispersionConfig): Promise<ZoneStdDistribution> {
  const { rows } = await db.execute<DistributionRow>(sql`
    with stats as (
      select e.user_id,
        count(*)::int as n,
        stddev_samp((e.payload->>'pos')::float8 - (e.payload->>'redPos')::float8) as std
      ${sampleScope(config)}
      group by e.user_id
      having count(*) >= ${config.zoneMinSamples}::int
    ), cohort as (
      select case when coalesce(s.stage, 0) >= 1 then 'pressured' else 'clean' end as cohort, st.std
      from stats st
      left join public.integrity_states s on s.user_id = st.user_id
      where st.std is not null
    )
    select cohort, count(*)::int as accounts,
      percentile_cont(0.1) within group (order by std) as p10,
      percentile_cont(0.5) within group (order by std) as p50,
      percentile_cont(0.9) within group (order by std) as p90
    from cohort
    group by cohort`);
  const out: ZoneStdDistribution = {
    windowDays: config.zoneWindowDays,
    minSamples: config.zoneMinSamples,
    clean: emptyQuantiles(),
    pressured: emptyQuantiles(),
  };
  for (const row of rows) {
    const target = row.cohort === 'pressured' ? out.pressured : out.clean;
    target.accounts = Number(row.accounts);
    target.p10 = quantileOf(row.p10);
    target.p50 = quantileOf(row.p50);
    target.p90 = quantileOf(row.p90);
  }
  return out;
}
