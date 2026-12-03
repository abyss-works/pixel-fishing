// 방치 정산 서버 체크포인트 분할 재개·잠금 경합·장애 복구 0중복·Valkey 관측 지표 통합 단위 테스트.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AwaySummary } from '../src/game/rules/away.js';
import type { GameState } from '../src/game/rules/logic.js';
import { newState } from '../src/game/rules/logic.js';
import { endedFirstCatch } from '../src/game/rules/firstCatch.js';
import { settleIdleWindow } from '../src/game/rules/awaySettle.js';
import { APP_VERSION } from '../src/version.js';
import type { IdleQueueRedisLike } from './_server/idleQueue.js';
import { settleAfterResponse } from './_server/afterResponse.js';

type MemRedis = IdleQueueRedisLike & {
  store: Map<string, { value: string; ttl: number }>;
  hashes: Map<string, { fields: Map<string, string>; ttl: number }>;
};

function createMemRedis(): MemRedis {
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
      const a = store.delete(key);
      const b = hashes.delete(key);
      return a || b ? 1 : 0;
    },
    async hgetall(key: string) {
      const entry = hashes.get(key);
      return entry ? Object.fromEntries(entry.fields.entries()) : {};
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

interface FakeDbState {
  version: number;
  state: GameState;
  lastCatchAt: string | null;
  lastSpot: string | null;
  commitCalls: number;
}

const mocks = vi.hoisted(() => ({
  redis: null as MemRedis | null,
  dbState: null as FakeDbState | null,
  commitAction: vi.fn(),
  loadContext: vi.fn(),
}));

vi.mock('./_server/redisClient.js', () => ({
  getRedisClient: () => mocks.redis,
  warnRedisOnce: vi.fn(),
}));

vi.mock('./_db/client.js', () => ({
  database: () => ({
    db: { execute: vi.fn(async () => ({ rows: [] })) },
    withTransaction: vi.fn(),
  }),
}));

vi.mock('./_auth/session.js', () => ({
  sessionOf: vi.fn(async () => ({ id: 'u-idle-1', email: 'angler@example.test' })),
}));

vi.mock('./_data/events.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./_data/events.js')>();
  return {
    ...actual,
    activeEventsOfKind: vi.fn(async () => []),
  };
});

vi.mock('./_data/load.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./_data/load.js')>();
  return {
    ...actual,
    loadContext: (...args: unknown[]) => mocks.loadContext(...args),
  };
});

vi.mock('./_data/save.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./_data/save.js')>();
  return {
    ...actual,
    versionUpdate: (
      _uid: string,
      nextState: GameState,
      readVersion: number,
      _nowISO: string,
      extras?: { lastCatchAt?: string; lastSpot?: string },
    ) => ({ __fakeVersionWrite: true, nextState, readVersion, extras }),
    writeFragments: () => [],
    snapshotInsert: () => null,
  };
});

vi.mock('./_data/commit.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./_data/commit.js')>();
  return {
    ...actual,
    commitAction: (...args: unknown[]) => mocks.commitAction(...args),
    runFollowUps: vi.fn(async () => {}),
  };
});

vi.mock('./_data/activity.js', () => ({
  activeDayUpsert: () => null,
}));

vi.mock('./_data/telemetry.js', () => ({
  eventsInsert: () => null,
}));

vi.mock('./_data/achievements.js', () => ({
  counterClearFragment: () => null,
  counterRestoreFragments: () => [],
  counterSetFragment: () => null,
  counterUpsertFragment: () => null,
}));

vi.mock('./_data/rank.js', () => ({
  weeklyFameFragment: () => null,
  weeklySellGoldFragment: () => null,
}));

vi.mock('./_data/fortune.js', () => ({
  recordDailyFortuneFragment: () => null,
  upsertDailyFortuneFragment: () => null,
}));

vi.mock('./_data/mail.js', () => ({
  lastLetterAt: vi.fn(async () => null),
  letterFragment: () => null,
}));

vi.mock('./_data/bounty.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./_data/bounty.js')>();
  return {
    ...actual,
    expiredCleanup: () => [],
    ticketRowsFragment: () => null,
    ticketFragment: () => null,
  };
});

import handler, {
  IDLE_SETTLE_MAX_CATCHES_PER_SLICE,
  IDLE_SETTLE_REQUEST_BUDGET_MS,
} from './action.js';
import {
  acquireIdleSettleLock,
  advanceIdleQueue,
  readIdleQueue,
  readIdleSettleMetrics,
} from './_server/idleQueue.js';

function mkRes() {
  const r = {
    statusCode: 0,
    body: null as unknown,
    status(code: number) { r.statusCode = code; return r; },
    json(b: unknown) { r.body = b; },
    end() {},
  };
  return r;
}

function buildLoadedFromDb(st: FakeDbState) {
  const { bag, exhibit, dex, gold, fame, boat, rod, achievementCounters, clearedNamed, ...data } = st.state;
  const instances = [
    ...bag.map(f => ({
      uid: f.uid, fish_id: f.fishId, form: f.form, size: f.size,
      caught_at: f.caughtAt, locked: f.locked, location: 'bag' as const, slot: null,
    })),
    ...exhibit.flatMap((f, slot) => (f ? [{
      uid: f.uid, fish_id: f.fishId, form: f.form, size: f.size,
      caught_at: f.caughtAt, locked: f.locked, location: 'exhibit' as const, slot,
    }] : [])),
  ];
  const records = Object.entries(dex).flatMap(([fishId, forms]) =>
    Object.entries(forms).map(([form, rec]) => ({
      fish_id: fishId,
      form: form as 'normal' | 'variant',
      count: rec.count,
      max_size: rec.maxSize,
      first_caught: rec.first,
    })),
  );
  return {
    nickname: '테스터',
    row: {
      data,
      version: st.version,
      gold,
      fame,
      boat,
      rod,
      restricted: false,
      last_catch_at: st.lastCatchAt,
      last_spot: st.lastSpot,
      active_client: null,
      active_client_at: null,
    },
    instances,
    records,
    counters: { ...achievementCounters },
    clearedNamed: [...clearedNamed],
    bounty: null,
    guild: null,
  };
}

async function callIdleAction(action: Record<string, unknown>) {
  const res = mkRes();
  await handler({
    method: 'POST',
    headers: { 'x-build-id': 'dev' },
    body: action,
  } as never, res as never);
  return res;
}

describe('api/action 방치 정산 체크포인트 분할·잠금 경합·장애 복구·Valkey 지표', () => {
  const UID = 'u-idle-1';

  beforeEach(() => {
    vi.stubEnv('DATABASE_URL', 'postgres://unit-test');
    vi.stubEnv('DEPLOY_ENV', 'local');
    vi.stubEnv('IDLE_SETTLE_DISABLED', '0');

    mocks.redis = createMemRedis();
    mocks.dbState = {
      version: 1,
      state: {
        ...newState(),
        boat: 1,
        rod: 10,
        firstCatch: endedFirstCatch(),
      },
      lastCatchAt: null,
      lastSpot: null,
      commitCalls: 0,
    };

    mocks.loadContext.mockImplementation(async () => buildLoadedFromDb(mocks.dbState!));
    mocks.commitAction.mockImplementation(async (_db: unknown, write: {
      nextState: GameState;
      readVersion: number;
      extras?: { lastCatchAt?: string; lastSpot?: string };
    }) => {
      const st = mocks.dbState!;
      if (st.version !== write.readVersion) return false;
      st.version += 1;
      st.state = write.nextState;
      if (write.extras?.lastCatchAt) st.lastCatchAt = write.extras.lastCatchAt;
      if (write.extras?.lastSpot) st.lastSpot = write.extras.lastSpot;
      st.commitCalls += 1;
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('요청당 시간·캐치 예산 상수가 계약값(2000ms, 4000캐치)으로 정의된다', () => {
    expect(IDLE_SETTLE_REQUEST_BUDGET_MS).toBe(2_000);
    expect(IDLE_SETTLE_MAX_CATCHES_PER_SLICE).toBe(4_000);
  });

  it('잠금 경합 시 지표 기록 완료를 기다리지 않고 locked: true를 즉시 반환하며 후속으로 lockContentions 지표를 기록한다', async () => {
    const startedAtMs = Date.now() - 60_000;
    await advanceIdleQueue(UID, {
      spotId: 'pond',
      startedAtMs,
      lastProcessedAtMs: startedAtMs,
      accumulatedSummary: null,
      updatedAtMs: startedAtMs,
    }, { env: 'local', client: mocks.redis });

    const lock = await acquireIdleSettleLock(UID, { env: 'local', client: mocks.redis });
    expect(lock.acquired).toBe(true);

    const origHgetall = mocks.redis!.hgetall!.bind(mocks.redis);
    let releaseMetricsWrite!: () => void;
    const metricsGate = new Promise<void>(resolve => { releaseMetricsWrite = resolve; });
    mocks.redis!.hgetall = vi.fn(async (key: string) => {
      await metricsGate;
      return origHgetall(key);
    });

    try {
      let settled = false;
      const actionPromise = callIdleAction({ type: 'settleIdle' }).then(r => {
        settled = true;
        return r;
      });
      // 지표 쓰기가 아직 끝나지 않았어도 응답은 먼저 완료돼야 한다
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(settled).toBe(true);

      const res = await actionPromise;
      expect(res.statusCode).toBe(200);
      expect((res.body as { result: unknown }).result).toEqual({
        type: 'idleSettled',
        catches: 0,
        settledMs: 0,
        locked: true,
      });
      expect(mocks.dbState!.commitCalls).toBe(0);
      expect((await readIdleQueue(UID, { env: 'local', client: mocks.redis }))?.lastProcessedAtMs).toBe(startedAtMs);
    } finally {
      releaseMetricsWrite();
      await settleAfterResponse();
      mocks.redis!.hgetall = origHgetall;
    }

    const metrics = await readIdleSettleMetrics({ env: 'local', client: mocks.redis });
    expect(metrics).toMatchObject({ runs: 0, lockContentions: 1, pendingQueues: 1 });
  });

  it('20시간 방치 정산을 캐치 예산으로 체크포인트 분할·재개하고 최종 병합 요약과 Valkey 지표를 반환한다', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 20 * 60 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      let totalSliceCatches = 0;
      let slices = 0;
      let lastSummary: AwaySummary | undefined;
      let hasMore = true;
      let prevLastCatchMs = startedAtMs;

      while (hasMore && slices < 10) {
        slices += 1;
        const res = await callIdleAction({ type: 'settleIdle', keepActive: false, supportsSlice: true });
        expect(res.statusCode).toBe(200);
        const result = (res.body as {
          result: { catches: number; settledMs: number; hasMore?: boolean; summary?: AwaySummary };
        }).result;
        expect(result.catches).toBeGreaterThan(0);
        expect(result.catches).toBeLessThanOrEqual(IDLE_SETTLE_MAX_CATCHES_PER_SLICE);
        totalSliceCatches += result.catches;
        lastSummary = result.summary;
        hasMore = result.hasMore === true;

        const dbLastCatchMs = Date.parse(mocks.dbState!.lastCatchAt!);
        expect(dbLastCatchMs).toBeGreaterThan(prevLastCatchMs);
        prevLastCatchMs = dbLastCatchMs;

        const q = await readIdleQueue(UID, { env: 'local', client: mocks.redis });
        if (hasMore) {
          expect(q).not.toBeNull();
          expect(q!.lastProcessedAtMs).toBe(dbLastCatchMs);
          expect(q!.accumulatedSummary?.catches).toBe(totalSliceCatches);
          expect(typeof q!.rngState).toBe('number');
          expect(q!.catchIndex).toBe(totalSliceCatches);
        } else {
          expect(q).toBeNull();
        }
      }

      expect(slices).toBeGreaterThanOrEqual(2);
      expect(hasMore).toBe(false);
      expect(lastSummary?.catches).toBe(totalSliceCatches);

      await settleAfterResponse();
      const metrics = await readIdleSettleMetrics({ env: 'local', client: mocks.redis });
      expect(metrics).toMatchObject({
        runs: slices,
        totalCatches: totalSliceCatches,
        budgetSplits: slices - 1,
        lockContentions: 0,
        pendingQueues: 0,
      });
      expect(metrics!.maxBagSize).toBeGreaterThan(0);
      expect(warnSpy).toHaveBeenCalledWith(
        '[idle-settle]',
        expect.objectContaining({ action: 'settleIdle', spotId: 'pond', hasMore: true }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('stopIdle에서도 분할 예산이 적용되어 hasMore 동안 큐를 지우지 않고 완료 시에만 큐를 해제한다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 14 * 60 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      const first = await callIdleAction({ type: 'stopIdle', supportsSlice: true });
      expect(first.statusCode).toBe(200);
      const firstResult = (first.body as {
        result: { catches: number; hasMore?: boolean; summary?: AwaySummary };
      }).result;
      expect(firstResult.hasMore).toBe(true);
      expect(firstResult.catches).toBeLessThanOrEqual(IDLE_SETTLE_MAX_CATCHES_PER_SLICE);

      // hasMore === true이면 stopIdle이어도 큐가 남아 체크포인트가 보존된다
      const midQueue = await readIdleQueue(UID, { env: 'local', client: mocks.redis });
      expect(midQueue).not.toBeNull();
      expect(midQueue!.lastProcessedAtMs).toBe(Date.parse(mocks.dbState!.lastCatchAt!));

      let done = false;
      let guard = 0;
      while (!done && guard < 10) {
        guard += 1;
        const next = await callIdleAction({ type: 'stopIdle', supportsSlice: true });
        expect(next.statusCode).toBe(200);
        done = (next.body as { result: { hasMore?: boolean } }).result.hasMore !== true;
      }
      expect(done).toBe(true);
      expect(await readIdleQueue(UID, { env: 'local', client: mocks.redis })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('settleIdle keepActive: true 완료 시 accumulatedSummary를 비우고 큐를 유지한다', async () => {
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 10 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      const res = await callIdleAction({ type: 'settleIdle', keepActive: true });
      expect(res.statusCode).toBe(200);
      const result = (res.body as { result: { catches: number; hasMore?: boolean; summary?: AwaySummary } }).result;
      expect(result.catches).toBeGreaterThan(0);
      expect(result.hasMore).toBe(false);

      const q = await readIdleQueue(UID, { env: 'local', client: mocks.redis });
      expect(q).not.toBeNull();
      expect(q!.accumulatedSummary).toBeNull();
      expect(q!.lastProcessedAtMs).toBe(Date.parse(mocks.dbState!.lastCatchAt!));
      expect(typeof q!.rngState).toBe('number');
      expect(q!.catchIndex).toBe(result.catches);
    } finally {
      vi.useRealTimers();
    }
  });

  it('파드 재시작·Valkey 갱신 누락 뒤에도 PostgreSQL last_catch_at 기준으로 중복 정산 0건을 보장한다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 12 * 60 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      // 1차 슬라이스 커밋
      const slice1 = await callIdleAction({ type: 'settleIdle', supportsSlice: true });
      expect(slice1.statusCode).toBe(200);
      const r1 = (slice1.body as { result: { catches: number; hasMore?: boolean } }).result;
      expect(r1.hasMore).toBe(true);
      const committedAfterSlice1 = Date.parse(mocks.dbState!.lastCatchAt!);
      const slice1TotalWindowMs = committedAfterSlice1 - startedAtMs;

      // 장애 시뮬레이션: Valkey가 1차 advance 이전 상태(lastProcessedAtMs = startedAtMs)로 되감겨 있음
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      // 2차 요청은 DB의 last_catch_at(= committedAfterSlice1)부터 시작하므로 [startedAtMs, committedAfterSlice1] 구간을 중복 정산하지 않는다
      const slice2 = await callIdleAction({ type: 'settleIdle', supportsSlice: true });
      expect(slice2.statusCode).toBe(200);
      const r2 = (slice2.body as { result: { catches: number; settledMs: number; hasMore?: boolean } }).result;
      expect(r2.catches).toBeGreaterThan(0);
      expect(r2.settledMs).toBeLessThanOrEqual(nowMs - committedAfterSlice1);
      expect(slice1TotalWindowMs + r2.settledMs).toBeLessThanOrEqual(nowMs - startedAtMs);

      // 장애 시뮬레이션 2: Valkey 키 완전 유실 시에도 0중복으로 안전하게 0캐치 반환
      mocks.redis!.store.clear();
      const afterLoss = await callIdleAction({ type: 'settleIdle' });
      expect(afterLoss.statusCode).toBe(200);
      expect((afterLoss.body as { result: unknown }).result).toEqual({
        type: 'idleSettled',
        catches: 0,
        settledMs: 0,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('낙관 락 충돌(409) 시 큐를 전진시키지 않고 분산 잠금을 반드시 해제한다', async () => {
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 10 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      mocks.commitAction.mockResolvedValueOnce(false);
      const conflict = await callIdleAction({ type: 'settleIdle' });
      expect(conflict.statusCode).toBe(409);

      // 큐가 전진하지 않았으며 잠금이 해제돼 즉시 재시도 가능하다
      expect((await readIdleQueue(UID, { env: 'local', client: mocks.redis }))?.lastProcessedAtMs).toBe(startedAtMs);
      const retry = await callIdleAction({ type: 'settleIdle' });
      expect(retry.statusCode).toBe(200);
      expect((retry.body as { result: { catches: number } }).result.catches).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('DB last_catch_at이 Valkey lastProcessedAtMs보다 앞서면 스테일 rngState·catchIndex·accumulatedSummary를 버리고 새 시드로 정산한다', async () => {
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 20 * 60 * 1000;
      const committedAtMs = nowMs - 10 * 60 * 1000;
      const staleSummary: AwaySummary = {
        from: new Date(startedAtMs).toISOString(),
        to: new Date(startedAtMs + 5 * 60 * 1000).toISOString(),
        awayMs: 5 * 60 * 1000,
        catches: 4000,
        value: 999_999,
        fame: 88_888,
        perHour: { catches: 48_000, value: 0, fame: 0 },
        grades: [
          { rarity: 'common', count: 4000, share: 1 },
          { rarity: 'rare', count: 0, share: 0 },
          { rarity: 'epic', count: 0, share: 0 },
          { rarity: 'legendary', count: 0, share: 0 },
        ],
        variants: { count: 0, share: 0 },
        newFish: [],
        released: { count: 0, value: 0 },
        extracted: { count: 0, energy: { common: 0, rare: 0, epic: 0, legendary: 0 } },
        bagFullAfterMs: null,
        spot: 'pond',
      };

      // DB 커밋은 committedAtMs까지 전진했으나 Valkey 전진 실패로 구버전 체크포인트가 남은 상태
      mocks.dbState!.lastCatchAt = new Date(committedAtMs).toISOString();
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: staleSummary,
        rngState: 0xdeadbeef,
        catchIndex: 4000,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      const expected = await settleIdleWindow({
        state: structuredClone(mocks.dbState!.state),
        spotId: 'pond',
        fromMs: committedAtMs,
        toMs: nowMs,
        seed: `${UID}:${startedAtMs}:${committedAtMs}`,
        maxCatches: IDLE_SETTLE_MAX_CATCHES_PER_SLICE,
        budgetMs: IDLE_SETTLE_REQUEST_BUDGET_MS,
      });
      expect(expected.catches).toBeGreaterThan(0);

      const res = await callIdleAction({ type: 'settleIdle', keepActive: true });
      expect(res.statusCode).toBe(200);
      const result = (res.body as {
        result: { catches: number; settledMs: number; summary?: AwaySummary; hasMore?: boolean };
      }).result;

      // 구버전 accumulatedSummary(4000캐치)가 합산되지 않고 전진된 구간 결과만 반환한다
      expect(result.catches).toBe(expected.catches);
      expect(result.summary?.catches).toBe(expected.catches);
      expect(result.summary?.fame).toBe(expected.summary.fame);
      expect(result.settledMs).toBe(nowMs - committedAtMs);

      // 구버전 rngState(0xdeadbeef)·catchIndex(4000)를 재사용하지 않고 새 결정적 시드로 재시드된 상태를 기록한다
      const q = await readIdleQueue(UID, { env: 'local', client: mocks.redis });
      expect(q).not.toBeNull();
      expect(q!.rngState).toBe(expected.nextRngState);
      expect(q!.catchIndex).toBe(expected.catches);

      // 정산할 추가 캐치가 0건인 스테일 체크포인트에서도 구버전 accumulatedSummary를 반환하지 않는다
      mocks.dbState!.lastCatchAt = new Date(nowMs).toISOString();
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: staleSummary,
        rngState: 0xdeadbeef,
        catchIndex: 4000,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      const zeroRes = await callIdleAction({ type: 'settleIdle' });
      expect(zeroRes.statusCode).toBe(200);
      expect((zeroRes.body as { result: { catches: number; summary?: AwaySummary } }).result).toEqual({
        type: 'idleSettled',
        catches: 0,
        settledMs: 0,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('분할 미지원 구 클라이언트(supportsSlice 미지정)가 단일 슬라이스를 초과하면 체크포인트 커밋·큐 전진 뒤 426을 반환한다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 14 * 60 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      const res = await callIdleAction({ type: 'settleIdle', keepActive: false });
      expect(res.statusCode).toBe(426);
      expect(res.body).toEqual({ error: 'version-mismatch', server: APP_VERSION });

      // DB 체크포인트와 Valkey 큐 전진은 이미 안전하게 커밋됐고 분산 잠금도 해제돼야 한다
      expect(mocks.dbState!.commitCalls).toBe(1);
      const committedMs = Date.parse(mocks.dbState!.lastCatchAt!);
      expect(committedMs).toBeGreaterThan(startedAtMs);
      const q = await readIdleQueue(UID, { env: 'local', client: mocks.redis });
      expect(q).not.toBeNull();
      expect(q!.lastProcessedAtMs).toBe(committedMs);
      expect(q!.accumulatedSummary?.catches).toBeGreaterThan(0);

      // 잠금이 해제돼 새 클라이언트가 이어서 정산할 수 있다
      const followUp = await callIdleAction({ type: 'settleIdle', keepActive: false, supportsSlice: true });
      expect(followUp.statusCode).toBe(200);
      expect((followUp.body as { result: { catches: number; locked?: boolean } }).result.locked).toBeUndefined();
      expect((followUp.body as { result: { catches: number } }).result.catches).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('분할 미지원 구 클라이언트(supportsSlice 미지정)라도 단일 슬라이스 내에서 완료되면 200으로 정상 응답한다', async () => {
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    vi.useFakeTimers({ now: nowMs, toFake: ['Date'] });

    try {
      const startedAtMs = nowMs - 10 * 60 * 1000;
      await advanceIdleQueue(UID, {
        spotId: 'pond',
        startedAtMs,
        lastProcessedAtMs: startedAtMs,
        accumulatedSummary: null,
        updatedAtMs: startedAtMs,
      }, { env: 'local', client: mocks.redis });

      const res = await callIdleAction({ type: 'stopIdle' });
      expect(res.statusCode).toBe(200);
      const result = (res.body as { result: { catches: number; hasMore?: boolean } }).result;
      expect(result.catches).toBeGreaterThan(0);
      expect(result.hasMore).toBe(false);
      expect(await readIdleQueue(UID, { env: 'local', client: mocks.redis })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
