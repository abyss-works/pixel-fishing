-- 정책 개정 전에 먼저 넣은 사용자별 수집 원장을 되돌린다.
drop table if exists public.user_zone_visits;
drop table if exists public.user_catch_daily;
