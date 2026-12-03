// 본인 데이터 읽기 — 서버 읽기 함수(/api/me)가 세션 쿠키의 사용자 행만 돌려준다. 브라우저는 표를 직접 읽지 않는다.
// 세션이 없으면 unauthorized, 429는 rate-limited, 그 밖의 실패는 network로 던진다(조회가 다시 시도한다).
import { AppError } from '../../core/errors';
import { API_CONTRACT_VERSION, API_VERSION_HEADER } from '../../shared/lib/apiVersion';
import { throwRequestFailure } from './requestFailure';
import { recordClientApiRtt } from '../clientMetrics';

export type MePart = 'state' | 'bounty' | 'profile';

export async function readMe<T>(part: MePart): Promise<T> {
  const startedAt = performance.now();
  let res: Response;
  try {
    res = await fetch(`/api/me?q=${part}`, {
      headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (cause) {
    const name = (cause as { name?: unknown } | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      recordClientApiRtt('me', performance.now() - startedAt, { timeout: true });
    }
    throw new AppError('network', `${part} request failed`, {}, { cause });
  }
  recordClientApiRtt('me', performance.now() - startedAt);
  if (res.status === 401) throw new AppError('unauthorized', `${part} read before session`);
  if (!res.ok) await throwRequestFailure(res, `${part} read failed`);
  return await res.json() as T;
}
