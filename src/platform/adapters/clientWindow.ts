// 창(탭) 식별자와 창 인계 표시 — 같은 탭의 새로고침은 같은 창으로 이어진다.
// 인계 표시는 423 안내의 계속하기 경로가 남기고, 접속이 성공할 때까지 유지된다.

const CLIENT_ID_KEY = 'pf:client-id';
const CLAIM_KEY = 'pf:claim-window';

// 저장소를 쓸 수 없는 환경에서도 같은 탭의 요청은 같은 창으로 보이게 한다
let fallbackId: string | null = null;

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
  } catch { /* 저장소 읽기 실패는 아래 저장 시도로 넘어간다 */ }
  if (storage) {
    const created = crypto.randomUUID();
    try {
      storage.setItem(CLIENT_ID_KEY, created);
      return created;
    } catch { /* 저장 실패는 모듈 값으로 대체한다 */ }
  }
  if (fallbackId === null) fallbackId = crypto.randomUUID();
  return fallbackId;
}

/** 423 안내의 새로고침 경로 — 다음 접속 요청이 이 창으로 창을 넘겨받게 표시한다 */
export function markWindowClaim(): void {
  try { store()?.setItem(CLAIM_KEY, '1'); } catch { /* 표시를 못 남기면 다음 새로고침에서 다시 시도한다 */ }
}

/** 인계 표시가 남아 있는지 읽기만 한다 */
export function peekWindowClaim(): boolean {
  try {
    return store()?.getItem(CLAIM_KEY) === '1';
  } catch {
    return false;
  }
}

/** 인계 표시를 지운다 — 접속이 성공한 뒤 호출한다 */
export function clearWindowClaim(): void {
  try { store()?.removeItem(CLAIM_KEY); } catch { /* 지우지 못하면 다음 접속에 한 번 더 실린다 */ }
}

/** 인계 표시를 읽고 지운다 — 이번 요청만 쓰는 호출처용 */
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
