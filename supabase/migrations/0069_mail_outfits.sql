-- 우편(mails) 의상 첨부 목록 — ["snowman-body", ...] jsonb 배열, 기본값은 빈 배열이다.
alter table public.mails
  add column if not exists outfits jsonb not null default '[]'::jsonb;
