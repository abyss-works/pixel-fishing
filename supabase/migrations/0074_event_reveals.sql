-- 라이브 이벤트 계정별 결과 개봉 및 직접 뽑기 원장 (멱등 가산 설계, RLS 서버 전용)
create table if not exists public.event_reveals (
  event_id text not null references public.live_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  outcome text not null check (outcome in ('won', 'missed', 'ranked')),
  rank integer check (rank is null or rank >= 1),
  draw_id bigint references public.event_draws(id) on delete set null,
  mail_id bigint,
  seed text not null default '',
  revealed_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.event_reveals enable row level security;
create index if not exists idx_event_reveals_event_outcome
  on public.event_reveals (event_id, outcome);
