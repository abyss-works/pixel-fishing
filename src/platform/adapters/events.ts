// 라이브 이벤트 현황과 본인 결과 개봉 — 서버 함수(/api/events)를 부른다.
// 클라우드 미설정(로컬 dev·테스트)이면 조회는 null을 돌려주고 개봉은 거부한다. 요청 실패는 던진다.
import { API_CONTRACT_VERSION, API_VERSION_HEADER } from '../../shared/lib/apiVersion';
import { isCloud } from './auth';
import type { EventRevealResponse, EventsSnapshot } from '../api/types';
import { networkError, throwRequestFailure, unauthorizedError } from './requestFailure';

/** 현재 진행·예정·최근 종료 라이브 이벤트 스냅샷과 내 진행 상태를 읽는다 */
export async function readEvents(): Promise<EventsSnapshot | null> {
  if (!isCloud) return null;
  const res = await fetch('/api/events', {
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (!res.ok) await throwRequestFailure(res, 'events read failed');
  return await res.json() as EventsSnapshot;
}

/** 종료된 라이브 이벤트의 본인 결과를 개봉한다(POST /api/events, op: 'reveal') */
export async function revealEventResult(eventId: string): Promise<EventRevealResponse> {
  if (!isCloud) throw networkError('events reveal requires cloud');
  const res = await fetch('/api/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json', [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
    body: JSON.stringify({ op: 'reveal', eventId }),
  });
  if (res.status === 401) throw unauthorizedError('events reveal before session');
  if (!res.ok) await throwRequestFailure(res, 'events reveal failed');
  return await res.json() as EventRevealResponse;
}
