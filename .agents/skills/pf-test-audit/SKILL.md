---
name: pf-test-audit
description: pixel-fishing 테스트 스위트를 감사하거나 새 테스트가 테스트 범위 규칙(node/dom/db 분리, jsdom CSS 단언 금지, 대형 DB 스냅샷 금지, 6축 회귀·실규모 최악 입력 성능)을 지키는지 점검할 때 쓴다.
---

# pixel-fishing 테스트 감사 절차

판정 기준은 `docs/workflows/testing.md`를 정본으로 삼는다.

## 1. 점검 기준

- **로직 계층 우선**: 게임 규칙, 콘텐츠 불변식, 기능 모델·서비스, API·어댑터, 상태·동기화·입력 차단·접근성 계약은 단위/통합 테스트로 검증한다. 뷰 컴포넌트 내 분기 로직은 `src/features/*/model`로 추출해 단위 테스트한다.
- **표현 계층 jsdom 단언 금지**: `toHaveClass`, `.className`, 레이아웃 높이·색상, 스프라이트 픽셀, 긴 문구 전문 일치를 jsdom으로 단언하지 않는다. 구조 규율은 `src/presentation/ui/uiGuard.test.ts` 같은 정적 가드에 둔다.
- **실행 환경 일치 (`vite.config.ts`)**: DOM·브라우저 전역(`window`, `document`, `@testing-library/react`) 의존이 없는 `.test.ts` 파일은 `node` 프로젝트에 두고 `DOM_ONLY_TS_TESTS`에 남기지 않는다.
- **대형 DB 스냅샷 금지**: `api/*.db.test.ts`에서 액션 전체 응답에 대한 신규 `toMatchSnapshot()`을 금지하고 저장 행·버전·이벤트 종류를 명시 단언한다.
- **6축 회귀 및 실규모 최악 입력 성능**: 공통 피처 플래그 없이 배포하므로 정상 흐름, 경계·만료 조건, 오류 복구·재시도, 권한·게스트 거부, 동시성·낙관 락(`409 version-conflict`), 실규모 최악 입력 성능·이벤트 루프 지연(최대 가방, 최대 방치 주기, 대규모 배치)을 빠짐없이 검증한다. 10-30분 축소 주기나 5-10개 소규모 배열만 쓰는 테스트는 보강 대상으로 적발한다.

## 2. 실행 절차

1. 변경 또는 감사 대상 테스트 파일을 `node` / `dom` / `db` 프로젝트로 분류한다.
2. `vite.config.ts`의 `DOM_ONLY_TS_TESTS`에 순수 로직 `.test.ts`가 섞여 있지 않은지 확인한다.
3. 테스트 코드에서 `toHaveClass`, `.className`, 신규 `toMatchSnapshot()` 위반을 검색한다.
4. 변경된 `api/`, `src/game/rules/`, `src/features/*/model`, `src/platform/` 파일마다 대응 테스트와 6축 회귀 커버리지를 대조한다.
5. 자동 검증 실행:
   ```bash
   pnpm test
   pnpm run lint
   pnpm run test:db
   ```
6. 결과를 `파일:줄` 근거와 함께 `제거/분리 대상(표현·중복·비DOM)`과 `보강 대상(누락 축·성능 회귀)`으로 분류해 보고한다.
