import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IDLE_QUEUE_TTL_SEC,
  IDLE_SETTLE_METRICS_TTL_SEC,
  acquireIdleSettleLock,
  advanceIdleQueue,
  clearIdleQueue,
  countPendingIdleQueues,
  freezeIdleQueue,
  idleQueueKey,
  idleSettleLockKey,
  idleSettleMetricsKey,
  readIdleQueue,
  readIdleSettleMetrics,
  readIdleSettleMetricsWithTimeout,
  recordIdleSettleMetrics,
  releaseIdleSettleLock,
  startIdleQueue,
  touchIdleQueueCatch,
} from './idleQueue.js';
import { DEFAULT_MAX_IDLE_WINDOW_MS } from '../../src/game/rules/awaySettle.js';
import type { IdleQueueRedisLike } from './idleQueue.js';

function createMemoryRedis(): IdleQueueRedisLike & {
  store: Map<string, { value: string; ttl: number }>;
  hashes: Map<string, { fields: Map<string, string>; ttl: number }>;
} {
  const store = new Map<string, { value: string; ttl: number }>();
  const hashes = new Map<string, { fields: Map<string, string>; ttl: number }>();
  return {
    status: 'ready',
    store,
    hashes,
    async get(key: string) {
      return store.get(key)?.value ?? null;
    },
    async set(key: string, value: string, _mode: 'EX', ttl: number, nx?: 'NX') {
      if (nx === 'NX' && store.has(key)) return null;
      store.set(key, { value, ttl });
      return 'OK';
    },
    async del(key: string) {
      const deletedStr = store.delete(key);
      const deletedHash = hashes.delete(key);
      return deletedStr || deletedHash ? 1 : 0;
    },
    async hgetall(key: string) {
      const entry = hashes.get(key);
      if (!entry) return {};
      return Object.fromEntries(entry.fields.entries());
    },
    async hincrby(key: string, field: string, increment: number) {
      let entry = hashes.get(key);
      if (!entry) {
        entry = { fields: new Map(), ttl: -1 };
        hashes.set(key, entry);
      }
      const next = (Number(entry.fields.get(field) ?? '0') || 0) + increment;
      entry.fields.set(field, String(next));
      return next;
    },
    async hset(key: string, field: string, value: string | number) {
      let entry = hashes.get(key);
      if (!entry) {
        entry = { fields: new Map(), ttl: -1 };
        hashes.set(key, entry);
      }
      const isNew = !entry.fields.has(field);
      entry.fields.set(field, String(value));
      return isNew ? 1 : 0;
    },
    async expire(key: string, seconds: number) {
      const h = hashes.get(key);
      if (h) {
        h.ttl = seconds;
        return 1;
      }
      const s = store.get(key);
      if (s) {
        s.ttl = seconds;
        return 1;
      }
      return 0;
    },
    async scan(cursor: string, _match: 'MATCH', pattern: string, _countToken: 'COUNT', count: number) {
      const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
      const allKeys = [...store.keys()].filter(k => (pattern.endsWith('*') ? k.startsWith(prefix) : k === pattern));
      const idx = Number(cursor) || 0;
      const page = allKeys.slice(idx, idx + count);
      const nextCursor = idx + count < allKeys.length ? String(idx + count) : '0';
      return [nextCursor, page];
    },
  };
}

describe('idleQueue (Valkey 무상태 방치 큐)', () => {
  it('환경 이름은 다른 공유 상태처럼 DEPLOY_ENV를 쓰고 명시 값이 우선한다', () => {
    const previous = process.env.DEPLOY_ENV;
    process.env.DEPLOY_ENV = 'preview';
    try {
      expect(idleQueueKey('u1')).toBe('pf:preview:idle:u1');
      process.env.DEPLOY_ENV = '  ';
      expect(idleQueueKey('u1')).toBe('pf:local:idle:u1');
    } finally {
      if (previous === undefined) delete process.env.DEPLOY_ENV;
      else process.env.DEPLOY_ENV = previous;
    }
    expect(idleQueueKey('u1', 'prod')).toBe('pf:prod:idle:u1');
  });

  it('일반 해역 등록 → 조회 → 포획 시각 갱신 → 해제가 정상 동작한다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'stage', client };

    const started = await startIdleQueue('u1', 'sea', 1000, opts);
    expect(started).toBe(true);
    expect(client.store.get(idleQueueKey('u1', 'stage'))?.ttl).toBe(IDLE_QUEUE_TTL_SEC);

    const state1 = await readIdleQueue('u1', opts);
    expect(state1).toEqual({
      spotId: 'sea',
      startedAtMs: 1000,
      lastProcessedAtMs: 1000,
      accumulatedSummary: null,
      updatedAtMs: 1000,
    });

    await touchIdleQueueCatch('u1', 'sea', 5000, opts);
    const state2 = await readIdleQueue('u1', opts);
    expect(state2?.lastProcessedAtMs).toBe(5000);

    await advanceIdleQueue('u1', { ...state2!, lastProcessedAtMs: 9000, updatedAtMs: 9000 }, opts);
    expect((await readIdleQueue('u1', opts))?.lastProcessedAtMs).toBe(9000);

    expect(await clearIdleQueue('u1', opts)).toBe(true);
    expect(await readIdleQueue('u1', opts)).toBeNull();
  });

  it('강태공 선수권 대회(championship)는 등록·갱신에서 제외한다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'prod', client };
    expect(await startIdleQueue('u1', 'championship', 1000, opts)).toBe(false);
    expect(await readIdleQueue('u1', opts)).toBeNull();
  });

  it('Valkey 미연결 또는 명령 실패 시 예외 없이 Fail-open으로 동작한다', async () => {
    expect(await startIdleQueue('u1', 'pond', 1000, { client: null })).toBe(false);
    expect(await readIdleQueue('u1', { client: null })).toBeNull();
    expect(await clearIdleQueue('u1', { client: null })).toBe(false);

    const broken: IdleQueueRedisLike = {
      status: 'ready',
      get: vi.fn().mockRejectedValue(new Error('timeout')),
      set: vi.fn().mockRejectedValue(new Error('timeout')),
      del: vi.fn().mockRejectedValue(new Error('timeout')),
    };
    expect(await startIdleQueue('u1', 'pond', 1000, { client: broken })).toBe(false);
    expect(await readIdleQueue('u1', { client: broken })).toBeNull();
    expect(await clearIdleQueue('u1', { client: broken })).toBe(false);
  });

  it('분산 잠금은 상호 배제·타 토큰 해제 거부·해제 후 재획득을 보장한다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'prod', client, ttlSec: 60 };

    const first = await acquireIdleSettleLock('u1', opts);
    expect(first.acquired).toBe(true);
    expect(first.token).toBeTruthy();

    const second = await acquireIdleSettleLock('u1', opts);
    expect(second).toEqual({ acquired: false, token: null });

    await releaseIdleSettleLock('u1', 'wrong-token', opts);
    const stillLocked = await acquireIdleSettleLock('u1', opts);
    expect(stillLocked).toEqual({ acquired: false, token: null });

    await releaseIdleSettleLock('u1', first.token, opts);
    const reacquired = await acquireIdleSettleLock('u1', opts);
    expect(reacquired.acquired).toBe(true);
    expect(reacquired.token).toBeTruthy();
    expect(reacquired.token).not.toBe(first.token);
  });

  it('분산 잠금은 Valkey 미준비 시 Fail-open으로 획득을 허용한다', async () => {
    const lock = await acquireIdleSettleLock('u1', { client: null });
    expect(lock).toEqual({ acquired: true, token: null });
    await expect(releaseIdleSettleLock('u1', lock.token, { client: null })).resolves.toBeUndefined();
  });

  it('체크포인트 필드(rngState, catchIndex)를 저장·복원하며 기존 JSON과 하위호환된다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'prod', client };

    await advanceIdleQueue('u1', {
      spotId: 'sea',
      startedAtMs: 1_000,
      lastProcessedAtMs: 5_000,
      accumulatedSummary: null,
      rngState: 0xdeadbeef,
      catchIndex: 4_000,
      updatedAtMs: 5_000,
    }, opts);

    expect(await readIdleQueue('u1', opts)).toEqual({
      spotId: 'sea',
      startedAtMs: 1_000,
      lastProcessedAtMs: 5_000,
      accumulatedSummary: null,
      rngState: 0xdeadbeef,
      catchIndex: 4_000,
      updatedAtMs: 5_000,
    });

    // 구 포맷 JSON(체크포인트 필드 없음)도 정상 파싱한다
    await client.set(idleQueueKey('u2', 'prod'), JSON.stringify({
      spotId: 'pond',
      startedAtMs: 2_000,
      lastProcessedAtMs: 3_000,
      accumulatedSummary: null,
      updatedAtMs: 3_000,
    }), 'EX', 60);
    expect(await readIdleQueue('u2', opts)).toEqual({
      spotId: 'pond',
      startedAtMs: 2_000,
      lastProcessedAtMs: 3_000,
      accumulatedSummary: null,
      updatedAtMs: 3_000,
    });
  });

  it('Valkey 관측 지표를 비식별 수치로 누적·최댓값 유지하고 SCAN으로 대기 큐 수만 센다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'stage', client };

    await startIdleQueue('u1', 'pond', 1_000, opts);
    await startIdleQueue('u2', 'sea', 1_000, opts);
    await acquireIdleSettleLock('u1', opts); // 잠금 키는 대기 큐 수에서 제외돼야 한다
    expect(client.store.has(idleSettleLockKey('u1', 'stage'))).toBe(true);

    await recordIdleSettleMetrics({ durationMs: 1_200, catches: 4_000, bagSize: 5_800, budgetSplit: true }, opts);
    await recordIdleSettleMetrics({ durationMs: 450, catches: 1_200, bagSize: 6_000, budgetSplit: false }, opts);
    await recordIdleSettleMetrics({ lockContention: true }, opts);

    expect(client.hashes.get(idleSettleMetricsKey('stage'))?.ttl).toBe(IDLE_SETTLE_METRICS_TTL_SEC);

    const metrics = await readIdleSettleMetrics(opts);
    expect(metrics).toEqual({
      runs: 2,
      maxDurationMs: 1_200,
      totalDurationMs: 1_650,
      totalCatches: 5_200,
      maxBagSize: 6_000,
      budgetSplits: 1,
      lockContentions: 1,
      pendingQueues: 2,
    });
  });

  it('countPendingIdleQueues는 SCAN 반복 상한을 지키고 중복 키·잠금 키를 제외한다', async () => {
    let calls = 0;
    const scanClient: IdleQueueRedisLike = {
      status: 'ready',
      get: async () => null,
      set: async () => 'OK',
      del: async () => 0,
      scan: vi.fn(async (cursor: string): Promise<[string, string[]]> => {
        calls += 1;
        if (cursor === '0') {
          return ['1', ['pf:prod:idle:u1', 'pf:prod:idle:lock:u1', 'pf:prod:idle:u2']];
        }
        // 무한 커서를 흉내내도 상한에서 멈추고 u1 중복은 1번만 센다
        return [String(Number(cursor) + 1), ['pf:prod:idle:u1', `pf:prod:idle:u${calls + 2}`]];
      }),
    };

    const count = await countPendingIdleQueues({ env: 'prod', client: scanClient, maxScanIterations: 3 });
    expect(calls).toBe(3);
    expect(count).toBe(4);
  });

  it('SCAN이 maxScanIterations 상한에 걸려 종료되면 readIdleSettleMetrics가 pendingQueuesTruncated: true와 스캔된 수를 반환한다', async () => {
    let calls = 0;
    const scanClient: IdleQueueRedisLike = {
      status: 'ready',
      get: async () => null,
      set: async () => 'OK',
      del: async () => 0,
      hgetall: async () => ({
        runs: '3',
        maxDurationMs: '900',
        totalDurationMs: '1800',
        totalCatches: '120',
        maxBagSize: '50',
        budgetSplits: '1',
        lockContentions: '0',
      }),
      scan: vi.fn(async (cursor: string): Promise<[string, string[]]> => {
        calls += 1;
        return [String(Number(cursor) + 1), [`pf:prod:idle:u${calls}`]];
      }),
    };

    const metrics = await readIdleSettleMetrics({ env: 'prod', client: scanClient, maxScanIterations: 2 });
    expect(calls).toBe(2);
    expect(metrics).toEqual({
      runs: 3,
      maxDurationMs: 900,
      totalDurationMs: 1800,
      totalCatches: 120,
      maxBagSize: 50,
      budgetSplits: 1,
      lockContentions: 0,
      pendingQueues: 2,
      pendingQueuesTruncated: true,
    });
  });

  it('SCAN 호출이 예외를 던지면 readIdleSettleMetrics는 거짓 0 대신 null을 반환한다', async () => {
    const partialBroken: IdleQueueRedisLike = {
      status: 'ready',
      get: async () => null,
      set: async () => 'OK',
      del: async () => 0,
      hgetall: async () => ({ runs: '5', maxDurationMs: '300' }),
      scan: vi.fn().mockRejectedValue(new Error('scan timeout')),
    };

    expect(await readIdleSettleMetrics({ env: 'prod', client: partialBroken })).toBeNull();
  });

  it('관측 지표 함수는 Valkey 미연결·오류 시 Fail-open으로 동작한다', async () => {
    await expect(recordIdleSettleMetrics({ durationMs: 500, catches: 10 }, { client: null })).resolves.toBeUndefined();
    expect(await readIdleSettleMetrics({ client: null })).toBeNull();
    expect(await countPendingIdleQueues({ client: null })).toBe(0);

    const broken: IdleQueueRedisLike = {
      status: 'ready',
      get: vi.fn().mockRejectedValue(new Error('down')),
      set: vi.fn().mockRejectedValue(new Error('down')),
      del: vi.fn().mockRejectedValue(new Error('down')),
      hgetall: vi.fn().mockRejectedValue(new Error('down')),
      hincrby: vi.fn().mockRejectedValue(new Error('down')),
      hset: vi.fn().mockRejectedValue(new Error('down')),
      expire: vi.fn().mockRejectedValue(new Error('down')),
      scan: vi.fn().mockRejectedValue(new Error('down')),
    };
    await expect(recordIdleSettleMetrics({ durationMs: 500, catches: 10 }, { client: broken })).resolves.toBeUndefined();
    expect(await readIdleSettleMetrics({ client: broken })).toBeNull();
    expect(await countPendingIdleQueues({ client: broken })).toBe(0);
  });

  it('client.eval이 있으면 단일 Lua 스크립트로 관측 지표를 원자 갱신한다', async () => {
    const evalMock = vi.fn(async () => 1);
    const client: IdleQueueRedisLike = {
      status: 'ready',
      get: async () => null,
      set: async () => 'OK',
      del: async () => 0,
      eval: evalMock,
    };

    await recordIdleSettleMetrics(
      { durationMs: 1_850.6, catches: 4_000, bagSize: 6_000, budgetSplit: true },
      { env: 'prod', client },
    );

    expect(evalMock).toHaveBeenCalledTimes(1);
    const call = evalMock.mock.calls[0] as unknown[];
    expect(call[1]).toBe(1);
    expect(call[2]).toBe(idleSettleMetricsKey('prod'));
    expect(call.slice(3)).toEqual([IDLE_SETTLE_METRICS_TTL_SEC, 1, 1_851, 4_000, 6_000, 1, 0]);
  });

  it('expectedStartedAtMs 폴백 경로는 세대가 일치할 때만 갱신·삭제하고 신세대 세션을 보존한다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'prod', client };

    await startIdleQueue('u1', 'pond', 1_000, opts);
    const matchedAdvance = await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 2_000,
      accumulatedSummary: null,
      updatedAtMs: 2_000,
    }, { ...opts, expectedStartedAtMs: 1_000 });
    expect(matchedAdvance).toBe(true);
    expect((await readIdleQueue('u1', opts))?.lastProcessedAtMs).toBe(2_000);

    // 신세대 세션 등록
    await startIdleQueue('u1', 'sea', 5_000, opts);

    // 구세대(1_000)의 갱신과 삭제는 거부되고 신세대(5_000)가 보존된다
    const staleAdvance = await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 3_000,
      accumulatedSummary: null,
      updatedAtMs: 3_000,
    }, { ...opts, expectedStartedAtMs: 1_000 });
    expect(staleAdvance).toBe(false);
    expect(await readIdleQueue('u1', opts)).toMatchObject({ spotId: 'sea', startedAtMs: 5_000, lastProcessedAtMs: 5_000 });

    const staleClear = await clearIdleQueue('u1', { ...opts, expectedStartedAtMs: 1_000 });
    expect(staleClear).toBe(false);
    expect(await readIdleQueue('u1', opts)).toMatchObject({ spotId: 'sea', startedAtMs: 5_000 });

    // 신세대(5_000)의 삭제는 성공한다
    const matchedClear = await clearIdleQueue('u1', { ...opts, expectedStartedAtMs: 5_000 });
    expect(matchedClear).toBe(true);
    expect(await readIdleQueue('u1', opts)).toBeNull();
  });

  it('expectedStartedAtMs eval 경로는 Lua 스크립트로 원자 세대 검사를 수행한다', async () => {
    const base = createMemoryRedis();
    const evalMock = vi.fn(async (script: string, _numkeys: number, ...args: (string | number)[]) => {
      const key = String(args[0]);
      const expected = Number(args[1]);
      const raw = base.store.get(key)?.value;
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as { startedAtMs?: unknown };
      if (Number(parsed.startedAtMs) !== expected) return 0;
      if (script.includes('del')) {
        base.store.delete(key);
      } else {
        base.store.set(key, { value: String(args[2]), ttl: Number(args[3]) });
      }
      return 1;
    });
    const client: IdleQueueRedisLike = { ...base, eval: evalMock };
    const opts = { env: 'prod', client };

    await startIdleQueue('u1', 'pond', 10_000, opts);
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 10_000,
      lastProcessedAtMs: 12_000,
      accumulatedSummary: null,
      updatedAtMs: 12_000,
    }, { ...opts, expectedStartedAtMs: 10_000 })).toBe(true);
    expect(evalMock).toHaveBeenCalledTimes(1);

    // 신세대 등록 후 구세대 advance·clear는 0 반환으로 거부된다
    await startIdleQueue('u1', 'sea', 20_000, opts);
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 10_000,
      lastProcessedAtMs: 15_000,
      accumulatedSummary: null,
      updatedAtMs: 15_000,
    }, { ...opts, expectedStartedAtMs: 10_000 })).toBe(false);
    expect(await clearIdleQueue('u1', { ...opts, expectedStartedAtMs: 10_000 })).toBe(false);
    expect(await readIdleQueue('u1', opts)).toMatchObject({ spotId: 'sea', startedAtMs: 20_000 });

    // 신세대 삭제는 성공한다
    expect(await clearIdleQueue('u1', { ...opts, expectedStartedAtMs: 20_000 })).toBe(true);
    expect(await readIdleQueue('u1', opts)).toBeNull();
  });

  it('freezeIdleQueue는 미정산 구간이 있으면 frozenAtMs를 기록해 보존하고, 미정산 구간·누적 요약이 없으면 삭제한다', async () => {
    const client = createMemoryRedis();
    const opts = { env: 'prod', client };

    // 활성 큐 없으면 false
    expect(await freezeIdleQueue('u1', 5_000, opts)).toBe(false);

    // 미정산 구간(lastProcessedAtMs < frozenAtMs)이 있으면 frozenAtMs를 기록해 보존한다
    await startIdleQueue('u1', 'pond', 1_000, opts);
    expect(await freezeIdleQueue('u1', 6_000, opts)).toBe(true);
    const frozen1 = await readIdleQueue('u1', opts);
    expect(frozen1).toMatchObject({
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 1_000,
      frozenAtMs: 6_000,
      updatedAtMs: 6_000,
    });

    // 더 늦은 시각으로 재동결해도 기존 더 이른 frozenAtMs를 유지한다
    expect(await freezeIdleQueue('u1', 9_000, opts)).toBe(true);
    expect((await readIdleQueue('u1', opts))?.frozenAtMs).toBe(6_000);

    // 미정산 구간이 없고 누적 요약도 없으면 즉시 삭제한다
    await startIdleQueue('u2', 'pond', 10_000, opts);
    expect(await freezeIdleQueue('u2', 10_000, opts)).toBe(true);
    expect(await readIdleQueue('u2', opts)).toBeNull();
  });

  it('advanceIdleQueue 세대 일치 갱신 시 동시 기록된 frozenAtMs를 지우지 않고 더 이른 시각으로 보존한다 (폴백·eval)', async () => {
    // 1) 폴백(get/set) 경로
    const fallbackClient = createMemoryRedis();
    const fallbackOpts = { env: 'prod', client: fallbackClient };

    await startIdleQueue('u1', 'pond', 1_000, fallbackOpts);
    expect(await freezeIdleQueue('u1', 6_000, fallbackOpts)).toBe(true);

    // 슬라이스 진행 중 frozenAtMs: null로 세대 일치 갱신을 시도해도 기존 frozenAtMs(6_000)가 보존된다
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 3_000,
      accumulatedSummary: null,
      frozenAtMs: null,
      updatedAtMs: 7_000,
    }, { ...fallbackOpts, expectedStartedAtMs: 1_000 })).toBe(true);
    expect(await readIdleQueue('u1', fallbackOpts)).toMatchObject({
      lastProcessedAtMs: 3_000,
      frozenAtMs: 6_000,
    });

    // 더 늦은 frozenAtMs(9_000)로 갱신해도 더 이른 기존 6_000을 보존한다
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 4_000,
      accumulatedSummary: null,
      frozenAtMs: 9_000,
      updatedAtMs: 9_000,
    }, { ...fallbackOpts, expectedStartedAtMs: 1_000 })).toBe(true);
    expect((await readIdleQueue('u1', fallbackOpts))?.frozenAtMs).toBe(6_000);

    // 더 이른 frozenAtMs(5_000)는 반영된다
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 4_500,
      accumulatedSummary: null,
      frozenAtMs: 5_000,
      updatedAtMs: 9_500,
    }, { ...fallbackOpts, expectedStartedAtMs: 1_000 })).toBe(true);
    expect((await readIdleQueue('u1', fallbackOpts))?.frozenAtMs).toBe(5_000);

    // 2) eval(Lua) 경로
    const base = createMemoryRedis();
    const evalMock = vi.fn(async (script: string, _numkeys: number, ...args: (string | number)[]) => {
      const key = String(args[0]);
      const raw = base.store.get(key)?.value;
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as {
        startedAtMs?: unknown;
        lastProcessedAtMs?: unknown;
        frozenAtMs?: unknown;
        accumulatedSummary?: unknown;
      };
      if (script.includes('string.gsub')) {
        const startedAt = Number(parsed.startedAtMs);
        const lastProcessed = Number(parsed.lastProcessedAtMs);
        const reqFrozen = Number(args[1]);
        const maxWindow = Number(args[2]);
        const ttl = Number(args[3]);
        if (startedAt > reqFrozen) return 0;
        const cap = Math.min(reqFrozen, startedAt + maxWindow);
        const curFrozen = typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0
          ? parsed.frozenAtMs
          : null;
        const nextFrozen = curFrozen !== null ? Math.min(curFrozen, cap) : cap;
        const hasSummary = parsed.accumulatedSummary !== undefined && parsed.accumulatedSummary !== null;
        if (nextFrozen <= lastProcessed && !hasSummary) {
          base.store.delete(key);
          return 1;
        }
        const stripped = raw
          .replace(/,"frozenAtMs":[^,}]+/, '')
          .replace(/"frozenAtMs":[^,}]+,/, '');
        const updated = `${stripped.slice(0, -1)},"frozenAtMs":${JSON.stringify(nextFrozen)}}`;
        base.store.set(key, { value: updated, ttl });
        return 1;
      }
      const expected = Number(args[1]);
      if (Number(parsed.startedAtMs) !== expected) return 0;
      const curProcessed = Number(parsed.lastProcessedAtMs) || 0;
      const nextProcessed = Number(args[6] ?? 0);
      if (nextProcessed < curProcessed) return 0;
      const expectedProcessed = Number(args[7] ?? -1);
      if (expectedProcessed >= 0 && curProcessed !== expectedProcessed) return 0;
      let payload = String(args[2]);
      const curFrozen = typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0
        ? parsed.frozenAtMs
        : null;
      const baseWithoutFrozen = args[4] !== undefined ? String(args[4]) : null;
      const nextFrozen = Number(args[5] ?? 0);
      if (script.includes('frozenAtMs') && curFrozen !== null && baseWithoutFrozen && (nextFrozen <= 0 || curFrozen < nextFrozen)) {
        payload = `${baseWithoutFrozen.slice(0, -1)},"frozenAtMs":${curFrozen}}`;
      }
      base.store.set(key, { value: payload, ttl: Number(args[3]) });
      return 1;
    });
    const evalClient: IdleQueueRedisLike = { ...base, eval: evalMock };
    const evalOpts = { env: 'prod', client: evalClient };

    await startIdleQueue('u2', 'pond', 10_000, evalOpts);
    expect(await freezeIdleQueue('u2', 16_000, evalOpts)).toBe(true);

    expect(await advanceIdleQueue('u2', {
      spotId: 'pond',
      startedAtMs: 10_000,
      lastProcessedAtMs: 13_000,
      accumulatedSummary: null,
      frozenAtMs: null,
      updatedAtMs: 17_000,
    }, { ...evalOpts, expectedStartedAtMs: 10_000 })).toBe(true);
    expect(await readIdleQueue('u2', evalOpts)).toMatchObject({
      lastProcessedAtMs: 13_000,
      frozenAtMs: 16_000,
    });

    // 더 늦은 frozenAtMs(19_000)로 갱신해도 기존 16_000이 보존된다
    expect(await advanceIdleQueue('u2', {
      spotId: 'pond',
      startedAtMs: 10_000,
      lastProcessedAtMs: 14_000,
      accumulatedSummary: null,
      frozenAtMs: 19_000,
      updatedAtMs: 19_000,
    }, { ...evalOpts, expectedStartedAtMs: 10_000 })).toBe(true);
    expect((await readIdleQueue('u2', evalOpts))?.frozenAtMs).toBe(16_000);
  });

  it('freezeIdleQueue eval 경로는 동일 세대의 전진된 정산 필드를 보존하며 frozenAtMs만 원자 적용한다', async () => {
    const base = createMemoryRedis();
    const evalMock = vi.fn(async (script: string, numkeys: number, ...args: (string | number)[]) => {
      expect(numkeys).toBe(1);
      expect(script).toContain('cjson.decode');
      expect(script).toContain('string.gsub');
      const key = String(args[0]);
      const raw = base.store.get(key)?.value;
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as {
        startedAtMs?: unknown;
        lastProcessedAtMs?: unknown;
        frozenAtMs?: unknown;
        accumulatedSummary?: unknown;
      };
      const startedAt = Number(parsed.startedAtMs);
      const lastProcessed = Number(parsed.lastProcessedAtMs);
      const reqFrozen = Number(args[1]);
      const maxWindow = Number(args[2]);
      const ttl = Number(args[3]);
      const cap = Math.min(reqFrozen, startedAt + maxWindow);
      const curFrozen = typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0
        ? parsed.frozenAtMs
        : null;
      const nextFrozen = curFrozen !== null ? Math.min(curFrozen, cap) : cap;
      const hasSummary = parsed.accumulatedSummary !== undefined && parsed.accumulatedSummary !== null;
      if (nextFrozen <= lastProcessed && !hasSummary) {
        base.store.delete(key);
        return 1;
      }
      const stripped = raw
        .replace(/,"frozenAtMs":[^,}]+/, '')
        .replace(/"frozenAtMs":[^,}]+,/, '');
      const updated = `${stripped.slice(0, -1)},"frozenAtMs":${JSON.stringify(nextFrozen)}}`;
      base.store.set(key, { value: updated, ttl });
      return 1;
    });
    const client: IdleQueueRedisLike = { ...base, eval: evalMock };
    const opts = { env: 'prod', client };

    const summary = {
      from: '2026-12-03T00:00:00.000Z',
      to: '2026-12-03T01:00:00.000Z',
      awayMs: 3_600_000,
      catches: 4_000,
      value: 12_000,
      fame: 800,
      perHour: { catches: 4_000, value: 12_000, fame: 800 },
      grades: [],
      variants: { count: 0, share: 0 },
      newFish: [],
      released: { count: 0, value: 0 },
      extracted: { count: 0, energy: { common: 0, rare: 0, epic: 0, legendary: 0 } },
      bagFullAfterMs: null,
      spot: 'pond' as const,
    };

    await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 3_601_000,
      accumulatedSummary: summary,
      rngState: 0x12345678,
      catchIndex: 4_000,
      updatedAtMs: 3_601_000,
    }, opts);

    expect(await freezeIdleQueue('u1', 5_000_000, opts)).toBe(true);
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      idleQueueKey('u1', 'prod'),
      5_000_000,
      DEFAULT_MAX_IDLE_WINDOW_MS,
      IDLE_QUEUE_TTL_SEC,
    );

    // 최신 정산 필드(lastProcessedAtMs, rngState, catchIndex, accumulatedSummary 빈 배열 포함)가 그대로 보존되고 frozenAtMs만 적용된다
    const afterFreeze = await readIdleQueue('u1', opts);
    expect(afterFreeze).toEqual({
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 3_601_000,
      accumulatedSummary: summary,
      rngState: 0x12345678,
      catchIndex: 4_000,
      frozenAtMs: 5_000_000,
      updatedAtMs: 3_601_000,
    });
    expect(Array.isArray(afterFreeze?.accumulatedSummary?.newFish)).toBe(true);
    expect(Array.isArray(afterFreeze?.accumulatedSummary?.grades)).toBe(true);
  });

  it('freezeIdleQueue eval 경로는 이미 전진 완료되고 누적 요약이 없으면 키를 원자적으로 삭제한다', async () => {
    const base = createMemoryRedis();
    const evalMock = vi.fn(async (script: string, _numkeys: number, ...args: (string | number)[]) => {
      expect(script).toContain("redis.call('del', KEYS[1])");
      const key = String(args[0]);
      const raw = base.store.get(key)?.value;
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as {
        startedAtMs?: unknown;
        lastProcessedAtMs?: unknown;
        frozenAtMs?: unknown;
        accumulatedSummary?: unknown;
      };
      const startedAt = Number(parsed.startedAtMs);
      const lastProcessed = Number(parsed.lastProcessedAtMs);
      const reqFrozen = Number(args[1]);
      const maxWindow = Number(args[2]);
      const cap = Math.min(reqFrozen, startedAt + maxWindow);
      const curFrozen = typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0
        ? parsed.frozenAtMs
        : null;
      const nextFrozen = curFrozen !== null ? Math.min(curFrozen, cap) : cap;
      const hasSummary = parsed.accumulatedSummary !== undefined && parsed.accumulatedSummary !== null;
      if (nextFrozen <= lastProcessed && !hasSummary) {
        base.store.delete(key);
        return 1;
      }
      return 0;
    });
    const client: IdleQueueRedisLike = { ...base, eval: evalMock };
    const opts = { env: 'prod', client };

    await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 10_000,
      accumulatedSummary: null,
      updatedAtMs: 10_000,
    }, opts);

    expect(await freezeIdleQueue('u1', 10_000, opts)).toBe(true);
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(await readIdleQueue('u1', opts)).toBeNull();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createEvalMemoryRedis() {
    const base = createMemoryRedis();
    const evalMock = vi.fn(async (script: string, _numkeys: number, ...args: (string | number)[]) => {
      const key = String(args[0]);
      const raw = base.store.get(key)?.value;
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as {
        startedAtMs?: unknown;
        lastProcessedAtMs?: unknown;
        frozenAtMs?: unknown;
        accumulatedSummary?: unknown;
      };
      if (script.includes('string.gsub')) {
        const startedAt = Number(parsed.startedAtMs);
        const lastProcessed = Number(parsed.lastProcessedAtMs);
        const reqFrozen = Number(args[1]);
        const maxWindow = Number(args[2]);
        const ttl = Number(args[3]);
        if (script.includes('startedAt > reqFrozen') && startedAt > reqFrozen) return 0;
        const cap = Math.min(reqFrozen, startedAt + maxWindow);
        const curFrozen = typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0
          ? parsed.frozenAtMs
          : null;
        const nextFrozen = curFrozen !== null ? Math.min(curFrozen, cap) : cap;
        const hasSummary = parsed.accumulatedSummary !== undefined && parsed.accumulatedSummary !== null;
        if (nextFrozen <= lastProcessed && !hasSummary) {
          base.store.delete(key);
          return 1;
        }
        const stripped = raw
          .replace(/,"frozenAtMs":[^,}]+/, '')
          .replace(/"frozenAtMs":[^,}]+,/, '');
        const updated = `${stripped.slice(0, -1)},"frozenAtMs":${JSON.stringify(nextFrozen)}}`;
        base.store.set(key, { value: updated, ttl });
        return 1;
      }
      if (script.includes("redis.call('del', KEYS[1])")) {
        const expected = Number(args[1]);
        if (Number(parsed.startedAtMs) !== expected) return 0;
        base.store.delete(key);
        return 1;
      }
      const expected = Number(args[1]);
      if (Number(parsed.startedAtMs) !== expected) return 0;
      const curProcessed = Number(parsed.lastProcessedAtMs) || 0;
      const nextProcessed = Number(args[6] ?? 0);
      if (script.includes('nextProcessed < curProcessed') && nextProcessed < curProcessed) return 0;
      const expectedProcessed = Number(args[7] ?? -1);
      if (script.includes('expectedProcessed') && expectedProcessed >= 0 && curProcessed !== expectedProcessed) return 0;
      let payload = String(args[2]);
      const curFrozen = typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0
        ? parsed.frozenAtMs
        : null;
      const baseWithoutFrozen = args[4] !== undefined ? String(args[4]) : null;
      const nextFrozen = Number(args[5] ?? 0);
      if (script.includes('frozenAtMs') && curFrozen !== null && baseWithoutFrozen && (nextFrozen <= 0 || curFrozen < nextFrozen)) {
        payload = `${baseWithoutFrozen.slice(0, -1)},"frozenAtMs":${curFrozen}}`;
      }
      base.store.set(key, { value: payload, ttl: Number(args[3]) });
      return 1;
    });
    return { base, evalMock, client: { ...base, eval: evalMock } as IdleQueueRedisLike };
  }

  it('지연된 freezeIdleQueue는 startedAtMs > frozenAtMs 신세대 세션을 동결·삭제하지 않고 false를 반환한다 (폴백·eval)', async () => {
    const travelAtMs = 5_000;

    // 1) 폴백 경로
    const fallbackClient = createMemoryRedis();
    const fallbackOpts = { env: 'prod', client: fallbackClient };
    await startIdleQueue('u1', 'sea', 8_000, fallbackOpts);
    expect(await freezeIdleQueue('u1', travelAtMs, fallbackOpts)).toBe(false);
    expect(await readIdleQueue('u1', fallbackOpts)).toEqual({
      spotId: 'sea',
      startedAtMs: 8_000,
      lastProcessedAtMs: 8_000,
      accumulatedSummary: null,
      updatedAtMs: 8_000,
    });

    // 2) eval 경로
    const { client: evalClient } = createEvalMemoryRedis();
    const evalOpts = { env: 'prod', client: evalClient };
    await startIdleQueue('u1', 'sea', 8_000, evalOpts);
    expect(await freezeIdleQueue('u1', travelAtMs, evalOpts)).toBe(false);
    expect(await readIdleQueue('u1', evalOpts)).toEqual({
      spotId: 'sea',
      startedAtMs: 8_000,
      lastProcessedAtMs: 8_000,
      accumulatedSummary: null,
      updatedAtMs: 8_000,
    });
  });

  it('advanceIdleQueue는 lastProcessedAtMs 역행(롤백) 시도를 거부하고 기존 체크포인트를 유지한다 (폴백·eval)', async () => {
    // 1) 폴백 경로
    const fallbackClient = createMemoryRedis();
    const fallbackOpts = { env: 'prod', client: fallbackClient };
    await startIdleQueue('u1', 'pond', 1_000, fallbackOpts);
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 5_000,
      accumulatedSummary: null,
      rngState: 0x11112222,
      catchIndex: 40,
      updatedAtMs: 5_000,
    }, { ...fallbackOpts, expectedStartedAtMs: 1_000 })).toBe(true);

    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 3_000,
      accumulatedSummary: null,
      rngState: 0x99999999,
      catchIndex: 10,
      updatedAtMs: 6_000,
    }, { ...fallbackOpts, expectedStartedAtMs: 1_000 })).toBe(false);

    expect(await readIdleQueue('u1', fallbackOpts)).toMatchObject({
      lastProcessedAtMs: 5_000,
      rngState: 0x11112222,
      catchIndex: 40,
    });

    // 2) eval 경로
    const { client: evalClient } = createEvalMemoryRedis();
    const evalOpts = { env: 'prod', client: evalClient };
    await startIdleQueue('u1', 'pond', 1_000, evalOpts);
    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 5_000,
      accumulatedSummary: null,
      rngState: 0x11112222,
      catchIndex: 40,
      updatedAtMs: 5_000,
    }, { ...evalOpts, expectedStartedAtMs: 1_000 })).toBe(true);

    expect(await advanceIdleQueue('u1', {
      spotId: 'pond',
      startedAtMs: 1_000,
      lastProcessedAtMs: 3_000,
      accumulatedSummary: null,
      rngState: 0x99999999,
      catchIndex: 10,
      updatedAtMs: 6_000,
    }, { ...evalOpts, expectedStartedAtMs: 1_000 })).toBe(false);

    expect(await readIdleQueue('u1', evalOpts)).toMatchObject({
      lastProcessedAtMs: 5_000,
      rngState: 0x11112222,
      catchIndex: 40,
    });
  });

  it('동시 정산 슬라이스가 체크포인트를 전진시킨 뒤 구버전 읽기의 touchIdleQueueCatch는 최신 체크포인트를 덮어쓰지 않는다 (폴백·eval)', async () => {
    const advancedSummary = {
      from: '2026-12-03T00:00:00.000Z',
      to: '2026-12-03T00:05:00.000Z',
      awayMs: 300_000,
      catches: 120,
      value: 1_500,
      fame: 90,
      perHour: { catches: 1_440, value: 18_000, fame: 1_080 },
      grades: [],
      variants: { count: 0, share: 0 },
      newFish: [],
      released: { count: 0, value: 0 },
      extracted: { count: 0, energy: { common: 0, rare: 0, epic: 0, legendary: 0 } },
      bagFullAfterMs: null,
      spot: 'pond' as const,
    };

    const runScenario = async (mode: 'fallback' | 'eval') => {
      const baseClient = mode === 'eval' ? createEvalMemoryRedis().client : createMemoryRedis();
      const baseOpts = { env: 'prod', client: baseClient };
      await startIdleQueue('u1', 'pond', 1_000, baseOpts);

      let injectedConcurrentAdvance = false;
      const racingClient: IdleQueueRedisLike = {
        ...baseClient,
        async get(key: string) {
          const raw = await baseClient.get(key);
          if (!injectedConcurrentAdvance && raw) {
            injectedConcurrentAdvance = true;
            // touchIdleQueueCatch가 구버전(lastProcessedAtMs=1_000)을 읽은 직후 동시 정산 슬라이스가 체크포인트를 전진시킨다
            await advanceIdleQueue('u1', {
              spotId: 'pond',
              startedAtMs: 1_000,
              lastProcessedAtMs: 3_000,
              accumulatedSummary: advancedSummary,
              rngState: 0xabcdef01,
              catchIndex: 120,
              updatedAtMs: 3_000,
            }, { ...baseOpts, expectedStartedAtMs: 1_000 });
          }
          return raw;
        },
      };

      // catchAtMs(5_000)가 3_000보다 크더라도 expectedLastProcessedAtMs(1_000) 불일치로 거부돼야 한다
      await touchIdleQueueCatch('u1', 'pond', 5_000, { env: 'prod', client: racingClient });

      const after = await readIdleQueue('u1', baseOpts);
      expect(after).toEqual({
        spotId: 'pond',
        startedAtMs: 1_000,
        lastProcessedAtMs: 3_000,
        accumulatedSummary: advancedSummary,
        rngState: 0xabcdef01,
        catchIndex: 120,
        updatedAtMs: 3_000,
      });
    };

    await runScenario('fallback');
    await runScenario('eval');
  });

  it('readIdleSettleMetricsWithTimeout은 지연되는 hgetall에 대해 timeoutMs 경과 시 null을 반환하고 타이머를 정리한다', async () => {
    vi.useFakeTimers();
    const hangingClient: IdleQueueRedisLike = {
      status: 'ready',
      get: async () => null,
      set: async () => 'OK',
      del: async () => 0,
      hgetall: () => new Promise(() => {}),
      scan: async () => ['0', []],
    };

    const pending = readIdleSettleMetricsWithTimeout({
      env: 'prod',
      client: hangingClient,
      timeoutMs: 1_500,
    });

    await vi.advanceTimersByTimeAsync(1_500);
    expect(await pending).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
