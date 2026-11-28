update public.play_sessions set ended_at = started_at, duration_sec = 0 where ended_at is null;
alter table public.play_sessions alter column ended_at set not null;
alter table public.play_sessions alter column duration_sec set not null;
alter table public.play_sessions drop column last_seen_at;
