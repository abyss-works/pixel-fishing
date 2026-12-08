<!--
작업 성격에 맞는 PR 템플릿을 URL 쿼리(?template=<name>.md)로 선택할 수 있습니다:
- 기능·콘텐츠·UI: ?template=feature.md
- 버그·핫픽스: ?template=bugfix.md
- 리팩터링·성능: ?template=refactor.md
- 릴리즈 chore: ?template=release.md
- 문서·규칙·빌드/CI: ?template=docs-chore.md
-->

## 변경 요약 / Summary

- 무엇을 왜 변경했는지 간결하게 적습니다.

## 검증 실행 결과 / Local Verification

- [ ] `pnpm test`
- [ ] `pnpm run lint`
- [ ] `npx tsc -b`
- [ ] `npx tsc -b api/tsconfig.json`
- [ ] `pnpm run build && pnpm run build:server`
- [ ] `pnpm run check:governance`

## AI 도구 사용 고지 / AI Assistance Disclosure

- [ ] AI 도구를 사용하지 않았습니다. / No AI tools were used.
- [ ] AI 도구를 사용했으며, 모든 변경 내용을 직접 검토·이해했습니다. (`AI_POLICY.md` 준수) / AI tools were used and all changes were personally reviewed and understood.
  - 사용 도구/모델 (Tool/Model):

## 공개 경계 점검 / Public Boundary Check

- [ ] 비밀값·토큰·개인 키·DB 자격 증명·로컬 절대 경로·내부 트래커 키·비공개 메모가 포함되지 않았습니다.
- [ ] `main`에 반영된 기존 마이그레이션 파일(`supabase/migrations/*.sql`)을 수정·삭제·개명하지 않았습니다.
- [ ] 릴리즈/핫픽스 브랜치가 아닌 경우 생성 파일(`CHANGELOG.md`, `src/game/content/patchnotes.ts`)을 수동 편집하지 않았습니다.
