-- 활성 창 저장 시각 — 마지막으로 상태를 저장한 창과 그 시각을 남긴다.
-- active_client_at: 그 창이 마지막으로 상태를 저장한 시각. 다른 창의 저장을 받을지 판정할 때 기준으로 쓴다.
-- 순수 가산 — 이 파일 먼저 실행 → 코드 배포가 안전하다.
alter table public.saves_current
  add column if not exists active_client_at timestamptz;
-- 기존 행은 마지막 저장 시각으로 백필한다. 기록이 있는 창의 마지막 조작 시각을 알 수 있는 유일한 값이다.
update public.saves_current
  set active_client_at = updated_at
  where active_client is not null and active_client_at is null;
