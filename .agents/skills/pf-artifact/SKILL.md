---
name: pf-artifact
description: pixel-fishing의 로컬 검토용 HTML 산출물(화면 시안, 문안 검수본, 스프라이트 검수 시트, 설계 비교 자료)을 .local/mockups/에 자립형 단일 HTML 파일로 작성하고 검증할 때 쓴다.
---

# pixel-fishing 로컬 HTML 산출물 작성 절차

상세 UI 시안 기준은 `docs/workflows/ui.md`, `docs/principles/DESIGN.md`, `docs/principles/UI-UX.md`를 따른다.

## 1. 위치와 파일 이름

- 저장 위치: `.local/mockups/` (`.gitignore`에 `.local/`이 등록되어 저장소 커밋에 포함되지 않는다).
- 파일 이름: `yyyy-mm-dd-HHMM-<종류>-<slug>.html`
  - 종류: `mockup`(화면 시안), `review`(문안·스프라이트 검수본), `design`(설계 자료), `bundle`(여러 시안 묶음).
  - 같은 주제를 수정할 때는 새 이름을 만들지 않고 기존 파일을 덮어쓴다.
- 검토가 끝난 산출물은 삭제하지 않고 `.local/mockups/archive/`로 이동해 보관한다.

## 2. 작성 원칙

- 외부 빌드나 상대 에셋 경로 없이 브라우저에서 단독으로 열리는 자립형 단일 HTML 파일로 만든다.
- 실제 게임 디자인 토큰(`src/index.css`), 픽셀 베벨, `12x12` 인라인 픽셀 SVG 아이콘(`PixelIcon` 규격)을 그대로 옮긴다.
- 페이지는 3구역으로 명확히 분리한다:
  1. **1구역(결정 요약)**: 한 줄 요약과 안별 장단점·되돌림 비용 비교 카드.
  2. **2구역(인터랙티브 시안)**: 상태·단계·PC/모바일(`360px`) 전환 바와 `location.hash` 직링크 지원.
  3. **3구역(접힘 `<details>` 자기 점검)**: 요소 대조표, 대비 수치, 구현 근거.
- 1·2구역 가시 텍스트에는 금지 문자(`·`, `—`, `–`), 이모지, 내부 코드 식별자(`.tsx`, 컴포넌트명), 파일 경로, raw 영문 카탈로그 슬러그를 넣지 않는다.
- 좁은 폭(820px 이하)에서 세로 스택으로 전환되어 가로 스크롤이 생기지 않게 구성한다.

## 3. 기계 검사

산출물을 공유하기 전에 위반 0건(종료 코드 0)이 될 때까지 검사한다:

```bash
node tools/check-html-mockup.mjs .local/mockups/<파일>.html
# 또는 전체 검사:
pnpm run mockup:check
```

`git status`로 `.local/mockups/` 파일이 추적되지 않음을 확인한다.
