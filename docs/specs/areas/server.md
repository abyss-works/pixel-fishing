# server 영역

게임 서버, 인증, 데이터베이스, 브라우저 쪽 플랫폼 계층을 맡는 영역이다. 서버는 Express와 Better Auth로 동작하고, 데이터베이스는 Postgres다. 플랫폼 계층은 클라이언트가 외부 시스템에 닿는 계약과 환경별 구현(HTTP, 로컬)을 소유한다.

## 책임

- HTTP API와 실시간 채널(WebSocket) 서버. 게임 상태를 바꾸는 요청은 `POST /api/action` 하나로 받고, 그 밖의 새 API는 REST로 설계한다.
- 인증(Better Auth), 세션, 관리자 인증.
- 데이터베이스 표 정의, SQL 마이그레이션, 데이터 접근 함수, 정기 작업(보관, 익명 계정 정리).
- 서버 쪽 관측(Sentry).
- 클라이언트가 쓰는 데이터 접근 계약(`ApiClient`, `GameGateway`, `AuthApi` 등)과 그 구현(HTTP 어댑터, 로컬 모드 어댑터, 실시간 연결, 브라우저 저장소, 브라우저 관측).

## 소유 경로

이 저장소 기준이다.

- `api/**`
- `supabase/**`
- `src/platform/**`

`supabase/`에는 번호 SQL 마이그레이션(`supabase/migrations/NNNN_name.sql`과 `.down.sql`)만 있다. 서버는 Supabase 서비스를 쓰지 않으며, 이 폴더는 표의 정본인 마이그레이션 보관 위치다. DB 테스트가 이 폴더의 마이그레이션을 번호 순서로 적용하고, 운영 DB에도 번호 순서와 단일 트랜잭션 절차를 따라 적용한다. 이미 적용됐을 수 있는 마이그레이션은 고치지 않고 새 번호를 더한다. `0070_mail_costumes.sql`은 `public.mails.costumes`를 더하고, 미수령 눈사람 세트 첨부를 `costumes: ['snowman']`으로 바꾸며 legacy 모자·의상 첨부를 지운다. 이미 수령한 우편은 이력이라 건드리지 않는다.

## 제공하는 인터페이스

| 대상 | 내용 | 쓰는 영역 |
|---|---|---|
| `src/platform/api/index.ts` | `api`, `createApi`, `openLive`, `liveAvailable`와 영역별 읽기 함수와 동작 함수(`readBounty`, `readRanking`, `readMails`, `friendAction`, `guildAction` 등), 계약 타입 재수출 | client(`src/features`) |
| `src/platform/api/types.ts` | `ApiClient`, `GameGateway`, `DispatchResult`, `AuthApi`, `StorageApi`, `AdminApi`와 화면이 받는 행 타입(`MailItem`, `FriendItem`, `GuildInfo`, `BountySnapshot`, `RankingBoard`, `Admin*Row` 등) | client |
| `src/platform/api/` 기타 | `attention`, `announcements`, `fishArtStyle`, `messageFilter`, `messageFold`, `minimapVisible`, `timeOverride` | client |
| `src/platform/observability.ts` | 브라우저 오류 보고 | client(`src/core/errors.ts`, `src/features`) |
| HTTP API | `api/_server/main.ts`의 경로 표(`/api/action`, `/api/me`, `/api/friends/:uid`, `/api/players/:uid`, `/api/rank` 등), `/api/auth/*`, 실시간 채널 `/api/live`. `POST /api/action`은 옷장 `wearCostume`을 받고, 우편 `claimMail`은 `public.mails`의 골드·아이템·모자·의상·코스튬 첨부를 읽어 수령한다 | client(HTTP 어댑터를 거쳐서) |
| `api/_db/schema.ts` | 서버가 쓰는 표의 Drizzle 선언. 표의 정본은 마이그레이션이고, 선언과 실제 표의 일치는 스키마 테스트가 검사한다 | server 안 |
| `api/_db/client.ts`, `api/_data/mailbox.ts` | `createDatabase`, `deliverMail`, `parseMailRequest`, `planMail` | tools(`tools/mail-send.ts`) |

- client의 표현 계층(`src/presentation`)은 플랫폼 계층을 직접 import하지 않는다. 기능 계층(`src/features`)을 거친다. 표현 계층의 테스트 파일은 예외로 `src/platform/api`를 import한다.

## 사용하는 인터페이스

| 대상 | 소유 영역 | 쓰는 곳 |
|---|---|---|
| `src/game/rules/**`(`logic`, `actions`, `actionSchema`, `rules`, `live`, `guild`, `time`, `pity` 등) | game | `api/`, `src/platform/` |
| `src/game/content/**`(`bounties`, `spots`, `boats`, `fish`) | game | `api/`, `src/platform/` |
| `src/game/rendering/pixel/fishArt/` | game | `src/platform/adapters` |
| `src/shared/lib/when.ts` | 영역 밖 | `src/platform/` |
| `src/core/errors.ts` | client | `src/platform/adapters`의 일부 어댑터. 경계 테스트의 교차 계층 예외 목록에 개별 경로로 올라 있다 |
| `src/version.ts`, `src/buildId.ts` | 영역 밖(`src` 루트) | `api/action.ts`, `src/platform/` |

## 의존 방향

- `src/platform`이 import할 수 있는 계층: `src/game`, `src/platform`, `src/shared`. 이 밖의 import는 경계 테스트의 교차 계층 예외 목록에 있는 것만 허용한다.
- `api/`는 `src/game`의 규칙과 콘텐츠를 상대 경로로 직접 import한다. 상대 import에 `.js` 확장자를 쓴다.
- 게임 규칙의 변경은 game 영역이 하고, 서버 쪽 반영은 이 영역이 한다.

## 따르는 원칙 문서와 명세

- `save-schema.md`, `realtime.md`, `account.md`, `error-handling.md`, `friends.md`, `guild.md`, `ranking.md`, `cold-archive.md`, `admin-dashboard.md`

## 검증

- `api/`나 `supabase/`를 변경하면 변경 범위와 관련된 실제 Postgres 테스트 파일을 로컬 Docker 환경에서 실행한다.
- 전체 실제 Postgres 테스트(`pnpm run test:db`)는 CI 파이프라인에서 실행해 검증한다.

## 미확인

- ⬜ 미확인: 로컬 모드 어댑터(`localApi.ts`, `localGameGateway.ts`)를 쓰는 실행 환경의 범위. 코드는 `VITE_CLOUD`가 `1`이 아니면 로컬 모드를 고른다.
