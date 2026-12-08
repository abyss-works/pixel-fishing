# client 영역

브라우저 화면과 사용자 기능을 맡는 영역이다. 표현 계층(Layout, UI, View), 기능 계층, 공통 런타임 기반이 여기에 속한다. 다른 영역의 계약을 소비하는 최상위 소비자다.

## 책임

- 표현 계층: 사용자가 보는 화면을 구성하고 동작을 기능에 전달한다. Layout은 공통 껍데기와 주요 영역을 배치하고, UI는 재사용 표현 요소와 순수 표현 보조 기능을 제공하며, View는 Layout, UI, 기능 결과, 오버레이를 조합해 화면과 사용자 흐름을 만든다. React Canvas 호스트도 표현 계층에 둔다.
- 기능 계층: 사용자 가치에 속한 데이터의 조회, 변경, 검증, 계산과 선택자, 파생 모델(`model`), 데이터 흐름과 상태 연결을 조율하는 서비스와 훅(`service`). 화면 JSX와 스타일은 두지 않는다.
- 공통 런타임 기반: 전역 Query Provider와 오류 분류, 처리.
- 관리자 대시보드 화면(`src/presentation/views/admin`, `src/features/admin`).

## 소유 경로

이 저장소 기준이다.

- `src/presentation/**`
- `src/features/**`
- `src/core/**`

- `src/presentation`의 하위 분류는 `layouts`, `ui`, `views`이고, `src/features/<기능>`의 하위 분류는 `model`, `service`다. 경계 테스트가 이 분류를 고정한다.
- `src` 루트의 진입과 조립 파일(`App.tsx`, `main.tsx`, `boot.tsx`, `admin.tsx`, `index.css`, `version.ts`, `buildId.ts`)은 이 영역의 소유가 아니다.

## 제공하는 인터페이스

| 대상 | 내용 | 쓰는 영역 |
|---|---|---|
| `src/core/errors.ts` | 오류 분류와 처리 | server(`src/platform/adapters`의 일부 어댑터. 경계 테스트의 교차 계층 예외 목록에 개별 경로로 올라 있다) |
| `src/features/admin/model/balanceReport.ts` | `buildBalanceReport`, `DELTA_AXES`, `EV_AXES` | tools(`tools/balance-report.ts`, `tools/balance/reportMetrics.ts`) |

## 사용하는 인터페이스

| 대상 | 소유 영역 | 쓰는 곳 |
|---|---|---|
| `src/platform/api`(`index.ts`, `types.ts`와 하위 모듈) | server | `src/features`. 표현 계층은 테스트 파일만 직접 import한다 |
| `src/platform/observability.ts` | server | `src/core/errors.ts`, `src/features` |
| `src/game/**`(규칙, 콘텐츠, 세계, 렌더링, 런타임) | game | `src/features`, `src/presentation` |
| `src/shared/lib/**` | 영역 밖 | `src/features`, `src/presentation` |
| `src/version.ts`, `src/buildId.ts` | 영역 밖(`src` 루트) | 경계 테스트의 교차 계층 예외 목록에 있는 파일만 |

## 의존 방향

경계 테스트(`src/platform/api/boundary.test.ts`)가 검사하는 허용 import는 다음과 같다. 이 밖의 import는 교차 계층 예외 목록에 있는 것만 허용한다.

| 계층 | import할 수 있는 계층 |
|---|---|
| `src/core` | `core`, `platform` |
| `src/features` | `features`, `game`, `platform`, `shared` |
| `src/presentation` | `features`, `game`, `presentation`, `shared` |

- 표현 계층은 플랫폼 구현을 직접 부르지 않는다. 데이터 접근은 기능 서비스를 거친다.
- React Query는 `src/core`와 기능의 `service`에서만 직접 쓴다.
- 화면 크기에 따른 차이는 같은 컴포넌트의 배치와 크기 변형으로 먼저 풀고, 그렇게 풀 수 없는 부분만 모바일 전용 표현을 둔다. 모바일 전용 표현도 PC와 같은 기능 서비스를 거친다.

## 화면 용어

화면 구성 요소는 `UI-UX.md`의 "화면 구성 용어" 표에 있는 용어로 부른다. 같은 대상을 다른 말로 부르지 않고, 새 말을 만들지 않는다. 통용되는 기술 용어나 컴포넌트 이름이 있으면 그것을 쓴다.

## 따르는 원칙 문서와 명세

- `DESIGN.md`, `UI-UX.md`, `SPRITES.md`(스프라이트 표현), `LORE.md`(화면 문구의 게임 용어)
- `ui-system.md`, `mobile.md`, `settings.md`, `devtools.md`, `writing-voice.md`

## 검증

- 화면을 변경하면 실제 앱 화면에서 레이아웃과 상호작용을 확인하고 점검 대상 화면과 상태를 기록한다.
- UI 일관성에 관한 결정은 공용 컴포넌트, 원칙 문서 규칙, 가능하면 UI 가드 테스트(`uiGuard.test.ts`)로 함께 고정한다.

## 미확인

- 없음
