# tools 영역

개발과 운영에 쓰는 명령줄 도구, 생성기, 설정 데이터를 맡는 영역이다. 이 영역의 코드는 제품 번들과 게임 서버에 들어가지 않는다.

## 책임

- 밸런스 측정 모델과 보고서(`pnpm balance`).
- 플레이 흐름 시뮬레이션(`pnpm balance:flow`). 명령은 `transition`(해역 전환), `days`(해역별 누적 실질 낚시 시간과 하루 8시간 기준 환산 일수), `opening`(최초 10분), `exception`(예외 흐름), `ev`(방치 EV), `gates`(게이트 네 가지와 전환 시간의 목표 판정), `dist`(시드를 고정한 몬테카를로 분포. 중앙값, p10, p90을 내고 `--seed`, `--trials`, `--bounty`, `--big-marks`(월척 종수 목표별 도달 분포), `--reward-unit`(구역 또는 해역 단위 업적 보상), `--counter-bonus`를 받는다), `travel`(가방이 찰 때마다 팔고 돌아오는 판매 왕복이 낚시 시간에 견주어 얼마나 되는지를 해역별로 잰다. 관측 전용이고 다른 명령의 시간에 넣지 않는다), `effects`(요리·보너스 효과를 넣었을 때 해역별 방치 수입 변화, 시드를 고정한 몬테카를로 도감 완성 시간, 기운 공급을 낸다. 효과는 입질 대기 단축 %, 희귀 이상 가중 %, 영웅 이상 가중 %, 전설 가중 %(세 등급 가중은 등급마다 합산한다), 돌연변이 가중치 %, 크기 %, 판매가 %( `--sell`), 이동 속도 %, 네임드 조우 가중치 %, 구역 한정(`--zone`), 유물 보유(`--artifacts`), 유물 배율(`--artifact-boost`)을 옵션으로 받고, 재료 등급 단위(`--units`. 등급별 기운 공급을 한 점수로 합치는 계산용 단위이고, 기본값은 일반 1, 희귀 5, 영웅 25, 전설 125다. 제품 규칙에는 기운 사이의 환산 비율이 없으며, 이 단위는 도구 출력에서만 쓴다), 방치 또는 수동 기준, 진입 레벨에 더할 낚싯대 레벨(`--margin`, -4부터. 음수면 앞 해역 대비 조기 진입 비교를 더한다)을 고를 수 있다. 축은 방치, 수동 GOOD, 수동 PERFECT다. 효과는 제품 규칙과 같은 경로로 적용하고, 네임드 조우는 그 구역에 의뢰가 있고 출현 해역이 맞을 때만 낸다. 효과를 받는 등급의 캐치 비율과 영웅, 전설 도감 완성 시간도 낸다. 이동 효과를 비교하려고 `travel`의 판매 왕복을 넣은 골드 변화를 별도 열로 낸다. 이 열이 판매 왕복을 시간에 넣는 유일한 예외이고, 다른 열과 다른 명령의 시간에는 넣지 않는다), `window`(등급 미끼 하나의 30분 창을 수동 기준으로 잰다. 창 안 등급별 기대 캐치 수, 골드 증가, 같은 시드로 짝지어 비교한 등급 도감 단축을 낸다), `recipes`(레시피마다 재료로 쓴 물고기의 판매 손실과 효과 지속 동안의 수입 증가를 견준 순손익, 그리고 집 기운 얻기 공급을 낸다. 집 기운 얻기 공급은 가장 앞선 해역보다 앞 해역에서 낚은 개체 가운데 가방 한도 안에 남은 것을 해역 기본 선택(요리 명세 3.3)대로 기운으로 바꾼 등급별 개수다. 가장 앞선 해역 어종의 공급은 0으로 드러낸다. 레시피와 효과 값은 게임 콘텐츠에서 불러오고 도구에 다시 적지 않는다. `recipes`와 `window`는 `--cost`(레시피 id별 기운 수량 덮어쓰기)를 받아 콘텐츠 값은 그대로 두고 측정 입력만 바꾼다. `window`에서는 고른 레시피의 재료 비용을 그 레시피의 효과와 슬롯 지속으로 `recipes` 순손익과 같은 기준으로 재고, 재료 모으기는 `--axis`를 주면 그 방식, 아니면 방치다. `recipes`의 집 기운 얻기 공급은 `--manual-share`(수동 낚시 비율, 주면 공급의 낚시 방식은 `--axis`가 아니라 이 비율로 정한다), `--visit-hours`(집에 들러 가방을 기운으로 바꾸고 비우는 간격, 0.25시간 이상), `--rod-offset`(공급 낚싯대 레벨, 해역 진입 레벨 기준)을 받는다. 옵션을 주지 않으면 출력은 옵션이 없던 때와 같다. 가방 한도를 넣는 유일한 명령이다)이다. `transition`, `days`, `gates`는 도시락 레시피(`--recipe`), 의뢰 수행(`--bounty`), 해역·구역 단위 업적 보상(`--reward`, `--reward-unit`), 카운터 임계점 연동 보너스(`--counter-bonus`)를 옵션으로 받아 관측 값을 따로 낸다. 도시락 효과는 방치 캐치에만 걸고 미끼는 받지 않는다. 기준 값(옵션 없음)과 `gates`의 종료 코드 판정은 옵션과 무관하게 요리·관측 보너스 없이 잰 값으로 한다. 모든 명령의 시간은 실질 낚시 시간이다. 이동, 판매, 접속해 있어도 낚지 못하는 시간, 가방 한도로 수입이 멈추는 경우는 넣지 않는다. 전환 모델은 다음 해역이 요구하는 배 단계에 닿을 때까지만 배를 산다. 가공 플랜트선은 여는 해역이 없어 전환 모델에 구매가 잡히지 않는다. 명령을 생략하면 `gates`, `dist`, `travel`, `effects`, `window`, `recipes`를 뺀 다섯 가지를 낸다.
- 레이아웃 폭 검사(`pnpm layout:check`). 실제 브라우저(설치된 Chrome을 헤드리스로 띄워 DevTools 프로토콜로 조종한다. 새 패키지를 들이지 않는다)로 앱을 열고, 뷰포트 폭 목록을 차례로 바꿔 가며 요소의 위치와 크기를 재서 판정한다. 검사 대상은 PC 레이아웃이다.
  - 대상 앱: 도구가 개발 서버를 직접 띄우고 끝나면 종료한다. 이미 떠 있는 서버나 다른 주소를 받는 옵션은 두지 않는다. 앱은 서버에 쓰지 않는 로컬 게스트 모드로만 연다. 로컬 게스트 모드가 아니면 검사하지 않고 오류로 끝난다.
  - 폭 목록: PC 레이아웃의 지원 크기(1280, 1920), 레이아웃 판정 경계, PC 헤더의 단계 경계 바로 아래와 위, 그 사이의 중간 폭이다. 경계에서 나오는 폭은 제품 코드의 정의에서 계산하고 도구에 숫자로 다시 적지 않는다.
  - 상태: 새 게스트의 초기 값과 자원 바의 가장 긴 값 두 가지다. 가장 긴 값은 그 폭의 헤더 단계가 쓰는 숫자 표기에서 글자 수가 가장 많은 값이다.
  - 판정 항목: 스테이지와 사이드바가 가로로 뷰포트 안에 있는지, 헤더의 자원 바와 메뉴 버튼이 겹치지 않고 스테이지 안에 있는지, 두 틀 사이 간격이 그 단계의 헤더 행 바깥 여백보다 좁지 않은지(1px 오차), 메뉴 버튼의 세로 중심이 자원 바의 세로 중심과 2px 이내인지, 헤더 안 글자가 잘리지 않는지, 스테이지 폭에 맞는 헤더 단계가 나오는지다.
  - 관측: 스테이지 안에서 누를 수 있는 요소끼리의 겹침은 보고만 하고 실패로 치지 않는다.
  - 종료: 위반이 있으면 0이 아닌 종료 코드로 끝난다. Chrome은 환경변수 `CHROME_PATH`나 통상 설치 경로에서 찾고, 찾지 못하면 건너뛰지 않고 오류로 끝난다. 정상 종료, 오류, 중단 신호(SIGINT, SIGTERM) 어느 경우에도 도구가 띄운 Chrome과 개발 서버를 종료한다.
  - 옵션: `--json`은 기계가 읽는 결과를 낸다.
- 우편 보내기 명령(`pnpm mail:send`). 관리자 대시보드의 보내기와 같은 서버 데이터 모듈을 쓴다.
- 지형과 지역 마스크 생성기(`build-land.mjs`, `mask-from-earth.mjs`, `view-mask.mjs`)와 그 설정(`tools/configs/*.json`).
- 스프라이트 생성기와 PNG 가져오기(`tools/sprite-draft/**`), 스프라이트 에디터(`tools/sprite-editor/index.html`).
- 링크 미리보기 대표 그림의 원본(`tools/og-image/og.html`)과 파비콘 생성기(`tools/generate-favicon.ts`).
- Supabase 형식 DB 덤프를 빈 Postgres로 옮기는 스크립트(`tools/db-import/**`).

## 소유 경로

이 저장소 기준이다.

- `tools/**`

## 제공하는 인터페이스

이 영역의 모듈을 import하는 다른 영역은 없다. 생성기의 결과 파일이 다른 영역과의 계약이다.

| 생성기 | 결과 파일 | 결과 파일의 소유 영역 |
|---|---|---|
| `tools/sprite-draft/generate-fish-shapes.ts` | `src/game/content/sprites/fishShapes.generated.ts` | game |
| `tools/sprite-draft/import-png.ts <대상 종류>` | 대상 종류별 `src/game/content/sprites/<대상 종류>Sprites.generated.ts`(물고기, 요리, 미끼) | game |
| `tools/sprite-draft/boats/generate-boats.ts` | `src/game/content/sprites/boatSprites.generated.ts` | game |
| `tools/sprite-draft/boats/generate-gear.ts` | `src/game/content/sprites/gearSprites.generated.ts` | game |
| `tools/sprite-editor/build-targets.ts` | 에디터용 대상 정의 `tools/sprite-editor/targets.generated.js` | tools |
| `tools/mask-from-earth.mjs` | `src/game/world/regions/generated/*.mask.ts` | game |
| `tools/build-land.mjs` | 렌더용 지형 링 배열 JSON(`src/game/world/geo/land-*.geo.json`) | game |
| `tools/generate-favicon.ts` | 파비콘 자산(`public/favicon.svg`, `public/favicon.ico`, `public/apple-touch-icon.png`) | public |

- 결과 파일은 각 대상 영역(`game`, `public`)이 소유한다. 생성기를 변경해 산출물이 달라지면 해당 결과 파일도 생성 명령으로 함께 갱신한다.
- 결과 파일의 생성 명령은 각 결과 파일 맨 위의 주석에 있다. 지형 JSON은 `build-land.mjs` 머리 주석의 사용법을 따른다.

## 사용하는 인터페이스

| 대상 | 소유 영역 | 쓰는 곳 |
|---|---|---|
| `src/game/content/**`(`fish`, `spots`, `boats`, `baits`, `bounties`, `rarity`, `sprites`) | game | 밸런스 모델, 스프라이트 생성기 |
| `src/game/rules/**`(`logic`, `balance`, `stats`, `time`, `power`) | game | 밸런스 모델 |
| `src/game/rendering/pixel/fishArt/v1Shapes` | game | `generate-fish-shapes.ts` |
| `src/features/admin/model/balanceReport.ts` | client | `balance-report.ts`, `balance/reportMetrics.ts` |
| `api/_db/client.ts`(`createDatabase`), `api/_data/mailbox.ts`(`deliverMail`, `parseMailRequest`, `planMail`) | server | `mail-send.ts` |
| 번호 SQL 마이그레이션(`supabase/migrations/**`). 경로는 환경 변수 `MIGRATIONS_DIR`로 받는다 | server | `db-import/import.sh` |
| `src/shared/lib/color` | 영역 밖 | `generate-fish-shapes.ts` |

## 의존 방향

- 이 영역은 다른 영역을 import할 수 있고, 다른 영역은 이 영역을 import하지 않는다.
- 자동 경계 검사의 대상이 아니다. 경계 테스트는 `src` 아래만 읽는다.

## 따르는 원칙 문서와 명세

- `BALANCE.md`, `SPRITES.md`
- `balance-metrics.md`(밸런스 측정 명령)

## 미확인

- ⬜ 미확인: `db-import/import.sh`가 운영 절차에서 지금도 쓰이는지. 스크립트는 Supabase 덤프를 기준으로 쓰여 있다.
- ⬜ 미확인: `view-mask.mjs`의 용도. 코드는 마스크 파일의 행과 열 범위를 잘라 읽는다.
