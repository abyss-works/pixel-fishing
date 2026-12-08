# game 영역

게임 규칙, 세계 모델, 공통 콘텐츠, 픽셀 렌더링, 게임 런타임을 맡는 영역이다. 이 영역의 코드는 React와 앱 프레임워크에 의존하지 않는다.

## 책임

- 게임 규칙과 판정. 판정 결과를 돌려주는 함수로 노출하고, 규칙의 매개변수(유효 기간, 경계 시각, 배수 등)는 규칙 모듈 안에서 정한다.
- 어종, 미끼, 배, 지역, 의뢰, 네임드, 옷장(옷·모자·코스튬), 패치 노트 같은 공통 콘텐츠와 그 밸런스 값.
- 세계 모델(지역, 거점, 지형 마스크, 어군)과 필드 뷰 계산.
- Canvas에 그리는 절차적 픽셀 그래픽과 스프라이트 데이터.
- 프레임 루프와 입력에 따른 게임 전이를 소유하는 게임 런타임.
- 서버와 클라이언트가 함께 쓰는 게임 계약(행동 유니온, 게임 상태, 거부 사유, 실시간 메시지 타입)과 서버 요청의 런타임 화이트리스트(행동 스키마).

## 소유 경로

이 저장소 기준이다.

- `src/game/**`

하위 분류는 `content`, `rendering`, `rules`, `runtime`, `world`다. 이 분류는 자동 경계 검사가 고정한다.

생성기가 만든 파일도 이 영역이 소유한다. 손으로 고치지 않고, 생성기 실행 결과로만 바꾼다.

- `src/game/content/sprites/*.generated.ts`
- `src/game/world/regions/generated/*.mask.ts`
- `src/game/world/geo/land-*.geo.json`

생성기는 tools 영역이 소유한다. 생성기 변경이 결과 파일을 바꾸면 이 영역이 결과를 다시 만든다.

## 제공하는 인터페이스

| 대상 | 내용 | 쓰는 영역 |
|---|---|---|
| `src/game/rules/actions.ts` | `GameAction` 유니온(옷장 `wearOutfit`·`buyOutfit`·`changeClothes`·`wearHat`·`buyHat`과 코스튬 `wearCostume { costume: string \| null }`, `buyCostume`은 두지 않는다), `ActionResult`, `StatePatch`, `applyPatch` | server, client |
| `src/game/rules/logic.ts` | `GameState`와 상태 계산 | server, client |
| `src/game/rules/rules.ts` | `RejectReason`과 판정 규칙 | server, client |
| `src/game/rules/actionSchema.ts` | `parseAction`, `ACTION_SCHEMA_TYPES`. zod 기반 런타임 검증이다. 서버와 테스트만 import하고 클라이언트 번들에는 넣지 않는다. `GameAction`과 키 집합이 같아야 하며 계약 테스트가 검사한다 | server |
| `src/game/rules/live.ts` | 실시간 채널의 `ServerMessage`, `ChatLine`, `Presence`와 관련 규칙 | server, client |
| `src/game/rules/guild.ts` | 길드 역할, 가입 방식, 보너스, 항해일지 종류와 규칙 | server, client |
| `src/game/rules/` 기타 | `time`, `pity`, `away`, `fortune`(`totalLuckMultOf`), `effects`, `cooking`, `bountyRows`, `challenge`, `pacing`, `stats`, `nickname`, `debug`, `balance`, `balanceEv` 규칙 | server, client, tools |
| `src/game/content/**` | 콘텐츠 데이터와 타입(예: `BountyKind`, `potions.ts`, `itemCatalog.ts`) | server, client, tools |
| `src/game/rendering/pixel/fishArt/**` | 물고기 픽셀 그림 | client, server(`src/platform`), tools |
| `src/game/world/**`, `src/game/runtime/**` | 세계 모델, 필드 엔진, 이동 패드, 여객선 빠른 이동 전환 | client |

- 서버(`api/`)는 Node 순수 ESM으로 이 영역의 파일을 직접 불러온다. `src/game/rules`와 `src/game/content`의 상대 import는 `.js` 확장자를 쓰고, 경계 테스트가 검사한다.
- `actions.ts`의 `GameAction`에 행동을 더하면 `actionSchema.ts`에도 스키마를 더한다. 옷장 코스튬은 `wearCostume` 하나만 두고 `ACTION_TYPE_MAP`·`ACTION_TYPES`에 함께 넣는다.

## 사용하는 인터페이스

- `src/shared/lib/**`의 순수 함수. 이 영역이 import할 수 있는 다른 계층은 이것뿐이다.

## 의존 방향

- 허용: `src/game` 안, `src/shared`.
- 금지: React, `src/features`, `src/platform`, `src/presentation`, `src/core`, `api/`.
- 자동 경계 검사는 경계 테스트(`src/platform/api/boundary.test.ts`)가 한다. 테스트 파일은 검사에서 빠진다. `src/game/world/world.test.ts`는 표현 계층의 지도 좌표 모듈을 import한다.

## 따르는 원칙 문서와 명세

- `BALANCE.md`, `LORE.md`, `SPRITES.md`
- `game.md`, `save-schema.md`(`GameState`), `fortune.md`, `realtime.md`(실시간 메시지), `zones.md`, `zone-tree.md`, `region-design.md`, `rarity-design.md`, `price-ladder.md`, `bounty-hunting.md`, `guild.md`

## 미확인

- ⬜ 미확인: 변경 단위별로 참조해야 하는 세부 명세 조합은 각 기능·규칙 변경 범위에 따라 정한다.
