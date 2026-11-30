// 존 추적 편차 분산(배치형) — perfect 판정의 pos-redPos 편차 분포가 인간 대조군보다 지나치게 좁은 계정을 찾아
// 무결성 압력을 올린다. 중심 근접이 아니라 분산 폭이 신호다. 표본 집계는 읽기만 하고,
// 상태·이력 쓰기는 표 소유 모듈(integrity)의 함수에 맡긴다.
// 배치 판정 근거에는 수치만 남기고 계정 식별자·닉네임은 요약·로그에 싣지 않는다.
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Executor } from '../_db/client.js';
import { applyZoneDispersion } from './integrity.js';
import { isRegularCatchEventSql } from './telemetry.js';
import type { ZoneDispersionConfig } from '../../src/game/rules/integrity.js';

export interface ZoneDispersionSummary {
  /** 기간 안에 perfect 표본이 있는 계정 수 */
  examined: number;
  /** 표본 수와 표준편차 기준을 모두 만족한 계정 수 */
  flagged: number;
  /** 이번 실행에서 압력을 올린 계정 수 */
  updated: number;
  /** 신호는 있었으나 최고 단계이거나 동시 변경으로 갱신하지 않은 계정 수 */
  skipped: number;
}

interface Candidate {
  userId: string;
  n: number;
  std: number;
  mean: number;
  /** 집계에 쓴 표본의 마지막 캐치 시각(ISO) */
  lastSampleAt: string;
}

type AggregateRow = {
  user_id: string;
  n: number;
  std: number | null;
  mean: number | null;
  last_at: Date | string;
};

/** 기간 안 perfect 캐치 표본. 관리자 해제 이벤트가 있으면 그 이후 표본만 쓴다 */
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

/** 기간 안 perfect 캐치의 위치 편차를 계정별로 집계한다. 표본 수가 적거나 표준편차가 없으면 판정을 보류한다 */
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

/** 배치를 한 번 실행하고 계정 식별자 없는 요약을 돌려준다. 계정마다 트랜잭션으로 잠그고 갱신한다 */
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

/** 배치와 같은 창·최소 표본 기준으로 후보 여부와 무관한 계정별 편차 표준편차 분포를 단계 코호트로 나눠 돌려준다 */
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
