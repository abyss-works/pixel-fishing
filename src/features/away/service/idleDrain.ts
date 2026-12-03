import type { AwaySummary } from '../../../game/rules/away';
import type { ActionResult, GameAction } from '../../../game/rules/actions';
import type { DispatchResult, MaybePromise } from '../../gameplay/service/types';

/** 분할 방치 정산 연속 호출 상한 */
export const MAX_SETTLE_SLICES = 24;
/** 분산 잠금 경합 시 재시도 상한 */
export const MAX_LOCK_RETRIES = 10;
/** 잠금 경합 재시도 기본 대기 시간(ms) */
export const LOCK_RETRY_DELAY_MS = 300;

export type IdleSettleResponse = Extract<ActionResult, { type: 'idleSettled' }>;

export interface RunToken {
  readonly cancelled: boolean;
  cancel: () => void;
  wait: (ms: number) => Promise<boolean>;
}

export type DrainOutcome =
  | { status: 'done'; summary: AwaySummary | null }
  | { status: 'incomplete' }
  | { status: 'cancelled' };

export interface DrainIdleOptions {
  token?: RunToken;
  lockRetryDelayMs?: number;
  maxSlices?: number;
  maxLockRetries?: number;
}

export interface StopIdleDrainer {
  /** 방치 종료 응답을 분할·잠금 재시도 상한까지 끝까지 소모한다. 이미 진행 중이면 중복 실행을 무시한다 */
  trigger: (dispatch: (action: GameAction) => MaybePromise<DispatchResult>) => Promise<DrainOutcome | null>;
  /** 진행 중인 방치 종료 루프가 끝나거나 취소될 때까지 기다린다. 진행 중이 아니면 즉시 완료한다 */
  waitUntilIdle: () => Promise<void>;
  /** 진행 중인 방치 종료 루프와 대기 타이머를 취소한다 */
  cancel: () => void;
  /** 현재 방치 종료 루프가 실행 중인지 여부 */
  readonly active: boolean;
}

export function createRunToken(): RunToken {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolveWait: ((continued: boolean) => void) | null = null;

  return {
    get cancelled() {
      return cancelled;
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (resolveWait) {
        const done = resolveWait;
        resolveWait = null;
        done(false);
      }
    },
    wait(ms: number) {
      if (cancelled) return Promise.resolve(false);
      return new Promise<boolean>(resolve => {
        resolveWait = resolve;
        timer = setTimeout(() => {
          timer = null;
          resolveWait = null;
          resolve(!cancelled);
        }, ms);
      });
    },
  };
}

export function asAwaySummary(value: unknown): AwaySummary | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<AwaySummary>;
  if (typeof candidate.catches !== 'number') return null;
  return candidate as AwaySummary;
}

/**
 * 서버 방치 정산·종료 응답의 분할(hasMore)과 잠금 경합(locked)을 상한 내에서 반복 소모한다.
 * 취소가 들어오면 대기 타이머와 후속 호출을 즉시 중단한다.
 */
export async function drainIdleAction(
  invoke: () => Promise<IdleSettleResponse | null>,
  options?: DrainIdleOptions,
): Promise<DrainOutcome> {
  const token = options?.token ?? createRunToken();
  const lockRetryDelayMs = options?.lockRetryDelayMs ?? LOCK_RETRY_DELAY_MS;
  const maxSlices = options?.maxSlices ?? MAX_SETTLE_SLICES;
  const maxLockRetries = options?.maxLockRetries ?? MAX_LOCK_RETRIES;

  let slices = 0;
  let lockRetries = 0;
  while (!token.cancelled) {
    const result = await invoke().catch(() => null);
    if (token.cancelled) return { status: 'cancelled' };
    if (!result || result.type !== 'idleSettled') return { status: 'incomplete' };

    if (result.locked === true) {
      if (lockRetries >= maxLockRetries) return { status: 'incomplete' };
      lockRetries += 1;
      const continued = await token.wait(lockRetryDelayMs);
      if (!continued || token.cancelled) return { status: 'cancelled' };
      continue;
    }

    if (result.hasMore === true) {
      slices += 1;
      if (slices >= maxSlices) return { status: 'incomplete' };
      continue;
    }

    return { status: 'done', summary: asAwaySummary(result.summary) };
  }
  return { status: 'cancelled' };
}

/**
 * 방치 종료(stopIdle)용 분할·잠금 재시도 실행기를 만든다.
 * 이미 소모가 진행 중일 때의 중복 호출은 무시해 자체 잠금 경합을 막고,
 * 새 낚시 시작이나 화면 이탈 시 cancel로 대기 타이머와 후속 슬라이스를 정리한다.
 */
export function createStopIdleDrainer(
  options?: Pick<DrainIdleOptions, 'lockRetryDelayMs' | 'maxSlices' | 'maxLockRetries'>,
): StopIdleDrainer {
  let activeToken: RunToken | null = null;
  let activePromise: Promise<void> | null = null;

  return {
    get active() {
      return activeToken !== null;
    },
    waitUntilIdle() {
      return activePromise ?? Promise.resolve();
    },
    cancel() {
      if (!activeToken) return;
      activeToken.cancel();
      activeToken = null;
    },
    trigger(dispatch) {
      if (activeToken) return Promise.resolve(null);
      const token = createRunToken();
      activeToken = token;
      const run = drainIdleAction(async () => {
        const res = await dispatch({ type: 'stopIdle', supportsSlice: true });
        if (res.status === 'ok' && res.result.type === 'idleSettled') {
          return res.result;
        }
        return null;
      }, { ...options, token }).finally(() => {
        if (activeToken === token) activeToken = null;
      });
      const settled = run.then(() => undefined, () => undefined).finally(() => {
        if (activePromise === settled) activePromise = null;
      });
      activePromise = settled;
      return run;
    },
  };
}
