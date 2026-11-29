// 창(탭) 식별자와 창 인계 표시 — 같은 탭의 새로고침은 같은 창으로 이어진다.
// 인계 표시는 423 안내의 새로고침 경로가 남기고, 다음 접속 요청 하나만 읽어 간다.

const CLIENT_ID_KEY = 'pf:client-id';
const CLAIM_KEY = 'pf:claim-window';

const store = (): Storage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
};

/** 이 탭의 창 식별자. 새로고침해도 같은 값을 쓰고, 없으면 새로 만든다. 저장소를 쓸 수 없으면 이번 로드에만 쓴다 */
export function clientId(): string {
  const storage = store();
  try {
    const stored = storage?.getItem(CLIENT_ID_KEY);
    if (stored) return stored;
  } catch { /* 저장소 읽기 실패는 새 식별자로 넘어간다 */ }
  const created = crypto.randomUUID();
  try { storage?.setItem(CLIENT_ID_KEY, created); } catch { /* 이번 로드에만 쓴다 */ }
  return created;
}

/** 423 안내의 새로고침 경로 — 다음 접속 요청이 이 창으로 창을 넘겨받게 표시한다 */
export function markWindowClaim(): void {
  try { store()?.setItem(CLAIM_KEY, '1'); } catch { /* 표시를 못 남기면 다음 새로고침에서 다시 시도한다 */ }
}

/** 인계 표시를 읽고 지운다 — 인계 요청은 한 번만 실린다 */
export function takeWindowClaim(): boolean {
  const storage = store();
  try {
    const marked = storage?.getItem(CLAIM_KEY) === '1';
    if (marked) storage?.removeItem(CLAIM_KEY);
    return marked;
  } catch {
    return false;
  }
}
