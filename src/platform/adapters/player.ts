// 공개 프로필 — 서버 읽기 함수(GET /api/players/:uid)를 부른다. 다른 사용자의 표를 브라우저에서 직접 읽지 않는다.
// 클라우드 미설정(로컬 dev·테스트)이면 null이다. 그 밖의 실패는 던진다(조회가 다시 시도한다).
import { API_CONTRACT_VERSION, API_VERSION_HEADER } from '../../shared/lib/apiVersion';
import type { LocationRef } from '../../game/content/places';
import type { Look } from '../../game/content/wardrobe';
import { isCloud } from './auth';
import { throwRequestFailure } from './requestFailure';

/**
 * 다른 플레이어에게 보이는 정보. dexFish는 일반 폼, dexVariant는 돌연변이 폼으로 한 번이라도 낚은 어종 id,
 * artifacts는 가진 유물 id, achievements는 보상 수령 완료(claimed) id, account는 게스트가 아닌 계정인가.
 * achievementCounters는 누적 보너스 진척 근거(새니타이즈된 원시 업적 카운터)이며 서버는 항상 채운다.
 */
export interface PublicProfile {
  nickname: string | null;
  boat: number;
  rod: number;
  fame: number;
  dexFish: string[];
  dexVariant: string[];
  artifacts: string[];
  artifactLevels: Record<string, number>;
  hats: string[];
  look: Look | null;
  achievements: string[];
  achievementCounters?: Record<string, number>;
  location: LocationRef | null;
  lastPos: { region: string; x: number; y: number } | null;
  online: boolean;
  liveRegion: string | null;
  liveZone: string | null;
  account: boolean;
}

export async function readPlayer(uid: string): Promise<PublicProfile | null> {
  if (!isCloud) return null;
  const res = await fetch(`/api/players/${encodeURIComponent(uid)}`, {
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (!res.ok) await throwRequestFailure(res, 'player read failed');
  return await res.json() as PublicProfile;
}

/** 친구 요청 닉네임 자동완성 후보 — 앞부분이 같은 계정 유저. 클라우드 미설정이면 빈 목록이다. 그 밖의 실패는 던진다 */
export async function searchPlayers(prefix: string): Promise<{ uid: string; nickname: string }[]> {
  if (!isCloud) return [];
  const res = await fetch(`/api/players?nickname=${encodeURIComponent(prefix)}`, {
    headers: { [API_VERSION_HEADER]: String(API_CONTRACT_VERSION) },
  });
  if (!res.ok) await throwRequestFailure(res, 'player search failed');
  return ((await res.json()) as { players: { uid: string; nickname: string }[] }).players;
}
