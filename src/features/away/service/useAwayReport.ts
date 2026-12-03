import { useCallback, useEffect, useRef, useState } from 'react';
import { liveAvailable, readAwayReport, watchAway } from '../../../platform/api';
import { awayReportDue } from '../../../game/rules/away';
import type { AwaySummary } from '../../../game/rules/away';
import type { ActionResult } from '../../../game/rules/actions';

/** 서버 방치 큐를 사용할 수 있는 환경(클라우드 모드)인지 여부 */
export const serverIdleAvailable = liveAvailable;

/** 분할 방치 정산 연속 호출 상한 */
export const MAX_SETTLE_SLICES = 24;
/** 분산 잠금 경합 시 재시도 상한 */
export const MAX_LOCK_RETRIES = 5;
/** 잠금 경합 재시도 기본 대기 시간(ms) */
export const LOCK_RETRY_DELAY_MS = 300;

export type IdleSettleResponse = Extract<ActionResult, { type: 'idleSettled' }>;

export interface AwayReportOptions {
  /** 복귀 또는 초기 접속 시 서버 방치 큐를 소모하고 정산 응답을 돌려준다 */
  settleIdle?: (keepActive: boolean) => Promise<IdleSettleResponse | null>;
  /** 초기 상태 로드가 끝났을 때 true (기본 true) */
  ready?: boolean;
  /** 잠금 경합 재시도 대기 시간(ms, 기본 300) */
  lockRetryDelayMs?: number;
}

interface RunToken {
  readonly cancelled: boolean;
  cancel: () => void;
  wait: (ms: number) => Promise<boolean>;
}

type DrainOutcome =
  | { status: 'done'; summary: AwaySummary | null }
  | { status: 'incomplete' }
  | { status: 'cancelled' };

function createRunToken(): RunToken {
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

function asAwaySummary(value: unknown): AwaySummary | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<AwaySummary>;
  if (typeof candidate.catches !== 'number') return null;
  return candidate as AwaySummary;
}

/**
 * 방치 결과 보고 — 결과 카드를 띄울 만큼 오래 자리를 비웠다 돌아오면 서버 방치 큐를 소모한 뒤 요약을 읽는다.
 * 모바일 브라우저 완전 종료 뒤 재접속(초기 로드)에서도 미소모 큐를 자동 소모해 결과를 알린다.
 * 분할 정산(hasMore)과 잠금 경합(locked) 응답은 상한 내에서 연속 소모한 뒤 최종 완료 요약만 1회 표시한다.
 * 잡은 물고기가 있으면 onLine으로 메시지 창 한 줄을 남기고 report로 내준다. 화면이 dismiss로 내린다.
 */
export function useAwayReport(
  onLine: (summary: AwaySummary, hasCard: boolean) => void,
  options?: AwayReportOptions,
): { report: AwaySummary | null; dismiss: () => void; injectReport: (summary: AwaySummary) => void } {
  const [report, setReport] = useState<AwaySummary | null>(null);
  const lineRef = useRef(onLine);
  const settleRef = useRef(options?.settleIdle);
  const lockRetryDelayRef = useRef(options?.lockRetryDelayMs ?? LOCK_RETRY_DELAY_MS);
  const bootSettledRef = useRef(false);
  const activeTokenRef = useRef<RunToken | null>(null);
  useEffect(() => {
    lineRef.current = onLine;
    settleRef.current = options?.settleIdle;
    lockRetryDelayRef.current = options?.lockRetryDelayMs ?? LOCK_RETRY_DELAY_MS;
  });

  const startRun = useCallback(() => {
    activeTokenRef.current?.cancel();
    const token = createRunToken();
    activeTokenRef.current = token;
    return token;
  }, []);

  const drainSettleIdle = useCallback(async (keepActive: boolean, token: RunToken): Promise<DrainOutcome> => {
    let slices = 0;
    let lockRetries = 0;
    while (!token.cancelled) {
      const settle = settleRef.current;
      if (!settle) return { status: 'done', summary: null };
      const result = await settle(keepActive).catch(() => null);
      if (token.cancelled) return { status: 'cancelled' };
      if (!result || result.type !== 'idleSettled') return { status: 'done', summary: null };

      if (result.locked === true) {
        if (lockRetries >= MAX_LOCK_RETRIES) return { status: 'incomplete' };
        lockRetries += 1;
        const continued = await token.wait(lockRetryDelayRef.current);
        if (!continued || token.cancelled) return { status: 'cancelled' };
        continue;
      }

      if (result.hasMore === true) {
        slices += 1;
        if (slices >= MAX_SETTLE_SLICES) return { status: 'incomplete' };
        continue;
      }

      return { status: 'done', summary: asAwaySummary(result.summary) };
    }
    return { status: 'cancelled' };
  }, []);

  useEffect(() => () => {
    activeTokenRef.current?.cancel();
    activeTokenRef.current = null;
  }, []);

  const ready = options?.ready ?? true;

  // 모바일 브라우저 완전 종료·새로고침 뒤 초기 로드 시 서버 미소모 방치 큐를 1회 자동 소모한다
  useEffect(() => {
    if (!ready || bootSettledRef.current || !settleRef.current) return;
    bootSettledRef.current = true;
    const token = startRun();
    void drainSettleIdle(false, token).then(outcome => {
      if (token.cancelled || outcome.status !== 'done') return;
      const summary = outcome.summary;
      if (!summary || summary.catches === 0 || !awayReportDue(summary.awayMs)) return;
      lineRef.current(summary, true);
      setReport(summary);
    });
  }, [ready, drainSettleIdle, startRun]);

  useEffect(() => watchAway(awayMs => {
    if (!awayReportDue(awayMs)) return;
    const token = startRun();
    const run = async () => {
      let settled: AwaySummary | null = null;
      if (settleRef.current) {
        const outcome = await drainSettleIdle(true, token);
        if (token.cancelled || outcome.status !== 'done') return;
        settled = outcome.summary;
      }
      const fromEvents = await readAwayReport(awayMs).catch(() => null);
      if (token.cancelled) return;
      const summary = (fromEvents && fromEvents.catches > 0)
        ? fromEvents
        : (settled && settled.catches > 0 ? settled : null);
      if (!summary) return;
      lineRef.current(summary, true);
      setReport(summary);
    };
    void run();
  }), [drainSettleIdle, startRun]);

  const dismiss = useCallback(() => setReport(null), []);
  const injectReport = useCallback((summary: AwaySummary) => {
    lineRef.current(summary, true);
    setReport(summary);
  }, []);
  return { report, dismiss, injectReport };
}
