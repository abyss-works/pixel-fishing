## 변경 요약 / Summary

- 추가·변경한 기능, 콘텐츠, UI 동작과 배경을 간결하게 적습니다.

### 명세 및 원칙 정합 / Spec & Principle Alignment

- 관련 명세·원칙 문서와의 정합성 및 영향 범위를 적습니다.

### 화면 전후 확인 / Before & After Visual Check

- UI·렌더링 변경이 있으면 주요 화면 상태(데스크톱/모바일, 깨짐·넘침·가로 스크롤 여부) 또는 해당 없음(`N/A`)을 적습니다.

## 검증 실행 결과 / Local Verification

- [ ] 로직 단위·회귀 테스트 (`pnpm test`)
- [ ] 아키텍처·무상태·UI 가드 테스트 통과 (가드 예외 목록 신규 추가 없음)
- [ ] 정적·타입 검사 (`pnpm run lint`, `npx tsc -b`, `npx tsc -b api/tsconfig.json`)
- [ ] 빌드 확인 (`pnpm run build && pnpm run build:server`)
- [ ] 레이아웃 픽스처 검사 (`pnpm run layout:check:fixture`, UI 변경 시)
- [ ] 거버넌스 검사 (`pnpm run check:governance`)

## AI 도구 사용 고지 / AI Assistance Disclosure

- [ ] AI 도구를 사용하지 않았습니다. / No AI tools were used.
- [ ] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다. (`AI_POLICY.md` 준수) / AI tools were used and all changes were personally reviewed and understood.
  - 사용 도구/모델 (Tool/Model):

## 공개 경계 점검 / Public Boundary Check

- [ ] 비밀값·토큰·개인 키·DB 자격 증명·로컬 절대 경로·내부 트래커 키·비공개 메모가 포함되지 않았습니다.
- [ ] 무단 AI 생성 픽셀아트·음원·세계관 로어가 포함되지 않았습니다. (`AI_POLICY.md` 준수)
- [ ] `main`에 반영된 기존 마이그레이션 파일(`supabase/migrations/*.sql`)을 수정·삭제·개명하지 않았습니다.
- [ ] 생성 파일(`CHANGELOG.md`, `src/game/content/patchnotes.ts`)을 수동 편집하지 않았습니다.
