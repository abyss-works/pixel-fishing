import type { Point, SceneRef } from '../../../game/world';

/** 이벤트 구역에 들어가기 전 장소와 좌표 — 같은 탭에서 퇴장 복귀에만 쓴다 */
export interface EventReturnSpot {
  scene: SceneRef;
  x: number;
  y: number;
}

const STORAGE_KEY = 'pf-event-return';

function isSceneRef(value: unknown): value is SceneRef {
  if (typeof value !== 'object' || value === null) return false;
  const scene = value as { kind?: unknown; id?: unknown };
  return (scene.kind === 'region' || scene.kind === 'base')
    && typeof scene.id === 'string' && scene.id.length > 0;
}

/** 입장 전 자리를 이 탭에 남긴다 — 저장소를 쓸 수 없으면 조용히 넘기고 장소 진입 자리로 물러난다 */
export function rememberEventReturn(uid: string | null, scene: SceneRef, pos: Point): void {
  if (!uid) return;
  try {
    sessionStorage.setItem(`${STORAGE_KEY}:${uid}`, JSON.stringify({ scene, x: pos.x, y: pos.y }));
  } catch {
    // 무시 — 복귀 좌표가 없으면 그 장소의 진입 자리에서 시작한다
  }
}

/** 이 탭에 남긴 입장 전 자리 — 계정이 다르거나 값이 깨졌으면 null */
export function readEventReturn(uid: string | null): EventReturnSpot | null {
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(`${STORAGE_KEY}:${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EventReturnSpot>;
    if (!isSceneRef(parsed.scene)) return null;
    if (typeof parsed.x !== 'number' || !Number.isFinite(parsed.x)) return null;
    if (typeof parsed.y !== 'number' || !Number.isFinite(parsed.y)) return null;
    return { scene: parsed.scene, x: parsed.x, y: parsed.y };
  } catch {
    return null;
  }
}

/** 복귀를 마쳤거나 기억을 버릴 때 지운다 */
export function clearEventReturn(uid: string | null): void {
  if (!uid) return;
  try {
    sessionStorage.removeItem(`${STORAGE_KEY}:${uid}`);
  } catch {
    // 무시
  }
}
