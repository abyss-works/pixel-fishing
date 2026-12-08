## 변경 요약 / Summary

### 리팩터링·성능 개선 목적 / Motivation

- 구조 개선 또는 성능 최적화의 목적과 변경 범위를 간결하게 적습니다.

### 동작 불변성 또는 벤치마크 / Behavior Invariance or Benchmark

- 외부 관찰 동작이 불변임을 확인한 근거 또는 성능 변경 전후 측정 결과(명령·조건 포함)를 적습니다.

## 검증 실행 결과 / Local Verification

- [ ] 기존 테스트 스위트 무변경 통과 (`pnpm test`)
- [ ] 계층 경계·무상태·UI 가드 테스트 통과 (가드 약화 및 예외 추가 없음)
- [ ] 정적·타입 검사 (`pnpm run lint`, `npx tsc -b`, `npx tsc -b api/tsconfig.json`)
- [ ] 빌드 확인 (`pnpm run build && pnpm run build:server`)
- [ ] 거버넌스 검사 (`pnpm run check:governance`)

## AI 도구 사용 고지 / AI Assistance Disclosure

- [ ] AI 도구를 사용하지 않았습니다. / No AI tools were used.
- [ ] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다. (`AI_POLICY.md` 준수) / AI tools were used and all changes were personally reviewed and understood.
  - 사용 도구/모델 (Tool/Model):

## 공개 경계 점검 / Public Boundary Check

- [ ] 비밀값·토큰·개인 키·DB 자격 증명·로컬 절대 경로·내부 트래커 키·비공개 메모가 포함되지 않았습니다.
- [ ] `main`에 반영된 기존 마이그레이션 파일(`supabase/migrations/*.sql`)을 수정·삭제·개명하지 않았습니다.
- [ ] 생성 파일(`CHANGELOG.md`, `src/game/content/patchnotes.ts`)을 수동 편집하지 않았습니다.
