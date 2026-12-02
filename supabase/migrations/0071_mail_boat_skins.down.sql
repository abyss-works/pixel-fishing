-- 0071 되돌리기 — 우편 배 스킨 첨부 열을 지운다.
alter table public.mails drop column if exists boat_skins;
