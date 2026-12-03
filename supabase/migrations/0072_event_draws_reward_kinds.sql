-- event_draws.reward_kind 허용값에 전신 코스튬('costume')과 배 스킨('boatSkin')을 추가한다.
alter table public.event_draws
  drop constraint if exists event_draws_reward_kind_check;

alter table public.event_draws
  add constraint event_draws_reward_kind_check
  check (reward_kind in ('none', 'gold', 'item', 'hat', 'costume', 'boatSkin'));
