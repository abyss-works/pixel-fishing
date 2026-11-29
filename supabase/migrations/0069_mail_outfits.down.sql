-- 0069 되돌리기 — 우편 의상 첨부 열을 지운다.
alter table public.mails drop column if exists outfits;
