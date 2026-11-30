// 연출 재생 판정 경계 — 이 게임은 브라우저·OS의 동작 줄이기 설정과 무관하게 연출을 항상 재생한다.
// 그래서 미디어 질의를 읽지 않고, 설정 변경 알림도 구독하지 않는다. 판정은 언제나 꺼짐(false)이다.
export function getReducedMotion(): boolean {
  return false;
}

export function subscribeReducedMotion(_listener: () => void): () => void {
  return () => {};
}
