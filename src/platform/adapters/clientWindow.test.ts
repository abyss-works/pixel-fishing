import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearWindowClaim, clientId, markWindowClaim, peekWindowClaim, takeWindowClaim } from './clientWindow';

/** sessionStorage 대역 — 노드 환경에는 저장소가 없다 */
function fakeStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => { values.delete(key); },
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('창 식별자', () => {
  it('한 탭에서 같은 값을 다시 돌려주고 저장소에 남긴다', () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    const first = clientId();
    expect(clientId()).toBe(first);
    expect(storage.getItem('pf:client-id')).toBe(first);
  });

  it('새로고침처럼 저장된 값이 있으면 그 값을 그대로 쓴다', () => {
    const storage = fakeStorage();
    storage.setItem('pf:client-id', '11111111-1111-4111-8111-111111111111');
    vi.stubGlobal('sessionStorage', storage);
    expect(clientId()).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('저장소를 쓸 수 없어도 같은 탭에서는 같은 값을 돌려준다', () => {
    vi.stubGlobal('sessionStorage', undefined);
    const first = clientId();
    expect(first).toEqual(expect.any(String));
    expect(clientId()).toBe(first);
  });
});

describe('창 인계 표시', () => {
  it('인계 표시는 지우기 전까지 남아 있고 지우면 사라진다', () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    markWindowClaim();
    expect(peekWindowClaim()).toBe(true);
    expect(peekWindowClaim()).toBe(true);
    clearWindowClaim();
    expect(peekWindowClaim()).toBe(false);
  });

  it('표시를 남긴 뒤 한 번만 인계 요청으로 읽힌다', () => {
    const storage = fakeStorage();
    vi.stubGlobal('sessionStorage', storage);
    expect(takeWindowClaim()).toBe(false);
    markWindowClaim();
    expect(takeWindowClaim()).toBe(true);
    expect(takeWindowClaim()).toBe(false);
    expect(storage.getItem('pf:claim-window')).toBeNull();
  });
});
