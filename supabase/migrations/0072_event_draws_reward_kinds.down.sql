-- 0072 되돌리기 — 확장 보상 종류 행을 'none'으로 내린 뒤 기존 4종 체크 제약으로 복원한다.
update public.event_draws
  set reward_kind = 'none'
  where reward_kind not in ('gold', 'item', 'hat', 'none');

alter table public.event_draws
  drop constraint if exists event_draws_reward_kind_check;

alter table public.event_draws
  add constraint event_draws_reward_kind_check
  check (reward_kind in ('gold', 'item', 'hat', 'none'));
