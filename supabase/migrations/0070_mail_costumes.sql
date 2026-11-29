-- 우편(mails) 코스튬 첨부 목록 — ["snowman", ...] jsonb 배열, 기본값은 빈 배열이다.
alter table public.mails
  add column if not exists costumes jsonb not null default '[]'::jsonb;

-- 미수령 우편의 은퇴한 눈사람 세트 첨부를 코스튬으로 옮긴다. 같은 우편의 다른 모자·의상 첨부는 보존한다.
update public.mails m
set costumes = case
      when m.costumes ? 'snowman' then m.costumes
      else m.costumes || '["snowman"]'::jsonb
    end,
    hats = coalesce(
      (select jsonb_agg(h) from jsonb_array_elements_text(m.hats) as h where h <> 'snowman-head'),
      '[]'::jsonb),
    outfits = coalesce(
      (select jsonb_agg(o) from jsonb_array_elements_text(m.outfits) as o where o <> 'snowman-body'),
      '[]'::jsonb)
where m.claimed_at is null
  and (m.hats ? 'snowman-head' or m.outfits ? 'snowman-body');

-- 아직 받지 않은 눈사람 선물 우편의 문구만 코스튬 기준으로 바꾼다.
update public.mails
set title = '눈사람 코스튬 선물',
    body = '분지 호수에 처음 와 주셔서 눈사람 코스튬을 보냈어요. 우편함에서 받아 옷장에서 입어 보세요.'
where claimed_at is null
  and idempotency_key = 'snowman-gift-first-visit';
