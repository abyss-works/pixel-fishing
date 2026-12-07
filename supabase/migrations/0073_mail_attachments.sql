-- 우편 기프티콘 이미지 첨부 — 관리자가 선업로드하고 발송·추첨 확정 시 우편에 1:1 원자 연결한다.
-- 읽기·쓰기 정책 없음 = 서버 전용(0019 mails 선례). 우편 삭제(회원 탈퇴 포함) 시 cascade로 영구 삭제된다.
create table if not exists public.mail_attachments (
  id uuid primary key default gen_random_uuid(),
  mail_id bigint unique references public.mails(id) on delete cascade,
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  filename text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 2097152),
  data bytea not null,
  uploaded_by text not null,
  created_at timestamptz not null default now()
);
alter table public.mail_attachments enable row level security;
-- 24시간 미연결 임시 첨부 정리용 부분 인덱스
create index if not exists idx_mail_attachments_orphan_created_at
  on public.mail_attachments (created_at)
  where mail_id is null;
