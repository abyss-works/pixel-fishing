<!--
보안 취약점이나 안티치트 우회와 관련된 수정인 경우, 악용 재현 절차·공격 페이로드·탐지 수식/임계치는 공개 PR 본문에 적지 마세요. (SECURITY.md 준수)
-->

## 변경 요약 / Summary

### 현상 및 근본 원인 / Symptom & Root Cause

- 관측된 결함 현상과 코드 수준의 근본 원인을 간결하게 적습니다. (취약점 악용 재현 상세는 비노출)

### 롤백 안전성 / Rollback Safety

- 변경 되돌리기 시 데이터·스키마·세션 호환성에 문제가 없는지 적습니다.

## 검증 실행 결과 / Local Verification

- [ ] 재현 회귀 테스트 작성 및 RED -> GREEN 확인 (`pnpm test`)
- [ ] 정적·타입 검사 (`pnpm run lint`, `npx tsc -b`, `npx tsc -b api/tsconfig.json`)
- [ ] 빌드 확인 (`pnpm run build && pnpm run build:server`)
- [ ] DB 통합 테스트 (`pnpm run test:db`, DB/쿼리 수정 시)
- [ ] 거버넌스 검사 (`pnpm run check:governance`)

## AI 도구 사용 고지 / AI Assistance Disclosure

- [ ] AI 도구를 사용하지 않았습니다. / No AI tools were used.
- [ ] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다. (`AI_POLICY.md` 준수) / AI tools were used and all changes were personally reviewed and understood.
  - 사용 도구/모델 (Tool/Model):

## 공개 경계 점검 / Public Boundary Check

- [ ] 취약점 악용 재현 상세, 안티치트 탐지 수식·임계치, 내부 인프라 약점, 실제 사용자 식별자가 포함되지 않았습니다. (`SECURITY.md` 준수)
- [ ] 비밀값·토큰·개인 키·DB 자격 증명·로컬 절대 경로·내부 트래커 키가 포함되지 않았습니다.
- [ ] `main`에 반영된 기존 마이그레이션 파일(`supabase/migrations/*.sql`)을 수정·삭제·개명하지 않았습니다.
- [ ] 핫픽스 릴리즈가 아닌 경우 생성 파일(`CHANGELOG.md`, `src/game/content/patchnotes.ts`)을 수동 편집하지 않았습니다.
