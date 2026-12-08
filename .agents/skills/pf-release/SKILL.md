---
name: pf-release
description: pixel-fishing의 정기·패치 릴리즈(chore/release-vX.Y.Z -> dev 프리뷰 검증 -> dev -> main 운영 배포·태그·GitHub 릴리즈·main -> dev 동기화) 절차다. 긴급 핫픽스는 pf-hotfix를 쓴다.
---

# pixel-fishing 릴리즈 절차

상세 기준은 `docs/workflows/release.md`와 `docs/workflows/patchnotes.md`를 따른다. 긴급 운영 결함은 `.agents/skills/pf-hotfix/SKILL.md`를 따른다.

## 1. 배포 시간대와 사전 점검

- 평일 **KST 09:00-18:00**에는 운영 `main` 병합·배포를 금지한다(프리뷰 `chore/release-* -> dev` 준비는 가능).
  - 현재 시각이 평일 일과시간(`09:00-18:00 KST`)이면 `main` 병합·태그 푸시 직전에 일과시간임을 명시적으로 알리고 **명시적 재확인(반복 지시)** 후에만 진행한다.
- 사전 점검 실행:
  ```bash
  git fetch origin --tags
  pnpm run release:precheck
  ```
  - 원격 클러스터 점검이 필요하면 `DEPLOY_SSH_HOST` 또는 `KUBECONFIG`를 명시한 환경에서 `node tools/release-precheck.mjs --release vX.Y.Z`를 실행한다.

## 2. 프리뷰 릴리즈 준비 (`chore/release-vX.Y.Z -> dev`)

1. 격리 워크트리 개설:
   ```bash
   node tools/worktree-open.mjs chore/release-vX.Y.Z
   ```
2. 버전 동기화:
   - `package.json` (`version`)
   - `src/version.ts` (`APP_VERSION`)
   - `k8s/prod/kustomization.yaml` (게임·관리자 이미지 `newTag: vX.Y.Z`)
3. 공개 체인지로그 승인 및 패치노트 생성(`docs/workflows/patchnotes.md`):
   ```bash
   node tools/changelog.mjs approve X.Y.Z
   pnpm run changelog:gen
   # 릴리즈 브랜치에서 공개 CHANGELOG.md 재생성이 필요하면 --changelog 사용:
   # node tools/changelog.mjs gen --changelog
   pnpm run changelog:check
   pnpm run release:precheck
   ```
4. 검증 및 원자 커밋(`chore(release): vX.Y.Z`):
   ```bash
   pnpm exec vitest run src/version.test.ts
   pnpm run check:governance
   ```
5. `chore/release-vX.Y.Z -> dev` PR 생성 후 PR CI(`gate`)와 `node tools/pr-gate.mjs <PR번호>`를 통과시켜 `dev`에 병합하고, `stage-tag` CI와 `pnpm run verify:stage` 통과 및 프리뷰 플레이 QA를 완료한다.

## 3. 운영 릴리즈 (`dev -> main`)

1. 미적용 추가형 DB 마이그레이션이 있으면 `docs/workflows/database.md` 절차로 운영 DB 호환성과 선적용을 확인한다.
2. `dev -> main` PR 생성(제목 `vX.Y.Z`) 후 PR CI(`gate`, `release-gate`)와 `node tools/pr-gate.mjs <PR번호>`를 통과시킨다.
3. `main` 병합·태그 푸시 직전에 아래 **4항목 최종 승인**을 명시적으로 받는다(평일 KST 09:00-18:00 일과시간이면 일과시간 예외임을 명시적으로 알린 뒤 재확인 반복 지시 포함):
   1. **대상 버전·브랜치**: `dev -> main`, `vX.Y.Z`
   2. **변경 범위**: 포함 커밋, 주요 변경, 공개/내부 릴리즈 범위
   3. **위험·롤백 계획**: DB 마이그레이션·잠금 영향 및 데이터 선복구 롤백 기준
   4. **배포 시각**: 현재 KST 시각과 배포 가능 시간대 준수 여부
4. 최종 승인 후 merge commit(제목 `vX.Y.Z`)으로 병합한다:
   ```bash
   gh pr merge <PR번호> -R abyss-works/pixel-fishing --merge --subject "vX.Y.Z" --body ""
   ```
5. annotated 태그 생성·푸시 및 GitHub 릴리즈 발행:
   ```bash
   git fetch origin main
   git tag -a vX.Y.Z origin/main -m "vX.Y.Z"
   git push origin vX.Y.Z
   mkdir -p .local
   node tools/changelog.mjs release vX.Y.Z > .local/release-vX.Y.Z.md
   gh release create vX.Y.Z -R abyss-works/pixel-fishing --verify-tag --notes-file .local/release-vX.Y.Z.md
   ```
6. `main -> dev` 동기화 PR을 병합해 두 브랜치 이력을 맞춘다.
7. 배포 후 ArgoCD `Synced`/`Healthy`, 파드 5xx 부재, 실제 저장 라운드트립을 확인한다. 장애 시 데이터 선복구 후 코드 롤백 원칙을 따른다.
