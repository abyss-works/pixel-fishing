-- 세션 수집 보강 — 연결이 끝나기 전에도 세션을 남기고, 연결 중 마지막 확인 시각을 기록한다.
-- ended_at이 null이면 진행 중인 세션이다. duration_sec도 끝날 때 채운다.
alter table public.play_sessions alter column ended_at drop not null;
alter table public.play_sessions alter column duration_sec drop not null;
alter table public.play_sessions add column last_seen_at timestamptz not null default now();
update public.play_sessions set last_seen_at = ended_at where ended_at is not null;
