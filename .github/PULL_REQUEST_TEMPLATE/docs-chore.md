## 변경 요약 / Summary

### 배경 및 변경 범위 / Background & Scope

- 문서, 거버넌스 규칙, 훅, 빌드·CI 설정 변경 배경과 핵심 책임을 적습니다.

### 하위 호환성 / Backward Compatibility

- 기존 스크립트, 워크플로, Docker 빌드, 로컬 개발 환경과의 호환성 영향을 적습니다.

## 검증 실행 결과 / Local Verification

- [ ] 관련 도구·정책 단위 테스트 (`pnpm test`)
- [ ] 정적·타입 검사 (`pnpm run lint`, `npx tsc -b`, `npx tsc -b api/tsconfig.json`)
- [ ] 문서 링크·구조 및 거버넌스 검사 (`pnpm run check:governance`)

## AI 도구 사용 고지 / AI Assistance Disclosure

- [ ] AI 도구를 사용하지 않았습니다. / No AI tools were used.
- [ ] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다. (`AI_POLICY.md` 준수) / AI tools were used and all changes were personally reviewed and understood.
  - 사용 도구/모델 (Tool/Model):

## 공개 경계 점검 / Public Boundary Check

- [ ] 비밀값·토큰·개인 키·DB 자격 증명·로컬 절대 경로·내부 트래커 키·비공개 메모가 포함되지 않았습니다.
- [ ] `main`에 반영된 기존 마이그레이션 파일(`supabase/migrations/*.sql`)을 수정·삭제·개명하지 않았습니다.
- [ ] 생성 파일(`CHANGELOG.md`, `src/game/content/patchnotes.ts`)을 수동 편집하지 않았습니다.
