---
name: pf-game-feel
description: pixel-fishing의 Canvas 2D 필드·낚시 연출(Game Feel, 픽셀 VFX, 효과음 변주)과 결정적 캔버스 회귀 검증을 설계·구현·점검할 때 쓴다. UI 레이아웃·창 설계는 pf-ui를 쓰고, 원화 격자 규칙은 docs/principles/SPRITES.md를 따른다.
---

# pixel-fishing 게임 필과 픽셀 VFX 절차

시각 토큰은 `docs/principles/DESIGN.md`, 효과 강도와 정보 구분은 `docs/principles/UI-UX.md`, 스프라이트 원화와 이진 알파 기준은 `docs/principles/SPRITES.md`를 정본으로 삼는다.

## 1. 사전 정찰

- `docs/principles/UI-UX.md`(순간 정보와 지속 정보, 효과 피드백, 화면 층), `docs/principles/DESIGN.md`, `docs/principles/SPRITES.md`를 읽는다.
- 대상 기능 명세(`docs/specs/*.md`)와 `src/game/rendering/`, `src/game/runtime/`, `src/features/sound/`의 기존 렌더러·파티클·오디오 유틸리티를 확인한다.

## 2. 코지 방치형 낚시 Game Feel 규율

- **이징 곡선**: 튀어오르기, 카드 등장, 물결 확산, 포물선 비행은 선형 보간 대신 감속·가속 이징 곡선(ease-out, ease-in-out, 절제된 오버슈트)을 쓴다.
- **피치 변주(+-5-10%)**: 찌 물결, 입질, 챔질, 획득처럼 반복 재생되는 효과음은 재생마다 기준 주파수의 +-5-10% 범위에서 피치를 미세 변주한다.
- **히트스톱(40-60ms)**: 챔질 적중이나 상위 등급 포획 순간의 임팩트는 40-60ms 이내로 제한하며, 잡기 홀드 총 시간을 늘리지 않고 기존 홀드 예산 안에서만 소비한다.
- **제한 진동(1-2px)**: 화면·오브젝트 진동은 1-2px 정수 픽셀 오프셋 이내로 제한하고 짧게 감쇠시킨다. 3px 이상 카메라 셰이크는 금지한다.
- **등급별 4단 효과 강도**: `docs/principles/UI-UX.md`의 4단계(`없음`, `작게`, `크게`, `가장 크게`)를 따르며 동시 재생 억제(`가장 크게` 1건 상한), 창 열림 시 감쇠, 타 플레이어 효과 상한(`크게` 이하)과 뷰포트 컬링을 지킨다.
- **캐스팅 비차단 및 결과 선암시 금지**: 찌 던짐·자동 재캐스트를 막는 별도 연출 단계를 두지 않으며, 서버 확정 결과 효과는 응답 수신 후에만 재생한다. 효과 없이도 화면·로그 정보는 동일해야 한다.

## 3. Canvas 2D 픽셀 VFX 규율

- **정수 좌표 스냅**: 모든 스프라이트, 파티클, 판정 글자, 진동 오프셋은 `Math.round` 또는 `Math.floor`로 정수 픽셀에 스냅한다.
- **보간 비활성화**: 메인 캔버스와 오프스크린 버퍼 생성·리사이즈 직후 `ctx.imageSmoothingEnabled = false`를 명시 유지한다.
- **계단식 `pixelGlow`**: 연속 `shadowBlur` 대신 픽셀 격자 단차와 제한된 불투명도 단계로 발광을 표현하고, 스프라이트 원화는 이진 알파 규칙을 지킨다.
- **뷰포트 공간 해싱과 `wrapX` 이음매 무결성**: 가시 영역 밖 갱신·그리기를 배제하고 객체 수 상한을 고정하며, 순환 바다 월드 `wrapX` 경계를 걸치는 배·어군·찌·물고기·파티클이 끊기지 않게 양쪽 경계를 정규화해 그린다.

## 4. 결정적 검증 절차

1. 렌더러·VFX 업데이트 함수는 `now`/`dt`, 시드 PRNG, 상태 스냅샷을 주입받아 단위 테스트로 정수 스냅, 객체 상한, `wrapX` 경계, 홀드 시간 불변을 검증한다:
   ```bash
   pnpm exec vitest run src/game/rendering/ src/game/runtime/
   pnpm run lint
   npx tsc -b
   ```
2. 실제 브라우저(또는 헤드리스 Chromium)에서 핵심 상태별 렌더링 스크린샷을 확인해 픽셀 선명도, 층 순서, 콘솔 오류 0건을 검증한다.
