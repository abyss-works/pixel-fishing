---
name: pf-db-migration
description: pixel-fishing의 PostgreSQL 스키마 변경과 supabase/migrations/ 신규 마이그레이션 작성, Expand-Contract 무중단 호환, RLS·소유자 점검, api/_db/schema.ts 동기화 및 test:db 검증을 수행할 때 쓴다.
---

# pixel-fishing DB 마이그레이션 절차

상세 규칙은 `docs/workflows/database.md`를 정본으로 삼는다.

## 1. 불변성과 번호 규칙

- `origin/main`에 이미 반영된 `supabase/migrations/*.sql` 파일은 수정·개명·삭제하지 않는다.
- 새 스키마 변경은 항상 새 4자리 번호 파일(`supabase/migrations/NNNN_<slug>.sql`)로 추가하고, 로컬 왕복 테스트용 `.down.sql`을 필요에 따라 함께 작성한다.
- 번호를 고르기 전에 `origin/dev`와 열린 로컬 워크트리(`git worktree list`)의 `supabase/migrations/`를 확인해 번호 충돌을 피한다.
- `api/_db/schema.ts`의 Drizzle 선언을 새 SQL DDL과 정확히 맞춘다.

## 2. Expand-Contract 무중단 설계

운영 환경은 다중 복제본 `RollingUpdate`(`maxUnavailable: 0`)로 배포되므로 구·신 버전 파드가 동시에 같은 DB를 읽고 쓴다:

1. **Expand**: 신규 테이블, nullable 또는 안전한 기본값이 있는 컬럼, 비파괴 인덱스(`CREATE INDEX CONCURRENTLY` 검토)를 먼저 추가한다. 기존 코드가 읽는 컬럼·제약을 즉시 삭제하지 않는다.
2. **Migrate / Backfill**: 기존 데이터 백필은 멱등한 소규모 배치로 수행하고 정합성을 확인한다.
3. **Contract**: 구 컬럼·제약·테이블 제거는 구 파드가 완전히 내려간 뒤 후속 릴리즈에서 분리 수행한다.

## 3. RLS·권한과 검증

- 모든 신규 테이블에 `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`와 명시적 정책(서버 전용 접근 정책 포함)을 설정한다.
- 객체 소유자와 권한이 앱 런타임 역할(`app`)과 일치하는지 확인한다.
- 검증 실행:
  ```bash
  pnpm run test:db
  pnpm run release:precheck
  npx tsc -b api/tsconfig.json
  pnpm run check:governance
  ```
- 운영 DB에 대한 파괴적 `.down.sql` 실행을 기본 롤백 수단으로 쓰지 않는다.
