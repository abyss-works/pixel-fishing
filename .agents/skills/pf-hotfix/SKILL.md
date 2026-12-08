---
name: pf-hotfix
description: pixel-fishing 운영 긴급 결함을 origin/main 기준 hotfix/* 브랜치로 최단 경로 패치 릴리즈(vX.Y.(Z+1))하는 절차다. 정기 릴리즈는 pf-release를 쓴다.
---

# pixel-fishing 긴급 핫픽스 절차

상세 기준은 `docs/workflows/release.md`의 Emergency Hotfix 절과 `docs/workflows/database.md`를 따른다.

## 1. 적용 범위

- 대상: 운영 장애, 보안 결함, 데이터 정합성 긴급 수정.
- 원천: 항상 `origin/main`에서 `hotfix/<slug>`를 분기해 `main`으로 직행한다(`dev` 역반영은 별도 동기화 PR로 후속 처리).
- 평일 일과시간(`09:00-18:00 KST`) 배포 제한의 예외가 적용되나, 테이블 락과 구·신 파드 롤링 호환성을 반드시 선확인한다.

## 2. 최단 경로 절차

1. `origin/main` 기준 격리 워크트리 개설:
   ```bash
   node tools/worktree-open.mjs hotfix/<slug> --base origin/main
   ```
2. 재현 테스트(`RED`)와 최소 수정(`GREEN`)을 구현하고 변경 범위 검증을 통과시켜 커밋한다:
   ```bash
   pnpm test
   pnpm run lint
   npx tsc -b
   npx tsc -b api/tsconfig.json
   pnpm run check:governance
   ```
3. 패치 버전 `vX.Y.(Z+1)` 반영:
   - `package.json`, `src/version.ts`, `k8s/prod/kustomization.yaml` 이미지 태그 두 줄을 `vX.Y.(Z+1)`로 갱신한다.
   - `changelog/X.Y.(Z+1).mjs`를 작성한다. 플레이어 체감 변경이 있으면 문안 승인(`node tools/changelog.mjs approve X.Y.(Z+1)`) 후 `pnpm run changelog:gen`으로 `src/game/content/patchnotes.ts`를 갱신하고, 내부 수정만 있으면 `entries: []`로 둔다.
   - `pnpm run changelog:check`와 `pnpm run release:precheck`를 통과시켜 `chore(release): vX.Y.(Z+1)`로 커밋한다.
4. `hotfix/<slug> -> main` PR을 열고 PR CI(`gate`, `release-gate`)와 `node tools/pr-gate.mjs <PR번호>`를 통과시킨다.
5. 추가형 DB 마이그레이션이 있으면 `docs/workflows/database.md` 절차로 호환성과 선적용을 확인한다.
6. 명시적 운영 배포 승인 후 merge commit(제목 `vX.Y.(Z+1)`)으로 병합하고 annotated 태그와 GitHub 릴리즈를 발행한다:
   ```bash
   gh pr merge <PR번호> -R abyss-works/pixel-fishing --merge --subject "vX.Y.(Z+1)" --body "" --delete-branch
   git fetch origin main
   git tag -a vX.Y.(Z+1) origin/main -m "vX.Y.(Z+1)"
   git push origin vX.Y.(Z+1)
   node tools/changelog.mjs release vX.Y.(Z+1) > .local/release-vX.Y.(Z+1).md
   gh release create vX.Y.(Z+1) -R abyss-works/pixel-fishing --verify-tag --notes-file .local/release-vX.Y.(Z+1).md
   ```
7. 배포 후 ArgoCD 상태, 파드 5xx 부재, 데이터 정합성을 확인하고 로컬 핫픽스 워크트리를 정리한다. 장애 시 데이터 선복구 후 코드 롤백 원칙을 따른다.
