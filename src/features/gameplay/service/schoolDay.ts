import { useSyncExternalStore } from 'react';
import { gameDayOf } from '../../../game/rules/time';
import { schoolsOf } from '../../../game/world';
import type { RegionId, School } from '../../../game/world';

// 이 세션의 어군 배치 날짜 — 앱 상태의 단일 정본. 세이브 대상이 아니라 새로고침하면 다시 정한다.
// 부트 전에는 클라이언트 시계로 계산한 날짜를 쓰고, boot 결과(서버 시계)가 오면 그 값으로 바꾼다.
// 세션 중 KST 06:00 경계에는 서버가 schoolDay를 보내 날짜를 바꾼다 — 필드는 새 어군으로 갈아 끼우고,
// 새 배열에 없는 어군의 진행 중 낚시는 필드 엔진이 접는다.

let day: string | null = null;
let serverDay: string | null = null;
const listeners = new Set<() => void>();

export function getSchoolDay(): string {
  day ??= gameDayOf(new Date().toISOString());
  return day;
}

/** 서버가 정한 날짜로 교체한다. 늦게 도착한 boot의 더 이전 날짜는 무시한다 */
export function setSchoolDay(next: string): void {
  if (serverDay !== null && next < serverDay) return;
  serverDay = next;
  if (day === next) return;
  day = next;
  for (const fn of listeners) fn();
}

export function subscribeSchoolDay(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 테스트 격리용 — 다음 읽기에서 클라이언트 시계로 다시 계산한다 */
export function resetSchoolDay(): void {
  day = null;
  serverDay = null;
  for (const fn of listeners) fn();
}

export function useSchoolDay(): string {
  return useSyncExternalStore(subscribeSchoolDay, getSchoolDay, getSchoolDay);
}

/** 지역의 현재 어군 — 같은 날짜면 같은 배열이라 의존성 배열에 그대로 둘 수 있다 */
export function useSchools(region: RegionId): School[] {
  return schoolsOf(region, useSchoolDay());
}
