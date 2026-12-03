// HTTP/WS API 계약 버전 상수와 파서 — 클라이언트와 서버가 공유하는 단일 근원.
// 상대 import 없이 순수 TS로 유지해 Node ESM 서버와 브라우저 양쪽에서 쓴다.

/** 클라이언트가 요청에 싣고 서버가 기본값으로 쓰는 현재 API 계약 버전 */
export const API_CONTRACT_VERSION = 1;
export const API_VERSION_HEADER = 'x-api-version';
export const CLIENT_VERSION_HEADER = 'x-client-version';
export const BUILD_ID_HEADER = 'x-build-id';
export const LIVE_API_VERSION_PARAM = 'apiVersion';

const POSITIVE_INT_RE = /^[1-9]\d*$/;

/**
 * 헤더·질의·환경 변수의 API 계약 버전 값을 양의 안전 정수로 파싱한다.
 * 배열은 첫 값을 쓰고, 공백을 제외한 값이 양의 정수 문자열이 아니면 null을 돌려준다.
 */
export function parseApiContractVersion(raw: unknown): number | null {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first === 'number') {
    return Number.isSafeInteger(first) && first >= 1 ? first : null;
  }
  if (typeof first !== 'string') return null;
  const trimmed = first.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/** 최소 지원 API 계약 버전 기본값 — N-1 호환(하한 1) */
export function defaultMinSupportedApiVersion(currentVersion: number): number {
  return Math.max(1, currentVersion - 1);
}
