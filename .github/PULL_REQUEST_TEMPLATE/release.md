## 변경 요약 / Summary

- 목표 릴리즈 버전 (Target Version): `vX.Y.Z`
- 릴리즈 범위 요약:

### 패치노트·버전·매니페스트 정합 / Version, Patchnotes & Manifest Parity

- `package.json`, `src/version.ts`, `k8s/prod/kustomization.yaml` 이미지 태그 일치 여부
- `CHANGELOG.md`, `src/game/content/patchnotes.ts` 생성 반영 여부
- 신규 마이그레이션 및 운영 설정 키 사전 점검 결과

## 검증 실행 결과 / Local Verification

- [ ] 버전 정합 및 전체 테스트 (`pnpm test`)
- [ ] 정적·타입 검사 (`pnpm run lint`, `npx tsc -b`, `npx tsc -b api/tsconfig.json`)
- [ ] 전체 빌드 (`pnpm run build && pnpm run build:admin && pnpm run build:admin:server && pnpm run build:server`)
- [ ] K8s 매니페스트 및 마이그레이션 점검 (`api/_server/k8sManifests.test.ts`)
- [ ] 거버넌스 검사 (`pnpm run check:governance`)

## AI 도구 사용 고지 / AI Assistance Disclosure

- [ ] AI 도구를 사용하지 않았습니다. / No AI tools were used.
- [ ] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다. (`AI_POLICY.md` 준수) / AI tools were used and all changes were personally reviewed and understood.
  - 사용 도구/모델 (Tool/Model):

## 공개 경계 점검 / Public Boundary Check

- [ ] 비밀값·토큰·개인 키·DB 자격 증명·로컬 절대 경로·내부 트래커 키·비공개 메모가 포함되지 않았습니다.
- [ ] `main`에 반영된 기존 마이그레이션 파일(`supabase/migrations/*.sql`)을 수정·삭제·개명하지 않았습니다.
- [ ] 공개 패치노트와 릴리즈 파일에 내부 운영 세부나 취약점 재현 경로가 포함되지 않았습니다.
