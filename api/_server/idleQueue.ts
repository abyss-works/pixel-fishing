// 무상태 서버 방치 큐 — Valkey에 유저별 활성 방치 상태와 누적 델타/요약을 저장한다.
// 프로세스 로컬 메모리를 쓰지 않으며, Valkey 장애·미연결 시 Fail-open으로 조용히 폴백한다.
import type { SpotId } from '../../src/game/content/spots.js';
import type { AwaySummary } from '../../src/game/rules/away.js';
import { DEFAULT_MAX_IDLE_WINDOW_MS } from '../../src/game/rules/awaySettle.js';
import { getRedisClient, warnRedisOnce } from './redisClient.js';

/** Valkey 방치 키 TTL — 20시간 상한 + 1시간 여유 */
export const IDLE_QUEUE_TTL_SEC = Math.ceil(DEFAULT_MAX_IDLE_WINDOW_MS / 1000) + 3600;
/** 방치 정산 관측 지표 집계 창 TTL(초) — 5분 단위 고정 윈도우 */
export const IDLE_SETTLE_METRICS_TTL_SEC = 300;
/** 방치 정산 관측 지표 조회 타임아웃(ms) */
export const IDLE_SETTLE_METRICS_TIMEOUT_MS = 2_000;
const IDLE_QUEUE_SCAN_COUNT = 200;
const DEFAULT_MAX_IDLE_QUEUE_SCAN_ITERATIONS = 50;

export interface IdleQueueRedisLike {
  status?: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', time: number, setMode?: 'NX'): Promise<unknown>;
  del(key: string): Promise<number>;
  eval?: (script: string, numkeys: number, ...args: (string | number)[]) => Promise<unknown>;
  hgetall?: (key: string) => Promise<Record<string, string>>;
  hincrby?: (key: string, field: string, increment: number) => Promise<number>;
  hset?: (key: string, field: string, value: string | number) => Promise<number>;
  expire?: (key: string, seconds: number) => Promise<number>;
  scan?: (
    cursor: string,
    patternToken: 'MATCH',
    pattern: string,
    countToken: 'COUNT',
    count: number,
  ) => Promise<[string, string[]]>;
}

export interface IdleQueueState {
  spotId: SpotId;
  startedAtMs: number;
  lastProcessedAtMs: number;
  /** 누적 델타/요약 스냅샷 캐시 (유저당 ~5-20KB 수준) */
  accumulatedSummary?: AwaySummary | null;
  /** 분할 재개용 32비트 결정적 난수 상태 */
  rngState?: number | null;
  /** 분할 재개용 다음 캐치 인덱스 */
  catchIndex?: number;
  /** 이동·이벤트 구역 진입으로 방치 누적을 멈춘 상한 시각 */
  frozenAtMs?: number | null;
  updatedAtMs: number;
}

export interface IdleQueueOptions {
  env?: string;
  client?: IdleQueueRedisLike | null;
}

export interface IdleSettleMetricEvent {
  runs?: number;
  durationMs?: number;
  catches?: number;
  bagSize?: number;
  budgetSplit?: boolean;
  lockContention?: boolean;
}

export interface IdleSettleMetricsSnapshot {
  runs: number;
  maxDurationMs: number;
  totalDurationMs: number;
  totalCatches: number;
  maxBagSize: number;
  budgetSplits: number;
  lockContentions: number;
  /** 블로킹 KEYS 없이 반복 상한 SCAN으로 집계한 활성 방치 큐 키 수(상한 도달 시 스캔된 범위 집계) */
  pendingQueues: number;
  /** SCAN 반복 상한 도달로 일부 키가 집계에서 잘렸을 때 true */
  pendingQueuesTruncated?: boolean;
}

function resolveEnvName(explicit?: string): string {
  const raw = explicit ?? process.env.DEPLOY_ENV ?? 'local';
  return raw.trim().toLowerCase() || 'local';
}

export function idleQueueKey(uid: string, env?: string): string {
  return `pf:${resolveEnvName(env)}:idle:${uid}`;
}

export function idleSettleLockKey(uid: string, env?: string): string {
  return `pf:${resolveEnvName(env)}:idle:lock:${uid}`;
}

export function idleSettleMetricsKey(env?: string): string {
  return `pf:${resolveEnvName(env)}:metrics:idle-settle`;
}

function resolveClient(opts?: IdleQueueOptions): IdleQueueRedisLike | null {
  if (opts && 'client' in opts) return opts.client ?? null;
  const client = getRedisClient();
  if (!client || client.status !== 'ready') return null;
  return client;
}

function parseIdleQueueState(raw: string | null): IdleQueueState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<IdleQueueState>;
    if (
      typeof parsed.spotId !== 'string'
      || typeof parsed.startedAtMs !== 'number' || !Number.isFinite(parsed.startedAtMs)
      || typeof parsed.lastProcessedAtMs !== 'number' || !Number.isFinite(parsed.lastProcessedAtMs)
      || typeof parsed.updatedAtMs !== 'number' || !Number.isFinite(parsed.updatedAtMs)
    ) {
      return null;
    }
    const state: IdleQueueState = {
      spotId: parsed.spotId as SpotId,
      startedAtMs: parsed.startedAtMs,
      lastProcessedAtMs: parsed.lastProcessedAtMs,
      accumulatedSummary: parsed.accumulatedSummary ?? null,
      updatedAtMs: parsed.updatedAtMs,
    };
    if (typeof parsed.rngState === 'number' && Number.isFinite(parsed.rngState)) {
      state.rngState = parsed.rngState >>> 0;
    } else if (parsed.rngState === null) {
      state.rngState = null;
    }
    if (typeof parsed.catchIndex === 'number' && Number.isInteger(parsed.catchIndex) && parsed.catchIndex >= 0) {
      state.catchIndex = parsed.catchIndex;
    }
    if (typeof parsed.frozenAtMs === 'number' && Number.isFinite(parsed.frozenAtMs) && parsed.frozenAtMs > 0) {
      state.frozenAtMs = parsed.frozenAtMs;
    } else if (parsed.frozenAtMs === null) {
      state.frozenAtMs = null;
    }
    return state;
  } catch {
    return null;
  }
}

/** Valkey에서 유저의 활성 방치 큐 상태를 읽는다. 미연결·오류 시 null(Fail-open) */
export async function readIdleQueue(uid: string, opts?: IdleQueueOptions): Promise<IdleQueueState | null> {
  const client = resolveClient(opts);
  if (!client) return null;
  try {
    const raw = await client.get(idleQueueKey(uid, opts?.env));
    return parseIdleQueueState(raw);
  } catch (err) {
    warnRedisOnce('idle-queue-read', err);
    return null;
  }
}

/** 낚싯줄을 던졌을 때 Valkey에 활성 방치 상태를 등록한다. championship 구역은 제외한다 */
export async function startIdleQueue(
  uid: string,
  spotId: SpotId,
  nowMs: number,
  opts?: IdleQueueOptions,
): Promise<boolean> {
  if (spotId === 'championship') return false;
  const client = resolveClient(opts);
  if (!client) return false;
  const record: IdleQueueState = {
    spotId,
    startedAtMs: nowMs,
    lastProcessedAtMs: nowMs,
    accumulatedSummary: null,
    updatedAtMs: nowMs,
  };
  try {
    await client.set(idleQueueKey(uid, opts?.env), JSON.stringify(record), 'EX', IDLE_QUEUE_TTL_SEC);
    return true;
  } catch (err) {
    warnRedisOnce('idle-queue-start', err);
    return false;
  }
}

const ADVANCE_IF_GENERATION_LUA = `
local raw = redis.call('get', KEYS[1])
if not raw then return 0 end
local ok, parsed = pcall(cjson.decode, raw)
if not ok or type(parsed) ~= 'table' or tonumber(parsed.startedAtMs) ~= tonumber(ARGV[1]) then
  return 0
end
local curProcessed = tonumber(parsed.lastProcessedAtMs) or 0
local nextProcessed = tonumber(ARGV[6]) or 0
if nextProcessed < curProcessed then return 0 end
local expectedProcessed = tonumber(ARGV[7]) or -1
if expectedProcessed >= 0 and curProcessed ~= expectedProcessed then return 0 end
local payload = ARGV[2]
local curFrozen = tonumber(parsed.frozenAtMs)
local nextFrozen = tonumber(ARGV[5]) or 0
if curFrozen and curFrozen > 0 and curFrozen == curFrozen and curFrozen ~= math.huge then
  if nextFrozen <= 0 or curFrozen < nextFrozen then
    payload = string.sub(ARGV[4], 1, -2) .. ',"frozenAtMs":' .. cjson.encode(curFrozen) .. '}'
  end
end
redis.call('set', KEYS[1], payload, 'EX', tonumber(ARGV[3]))
return 1
`;

const CLEAR_IF_GENERATION_LUA = `
local raw = redis.call('get', KEYS[1])
if not raw then return 0 end
local ok, parsed = pcall(cjson.decode, raw)
if not ok or type(parsed) ~= 'table' or tonumber(parsed.startedAtMs) ~= tonumber(ARGV[1]) then
  return 0
end
redis.call('del', KEYS[1])
return 1
`;

function isPositiveFiniteMs(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function preserveEarlierFrozenAtMs(cur: IdleQueueState, next: IdleQueueState): IdleQueueState {
  if (!isPositiveFiniteMs(cur.frozenAtMs)) return next;
  if (!isPositiveFiniteMs(next.frozenAtMs) || cur.frozenAtMs < next.frozenAtMs) {
    return { ...next, frozenAtMs: cur.frozenAtMs };
  }
  return next;
}

/** 방치 큐의 마지막 처리 시각과 누적 요약을 갱신한다 */
export async function advanceIdleQueue(
  uid: string,
  next: IdleQueueState,
  opts?: IdleQueueOptions & { expectedStartedAtMs?: number; expectedLastProcessedAtMs?: number },
): Promise<boolean> {
  if (next.spotId === 'championship') return false;
  const client = resolveClient(opts);
  if (!client) return false;
  const key = idleQueueKey(uid, opts?.env);
  const serialized = JSON.stringify(next);
  try {
    if (opts?.expectedStartedAtMs !== undefined) {
      if (typeof client.eval === 'function') {
        const { frozenAtMs: _omitted, ...rest } = next;
        const baseWithoutFrozen = JSON.stringify(rest);
        const nextFrozen = isPositiveFiniteMs(next.frozenAtMs) ? next.frozenAtMs : 0;
        const res = await client.eval(
          ADVANCE_IF_GENERATION_LUA,
          1,
          key,
          opts.expectedStartedAtMs,
          serialized,
          IDLE_QUEUE_TTL_SEC,
          baseWithoutFrozen,
          nextFrozen,
          next.lastProcessedAtMs,
          opts.expectedLastProcessedAtMs ?? -1,
        );
        return Number(res) === 1;
      }
      const cur = parseIdleQueueState(await client.get(key));
      if (!cur || cur.startedAtMs !== opts.expectedStartedAtMs) return false;
      if (next.lastProcessedAtMs < cur.lastProcessedAtMs) return false;
      if (opts.expectedLastProcessedAtMs !== undefined && cur.lastProcessedAtMs !== opts.expectedLastProcessedAtMs) return false;
      const merged = preserveEarlierFrozenAtMs(cur, next);
      await client.set(key, JSON.stringify(merged), 'EX', IDLE_QUEUE_TTL_SEC);
      return true;
    }
    await client.set(key, serialized, 'EX', IDLE_QUEUE_TTL_SEC);
    return true;
  } catch (err) {
    warnRedisOnce('idle-queue-advance', err);
    return false;
  }
}

/** 활성 방치 상태가 있으면 마지막 처리 시각만 전진시킨다(실시간 catch와 중복 정산 방지) */
export async function touchIdleQueueCatch(
  uid: string,
  spotId: SpotId,
  catchAtMs: number,
  opts?: IdleQueueOptions,
): Promise<void> {
  if (spotId === 'championship') return;
  const current = await readIdleQueue(uid, opts);
  if (!current || current.spotId !== spotId) return;
  if (catchAtMs <= current.lastProcessedAtMs) return;
  await advanceIdleQueue(uid, {
    ...current,
    lastProcessedAtMs: catchAtMs,
    updatedAtMs: catchAtMs,
  }, {
    ...opts,
    expectedStartedAtMs: current.startedAtMs,
    expectedLastProcessedAtMs: current.lastProcessedAtMs,
  });
}

const FREEZE_IDLE_QUEUE_LUA = `
local raw = redis.call('get', KEYS[1])
if not raw then return 0 end
local ok, parsed = pcall(cjson.decode, raw)
if not ok or type(parsed) ~= 'table' then return 0 end
local startedAt = tonumber(parsed.startedAtMs)
local lastProcessed = tonumber(parsed.lastProcessedAtMs)
if not startedAt or not lastProcessed then return 0 end
local reqFrozen = tonumber(ARGV[1])
local maxWindow = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
if not reqFrozen or not maxWindow or not ttl then return 0 end
if startedAt > reqFrozen then return 0 end
local cap = math.min(reqFrozen, startedAt + maxWindow)
local curFrozen = tonumber(parsed.frozenAtMs)
local nextFrozen = cap
if curFrozen and curFrozen > 0 and curFrozen == curFrozen and curFrozen ~= math.huge then
  nextFrozen = math.min(curFrozen, cap)
end
local hasSummary = parsed.accumulatedSummary ~= nil and parsed.accumulatedSummary ~= cjson.null
if nextFrozen <= lastProcessed and not hasSummary then
  redis.call('del', KEYS[1])
  return 1
end
local stripped = string.gsub(raw, ',"frozenAtMs":[^,}]+', '', 1)
stripped = string.gsub(stripped, '"frozenAtMs":[^,}]+,', '', 1)
local updated = string.sub(stripped, 1, -2) .. ',"frozenAtMs":' .. cjson.encode(nextFrozen) .. '}'
redis.call('set', KEYS[1], updated, 'EX', ttl)
return 1
`;

/** 이동·이벤트 구역 진입 시 미정산 구간이 남아 있으면 상한만 동결하고, 잔여가 없으면 큐를 정리한다 */
export async function freezeIdleQueue(
  uid: string,
  frozenAtMs: number,
  opts?: IdleQueueOptions,
): Promise<boolean> {
  const client = resolveClient(opts);
  if (!client) return false;
  if (typeof client.eval === 'function') {
    const key = idleQueueKey(uid, opts?.env);
    try {
      const res = await client.eval(
        FREEZE_IDLE_QUEUE_LUA,
        1,
        key,
        frozenAtMs,
        DEFAULT_MAX_IDLE_WINDOW_MS,
        IDLE_QUEUE_TTL_SEC,
      );
      return Number(res) === 1;
    } catch (err) {
      warnRedisOnce('idle-queue-freeze', err);
      return false;
    }
  }
  const current = await readIdleQueue(uid, opts);
  if (!current) return false;
  if (current.startedAtMs > frozenAtMs) return false;
  const capMs = Math.min(frozenAtMs, current.startedAtMs + DEFAULT_MAX_IDLE_WINDOW_MS);
  const nextFrozenAtMs = typeof current.frozenAtMs === 'number'
    ? Math.min(current.frozenAtMs, capMs)
    : capMs;
  if (nextFrozenAtMs > current.lastProcessedAtMs || current.accumulatedSummary != null) {
    return advanceIdleQueue(
      uid,
      {
        ...current,
        frozenAtMs: nextFrozenAtMs,
        updatedAtMs: frozenAtMs,
      },
      { ...opts, expectedStartedAtMs: current.startedAtMs },
    );
  }
  return clearIdleQueue(uid, { ...opts, expectedStartedAtMs: current.startedAtMs });
}

/** 이동·거점 진입·줄 거두기·종료 시 활성 방치 상태를 해제한다 */
export async function clearIdleQueue(
  uid: string,
  opts?: IdleQueueOptions & { expectedStartedAtMs?: number },
): Promise<boolean> {
  const client = resolveClient(opts);
  if (!client) return false;
  const key = idleQueueKey(uid, opts?.env);
  try {
    if (opts?.expectedStartedAtMs !== undefined) {
      if (typeof client.eval === 'function') {
        const res = await client.eval(CLEAR_IF_GENERATION_LUA, 1, key, opts.expectedStartedAtMs);
        return Number(res) === 1;
      }
      const cur = parseIdleQueueState(await client.get(key));
      if (!cur || cur.startedAtMs !== opts.expectedStartedAtMs) return false;
    }
    await client.del(key);
    return true;
  } catch (err) {
    warnRedisOnce('idle-queue-clear', err);
    return false;
  }
}

const DEFAULT_IDLE_LOCK_TTL_SEC = 60;
const RELEASE_LOCK_LUA = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

/** 사용자별 방치 정산 분산 잠금을 획득한다. Valkey 미준비·오류 시 Fail-open으로 허용한다 */
export async function acquireIdleSettleLock(
  uid: string,
  opts?: IdleQueueOptions & { ttlSec?: number },
): Promise<{ acquired: boolean; token: string | null }> {
  const client = resolveClient(opts);
  if (!client) return { acquired: true, token: null };
  const ttlSec = opts?.ttlSec ?? DEFAULT_IDLE_LOCK_TTL_SEC;
  const token = crypto.randomUUID();
  try {
    const res = await client.set(idleSettleLockKey(uid, opts?.env), token, 'EX', ttlSec, 'NX');
    return res === 'OK' ? { acquired: true, token } : { acquired: false, token: null };
  } catch (err) {
    warnRedisOnce('idle-settle-lock-acquire', err);
    return { acquired: true, token: null };
  }
}

/** 소유 토큰이 일치할 때만 방치 정산 분산 잠금을 해제한다 */
export async function releaseIdleSettleLock(
  uid: string,
  token: string | null,
  opts?: IdleQueueOptions,
): Promise<void> {
  if (!token) return;
  const client = resolveClient(opts);
  if (!client) return;
  const key = idleSettleLockKey(uid, opts?.env);
  try {
    if (typeof client.eval === 'function') {
      await client.eval(RELEASE_LOCK_LUA, 1, key, token);
      return;
    }
    const current = await client.get(key);
    if (current === token) await client.del(key);
  } catch {
    // Fail-open: 잠금 해제는 TTL 만료로 자동 복구되므로 조용히 무시한다
  }
}

const RECORD_IDLE_METRICS_LUA = `
local key = KEYS[1]
local ttl = tonumber(ARGV[1])
local runs = tonumber(ARGV[2])
local durationMs = tonumber(ARGV[3])
local catches = tonumber(ARGV[4])
local bagSize = tonumber(ARGV[5])
local budgetSplits = tonumber(ARGV[6])
local lockContentions = tonumber(ARGV[7])
if runs > 0 then redis.call('HINCRBY', key, 'runs', runs) end
if durationMs > 0 then
  redis.call('HINCRBY', key, 'totalDurationMs', durationMs)
  local curMax = tonumber(redis.call('HGET', key, 'maxDurationMs') or '0') or 0
  if durationMs > curMax then redis.call('HSET', key, 'maxDurationMs', durationMs) end
end
if catches > 0 then redis.call('HINCRBY', key, 'totalCatches', catches) end
if bagSize > 0 then
  local curBag = tonumber(redis.call('HGET', key, 'maxBagSize') or '0') or 0
  if bagSize > curBag then redis.call('HSET', key, 'maxBagSize', bagSize) end
end
if budgetSplits > 0 then redis.call('HINCRBY', key, 'budgetSplits', budgetSplits) end
if lockContentions > 0 then redis.call('HINCRBY', key, 'lockContentions', lockContentions) end
if redis.call('TTL', key) < 0 then
  redis.call('EXPIRE', key, ttl)
end
return 1
`;

function clampNonNegInt(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return 0;
  return Math.round(v);
}

function parseHashInt(raw: Record<string, string>, field: string): number {
  const n = Number(raw[field] ?? '0');
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

/** 비식별 방치 정산 관측 지표를 Valkey에 기록한다(Fail-open, TTL 적용) */
export async function recordIdleSettleMetrics(
  event: IdleSettleMetricEvent,
  opts?: IdleQueueOptions,
): Promise<void> {
  const client = resolveClient(opts);
  if (!client) return;

  const runs = clampNonNegInt(event.runs ?? (event.lockContention ? 0 : 1));
  const durationMs = clampNonNegInt(event.durationMs ?? 0);
  const catches = clampNonNegInt(event.catches ?? 0);
  const bagSize = clampNonNegInt(event.bagSize ?? 0);
  const budgetSplits = event.budgetSplit ? 1 : 0;
  const lockContentions = event.lockContention ? 1 : 0;
  if (runs === 0 && durationMs === 0 && catches === 0 && bagSize === 0 && budgetSplits === 0 && lockContentions === 0) {
    return;
  }

  const key = idleSettleMetricsKey(opts?.env);
  try {
    if (typeof client.eval === 'function') {
      await client.eval(
        RECORD_IDLE_METRICS_LUA,
        1,
        key,
        IDLE_SETTLE_METRICS_TTL_SEC,
        runs,
        durationMs,
        catches,
        bagSize,
        budgetSplits,
        lockContentions,
      );
      return;
    }
    if (typeof client.hincrby !== 'function' || typeof client.hset !== 'function') return;
    const prev = typeof client.hgetall === 'function' ? await client.hgetall(key) : {};
    const isNew = Object.keys(prev).length === 0;
    if (runs > 0) await client.hincrby(key, 'runs', runs);
    if (durationMs > 0) {
      await client.hincrby(key, 'totalDurationMs', durationMs);
      if (durationMs > parseHashInt(prev, 'maxDurationMs')) {
        await client.hset(key, 'maxDurationMs', durationMs);
      }
    }
    if (catches > 0) await client.hincrby(key, 'totalCatches', catches);
    if (bagSize > 0 && bagSize > parseHashInt(prev, 'maxBagSize')) {
      await client.hset(key, 'maxBagSize', bagSize);
    }
    if (budgetSplits > 0) await client.hincrby(key, 'budgetSplits', budgetSplits);
    if (lockContentions > 0) await client.hincrby(key, 'lockContentions', lockContentions);
    if (isNew && typeof client.expire === 'function') {
      await client.expire(key, IDLE_SETTLE_METRICS_TTL_SEC);
    }
  } catch (err) {
    warnRedisOnce('idle-settle-metrics-record', err);
  }
}

async function scanPendingIdleQueues(
  opts?: IdleQueueOptions & { maxScanIterations?: number },
): Promise<{ count: number; truncated: boolean } | null> {
  const client = resolveClient(opts);
  if (!client || typeof client.scan !== 'function') return null;

  const prefix = `pf:${resolveEnvName(opts?.env)}:idle:`;
  const maxIterations = Math.max(1, opts?.maxScanIterations ?? DEFAULT_MAX_IDLE_QUEUE_SCAN_ITERATIONS);
  const seen = new Set<string>();
  let cursor = '0';
  let iterations = 0;

  try {
    do {
      const [nextCursor, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', IDLE_QUEUE_SCAN_COUNT);
      for (const k of keys) {
        if (!k.startsWith(prefix)) continue;
        const suffix = k.slice(prefix.length);
        // 잠금 키(pf:<env>:idle:lock:<uid>) 등 하위 네임스페이스를 제외하고 유저 큐 키만 센다
        if (suffix.length > 0 && !suffix.includes(':')) {
          seen.add(k);
        }
      }
      cursor = nextCursor;
      iterations += 1;
    } while (cursor !== '0' && iterations < maxIterations);
    const truncated = cursor !== '0';
    if (truncated) {
      warnRedisOnce('idle-queue-scan-capped', new Error('idle queue scan iteration cap reached'));
    }
    return { count: seen.size, truncated };
  } catch (err) {
    warnRedisOnce('idle-queue-scan', err);
    return null;
  }
}

/** 블로킹 KEYS 없이 반복 상한 SCAN으로 집계한 활성 방치 큐 키 수를 반환한다(상한 도달 시 스캔된 범위 집계, 미연결·오류 시 0 Fail-open) */
export async function countPendingIdleQueues(
  opts?: IdleQueueOptions & { maxScanIterations?: number },
): Promise<number> {
  return (await scanPendingIdleQueues(opts))?.count ?? 0;
}

/** Valkey에서 비식별 방치 정산 관측 지표와 활성 대기 큐 수를 조회한다(미연결·오류 시 null) */
export async function readIdleSettleMetrics(
  opts?: IdleQueueOptions & { maxScanIterations?: number },
): Promise<IdleSettleMetricsSnapshot | null> {
  const client = resolveClient(opts);
  if (!client || typeof client.hgetall !== 'function') return null;

  try {
    const [raw, scanned] = await Promise.all([
      client.hgetall(idleSettleMetricsKey(opts?.env)),
      scanPendingIdleQueues(opts),
    ]);
    if (scanned === null) return null;
    return {
      runs: parseHashInt(raw, 'runs'),
      maxDurationMs: parseHashInt(raw, 'maxDurationMs'),
      totalDurationMs: parseHashInt(raw, 'totalDurationMs'),
      totalCatches: parseHashInt(raw, 'totalCatches'),
      maxBagSize: parseHashInt(raw, 'maxBagSize'),
      budgetSplits: parseHashInt(raw, 'budgetSplits'),
      lockContentions: parseHashInt(raw, 'lockContentions'),
      pendingQueues: scanned.count,
      ...(scanned.truncated ? { pendingQueuesTruncated: true } : {}),
    };
  } catch (err) {
    warnRedisOnce('idle-settle-metrics-read', err);
    return null;
  }
}

/** 제한 시간 안에 방치 정산 관측 지표를 조회한다(초과·오류 시 null Fail-open) */
export async function readIdleSettleMetricsWithTimeout(
  opts?: IdleQueueOptions & { maxScanIterations?: number; timeoutMs?: number },
): Promise<IdleSettleMetricsSnapshot | null> {
  const timeoutMs = opts?.timeoutMs ?? IDLE_SETTLE_METRICS_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      readIdleSettleMetrics(opts).catch(() => null),
      new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
