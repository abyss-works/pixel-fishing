# UI 시스템 — 공용 컴포넌트 카탈로그 · 조합 규칙 · 자동 가드

> 계층 규칙(`ARCHITECTURE.md` "구성 요소")의
> 표현 계층 안에서 UI 요소를 어떻게 만들고 쓰는지 정한다. 색, 서체, 그림자 같은 토큰 값은 구현(`index.css`·`ui/*`)이 정본이며, 전역 타이포그래피 사다리는 1절이 정한다.
> 여백 단계, 창 폭 단계, 긴 목록 줄 수는 2절이 정한다.

## 1. 층

```
토큰(index.css: 색·서체·pf-frame/pf-btn/pf-accent 같은 기본 클래스)
  └ 공용 UI(presentation/ui) — 이 층만 기본 클래스와 날것의 button·input을 직접 쓴다
      └ 화면(presentation/views·layouts) — 공용 UI를 조합한다. 한 번만 쓰는 조각은 화면 파일 안 지역 컴포넌트로 만든다
```

- 공용 UI는 게임 규칙·기능을 모른다(값과 콜백만 받는다). 게임 전용 표현(스프라이트·개체 줄·HUD)은
  `ui/fish`·`ui/hud`에 두되 같은 규칙을 따른다.
- **전역 타이포그래피 7단 정수 픽셀 사다리**: `12px`(`xs`, 최소 보조·배지), `13px`(`sm`, 소형 버튼·탭), `14px`(`base`, 기본 본문), `15px`(`md`, 소제목·표준 버튼), `16px`(`lg`, 섹션 제목·오목 상자 제목), `18px`(`xl`, 창 제목·탭 제목), `22px`(`2xl`, 핵심 판정·히어로) 7단계만 사용한다. `11px` 이하(`text-2xs`, 임의 `1-11px`, 소형 `rem`/`em`)는 금지한다.

## 2. 규칙

1. **화면은 기본 요소를 직접 구현하지 않는다.** 틀은 `Frame`(제목 있는 박스는 `Panel`), 오목한 구역은 `Inset`, 버튼은
   `Button`·`IconButton`·`ToggleChip`(다른 페이지 링크는 `LinkButton`), 입력은 `TextInput`·`TextArea`·`Select`·
   `Slider`·`NumberStepper`, 이름표가 붙는 입력은 `Field`로 감싼다. 하나 고르는 목록은 `SelectList`, 진행 막대는 `ProgressMeter`·`SegmentedStepBar`, 빈 안내는 `EmptyState`다. `PillButton`은 관리자·개발 도구 전용이며 게임 화면에서는 쓰지 않는다.
   또한 게임 화면은 `rounded-*`(지도 틀·툴팁 버블·원형 이동 패드·구글 버튼 예외 제외), 완료·잠금 카드 `opacity` 흐림, 인라인 inset 그림자·clip-path, 임의 16진 색상 클래스, 직접 `1px` 구분선, 네이티브 `title` 속성, 문구 내 `[·—–]`를 쓰지 않는다.
   - **절대 테두리·베벨 두께 3계층(외곽 `border` + 내측 `inset bevel`)**:
     - **Tier 0 (`0px` 외곽 / `1px` 단면 구분선)**: `16px` 이하 점·색 견본·소형 배지, 이미 테두리가 있는 `Inset` 내부 중첩 구역(`Inset borderless`), 유령·아이콘·텍스트 동작, 표·목록 내부 구분선(`border-*-2` 금지).
     - **Tier 1 (`1px` 평면 · `0px` 베벨)**: 높이 `26px` 이하 또는 폭 `28px` 이하 소형 요소(`ToggleChip`, `HudChip`, `HelpHint`, `ArrowButton`, `Badge`, `NoteTag`), 단일 `28px` 고정 높이 인라인 보상 칩(`RewardChip`), `12px` 이하 슬림 게이지 트랙(`ProgressMeter`, `SegmentedStepBar`, `BagMeter`, `PowerMeter`), 툴팁 말풍선.
     - **Tier 2 (`1px` 테두리 + `1px` 베벨)**: 높이 `28px` 이상이고 폭 `29px` 이상인 표준 버튼·입력 칸·카드·창 틀(`Button`, `Frame`, `Inset`, `SlotCell`, `MenuCard`, `ListRow`, `Modal`).
     - **예외**: `:focus-visible` `2px` 포커스 외곽선과 `.pf-tabbar button.active` `2px` 하단 밑줄.
   - **거점 메뉴(`BaseMenu`)와 물음표 도움말(`HelpHint`)**: `BaseMenu`의 구역 묶음은 오목 `Inset`으로 두고 내부 `MenuCard`만 볼록 버튼으로 둔다. `HelpHint`는 원형이 아니라 작은 노치 정사각형(`NOTCH_SM`)으로 그린다.
2. **한 번만 쓰는 UI는 화면 파일 안에서 만든다.** 지역 함수 컴포넌트로 두며, 공용 UI 폴더로 올릴
   의무가 없다. 허용되는 것은 둘 곳뿐이다 — 안쪽은 공용 UI와 배치용 `div`·`span`(여백·정렬
   클래스)으로만 조합하고, 1번 규칙과 자동 가드는 지역 컴포넌트에도 똑같이 적용된다. 이름은 그 화면에서
   하는 일을 말한다.
3. **두 번째 사용처가 생기면 공용 UI로 올린다.** 같은 이름의 지역 컴포넌트가 두 화면 이상에 생기면
   자동 가드가 실패한다. 올릴 때는 마크업을 그대로 옮긴다.
4. **브라우저 기본 대화상자(`confirm`·`prompt`·`alert`)는 쓰지 않는다.** 확인·입력·알림은 `useDialogs`
   (`ConfirmDialog`·`InputDialog`·`NoticeDialog`)를 쓴다. 답을 Promise로 돌려주므로 호출 흐름을 그대로 둔다.
   클립보드가 막혔을 때의 대안은 알림 창의 읽기 전용 값 칸이다.
5. **제목 위계** — 탭·페이지 본문 맨 위 제목은 `PageTitle`, 그 안을 나누는 구역은 `SectionTitle`, 구역 안 묶음의
   이름은 `Subheading`이다. 창·상자의 제목은 그 틀(`Panel`·`ModalCard`의 `title`)이 맡는다.
   역할별 크기 위계는 `Panel`·`ModalCard`·`PageTitle`(`18px`) > `SectionTitle`·`Inset` 제목(`16px`) > `Subheading`(`15px`) > 기본 본문(`14px`) 순으로 고정한다.
6. **그림 기호는 픽셀 아이콘이다.** 화살표·더하기·빼기 같은 기호를 글자(`▸`·`+`)로 쓰지 않고 `PixelIcon` 글리프로 그린다.
   새 기호가 필요하면 글리프를 추가한다. 별도의 아이콘 구현을 두지 않는다.
7. **입력 상자는 같은 바탕을 쓴다.** `TextInput`·`TextArea`·`Select`·`NumberStepper`·`Accordion`의 상자 바탕과 포커스 테두리는
   공용 UI 내부 스타일(`fieldStyle`) 하나에서 온다.
8. **캔버스 위 HUD 표면은 `pf-glass`다.** 자원 바·HUD 알약·흔적 카드처럼 캔버스 위에 뜨는 반투명 바탕은 이 토큰 클래스를
   쓰고, 작은 값 표시는 `HudChip`으로 그린다. 같은 값을 유틸 조합으로 다시 쓰지 않는다. 늘 떠 있는 큰 글줄 상자(메시지 창)는
   마우스를 올렸을 때만 바탕을 보이는 `pf-glass-hover`를, 스크롤 막대는 마우스를 올렸을 때만 보이는 흰 막대 `pf-scroll-hud`를 쓴다.
9. **화면 모습을 바꾸지 않는 리팩터링은 클래스 집합으로 확인한다.** 바꾸기 전후 presentation 소스의
   클래스 이름 집합이 같으면 Tailwind가 만드는 스타일이 같다.
10. **여백 단계** — 여백은 4, 8, 12, 16px 단계만 쓴다. 묶음 안 8, 구역 사이 12, 패널 안쪽 16(제목 쪽 12), 오목한 칸 안쪽 12, 표 칸 좌우 8이다.
11. **스테이지 모달의 폭과 높이** — 폭은 세 단계다. 기본 400px은 확인 창과 정보 하나를 보이는 창, 중간 680px은 목록이나 탭이 있는 창, 넓은 920px은
    카드 격자나 넓은 표가 있어야 하는 창에 쓴다. 스테이지가 그보다 좁으면 좌우 16px 여백을 남기고 줄어든다. 탭이 있는 창의 고정 높이와 탭이 없는 창의
    최대 높이는 스테이지 높이에서 위아래로 좌우와 같은 여백을 뺀 값을 넘지 않는다. 값을 입력하고 확정하는 작은 창은 기본 폭을 쓴다.
    목록형 시설(낚싯대 강화, 조선소, 상점)은 넓은 폭을 쓰고 한 열은 약 430px이다.
12. **긴 목록** — 순위처럼 긴 목록은 표 헤더와 다섯 줄 높이까지 보인다.
13. **창 계층(`WindowLayer`)** — `Modal`과 `useDialogs`는 `'stage' | 'app' | 'devtools'` 세 계층으로 나뉜다. 게임 스테이지·플레이 흐름과 메뉴 줄 창은 `'stage'`(스테이지 영역 안), 사이드바 탭 등 스테이지 바깥 메뉴에서 여는 모든 창(가방 탭의 기운 얻기·자동 잠금, 도감·유물 상세, 설정, 계정 창 등)과 복구 불가 차단기는 `'app'`(화면 전체), 개발 도구 대화상자는 `'devtools'`(`--z-devtools`, `body` 최상위 포털) 계층을 쓴다. `FloatingToastLayer`는 `GameStageLayout` 내부 스테이지 토스트 층(스테이지 창 위, 탭 메뉴·앱 창·시스템 차단기 아래)에 놓인다. 사이드바 바깥 메뉴에서 여는 창의 `'app'` 계층 사용과 층 토큰 순서는 `layerOrder.test.ts` 정방향 가드로 고정한다.
14. **가로 스크롤 화살표·필터 토글·색 중첩 금지** — 가로 스크롤 줄(`ScrollRow`)은 실제로 넘침이 있을 때만 좌우 화살표를 조건부 렌더링하며 `.inline-flex`/`.hidden` 충돌로 빈 화살표를 남기지 않는다. 토글 칩(`ToggleChip`)과 필터·채널 전환 버튼은 상태 전환 시 아이콘 추가·제거로 폭이나 배치가 흔들리는 레이아웃 시프트를 금지하며 체크 표시 대신 테두리 색상과 표면·글자 대비로 선택 상태를 구분한다. 이미 시맨틱 강조 색(골드·하늘·경고·위험 등)이 적용된 효과·보너스·경고 텍스트에는 `HighlightRarityText` 키워드 강조를 중첩하지 않는다.
15. **영웅·돌연변이·네임드 전용 색상 토큰과 표식 체계** — 등급 4색(일반 `#b8c2cc`, 희귀 `#4fc3f7`, 영웅 `#ba68c8`, 전설 `#ffd54f`)과 특수(`#69f0ae`)는 유지하되, 영웅 보라(`#ba68c8`)는 영웅 등급 단독으로만 쓴다. 돌연변이는 전용 토큰(`--c-mutation: #f472b6`, 자홍 핑크)과 픽셀 반짝이·배지 표식으로, 네임드는 전용 토큰(`--c-named: #ff7a59`, 산호 적동)과 픽셀 표적·외곽선 표식으로 분리해 가방 물고기 목록, 잡기 결과 카드(`CatchCard`), 수배판 네임드·유물 카드, 도감·기록 표식, 플로팅 토스트(`FloatingToastLayer` 8종 톤 중 `named`·`mutation`), 인라인 키워드 강조(`HighlightRarityText`)에 일관 적용한다.
16. **단일 키 스코프 ESC 스택과 `<kbd>` 힌트** — 모든 팝오버·툴팁·메뉴 줄·다이얼로그·시트·모달·거점 출구는 개별 `window` 키 리스너 우회(`GameMenu` 직접 리스너 등)를 두지 않고 단일 키 스코프 우선순위 스택(`UI-UX.md` 단축키 절)으로 통합해 ESC 1회당 최상단 대상 1개만 닫는다. 키 누름 유지(`e.repeat`)·입력 포커스·`closable=false` 차단 시 하위 계층 전파를 막으며, PC 단축키 힌트 키캡은 `<kbd>` 표기 규칙을 따른다.
17. **고정 그림 칸(`SpriteSlot`)** — 칩·목록 행·카드 헤더에 넣는 모든 픽셀 캔버스·스프라이트·아이콘은 고정 외곽 치수와 `shrink-0`·`overflow-hidden`을 가진 공용 `SpriteSlot`에 담는다. 인라인 보상·목록 기본 슬롯은 `24×20`, 배 스킨 슬롯은 `32×20` 규격을 쓰며, 모든 프리셋은 `SPRITES.md` 정수 배율만 허용하고 비정수 CSS 강제 축소를 금지한다. 원화나 카탈로그 항목이 없더라도 같은 치수의 기본 픽셀 아이콘 폴백을 그려 행 높이와 열 시작선 흔들림을 막는다.
18. **공용 보상 칩(`RewardChip`·`RewardChipList`)** — 우편함·이벤트 결과·업적·수배판·관리자 표 등 보상·첨부 품목을 인라인 칩으로 보이는 모든 화면은 화폐(골드·명성), 스택 아이템, 외형(모자·의상·전신 코스튬·배 스킨)을 단일 `28px` 고정 높이 노치 칩 `RewardChip`(묶음은 `RewardChipList`)으로 통일하고, 개별 낱개 보상 배지의 외부 직접 사용을 금지한다. 인라인 칩 안에는 전신 캐릭터 캔버스를 직접 넣지 않고 `SpriteSlot` 안의 얼굴(`headOnly`, `24×20`)·상반신 아이콘·배 스킨(`32×20`) 프리셋으로 그리며, 호버·포커스 공용 툴팁(`TipCard`)에서 전신 미리보기와 상세 설명을 보인다.

## 3. 자동 가드 (`ui/uiGuard.test.ts`)

| 검사 | 실패 조건 |
|---|---|
| 기본 요소 직접 구현 | 화면에서 `pf-frame`·`pf-btn` 클래스, `<button`·`<input`·`<select`·`<textarea`·`<label` |
| 브라우저 기본 대화상자 | 화면 어디서든 `window.confirm/prompt/alert` (예외 없음) |
| 제목 태그 직접 사용 | 예외 목록 밖 파일에서 `<h1>`~`<h6>` |
| 지역 컴포넌트 중복 | 같은 이름의 지역 함수 컴포넌트가 화면 두 곳 이상 |
| 선택형 상세 패널 고정 높이 | 선택형 상세 패널·단계 전환 모달의 고정 높이 계약 누락 |
| 시맨틱 색 강조 중첩 | 시맨틱 강조 색이 이미 지정된 효과·보너스·경고 줄에 `HighlightRarityText` 중첩 |
| 스크롤 화살표·토글 상태 | `ScrollRow` 화살표 클래스 충돌 또는 `ToggleChip` 상태 전환 시 체크 아이콘 삽입·제거로 인한 레이아웃 시프트 |
| 스크롤·네이티브 툴팁·관리자 면제 금지 | 관리자 대시보드(`views/admin/`)를 포함한 모든 화면에서 `TableBox`·`SCROLL_Y` 우회 raw `overflow`·네이티브 `title` 속성 사용 |
| 인라인 보상 칩 우회 | `RewardChip`·`RewardChipList` 외부에서 개별 낱개 보상 배지를 직접 쓰거나 보상 필드를 인라인 조합 |
| 무슬롯·전신 칩 스프라이트·비정수 축소 | `SpriteSlot`(또는 허용 상세 히어로) 외부에서 스프라이트 프리미티브를 직접 호출하거나, 칩·목록 행에 전신 `PersonSprite` 또는 비정수 CSS 축소를 적용 |
| 카탈로그 영문 식별자 폴백 | 카탈로그 조회(`*ById`, `findStackableItem`, `resolve*`, `*_NAMES`) 뒤 널 병합(`??`) 또는 논리합 우변에 영문 식별자 변수를 폴백하거나 센티넬 퍼징 가드 테스트에서 원시 식별자가 출력됨 |
| 실렌더링 레이아웃 가드 | Chrome CDP 레이아웃 검사에서 복합 보상 형제 칩 높이 편차가 `0px`을 넘거나 오버플로 또는 가시 DOM 원시 슬러그가 발생 |
| 둥근 모서리 금지 | 지도 캔버스·툴팁·모바일 원패드·막대 차트 상단 예외 밖 표현 계층에서 `rounded-*` 클래스 사용 |
| 비표준 뷰포트 프리픽스 금지 | 표현 계층에서 `sm:`·`md:`·`lg:`·`xl:`·`2xl:` 또는 `@` 없는 `min-[...]:`·`max-[...]:` 뷰포트 브레이크포인트 프리픽스 사용 |
| 다중 버튼 행 전폭 버튼 금지 | 다중 버튼 행이나 `ButtonRow` 내부에 `<Button full>` 배치 |
| 특수 등급 색 오용 금지 | 등급 매핑 외 표현 계층에서 `text-special`·`bg-special`·`border-special` 클래스 사용 |
| 비동기 로딩 문구 폴백 금지 | 공용 `Skeleton` 대신 `<Note>`에 비동기 로딩 문구를 폴백 출력 |
| 원시 기호·임의 16진 색상 클래스 금지 | `PixelIcon`·시맨틱 토큰을 우회해 원시 `'↻'` 기호나 임의 16진 색상 Tailwind 클래스를 사용 |
| `12px` 미만 금지 | 표현 계층에서 `text-2xs`, 임의 `1-11px`, `12px` 미만에 해당하는 소형 `rem`·`em` 사용 |
| 타이포 사다리·제목 위계 단언 가드 | 전역 7단 타이포 사다리(`12/13/14/15/16/18/22px`) 토큰 값 또는 역할별 제목 크기 위계(`18px > 16px > 15px > 14px`) 불일치 |

예외 목록은 줄이기만 한다. 예외 파일에서 해당 사용이 없어지면 목록에서도 지워야 테스트가 통과한다. 관리자 화면도 별도 면제 없이 동일한 공용 스크롤·네이티브 `title`·확인 창 가드를 적용한다.

- 제목 태그 예외: 개발 도구 창 머리(끌기 손잡이 겸용), 지역 탭 로어 상자(고정 높이 상자 안 한 줄 제목).

## 4. 카탈로그

| 분류 | 공용 UI |
|---|---|
| 틀·배치 | `Frame` · `Panel`(Frame 조합) · `Inset`(표면을 파낸 오목한 칸, 밝기 deep·base·light, `border`, `borderless`) · `TitledCell`(섹션 제목 아래 오목한 칸이 남은 높이를 채우는 그리드 칸, 도감 상세·관리자 대시보드) · `KpiTile`(지표 한 칸) · `Divider`(가로·세로 구분선) · `TwoColumn`(2열 상세) · `CostBox`(확정 위 잔액 상자) · `HeroHeader`(큰 그림+이름+꼬리표) · `Gated`(흐림+이유 덮기) · `EmptyState`(빈 목록·오프라인 오목 안내) |
| 제목 | `PageTitle` · `SectionTitle` · `Subheading` |
| 이동 | `TabBar` · `SubTabs` · `SubTabsGrid` · `Accordion` · `CardCarousel` · `ScrollRow` |
| 조작 | `Button` · `LinkButton` · `TextLinkButton`(창 안에서 구역을 펼치는 작은 텍스트 링크) · `ExternalLink`(글줄 안의 문서 링크) · `GoogleButton`(구글 공식 브랜딩의 로그인·연결 버튼, 디자인 토큰을 쓰지 않음) · `ToggleChip` · `PillButton`(관리자·개발 도구 전용) · `IconButton` · `CloseButton` · `ArrowButton`(tone: plain·solid·edge) · `CheckToggle` · `ChoiceCard` · `SelectList` · `NumberStepper` · `TextInput` · `TextArea` · `Select` · `Slider` · `Field` |
| 정보 | `DataTable` · `StatCompare` · `CostLine` · `ProgressLadder` · `ProgressMeter` · `SegmentedStepBar` · `KeyValueRow` · `SlotGauge` · `SizeBar` · `PriceTag` · `Badge` · `RewardChip` · `RewardChipList` · `NoteTag` · `ColorSwatch` · `Note` · `HelpHint` · `PixelList` · `PixelIcon` · `GoogleLogo`(구글 공식 G 로고) |
| 오버레이 | `Modal` · `ModalCard` · `ConfirmDialog` · `InputDialog` · `NoticeDialog` · `FloatingToastLayer`(스테이지 토스트 층, 스테이지 창 위·탭 메뉴 아래 1줄 비차단 알림) · `useDialogs`(훅) |
| 팝오버(창 아님) | `Popover`(버튼에 붙어 뜨는 작은 칸. 제목 줄과 바탕 덮개가 없고 바깥 누르기와 Esc로 닫힌다. `UI-UX.md` 화면 깊이 규칙의 팝오버 예외) |
| 게임 표현 | `SpriteSlot`(고정 외곽 치수 픽셀 그림 칸) · `FishSprite` · `InstanceLine` · `RarityTag` · `GearSprite` · `BoatSprite` · `SpriteCanvas` · HUD(`CatchCard`·`MessageLog`·`Minimap`·`ResourceBar`·`TimeBadge`·`NightOverlay`·`HudChip`) |

## 5. 패턴과 공용 UI 대응

축: ① 우리 게임에서 쓴 패턴 · ② 일반 보일러플레이트 · ③ 컴포넌트화 상태.

| 패턴 | ① 쓰인 곳 | ③ 상태 |
|---|---|---|
| 노치·베벨 틀, 구분선 목록 틀 | 거의 전 화면 | `Frame` |
| 2열 상세 + 머리 + 잔액 상자 | 낚싯대·조선소·부엌 | `TwoColumn`·`HeroHeader`·`CostBox`(승격) |
| 하나 고르는 목록 | 부엌(레시피) | `SelectList`(신설) |
| 가격(정가 취소선) · 색 칸 · 꼬리표 | 부엌·정비 | `PriceTag`·`ColorSwatch`·`Badge`(승격) |
| 칸 게이지 | 결투 | `SlotGauge`(승격) |
| 설정 요약 줄 | 설정 탭 | `KeyValueRow`(승격) |
| 확인 창 | 자동 잠금 | `ConfirmDialog`(신설) |
| 슬라이더 · 링크 버튼 | 시간대 · 대시보드 링크 | `Slider`·`LinkButton`(신설) |
| 단계 표시 | 업데이트 소식 | 지역(`StepTrail`) — 한 화면 |
| 떠 있는 창(끌기·위치 기억) | 개발 도구 | 지역 — 한 화면 |
| 지표 카드·차트 섹션 | 관리자 대시보드 | 대시보드 지역(`ChartSection`·`StatCell`·`RiskCard`) |
| 브라우저 confirm/prompt/alert | 계정·이사 코드·관리자 | `useDialogs`로 교체(예외 없음) |
| 이름표 붙은 입력 | 개발 도구 폼·계정 창 | `Field`(신설) |
| 제목 태그 직접 사용 | 스탯 창 묶음 제목 | `Subheading`, 나머지는 3절의 제목 태그 예외 |

② 아직 없는 일반 보일러플레이트(필요해지면 이 순서로 만든다): 범용 진행 막대 · 빈 상태·불러오는 중 ·
단축키 표시(`F9` 같은 키 모양) · 남은 시간 표기 · 간격 원시 요소.

서브탭을 쓰는 화면은 모두 수평 캐러셀 종류다.

## 6. 남은 작업

- 위 ②의 보일러플레이트는 두 번째 사용처가 생길 때 만든다(규칙 3).
- 제목 태그 예외는 해당 화면을 고칠 때 틀에 맞출 수 있으면 목록에서 지운다.
- 마우스 커서 모양 변경의 지원 범위 조사(미정). 기기와 브라우저마다 지원이 달라 조사한 뒤 정한다.
