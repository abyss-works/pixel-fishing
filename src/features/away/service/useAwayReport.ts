import { useCallback, useEffect, useRef, useState } from 'react';
import { liveAvailable, readAwayReport, restoreAwayLeft, watchAway } from '../../../platform/api';
import { awayReportDue } from '../../../game/rules/away';
import type { AwaySummary } from '../../../game/rules/away';
import {
  LOCK_RETRY_DELAY_MS,
  MAX_LOCK_RETRIES,
  MAX_SETTLE_SLICES,
  createRunToken,
  drainIdleAction,
} from './idleDrain';
import type { DrainOutcome, IdleSettleResponse, RunToken } from './idleDrain';

export { LOCK_RETRY_DELAY_MS, MAX_LOCK_RETRIES, MAX_SETTLE_SLICES };
export type { IdleSettleResponse };

/** 서버 방치 큐를 사용할 수 있는 환경(클라우드 모드)인지 여부 */
export const serverIdleAvailable = liveAvailable;

export interface AwayReportOptions {
  /** 복귀 또는 초기 접속 시 서버 방치 큐를 소모하고 정산 응답을 돌려준다 */
  settleIdle?: (keepActive: boolean) => Promise<IdleSettleResponse | null>;
  /** 초기 상태 로드가 끝났을 때 true (기본 true) */
  ready?: boolean;
  /** 잠금 경합 재시도 대기 시간(ms, 기본 300) */
  lockRetryDelayMs?: number;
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

  const drainSettleIdle = useCallback((keepActive: boolean, token: RunToken): Promise<DrainOutcome> => {
    return drainIdleAction(async () => {
      const settle = settleRef.current;
      if (!settle) return null;
      return await settle(keepActive);
    }, {
      token,
      lockRetryDelayMs: lockRetryDelayRef.current,
    });
  }, []);

  const ready = options?.ready ?? true;

  // 초기 상태 로드(ready) 완료 뒤 복귀 감시와 초기 미소모 큐 정산을 한 흐름으로 조정한다.
  // 복귀 감시가 시작 시점에 5분 이상 부재를 즉시 감지하면 재접속 초기 정산(keepActive=false)으로 이어받아 중복 실행과 취소를 막는다.
  useEffect(() => {
    if (!ready) return;
    let initialWatchCheck = true;
    let handledByReturn = false;
    const stop = watchAway(awayMs => {
      if (!awayReportDue(awayMs)) return;
      const leftAtMs = Date.now() - awayMs;
      const keepActive = !initialWatchCheck;
      handledByReturn = true;
      bootSettledRef.current = true;
      const token = startRun();
      const run = async () => {
        let settled: AwaySummary | null = null;
        if (settleRef.current) {
          const outcome = await drainSettleIdle(keepActive, token);
          if (token.cancelled) return;
          if (outcome.status === 'incomplete') {
            restoreAwayLeft(leftAtMs);
            return;
          }
          if (outcome.status !== 'done') return;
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
    });
    initialWatchCheck = false;

    if (!handledByReturn && !bootSettledRef.current && settleRef.current) {
      bootSettledRef.current = true;
      const token = startRun();
      void drainSettleIdle(false, token).then(outcome => {
        if (token.cancelled || outcome.status !== 'done') return;
        const summary = outcome.summary;
        if (!summary || summary.catches === 0 || !awayReportDue(summary.awayMs)) return;
        lineRef.current(summary, true);
        setReport(summary);
      });
    }

    return () => {
      stop();
      activeTokenRef.current?.cancel();
      activeTokenRef.current = null;
    };
  }, [ready, drainSettleIdle, startRun]);

  const dismiss = useCallback(() => setReport(null), []);
  const injectReport = useCallback((summary: AwaySummary) => {
    lineRef.current(summary, true);
    setReport(summary);
  }, []);
  return { report, dismiss, injectReport };
}
