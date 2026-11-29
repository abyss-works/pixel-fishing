-- 길드 초대 키 — 키 평문은 저장하지 않고 SHA-256 해시만 저장한다.
create table public.guild_invite_keys (
  id uuid primary key default gen_random_uuid(),
  guild_id uuid not null references public.guilds(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  key_hash char(64) not null unique,
  created_at timestamptz not null default now()
);
create index guild_invite_keys_guild_user_idx on public.guild_invite_keys (guild_id, user_id);
alter table public.guild_invite_keys enable row level security;
