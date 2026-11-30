-- 0070 되돌리기 — 눈사람 선물 미수령 행을 모자·의상 첨부로 되돌리고 코스튬 열을 지운다.
-- 이미 코스튬으로 바뀐 다른 미수령 행은 원래 구성을 알 수 없으므로 되돌리지 않는다(코드 롤백 전 DB 복구 우선).
update public.mails
set hats = coalesce(hats, '[]'::jsonb) || '["snowman-head"]'::jsonb,
    outfits = coalesce(outfits, '[]'::jsonb) || '["snowman-body"]'::jsonb,
    costumes = '[]'::jsonb
where claimed_at is null
  and idempotency_key = 'snowman-gift-first-visit';

alter table public.mails drop column if exists costumes;
