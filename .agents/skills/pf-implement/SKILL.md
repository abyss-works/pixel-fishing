---
name: pf-implement
description: pixel-fishing 저장소에서 기능 추가, 버그 수정, 리팩터링, 화면 구현을 수행하는 표준 구현 절차다. 격리 워크트리 생성, 명세 확인, 로직 TDD·6축 회귀 테스트, 공개 커밋 규칙, PR 검증과 워크트리 정리를 다룬다.
---

# pixel-fishing 구현 절차

표준 기준은 `AGENTS.md`, `CONTRIBUTING.md`, `docs/workflows/testing.md`를 따른다.

## 1. 착수 전 확인과 격리 워크트리

- 메인 체크아웃, `dev`, `main`에 직접 커밋·푸시하지 않는다.
- 작업 브랜치는 `origin/dev` 기준 격리 워크트리에서 연다:
  ```bash
  node tools/worktree-open.mjs <type>/<slug>
  ```
  - 허용 브랜치 `type`: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`, `revert`.
- 변경 대상 기능의 명세(`docs/specs/*.md`, `docs/specs/areas/*.md`)와 원칙(`docs/principles/*.md`)을 먼저 읽고 동작 규칙을 확인한다.
- `api/` 또는 `src/game/rules/`의 루프·정산·배치·DB 쿼리를 변경할 때는 착수 전에 아래 4항목을 설계에 명시한다:
  1. 최악 입력 규모
  2. 요청당 시간·CPU 예산
  3. 동시성 잠금·멱등성
  4. 관측 지표·안전 차단 수단
- 새 SQL 마이그레이션이 필요하면 `docs/workflows/database.md`와 `.agents/skills/pf-db-migration/SKILL.md`를 따르고, `origin/dev` 및 열린 로컬 워크트리(`git worktree list`)의 `supabase/migrations/`와 번호가 겹치지 않게 선택한다.

## 2. 구현과 테스트 (`docs/workflows/testing.md`)

- 로직 계층(`src/game/`, `src/features/*/model`, `src/features/*/service`, `src/platform/`, `api/`, `tools/`)은 실패하는 테스트(`RED`)를 먼저 작성한 뒤 최소 구현으로 `GREEN`을 확인한다. 버그 수정은 재현 테스트부터 시작한다.
- 공통 피처 플래그 없이 배포하므로 로직·도메인·API 변경은 6축 회귀 테스트(정상 흐름, 경계·만료 조건, 오류 복구·재시도, 권한·게스트 거부, 동시성·낙관 락, 실규모 최악 입력 성능)를 함께 갖춘다.
- 표현 계층 jsdom CSS 클래스 단언(`toHaveClass` 등)과 DB 액션 대형 `toMatchSnapshot()`을 추가하지 않는다.
- UI 구조 변경은 `docs/workflows/ui.md`와 `.agents/skills/pf-ui/SKILL.md`의 **UI 슬롭 방지 4대 우선 점검 게이트**(시각 우선 / 글자 크기·위계 / 정보 절제 / 엄격한 계층)를 따른다.
- 서버와 공유하는 `src/game/rules/`, `src/game/content/` 및 `api/`의 상대 import는 Node 순수 ESM 규칙에 따라 `.js` 확장자를 유지한다.

## 3. 커밋과 로컬 검증

- 스테이징은 의도한 경로만 지정한다(`git add -A` 금지). 테스트와 구현은 같은 논리 단위 커밋에 담는다.
- 커밋 메시지는 `<type>(<scope>): <요약>` 형식을 지키며, 공개 저장소 경계 규칙(`CONTRIBUTING.md`, `SECURITY.md`)에 따라 비밀값, 로컬 경로, 숨은 임계치, 취약점 재현 절차를 적지 않는다.
- 커밋 전후 필수 검증:
  ```bash
  pnpm test
  pnpm run lint
  npx tsc -b
  npx tsc -b api/tsconfig.json
  pnpm run build
  pnpm run build:server
  pnpm run check:governance
  ```
- UI 변경 시 `pnpm run guard:ui`, `pnpm run layout:check:fixture`, DB 변경 시 `pnpm run test:db`를 추가로 통과시킨다.

## 4. PR 병합과 워크트리 정리

1. 작업 브랜치를 원격에 푸시하고 `dev` 대상 PR을 연다(`.github/PULL_REQUEST_TEMPLATE/` 중 성격에 맞는 템플릿 선택).
2. PR CI(`gate`)와 위험도에 맞는 차분 검수(`node tools/pr-gate.mjs <PR번호> --impl-model <모델>`)를 통과시킨다.
   - 일반 기능·UI PR(`green`/`yellow` 및 `uiGuard.test.ts`·`motionGuard.test.ts` 같은 순수 UI 가드 테스트 변경)은 PR CI `gate`와 단일 검수로 처리하며 Tier 2 이중 모델 외부 검수로 격상하지 않는다.
   - Tier 2 이중 모델 검수는 고위험 `red` 영역(인증·계정, DB·마이그레이션, k8s, CI/정책, 무결성 검증, `main` 릴리즈) 변경에만 적용한다.
3. 병합 후 `dev` `stage-tag` CI 통과와 프리뷰 반영(`pnpm run verify:stage`)을 확인한다.
4. 병합과 확인이 끝나면 워크트리의 `node_modules` 링크를 해제한 뒤 로컬 워크트리와 브랜치를 삭제한다.
