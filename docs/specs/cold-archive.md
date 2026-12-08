# 콜드 아카이브 명세 — R2 주기 이전 + 편지 정규화

상위: `save-schema.md` 4절(데이터 보관) · `admin-dashboard.md`
구현 계약은 이 문서가 정본이다.

## 0. 개요

- 500MB 쿼터 대응: 일회성 R2 이전을
  **매일 예약 작업**(클러스터 CronJob)으로 상시화한다.
- 안전 원칙(일회성 스크립트에서 계승): **업로드 검증(HEAD 바이트·필요 시 GET 해시) 후에만 삭제** ·
  컷오프 이전 행만 · 멱등(누락은 다음 실행이 회수, 중복은 R2 사본 — 유실 없음).
- 편지(letter)는 events에서 `letters` 테이블로 정규화한다. R2 `events` 아카이브 업로드에서는 `letter` 행을 제외하며, DB의 컷오프 초과 `letter` 행은 정기 삭제 시 함께 정리된다.

## 1. 보존 정책

| 테이블 | 보존 | 처리 |
|---|---|---|
| `events` | 최근 **7일** hot + 이전은 R2(`letter` 제외, `user_id`와 `payload.adminId` 제거) | 매일 컷오프(now − `ARCHIVE_CUTOFF_DAYS`) 초과분(R2 적재 검증 뒤 DB에서 `letter` 포함 일괄 삭제) |
| `saves` | 최근 7일 + **유저별 최신 1행** hot, 나머지 R2(`user_id` 제거) | 컷오프 + `saves-keep 1`(최신 1행은 날짜 무관 보존 — 미이관 유저의 유일 정본) |
| `letters` (신설) | 계정이 있는 동안 DB에 보존. 계정 삭제 때 함께 지워진다(`account.md` 6절) | 아카이브 대상 아님 |
| `saves_current` · `records` · `fish_instances` · `coupons` · `reliefs` · `admins` · `achievement_counters` | 영구 | 대상 아님 |

- 컷오프는 env `ARCHIVE_CUTOFF_DAYS`(기본 7)이며, 배포 없이 조정한다.
- 관리자 events 파생 뷰는 7일 창으로 동작한다:
  `v_retention_cohorts`·`v_dex_mismatch`는 장기 events 의존이라 사실상 무의미 — 보정은 후속 과제(⬜).
- 파일 크기는 autovacuum이 공간 재사용으로 막을 뿐 줄지 않는다 — 필요 시 별도 운영 절차로 VACUUM을 수동 실행한다.

## 2. letters — 편지 정규화 (migration 0012)

### 2.1 스키마 (순수 가산)

```sql
create table public.letters (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);
alter table public.letters enable row level security;   -- 정책 없음 = service role 전용 (0009 reliefs 선례)
create index letters_created_at_idx on public.letters (created_at desc);
```

관리자 뷰(0010 패턴 — definer + `is_admin()` 게이트, anon 회수·authenticated 허용):

```sql
create or replace view public.v_admin_letters as
select l.id, l.user_id, l.text, l.created_at
from public.letters l
where public.is_admin()
order by l.created_at desc;
```

- auth.users를 조인하지 않는다 — "유일하게 auth.users를 만지는 뷰" 불변식(0010 주석) 유지.
  email은 관리자 앱에서 `users()` 명부와 uid를 조합해 표시한다.

### 2.2 기존 편지 복사 (0012에 포함, 재실행 안전)

```sql
insert into public.letters (user_id, text, created_at)
select e.user_id, e.payload->>'text', e.created_at
from public.events e
where e.type = 'letter'
  and e.payload->>'text' is not null
  and not exists (
    select 1 from public.letters l
    where l.user_id = e.user_id and l.created_at = e.created_at and l.text = e.payload->>'text'
  );
```

배포 절차: ① 0012 실행(staging → 운영) → ② 코드 배포 → ③ **복사 SQL 1회 재실행**
(적용↔배포 사이 구 코드가 쓴 편지가 빠지는 것을 방지).

### 2.3 런타임 쓰기 (`api/action.ts`)

- 리듀서는 불변 — `sendLetter`가 `letter` 이벤트를 계속 낸다(감사 사본).
- 서버가 낙관 락 갱신 후, 개체 쓰기와 같은 블록에서 `letter` 이벤트를 `letters`에도 insert한다.
  **실패 시 500**(db-write) — 편지 본문 유실 방지. "이벤트/스냅샷만 유실, 수용" 묶음과 등급이 다르다.
- **`created_at` 정합**: events insert와 letters insert가 **같은 ISO 시각**(요청 시점 1개)을 명시 사용한다 —
  복사 INSERT(2.2)의 dedupe `(user_id, created_at, text)`가 배포 경계(적용↔배포↔재실행)에서도 성립하게 하기 위함.
- 재시도 중복: sendLetter는 상태 불변이라 재전송은 사용자 재전송과 동급 — 감수.
- 오프라인(`LocalGameGateway`)에서는 저장되지 않는다(클라우드 없음 — 기존 계약 그대로).
- `actions.ts`의 "별도 테이블을 만들지 않은 이유" 주석(:342~346)을 이 결정으로 갱신한다.

## 3. cron 계약 (`cron/archive.ts`)

- **트리거**: 클러스터 CronJob `archive`(`k8s/prod`, `0 20 * * *`, `Etc/UTC`)가 클러스터 안 서비스의
  `/api/cron/archive`를 호출한다 — 매일 UTC 20시(KST 05시).
- **인증**: `Authorization: Bearer $CRON_SECRET` 불일치·부재 → 401. GET 외 → 405.
- **동작**: 컷오프 = now − `ARCHIVE_CUTOFF_DAYS`(기본값은 1절). events, saves 순서로 실행한다.
  각 단계: 스캔(`events` R2 스테이징은 `type = 'letter'` 제외, 제외 후 남는 행이 0건이면 R2 업로드·manifest 없이 삭제만 진행) → 비식별화(`user_id` 및 `events.payload.adminId` 제거) → `/tmp`에 gzip 스테이징(메모리 적재 금지) → R2 업로드 → HEAD 검증 →
  manifest 업로드 → 검증 통과분만 DELETE(events는 id≤max·날짜 범위의 `letter` 포함 전체, saves는 id 청크).
- **이식 원본**: `archive-to-r2.mjs` — 순위 선정·SigV4 서명·검증
  로직 그대로. CLI 요소(argv·.env 로더·exit)만 핸들러로 치환하고 Node `(req,res)` 시그니처를 쓴다.
- **응답**: 200 `{ events: {rows, r2Key}, saves: {rows, r2Key} }`. 요청이 실패하면 `api/observability.ts`로
  Sentry 보고하고, CronJob은 실패한 Job을 최대 2회 다시 실행한다. 재시도까지 실패한 몫은 다음 날 실행이 회수한다.
  실패하면 실패한 단계와 원인(오류 이름, 코드, 메시지, 스택)을 error 로그 한 줄로도 남긴다. 쿼리 인자는 가리고, 로그 기록이 실패해도 Sentry 보고와 응답은 그대로 한다.
- **env 추가**: `CRON_SECRET` · `R2_ACCOUNT_ID`·`R2_BUCKET`·`R2_ACCESS_KEY_ID`·`R2_SECRET_ACCESS_KEY`·
  `R2_PREFIX`(Preview/Production 분리 — 스테이징은 같은 버킷·다른 prefix) · `ARCHIVE_CUTOFF_DAYS`(기본값은 1절).
  DB는 `DATABASE_URL`(Postgres 직접 연결)로 읽고 지운다. R2에 기록하는 아카이브 행은 Postgres JSON 직렬화에서 `user_id`와 `payload.adminId`를 비식별 제거한 형식이며 `user_id` 부재로 사용자별 R2 복원은 지원하지 않는다.
- **복원은 cron에 없다** — CLI 유지(`--restore-key`).
- **첫 전환**: 배포 전 dry-run으로 backlog 규모 실측 → 수동 CLI catch-up(events → saves) →
  확인 후 cron 인계. 첫 cron 실행은 런타임 로그로 관찰.
- ⬜ 배포 시 재확인: Hobby cron 한도·함수 maxDuration(부족하면 배치 분할 또는 주기 조정).

## 4. 관리자 '편지' 탭

- 플레이어 그룹에 `편지` 탭 — `v_admin_letters` 최신순 목록(text·시각·uid, email은 명부 조합).
- `api.admin`에 `letters()` 추가(AdminApi 계약), local 구현은 기존 계약대로 reject.
- 목적: events 피드 7일 밖으로 밀려난 편지를 계정이 있는 동안 열람 가능하게(정규화의 실제 착지점).

## 5. 검증 계약

- **단위(신규 테스트)**: 컷오프·saves 순위 선정·`letter` 제외 및 `user_id`·`payload.adminId` 비식별 제거 순수 함수 · CRON_SECRET 거부(401) ·
  letters 이중 쓰기 실패 500.
- **서명(SigV4)**: 단위 동결 테스트를 두지 않는다 — 이식 원본(archive-to-r2.mjs) 라인 대조와
  스테이징 업로드 실증으로 검증하고, 회귀는 cron 실패(500+Sentry)로 즉시 표면화된다.
- **스테이징**: `R2_PREFIX` 분리로 실행 1회 — 행수·manifest·삭제 카운트 일치, 관리자 뷰 rowcount.
- **운영 첫 실행**: events 먼저 → 확인 → saves. DB 용량(대시보드)과 런타임 로그 확인.
- 기존 회귀: `npx vitest run` · `npx tsc -b`(app+api) · `npx oxlint` · `npm run build`.

## 6. 구현 산출물 · 갱신 문서

- 코드: `migrations/0012_letters.sql` · `cron/archive.ts` · `api/action.ts`(이중 기록) ·
  `api/admin`(letters) · `admin/AdminApp.tsx`+`tabs/LettersTab.tsx` · `k8s/prod`(CronJob) ·
  `actions.ts` 주석.
- 문서: 이 스펙 · `save-schema.md` 4절 · `admin-dashboard.md`.
