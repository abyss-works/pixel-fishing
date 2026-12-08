import { useCallback, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readEvents, revealEventResult } from '../../../platform/api';
import type { EventRevealResponse, EventsSnapshot } from '../../../platform/api';
import { useConsentReady } from '../../account/service/consentGate';
import { useSession } from '../../account/service/session';
import type { AccountLockState } from '../../display/model/menuLock';
import {
  getRevealedEventIdsSnapshot,
  markEventResultRevealed,
  selectUnrevealedEventIds,
  subscribeRevealedEvents,
} from '../model/events';

export const eventsKey = (uid: string | null): readonly [string, string | null] =>
  ['events', uid];

/** 접속 안내를 이미 판정한 계정 - 계정마다 첫 조회 결과로 한 번만 판정한다 */
const loginNoticeChecked = new Set<string>();

/** 테스트 격리를 위해 접속 이벤트 알림 판정 이력을 초기화한다 */
export function resetEventLoginNoticeForTest(): void {
  loginNoticeChecked.clear();
}

/** 이벤트 결과 개봉 완료 id 목록을 구독해 HUD 알림 점과 목록 배지를 즉시 갱신한다 */
export function useRevealedEventIds(): readonly string[] {
  return useSyncExternalStore(
    subscribeRevealedEvents,
    getRevealedEventIdsSnapshot,
    getRevealedEventIdsSnapshot,
  );
}

// 라이브 이벤트 스냅샷 조회 및 결과 개봉 - 세션 게이트와 약관 동의 게이트 뒤에만 읽는다.
// offline: 클라우드 미설정이라 스냅샷이 없는 상태(오류와 구분한다).
export function useEvents(opts?: { enabled?: boolean; refetchIntervalMs?: number }) {
  const { ready, uid } = useSession();
  const consentReady = useConsentReady();
  const client = useQueryClient();
  const revealedIds = useRevealedEventIds();
  const enabled = ready && consentReady && (opts?.enabled ?? true);
  const q = useQuery({
    queryKey: eventsKey(uid),
    enabled,
    queryFn: readEvents,
    staleTime: 30_000,
    refetchInterval: opts?.refetchIntervalMs,
  });
  const snap = q.data ?? null;

  /** 종료 이벤트 결과를 서버에서 직접 개봉하고 응답 스냅샷으로 캐시를 즉시 갱신한다 */
  const reveal = useCallback(async (eventId: string): Promise<EventRevealResponse> => {
    const res = await revealEventResult(eventId);
    client.setQueryData<EventsSnapshot | null>(eventsKey(uid), res.snapshot);
    markEventResultRevealed(eventId);
    if (res.reveal.mailId !== null) {
      void client.invalidateQueries({ queryKey: ['mailbox', uid] });
    }
    return res;
  }, [client, uid]);

  /** 접속 세션당 계정별 1회만 미개봉 종료 이벤트 결과 건수를 돌려준다 */
  const takeLoginNotice = useCallback((accountState: AccountLockState): number => {
    if (accountState !== 'account' || !uid || !snap || loginNoticeChecked.has(uid)) return 0;
    loginNoticeChecked.add(uid);
    return selectUnrevealedEventIds(snap, accountState).length;
  }, [uid, snap]);

  return {
    snap,
    revealedIds,
    loaded: !q.isPending,
    failed: q.isError,
    offline: !q.isPending && !q.isError && snap === null,
    reveal,
    takeLoginNotice,
    refresh: () => {
      void q.refetch();
    },
  };
}
