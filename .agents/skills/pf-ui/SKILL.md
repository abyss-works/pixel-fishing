---
name: pf-ui
description: pixel-fishing의 화면(사이드바 탭, HUD, 스테이지 창, 앱 창, 서버 반환 HTML 화면)을 새로 설계하거나 구조 개편할 때 쓴다. 원칙 정찰, 요소 대조, 로컬 HTML 시안 점검, 공용 UI 구현, 정적·레이아웃 가드 검증 순서를 정한다.
---

# pixel-fishing 화면 설계 및 구현 절차

상세 기준은 `docs/workflows/ui.md`, `docs/principles/DESIGN.md`, `docs/principles/UI-UX.md`, `docs/principles/LORE.md`를 따른다. 일반 웹 기본값이 프로젝트 원칙과 충돌하면 `DESIGN.md`·`UI-UX.md`가 우선한다.

## 1. 사전 정찰과 요소 대조

1. `docs/principles/DESIGN.md`, `docs/principles/UI-UX.md`, `docs/principles/LORE.md`, 관련 `docs/specs/*.md`, `src/index.css`, `src/presentation/ui/` 공용 컴포넌트를 읽는다.
2. 대상 화면의 역할을 한 문장으로 정의하고, 고정 정보와 탭별 가변 정보를 분리한다.
3. 기존·신규 요소를 `요소 | 쓰는 판단 | 출처 | 처리` 표로 대조해 판단에 쓰이지 않는 요소와 중복 지표(이중 게이지 등)를 제거한다.

## 2. 로컬 HTML 시안과 기계 감사 (`.local/mockups/`)

구조가 바뀌는 화면 작업(배치 변경, 버튼 신설·이동, 정보 접기·툴팁화)은 `.agents/skills/pf-artifact/SKILL.md`에 따라 `.local/mockups/`에 자립형 HTML 시안을 먼저 작성한다:

- 실제 게임 토큰과 픽셀 베벨을 적용하고 PC/모바일(`360px`) 및 상태 스위치를 제공한다.
- 최악 표본(8-9자리 골드+보정, 최대 마릿수, 최장·최광폭 스프라이트+화폐+폴백 혼합 행)에서 넘침과 행 높이 편차(`0px`)를 확인한다.
- 금지 문자(`·`, `—`, `–`), 이모지, 툴팁 외 `dotted` 오용, 내부 식별자, raw 영문 카탈로그 슬러그가 0건이 될 때까지 기계 검사를 통과시킨다:
  ```bash
  node tools/check-html-mockup.mjs .local/mockups/<시안>.html
  ```

## 3. 구현과 정적·레이아웃 가드

1. 화면 문구·표시 모델은 `src/features/*/model`에 두고 TDD로 먼저 검증한다.
2. `src/presentation/views/`와 `src/presentation/layouts/`에서는 반드시 `src/presentation/ui/` 공용 컴포넌트를 조합하며, raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<label>`, `<table>`, `<h1>`-`<h6>`, `window.alert/confirm/prompt`, 직접 `overflow-auto/scroll`을 쓰지 않는다.
3. 아이콘은 `PixelIcon` 기반 `12x12` 픽셀 SVG만 사용하고, 가시 문자열에서 `[·—–]`를 배제한다.
4. 구현 후 아래 검증을 모두 통과시킨다:
   ```bash
   pnpm run guard:ui
   pnpm run layout:check:fixture
   pnpm exec vitest run src/presentation/ui/uiGuard.test.ts src/presentation/ui/guestLockGuard.test.ts src/presentation/ui/motionGuard.test.ts
   pnpm run lint
   npx tsc -b
   ```
5. `docs/specs/`의 관련 화면 절을 구현과 일치하도록 갱신한다(`.agents/skills/pf-spec-update/SKILL.md`).
