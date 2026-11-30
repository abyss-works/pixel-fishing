-- 사용자별 수집 원장 — 수동·방치 포획 수와 해역 방문을 장기 보관한다.
-- 대시보드 집계가 아니라 나중에 집계할 원본 사실이다. 계정 삭제 때 함께 지운다.
create table public.user_catch_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  manual int not null default 0 check (manual >= 0),
  idle int not null default 0 check (idle >= 0),
  primary key (user_id, day)
);
alter table public.user_catch_daily enable row level security;
create index user_catch_daily_day_idx on public.user_catch_daily (day);

create table public.user_zone_visits (
  user_id uuid not null references auth.users(id) on delete cascade,
  zone text not null,
  first_at timestamptz not null,
  last_at timestamptz not null,
  visits int not null default 1 check (visits >= 1),
  primary key (user_id, zone)
);
alter table public.user_zone_visits enable row level security;
create index user_zone_visits_zone_idx on public.user_zone_visits (zone, last_at);
