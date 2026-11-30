// 존 추적 편차 분산 배치를 실제 Postgres에서 검사한다.
// perfect 판정의 pos-redPos 표준편차가 좁은 계정만 신호로 보고, 표본 부족·인간 범위·상위 단계·기간 밖·다른 형식은 건너뛴다.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { seedUser, startActionEnv } from './_dbTest/actionHarness.js';
import type { ActionEnv } from './_dbTest/actionHarness.js';
import { createDatabase } from './_db/client.js';
import type { Database, Executor } from './_db/client.js';
import { integrityStageOf } from '../src/game/rules/integrity.js';
import type { IntegrityConfig, ZoneDispersionConfig } from '../src/game/rules/integrity.js';
import { resetIntegrityState } from './_data/integrity.js';
import { runZoneDispersion, zoneStdDistribution } from './_data/integrityZone.js';

const CONFIG: IntegrityConfig = {
  spanMax: 0.0063,
  runLength: 10,
  sessionGapMs: 19_800,
  pressureStep: 1,
  pressureLeak: 0.5,
  midPressure: 1,
  highPressure: 3,
  midModifier: 0.8,
  highModifier: 0.5,
};

const ZONE: ZoneDispersionConfig = {
  zoneWindowDays: 30,
  zoneMinSamples: 5,
  zoneStdMax: 0.02,
  zonePressureStep: 1.5,
};

/** 중심에서 -0.05 벗어난 채 흔들림만 아주 작은 편차 — 중심 근접이 아니라 분산으로 잡아야 하는 표본 */
const NARROW = [-0.05, -0.051, -0.049, -0.05, -0.052, -0.048];
/** 인간 대조군 범위의 편차 */
const HUMAN = [-0.2, 0.15, -0.1, 0.2, 0, -0.15];

let env: ActionEnv;
let conn: Database;
let seq = 90_000;

beforeAll(async () => {
  env = await startActionEnv();
  conn = createDatabase({ connectionString: env.db.url, max: 2 });
});
afterAll(async () => {
  await conn?.pool.end();
  await env?.stop();
});
beforeEach(async () => {
  await env.client.query('delete from public.events');
  await env.client.query('delete from public.integrity_states');
  await env.client.query('delete from public.integrity_events');
});

async function seedAccount(): Promise<string> {
  return seedUser(env.client, { email: `zone-${seq++}@example.test` });
}

async function insertCatch(
  uid: string,
  delta: number,
  opts: { type?: string; judgment?: string; redPos?: number | null; mode?: string; spot?: string; at?: Date } = {},
): Promise<void> {
  const payload: Record<string, unknown> = { judgment: opts.judgment ?? 'perfect', pos: 0.5 };
  if (opts.mode !== undefined) payload.mode = opts.mode;
  if (opts.spot !== undefined) payload.spot = opts.spot;
  // redPos가 null이면 필드 자체를 넣지 않는다 — 위치 없는 표본이 집계에서 빠지는지 본다
  if (opts.redPos !== null) payload.redPos = 0.5 - delta;
  await env.client.query(
    'insert into public.events (user_id, type, payload, created_at) values ($1, $2, $3::jsonb, $4::timestamptz)',
    [uid, opts.type ?? 'catch', JSON.stringify(payload), (opts.at ?? new Date()).toISOString()],
  );
}

function run() {
  return runZoneDispersion(conn, ZONE, pressure => integrityStageOf(pressure, CONFIG), new Date().toISOString());
}

async function stateRow(uid: string) {
  const { rows } = await env.client.query<{ pressure: number; stage: number }>(
    'select pressure, stage from public.integrity_states where user_id = $1', [uid]);
  return rows[0];
}

function sampleStd(values: readonly number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

async function eventRows(uid: string) {
  const { rows } = await env.client.query<{
    detector: string;
    signal: { n: number; std: number; mean: number; windowDays: number };
    pressure_before: number;
    pressure_after: number;
    stage_before: number;
    stage_after: number;
  }>('select detector, signal, pressure_before, pressure_after, stage_before, stage_after from public.integrity_events where user_id = $1', [uid]);
  return rows;
}

describe('존 추적 편차 분산 배치', () => {
  it('편차 표준편차가 기준보다 좁은 계정은 이력과 압력을 남긴다', async () => {
    const uid = await seedAccount();
    for (const delta of NARROW) await insertCatch(uid, delta);

    const summary = await run();

    expect(summary).toEqual({ examined: 1, flagged: 1, updated: 1, skipped: 0 });
    const state = await stateRow(uid);
    expect(Number(state.pressure)).toBeCloseTo(ZONE.zonePressureStep, 10);
    expect(state.stage).toBe(1);

    const events = await eventRows(uid);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ detector: 'zone-delta-dispersion', stage_before: 0, stage_after: 1 });
    expect(Number(events[0].pressure_before)).toBe(0);
    expect(Number(events[0].pressure_after)).toBeCloseTo(ZONE.zonePressureStep, 10);
    expect(events[0].signal).toMatchObject({ n: NARROW.length, windowDays: ZONE.zoneWindowDays });
    expect(events[0].signal.std).toBeGreaterThan(0);
    expect(events[0].signal.std).toBeLessThan(ZONE.zoneStdMax);
    expect(events[0].signal.mean).toBeCloseTo(-0.05, 3);
  });

  it('편차 표준편차가 인간 범위인 계정은 신호로 보지 않는다', async () => {
    const uid = await seedAccount();
    for (const delta of HUMAN) await insertCatch(uid, delta);

    const summary = await run();

    expect(summary).toEqual({ examined: 1, flagged: 0, updated: 0, skipped: 0 });
    expect(await stateRow(uid)).toBeUndefined();
    expect(await eventRows(uid)).toHaveLength(0);
  });

  it('표본 수가 기준 미만인 계정은 신호로 보지 않는다', async () => {
    const uid = await seedAccount();
    for (const delta of NARROW.slice(0, ZONE.zoneMinSamples - 1)) await insertCatch(uid, delta);

    const summary = await run();

    expect(summary).toEqual({ examined: 1, flagged: 0, updated: 0, skipped: 0 });
    expect(await stateRow(uid)).toBeUndefined();
    expect(await eventRows(uid)).toHaveLength(0);
  });

  it('이미 최고 단계인 계정은 압력과 이력을 건드리지 않고 건너뛴다', async () => {
    const uid = await seedAccount();
    await env.client.query('insert into public.integrity_states (user_id, pressure, stage) values ($1, 4, 2)', [uid]);
    for (const delta of NARROW) await insertCatch(uid, delta);

    const summary = await run();

    expect(summary).toEqual({ examined: 1, flagged: 1, updated: 0, skipped: 1 });
    const state = await stateRow(uid);
    expect(Number(state.pressure)).toBe(4);
    expect(state.stage).toBe(2);
    expect(await eventRows(uid)).toHaveLength(0);
  });

  it('선수권 eventCatch·event 모드 catch와 redPos가 없는 catch는 조사 대상이 아니다', async () => {
    const eventUid = await seedAccount();
    for (const delta of NARROW) await insertCatch(eventUid, delta, { type: 'eventCatch' });
    const championshipUid = await seedAccount();
    for (const delta of NARROW) await insertCatch(championshipUid, delta, { mode: 'event', spot: 'championship' });
    const noRedPosUid = await seedAccount();
    for (const delta of NARROW) await insertCatch(noRedPosUid, delta, { redPos: null });
    const notPerfectUid = await seedAccount();
    for (const delta of NARROW) await insertCatch(notPerfectUid, delta, { judgment: 'good' });

    const summary = await run();

    expect(summary).toEqual({ examined: 0, flagged: 0, updated: 0, skipped: 0 });
    expect(await stateRow(eventUid)).toBeUndefined();
    expect(await stateRow(championshipUid)).toBeUndefined();
    expect(await stateRow(noRedPosUid)).toBeUndefined();
    expect(await stateRow(notPerfectUid)).toBeUndefined();
  });

  it('기간 밖 표본만 있는 계정은 조사하지 않는다', async () => {
    const uid = await seedAccount();
    const old = new Date(Date.now() - (ZONE.zoneWindowDays + 1) * 86_400_000);
    for (const delta of NARROW) await insertCatch(uid, delta, { at: old });

    const summary = await run();

    expect(summary).toEqual({ examined: 0, flagged: 0, updated: 0, skipped: 0 });
    expect(await stateRow(uid)).toBeUndefined();
  });

  it('관리자 해제 이전 표본은 다음 배치 판정에 쓰지 않는다', async () => {
    const uid = await seedAccount();
    for (const delta of NARROW) await insertCatch(uid, delta);

    expect(await run()).toEqual({ examined: 1, flagged: 1, updated: 1, skipped: 0 });
    expect(await stateRow(uid)).toMatchObject({ pressure: ZONE.zonePressureStep, stage: 1 });

    await resetIntegrityState(conn.db, uid, new Date().toISOString());
    expect(await stateRow(uid)).toMatchObject({ pressure: 0, stage: 0 });

    const summary = await run();

    expect(summary).toEqual({ examined: 0, flagged: 0, updated: 0, skipped: 0 });
    expect(await stateRow(uid)).toMatchObject({ pressure: 0, stage: 0 });
    const events = await eventRows(uid);
    expect(events.filter(event => event.detector === 'zone-delta-dispersion')).toHaveLength(1);
  });

  it('후보 집계 뒤 관리자 해제가 커밋되면 그 표본으로 압력을 다시 올리지 않는다', async () => {
    const uid = await seedAccount();
    for (const delta of NARROW) await insertCatch(uid, delta);

    // 집계가 끝난 뒤 첫 적용 트랜잭션이 열리기 전에 관리자 해제가 커밋되는 경합을 재현한다
    let resetDone = false;
    const racing: Pick<Database, 'db' | 'withTransaction'> = {
      db: conn.db,
      withTransaction: async <T>(work: (tx: Executor) => Promise<T>): Promise<T> => {
        if (!resetDone) {
          resetDone = true;
          await resetIntegrityState(conn.db, uid, new Date().toISOString());
        }
        return conn.withTransaction(work);
      },
    };

    const summary = await runZoneDispersion(
      racing, ZONE, pressure => integrityStageOf(pressure, CONFIG), new Date().toISOString());

    expect(summary).toEqual({ examined: 1, flagged: 1, updated: 0, skipped: 1 });
    expect(await stateRow(uid)).toMatchObject({ pressure: 0, stage: 0 });
    const events = await eventRows(uid);
    expect(events.filter(event => event.detector === 'zone-delta-dispersion')).toHaveLength(0);
    expect(events.map(event => event.detector)).toEqual(['manual']);
  });

  it('상태 행이 없는 계정에서 관리자 해제가 적용과 겹쳐도 해제된 상태를 유지한다', async () => {
    const uid = await seedAccount();
    for (const delta of NARROW) await insertCatch(uid, delta);
    expect(await stateRow(uid)).toBeUndefined();

    // 해제 트랜잭션이 상태 행과 해제 이벤트를 커밋 전까지 쥐고 있는 사이에 적용 트랜잭션이 열리는 경합을 재현한다
    const resetter = new Client({ connectionString: env.db.url });
    await resetter.connect();
    let committed = false;
    try {
      await resetter.query('begin');
      await resetter.query(
        `insert into public.integrity_states (user_id, pressure, stage, samples) values ($1, 0, 0, '[]'::jsonb)`, [uid]);
      await resetter.query(
        `insert into public.integrity_events
          (user_id, detector, signal, pressure_before, pressure_after, stage_before, stage_after, created_at)
        values ($1, 'manual', '{"kind":"manual","reason":"reset"}'::jsonb, 0, 0, 0, 0, $2::timestamptz)`,
        [uid, new Date().toISOString()]);

      const applying = run();
      void applying.then(() => undefined, () => undefined);
      // 적용 트랜잭션이 상태 행 쓰기에서 해제 트랜잭션의 커밋을 기다리는 것을 확인한 뒤에만 커밋한다
      for (let i = 0; i < 300; i++) {
        const waiting = await env.client.query(
          `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like '%integrity_states%'`);
        if (waiting.rowCount) break;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      await resetter.query('commit');
      committed = true;

      expect(await applying).toEqual({ examined: 1, flagged: 1, updated: 0, skipped: 1 });
    } finally {
      if (!committed) await resetter.query('rollback').catch(() => undefined);
      await resetter.end().catch(() => undefined);
    }

    expect(await stateRow(uid)).toMatchObject({ pressure: 0, stage: 0 });
    const events = await eventRows(uid);
    expect(events.filter(event => event.detector === 'zone-delta-dispersion')).toHaveLength(0);
    expect(events.map(event => event.detector)).toEqual(['manual']);
  });

  it('단계 코호트별 편차 표준편차 분포를 계정 식별자 없이 돌려준다', async () => {
    const cleanA = await seedAccount();
    const cleanB = await seedAccount();
    const cleanShort = await seedAccount();
    const pressuredA = await seedAccount();
    const pressuredB = await seedAccount();
    const cleanADeltas = [0.1, 0.12, 0.08, 0.11, 0.09];
    const cleanBDeltas = [-0.2, 0.15, -0.1, 0.2, 0, -0.15];
    const pressuredADeltas = NARROW;
    const pressuredBDeltas = [-0.06, -0.062, -0.058, -0.061, -0.059, -0.06];
    for (const delta of cleanADeltas) await insertCatch(cleanA, delta);
    for (const delta of cleanBDeltas) await insertCatch(cleanB, delta);
    for (const delta of NARROW.slice(0, ZONE.zoneMinSamples - 1)) await insertCatch(cleanShort, delta);
    for (const delta of pressuredADeltas) await insertCatch(pressuredA, delta);
    for (const delta of pressuredBDeltas) await insertCatch(pressuredB, delta);
    await env.client.query('insert into public.integrity_states (user_id, pressure, stage) values ($1, 2, 1)', [pressuredA]);
    await env.client.query('insert into public.integrity_states (user_id, pressure, stage) values ($1, 5, 2)', [pressuredB]);

    const distribution = await zoneStdDistribution(conn.db, ZONE);

    expect(distribution).toMatchObject({
      windowDays: ZONE.zoneWindowDays,
      minSamples: ZONE.zoneMinSamples,
      clean: { accounts: 2 },
      pressured: { accounts: 2 },
    });
    expect(distribution.clean.p50).toBeCloseTo((sampleStd(cleanADeltas) + sampleStd(cleanBDeltas)) / 2, 10);
    expect(distribution.pressured.p50).toBeCloseTo((sampleStd(pressuredADeltas) + sampleStd(pressuredBDeltas)) / 2, 10);
    expect(distribution.clean.p10).toBeLessThan(distribution.clean.p50!);
    expect(distribution.clean.p90).toBeGreaterThan(distribution.clean.p50!);
    const serialized = JSON.stringify(distribution);
    for (const uid of [cleanA, cleanB, cleanShort, pressuredA, pressuredB]) {
      expect(serialized).not.toContain(uid);
    }
  });
});
