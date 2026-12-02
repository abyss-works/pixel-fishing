-- 우편(mails) 배 스킨 첨부 목록 — ["angler-raft", ...] jsonb 배열, 기본값은 빈 배열이다.
alter table public.mails
  add column if not exists boat_skins jsonb not null default '[]'::jsonb;
