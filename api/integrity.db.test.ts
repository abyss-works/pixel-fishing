// 계정별 추첨 가중치 조정의 서버 저장·관리자 조회/초기화를 실제 Postgres에서 검사한다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { GenericContainer, Wait } from 'testcontainers';
import type { StartedTestContainer } from 'testcontainers';
import { Redis } from 'ioredis';
import { adminSessionHeaders, callAction, seedUser, startActionEnv, testUid, userToken } from './_dbTest/actionHarness.js';
import type { ActionEnv } from './_dbTest/actionHarness.js';
import { createDatabase } from './_db/client.js';
import { claimConsistencyByUser, integrityEventFragment, integrityStateFragment, resetIntegrityState } from './_data/integrity.js';
import { parseIntegrityConfig, processIntegrityInput } from '../src/game/rules/integrity.js';
import { closeRedisClient } from './_server/redisClient.js';
import { idleQueueKey } from './_server/idleQueue.js';

const CONFIG = JSON.stringify({
  spanMax: 0.013,
  runLength: 3,
  sessionGapMs: 9_750,
  pressureStep: 1.7,
  pressureLeak: 0.7,
  midPressure: 1.1,
  highPressure: 8.4,
  midModifier: 0.7,
  highModifier: 0.4,
  zoneWindowDays: 30,
  zoneMinSamples: 5,
  zoneStdMax: 0.02,
  zonePressureStep: 1.5,
});

let env: ActionEnv;
let seq = 40_000;
let valkey: StartedTestContainer | null = null;
let valkeyClient: Redis | null = null;

beforeAll(async () => {
  env = await startActionEnv();
  valkey = await new GenericContainer('valkey/valkey:8-alpine')
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forListeningPorts())
    .withStartupTimeout(60_000)
    .start();
  const url = `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}`;
  process.env.REDIS_URL = url;
  valkeyClient = new Redis(url);
  await valkeyClient.ping();
});
afterAll(async () => {
  delete process.env.DRAW_WEIGHTING_CONFIG;
  delete process.env.REDIS_URL;
  await closeRedisClient();
  valkeyClient?.disconnect();
  await valkey?.stop();
  await env?.stop();
});

async function seedPlayer() {
  const uid = testUid(seq++);
  await seedUser(env.client, { uid, email: `${uid}@example.test`, state: {} });
  return uid;
}

async function manualCatch(uid: string, biteElapsed: number) {
  const res = await callAction(userToken(uid), { type: 'catch', spot: 'pond', judgment: 'normal', biteElapsed });
  await env.client.query('update public.saves_current set last_catch_at = null where user_id = $1', [uid]);
  return res;
}

async function manualCatchWithoutPos(uid: string) {
  const res = await callAction(userToken(uid), { type: 'catch', spot: 'pond', judgment: 'normal' });
  await env.client.query('update public.saves_current set last_catch_at = null where user_id = $1', [uid]);
  return res;
}

async function noPosEvents(uid: string) {
  const { rows } = await env.client.query(
    "select id from public.integrity_events where user_id = $1 and detector = 'no-pos'", [uid]);
  return rows;
}

async function integrityRow(uid: string) {
  const { rows } = await env.client.query<{ pressure: number; stage: number; samples: unknown }>(
    'select pressure, stage, samples from public.integrity_states where user_id = $1', [uid]);
  return rows[0] ?? null;
}

async function callAdmin(query: Record<string, string>, token: string | null, method = 'GET', body?: unknown) {
  const { default: handler } = await import('./admin.js');
  const out: { status: number; body: unknown } = { status: 0, body: undefined };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(b: unknown) { out.body = b; },
    setHeader() {},
    end() {},
  };
  await handler({ method, query, body, headers: adminSessionHeaders(token), url: '/api/admin' } as never, res as never);
  return out;
}

describe('추첨 가중치 서버 저장', () => {
  it('설정이 없으면 상태와 이력을 남기지 않는다', async () => {
    delete process.env.DRAW_WEIGHTING_CONFIG;
    const uid = await seedPlayer();
    expect((await manualCatch(uid, 700)).status).toBe(200);
    expect(await integrityRow(uid)).toBeNull();
  });

  it('좁은 수동 입력 창이 기준에 닿으면 상태와 입력 요약을 확정과 함께 남긴다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    for (const biteElapsed of [700, 701, 700]) {
      expect((await manualCatch(uid, biteElapsed)).status).toBe(200);
    }
    const row = await integrityRow(uid);
    expect(row).toMatchObject({ pressure: 1.7, stage: 1 });
    expect(Array.isArray(row?.samples)).toBe(true);
    const { rows } = await env.client.query<{ detector: string; signal: { span: number; positions: number[] } }>(
      'select detector, signal from public.integrity_events where user_id = $1', [uid]);
    expect(rows).toHaveLength(1);
    expect(rows[0].detector).toBe('window-a');
    expect(rows[0].signal.positions).toHaveLength(3);
    expect(rows[0].signal.span).toBeGreaterThan(0);

    const catchRows = await env.client.query<{ weighting: number | null }>(
      "select weighting from public.events where user_id = $1 and type = 'catch' order by id", [uid]);
    expect(catchRows.rows.map(r => Number(r.weighting))).toEqual([1, 1, 0.7]);
  });

  it('자동 캐치의 점진 감소로 단계가 내려가면 그 이력을 남긴다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    for (const biteElapsed of [700, 701, 700]) {
      expect((await manualCatch(uid, biteElapsed)).status).toBe(200);
    }
    expect((await callAction(userToken(uid), { type: 'catch', spot: 'pond', judgment: 'auto' })).status).toBe(200);

    expect(await integrityRow(uid)).toMatchObject({ pressure: 1, stage: 0, samples: [] });
    const { rows } = await env.client.query<{
      detector: string; signal: { kind?: string }; stage_before: number; stage_after: number;
    }>('select detector, signal, stage_before, stage_after from public.integrity_events where user_id = $1 order by id', [uid]);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      detector: 'decay', signal: { kind: 'leak' }, stage_before: 1, stage_after: 0,
    });
  });

  it('캐치가 아닌 조작은 연속만 끊고 압력을 줄이지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    for (const biteElapsed of [700, 701, 700]) {
      expect((await manualCatch(uid, biteElapsed)).status).toBe(200);
    }
    expect((await callAction(userToken(uid), { type: 'setAutoLockOnCatch', on: true })).status).toBe(200);

    expect(await integrityRow(uid)).toMatchObject({ pressure: 1.7, stage: 1, samples: [] });
    const { rows } = await env.client.query('select id from public.integrity_events where user_id = $1', [uid]);
    expect(rows).toHaveLength(1);
  });




  it('boot은 연속 창과 압력을 바꾸지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    for (const biteElapsed of [700, 701, 700]) {
      expect((await manualCatch(uid, biteElapsed)).status).toBe(200);
    }
    const before = await integrityRow(uid);
    expect(before).toMatchObject({ pressure: 1.7, stage: 1 });
    expect((before?.samples as unknown[]).length).toBe(3);

    expect((await callAction(userToken(uid), { type: 'boot' })).status).toBe(200);
    expect(await integrityRow(uid)).toMatchObject({ pressure: 1.7, stage: 1, samples: before?.samples });
  });

  it('방치 정산의 각 자동 캐치를 캐치 입력으로 반영해 압력을 줄인다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    for (const biteElapsed of [700, 701, 700]) {
      expect((await manualCatch(uid, biteElapsed)).status).toBe(200);
    }
    expect(await integrityRow(uid)).toMatchObject({ pressure: 1.7, stage: 1 });

    expect((await callAction(userToken(uid), { type: 'startIdle', spot: 'pond' })).status).toBe(200);
    if (!valkeyClient) throw new Error('valkey client expected');
    const key = idleQueueKey(uid);
    const raw = await valkeyClient.get(key);
    if (!raw) throw new Error('idle queue row expected');
    const idle = JSON.parse(raw) as { startedAtMs: number; lastProcessedAtMs: number; updatedAtMs: number };
    const startedAtMs = Date.now() - 45_000;
    idle.startedAtMs = startedAtMs;
    idle.lastProcessedAtMs = startedAtMs;
    idle.updatedAtMs = startedAtMs;
    await valkeyClient.set(key, JSON.stringify(idle), 'EX', 3_600);

    const settled = await callAction(userToken(uid), { type: 'settleIdle' });
    expect(settled.status).toBe(200);
    const result = (settled.body as { result?: { catches?: number } }).result;
    const catches = result?.catches ?? 0;
    expect(catches).toBeGreaterThan(0);

    const row = await integrityRow(uid);
    expect(row?.samples).toEqual([]);
    expect(Number(row?.pressure)).toBeCloseTo(Math.max(0, 1.7 - (0.7 * catches)), 10);
    expect(Number(row?.stage)).toBe(0);
    const { rows } = await env.client.query<{ detector: string; signal: { kind?: string } }>(
      'select detector, signal from public.integrity_events where user_id = $1 order by id', [uid]);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.at(-1)).toMatchObject({ detector: 'decay', signal: { kind: 'leak' } });
  });

  it('평가 뒤 관리자 초기화가 끼어들면 늦게 확정되는 쓰기가 초기화 상태를 덮지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    const samples = [{ pos: 0.5, at: 1_000 }, { pos: 0.501, at: 2_000 }];
    await env.client.query(
      'insert into public.integrity_states (user_id, pressure, stage, samples) values ($1, 0, 0, $2::jsonb)',
      [uid, JSON.stringify(samples)]);
    const config = parseIntegrityConfig(CONFIG);
    if (!config) throw new Error('config expected');
    const evaluation = processIntegrityInput(
      { pressure: 0, samples },
      { kind: 'sample', pos: 0.502, at: 3_000 },
      config,
    );
    expect(evaluation.triggered).toBe(true);

    const conn = createDatabase({ connectionString: env.db.url, max: 1 });
    try {
      await resetIntegrityState(conn.db, uid, new Date().toISOString());
      await conn.db.execute(integrityStateFragment(sql`true`, uid, evaluation, new Date().toISOString()));
      const eventFragment = integrityEventFragment(sql`true`, uid, evaluation, new Date().toISOString());
      if (eventFragment) await conn.db.execute(eventFragment);
    } finally {
      await conn.pool.end();
    }

    expect(await integrityRow(uid)).toMatchObject({ pressure: 0, stage: 0, samples: [] });
    const { rows } = await env.client.query<{ detector: string; signal: { kind: string; reason: string } }>(
      'select detector, signal from public.integrity_events where user_id = $1 order by id', [uid]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ detector: 'manual', signal: { kind: 'manual', reason: 'reset' } });
  });

  it('catch-break 입력은 연속 창을 끊고 판정을 막는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    expect((await manualCatch(uid, 700)).status).toBe(200);
    expect((await callAction(userToken(uid), { type: 'catch', spot: 'pond', judgment: 'auto' })).status).toBe(200);
    await env.client.query('update public.saves_current set last_catch_at = null where user_id = $1', [uid]);
    for (const biteElapsed of [701, 700]) expect((await manualCatch(uid, biteElapsed)).status).toBe(200);
    const { rows } = await env.client.query('select id from public.integrity_events where user_id = $1', [uid]);
    expect(rows).toHaveLength(0);
  });

  it('위치 없는 정규 수동 캐치는 누수 없이 no-pos 신호로 압력과 단계를 올린다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    expect((await manualCatchWithoutPos(uid)).status).toBe(200);

    expect(await integrityRow(uid)).toMatchObject({ pressure: 1.7, stage: 1, samples: [] });
    const { rows } = await env.client.query<{ detector: string; signal: Record<string, unknown> }>(
      'select detector, signal from public.integrity_events where user_id = $1 order by id', [uid]);
    expect(rows).toHaveLength(1);
    expect(rows[0].detector).toBe('no-pos');
    expect(rows[0].signal).toMatchObject({ detector: 'no-pos', runLength: 1, span: 0, positions: [] });
  });

  it('위치가 있는 정규 수동 캐치는 no-pos 이벤트를 남기지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    expect((await manualCatch(uid, 700)).status).toBe(200);
    expect(await noPosEvents(uid)).toHaveLength(0);
    expect(await integrityRow(uid)).toMatchObject({ pressure: 0, stage: 0 });
  });

  it('auto 캐치는 no-pos 이벤트를 남기지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    expect((await callAction(userToken(uid), { type: 'catch', spot: 'pond', judgment: 'auto' })).status).toBe(200);
    expect(await noPosEvents(uid)).toHaveLength(0);
  });

  it('선수권 수동 캐치는 no-pos 이벤트를 남기지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    await env.client.query(`insert into public.live_events (id, kind, title, description, starts_at, ends_at, active, config)
      values ('evt-champ-integrity', 'championship', '대회', '테스트', '2020-01-01T00:00:00Z', '2100-01-01T00:00:00Z', true, '{}'::jsonb)`);
    expect((await callAction(userToken(uid), { type: 'catch', spot: 'championship', judgment: 'normal' })).status).toBe(200);
    expect(await noPosEvents(uid)).toHaveLength(0);
    expect(await integrityRow(uid)).toBeNull();
  });

  it('위치가 있는 선수권 수동 캐치는 창 표본으로 들어가고 no-pos 이벤트를 남기지 않는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const uid = await seedPlayer();
    await env.client.query(`insert into public.live_events (id, kind, title, description, starts_at, ends_at, active, config)
      values ('evt-champ-integrity-pos', 'championship', '대회', '테스트', '2020-01-01T00:00:00Z', '2100-01-01T00:00:00Z', true, '{}'::jsonb)`);
    expect((await callAction(userToken(uid), {
      type: 'catch', spot: 'championship', judgment: 'normal', biteElapsed: 700,
    })).status).toBe(200);
    expect(await noPosEvents(uid)).toHaveLength(0);
    const row = await integrityRow(uid);
    const samples = (row?.samples ?? []) as { pos: number }[];
    expect(samples).toHaveLength(1);
    expect(samples[0].pos).toBeCloseTo(0.5, 5);
  });
});

describe('추첨 가중치 관리자 조회와 초기화', () => {
  it('구간·이력·검증 지표를 읽고 초기화는 즉시 상태를 되돌리며 감사 로그를 남긴다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const admin = testUid(seq++);
    const uid = await seedPlayer();
    await seedUser(env.client, { uid: admin, email: `admin-${seq}@example.test`, admin: true, state: {} });
    for (const biteElapsed of [700, 701, 700]) expect((await manualCatch(uid, biteElapsed)).status).toBe(200);

    const stages = await callAdmin({ q: 'integrityStages' }, userToken(admin));
    expect(stages.status).toBe(200);
    expect(JSON.stringify(stages.body)).toContain(uid);

    const events = await callAdmin({ q: 'integrityEvents', user: uid }, userToken(admin));
    expect(events.status).toBe(200);
    expect((events.body as unknown[]).length).toBe(1);

    const metrics = await callAdmin({ q: 'integrityMetrics', days: '7' }, userToken(admin));
    expect(metrics.status).toBe(200);
    expect(metrics.body).toMatchObject({ days: 7, clean: expect.any(Object), pressured: expect.any(Object) });

    const beforeTotal = (metrics.body as { pressured: { total: number } }).pressured.total;
    await env.client.query(
      "insert into public.events (user_id, type, payload, weighting) values ($1, 'catch', $2::jsonb, 0.4)",
      [admin, JSON.stringify({ fishId: 'carp', spot: 'pond' })]);
    const pastWeighted = await callAdmin({ q: 'integrityMetrics', days: '7' }, userToken(admin));
    expect((pastWeighted.body as { pressured: { total: number } }).pressured.total).toBe(beforeTotal + 1);

    const released = await callAdmin({ q: 'integrityRelease' }, userToken(admin), 'POST', { userId: uid });
    expect(released).toMatchObject({ status: 200, body: { released: true } });
    expect(await integrityRow(uid)).toMatchObject({ pressure: 0, stage: 0, samples: [] });
    const { rows } = await env.client.query<{ action: string; target_id: string }>(
      'select action, target_id from public.admin_audit_logs where target_id = $1', [uid]);
    expect(rows.some(r => r.action === 'integrityRelease')).toBe(true);
  });

  it('검증 지표에 단계 코호트별 편차 표준편차 분포를 계정 식별자 없이 담는다', async () => {
    process.env.DRAW_WEIGHTING_CONFIG = CONFIG;
    const admin = testUid(seq++);
    await seedUser(env.client, { uid: admin, email: `admin-${seq}@example.test`, admin: true, state: {} });
    const cleanUid = await seedPlayer();
    const pressuredUid = await seedPlayer();
    const cleanDeltas = [0.1, 0.12, 0.08, 0.11, 0.09];
    const pressuredDeltas = [-0.05, -0.051, -0.049, -0.05, -0.052];
    for (const [uid, deltas] of [[cleanUid, cleanDeltas], [pressuredUid, pressuredDeltas]] as const) {
      for (const delta of deltas) {
        await env.client.query(
          `insert into public.events (user_id, type, payload, created_at)
           values ($1, 'catch', $2::jsonb, now())`,
          [uid, JSON.stringify({ judgment: 'perfect', pos: 0.5, redPos: 0.5 - delta, fishId: 'carp', spot: 'pond' })],
        );
      }
    }
    await env.client.query('insert into public.integrity_states (user_id, pressure, stage) values ($1, 2, 1)', [pressuredUid]);

    const metrics = await callAdmin({ q: 'integrityMetrics', days: '7' }, userToken(admin));

    expect(metrics.status).toBe(200);
    const body = metrics.body as {
      days: number;
      clean: { total: number };
      pressured: { total: number };
      zoneStd: {
        windowDays: number; minSamples: number;
        clean: { accounts: number; p10: number | null; p50: number | null; p90: number | null };
        pressured: { accounts: number; p10: number | null; p50: number | null; p90: number | null };
      };
    };
    expect(body).toMatchObject({
      days: 7,
      zoneStd: { windowDays: 30, minSamples: 5, clean: { accounts: 1 }, pressured: { accounts: 1 } },
    });
    expect(body.clean.total).toBeGreaterThanOrEqual(0);
    expect(body.pressured.total).toBeGreaterThanOrEqual(0);
    const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const stdOf = (values: readonly number[]) => {
      const m = mean(values);
      return Math.sqrt(values.reduce((sum, value) => sum + (value - m) ** 2, 0) / (values.length - 1));
    };
    expect(body.zoneStd.clean.p50).toBeCloseTo(stdOf(cleanDeltas), 10);
    expect(body.zoneStd.pressured.p50).toBeCloseTo(stdOf(pressuredDeltas), 10);
    expect(JSON.stringify(metrics.body)).not.toContain(cleanUid);
    expect(JSON.stringify(metrics.body)).not.toContain(pressuredUid);
  });
});

describe('수동 캐치 일관성 집계', () => {
  it('기간 내 사용자별 ok/mismatch/missing-pos 건수와 mismatchRate를 정확히 집계한다', async () => {
    const u1 = await seedPlayer();
    const u2 = await seedPlayer();
    const since = new Date('2026-11-20T00:00:00.000Z').toISOString();
    const before = new Date('2026-11-19T23:59:59.000Z').toISOString();
    const inside = new Date('2026-11-20T12:00:00.000Z').toISOString();

    const insertCatch = (uid: string, payload: Record<string, unknown>, createdAt: string) =>
      env.client.query(
        "insert into public.events (user_id, type, payload, created_at) values ($1, 'catch', $2::jsonb, $3::timestamptz)",
        [uid, JSON.stringify(payload), createdAt],
      );

    await insertCatch(u1, { fishId: 'carp', claimCheck: 'ok' }, inside);
    await insertCatch(u1, { fishId: 'carp', claimCheck: 'ok' }, inside);
    await insertCatch(u1, { fishId: 'carp', claimCheck: 'mismatch' }, inside);
    await insertCatch(u1, { fishId: 'carp', claimCheck: 'missing-pos' }, inside);
    // 기간 이전과 claimCheck 없는 auto 캐치는 집계에서 제외된다
    await insertCatch(u1, { fishId: 'carp', claimCheck: 'mismatch' }, before);
    await insertCatch(u1, { fishId: 'carp' }, inside);

    await insertCatch(u2, { fishId: 'carp', claimCheck: 'ok' }, inside);
    await insertCatch(u2, { fishId: 'carp', claimCheck: 'mismatch' }, inside);

    const conn = createDatabase({ connectionString: env.db.url, max: 1 });
    try {
      const rows = await claimConsistencyByUser(conn.db, since);
      const r1 = rows.find(r => r.userId === u1);
      const r2 = rows.find(r => r.userId === u2);
      expect(r1).toEqual({
        userId: u1,
        total: 4,
        ok: 2,
        mismatch: 1,
        missingPos: 1,
        mismatchRate: 0.25,
      });
      expect(r2).toEqual({
        userId: u2,
        total: 2,
        ok: 1,
        mismatch: 1,
        missingPos: 0,
        mismatchRate: 0.5,
      });
    } finally {
      await conn.pool.end();
    }
  });
});
