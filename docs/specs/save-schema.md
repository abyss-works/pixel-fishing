# 세이브 스키마 명세

상위: `game.md` · 관련: `error-handling.md` · `account.md`
범위: 클라이언트 `GameState`, 서버 저장소, 마이그레이션 규칙.

> 이 문서는 **현재 시스템의 서술**이다.

## 1. GameState

```ts
type FormId = 'normal' | 'variant';   // 폼 축 — 추가 시 문자열 하나

interface FishInstance {              // 가방/전시대의 물고기 한 마리
  uid: string;                        // 서버 생성. 판매·전시·이벤트가 이 값으로 지목한다
  fishId: string;
  form: FormId;
  size: number | null;                // cm. null = 구버전 이관 개체("크기 미상")
  caughtAt: string | null;            // ISO datetime
  spot: SpotId | null;
  judgment: Judgment | null;          // perfect | good | normal | auto
  locked: boolean;                    // 실수 판매 방지 — **개체 단위** (구 어종 단위에서 이관)
}

interface FormRecord { count: number; maxSize: number | null; first: string | null }

interface GameState {
  v: 10;
  gold: number;
  fame: number;                       // 무한 누적. 소모 없음 — 게이트 하한 검증에만 쓴다
  boat: number;
  rod: number;
  bag: FishInstance[];
  exhibit: FishInstance[];            // 전시대. 희소 배열 — 인덱스가 칸 번호, 빈 칸은 구멍 (exhibit.md)
  dex: Record<string, Partial<Record<FormId, FormRecord>>>;   // 종 → 폼 → 기록
  coupons: string[];
  location: LocationRef;              // 마지막으로 있던 곳 — 신규 세이브 초기값은 { kind: 'region', id: 'village' }, 새로고침하면 여기서 재개(좌표 없이 spawn)
  eventReturn: LocationRef | null;    // 이벤트 구역에 들어가기 전 장소 — 퇴장하면 여기로 돌아가고 비운다. 이벤트 구역 밖이면 null, 누락·손상 시 null (events.md 2.1)
  visited: RegionId[];                // 가 본 지역 — 업적 근거. events가 아니라 상태에 둔다
  artifacts: string[];                // 획득한 아티팩트 id — 슬롯·장착 없음. 필드만 파둔 상태
  artifactLevels?: Record<string, number>; // 희귀·영웅 유물의 Lv2 이상 레벨 맵(v10 유지, 미기록 시 Lv1, 전설 키 미저장)
  items: Record<string, number>;      // 아이템 보유량(스택형, ITEM_CAP 상한). 기운, 완성 요리(등급 미끼 포함), 물약, 유물 재료 id에서 수량으로. 기운의 수량은 10분의 1 단위 정수, 그 밖은 개수. 물고기와 별개 축
  cooking: Cooking | null;            // 현재 조리 중인 것. 조리하지 않으면 null (cooking.md 4.3)
  cookingQueue: CookingQueueItem[];   // 현재 조리 뒤에 대기 중인 조리 목록(세이브 버전 v10 유지, 누락 시 []) (cooking.md 4.3)
  slots: { lunch: SlotEffect | null; bait: SlotEffect | null; bait2?: SlotEffect | null }; // 도시락 슬롯과 미끼 슬롯(bait2는 다중 미끼 유물 보유 시 사용, 비활성·미사용 시 생략) (cooking.md 5.1)
  energyTargets: Record<string, boolean>; // 기운 얻기 기본 선택의 해역별 덮어쓰기. 해역 id에서 기운 대상 여부로. 덮어쓴 해역만 둔다. 모르는 해역 키는 버리지 않는다 (cooking.md 3.3)
  baitRefund: BaitRefund | null;      // 미끼 환불 영수증. v8→v9 이관이 환불한 것이 있을 때만 남기고, 환불 안내를 닫으면 null (cooking.md 7절)
  tutorials: TutorialId[];            // 본 튜토리얼 — 트리거마다 한 번. v8에 접어 도입(없으면 빈 목록)
  look: { shirt: number; pants: number; hat: string | null; outfit: string; costume: string | null; boatSkin: string | null }; // 외형 — 웃옷·바지 팔레트 번호, 쓴 모자 id, 의상 모양 id, 전신 코스튬 id(없으면 null), 배 스킨 id(없으면 null). v8에 접어 도입(없거나 범위 밖이면 기본 {shirt: 0, pants: 0, hat: null, outfit: 'base', costume: null, boatSkin: null}, 갖지 않은 모자·코스튬·배 스킨을 착용한 상태면 해제한다). 옛 셰이프의 shirt·pants 번호는 그대로 보존하고, outfit이 없으면 base, boatSkin이 없으면 null로 읽는다. 의상 모양 id만 있고 색이 없는 셰이프는 같은 계열 프리셋 색으로 채우고, 모양은 보유한 경우에만 유지한다. 세이브 버전은 v10을 유지한다
  outfits: string[];                 // 산 골드 의상 id(기본 []). base는 넣지 않는다. 모르는 id는 버리고 중복은 하나만 남긴다
  costumes: string[];                // 보유 코스튬 id(기본 []). 전신 코스튬 보상으로 받는다. 모르는 id는 버리고 중복은 하나만 남긴다. v10 유지, 누락 시 []
  boatSkins: string[];               // 보유 배 스킨 id(기본 []). 배 외형 스킨 보상으로 받는다. 모르는 id는 버리고 중복은 하나만 남긴다. v10 유지, 누락 시 []
  hats: string[];                     // 가진 모자 id. v8에 접어 도입(없으면 빈 목록, 골드 모자와 업적 모자 가운데 아는 id만 남기고 중복은 버린다). 두 필드 모두 saves_current.data에 들어가고 따로 테이블이 없다
  achievements: Record<string, 'claimable' | 'claimed'>; // 업적 id별 수령 가능·수령 완료 상태. 세이브 버전은 올리지 않고 필드가 없으면 {}로 읽으며, 폐지된 id(zone-*, 횟수·수동 고정 골드 id, big-100, big-200)는 재사용하지 않고 모르는 업적 id라도 값이 'claimable' 또는 'claimed'이면 버리지 않고 보존한다. 상세는 achievements.md
  autoLockOnCatch: boolean;           // 토글식 자동 잠금 설정(기본 false). 세이브 버전은 올리지 않고 saves_current.data에 저장하며 누락 시 false로 읽는다
  autoLockedIds: Record<string, string>; // 토글식·일괄 자동 잠금이 관리하는 `${fishId}|${form}` → 개체 uid 맵(기본 {}). saves_current.data에 저장하며 수동 잠금과 구분해 보호한다
  fortune: DailyFortune | null;       // 오늘의 운세 — 그날 첫 접속(boot) 때 서버가 고정, 날짜가 바뀌면 새로 굴린다. 세이브 버전은 올리지 않고 누락·손상 시 null로 읽는다 (fortune.md)
  potions: Record<string, string>;    // 당일 활성 물약 id → 적용 게임 날짜 맵(기본 {}). 세이브 버전은 v10을 유지하고 누락 시 {}로 읽으며 미등록 물약 id도 전방 호환 보존한다 (fortune.md 2.1)
}

interface Cooking {
  id: string;                         // 조리 작업 고유 id (구버전 누락 시 마이그레이션이 부여)
  recipe: string;                     // 레시피 id
  count: number;                      // 넣은 수량
  bonus: boolean[];                   // 수량별 추가 완성 여부. 조리를 시작할 때 서버가 정한다 (cooking.md 4.4)
  startedAt: string;                  // 시작 시각(UTC). 완성 수는 여기서 파생한다
}

interface CookingQueueItem {
  id: string;                         // 대기 작업 고유 id
  recipe: string;                     // 레시피 id(대기 시간이 있는 레시피만 허용)
  count: number;                      // 넣은 수량
  bonus: boolean[];                   // 수량별 추가 완성 여부
}

interface SlotEffect { id: string; endsAt: string }   // 넣은 것의 id와 끝나는 시각(UTC)

interface BaitRefund {
  gold: number;                       // 환불한 골드 합계
  items: Record<string, number>;      // 환불한 이전 미끼 id에서 개수로
}

interface DailyFortune {
  day: string;                        // 굴린 게임 날짜(KST 06:00 경계, fortune.md 1절)
  kind: 'fish' | 'gold' | 'shadow';
  index: 3 | 5;
}

type LocationRef =                    // 게임과 세계 데이터가 함께 쓰는 위치 참조
  | { kind: 'region'; id: RegionId }  // RegionId = 'village' | 'world' (병합 바다)
  | { kind: 'base'; id: 'home' | 'harbor' | 'manila' | 'colombo' }
```

**불변 규칙**

- **신규 세이브 초기 위치와 복구 폴백을 구분한다.** 신규 세이브의 `location` 초기값은 집 앞 마을 입구(`{ kind: 'region', id: 'village' }`)다. 반면 `location` 필드가 없거나 손상된 구세이브·비정상 상태 복구 폴백(`safeLocation`)은 `{ kind: 'base', id: 'home' }`을 유지한다.
- **개체는 팔면 사라진다.** 남는 것은 `dex` 집계와 서버 `records`뿐이다.
- **파생 가능한 값은 저장하지 않는다.** 종 마릿수 = 폼 합산, 변이 발견 = `variant.count > 0`.
- **폼이 늘어도 스키마는 그대로다.** `dex[fishId][form]` 키가 하나 늘 뿐 코드 변경이 없다.
- **아이템(items)도 같은 논리로 v8에 접혀 있다**. 스택형 맵이라 개체성(uid)
  이 필요 없고, 부재 → 위생 처리에서 기본값 자가 치유라 별도 마이그레이션 링크가 생기지
  않는다(구세이브에 없는 신규 필드는 기본값으로 채운다 — logic.test). 0개 행은 접어 저장한다.
  모르는 키는 버리지 않는다(safeDex의 폼 키와 같은 전방 호환).
- **조리의 완성 수와 보관함 수는 저장하지 않는다.** 완성 수는 `cooking.startedAt`과 서버 시각에서, 보관함 수는 완성 요리 아이템 수·`cooking` 미완성 수량·`cookingQueue` 수량 합계에서 파생한다. 요리 해금도 `boat`에서 파생한다(`cooking.md` 2절, 4.3).
- **유물 레벨은 저장해야 한다.** 레벨이 있는 유물(희귀, 영웅)은 보유 여부와 함께 현재 레벨을 세이브에 둔다.
  레벨은 다른 값에서 파생할 수 없다. 레벨 값이 없는 보유 희귀·영웅 유물은 Lv1로 읽고, 전설 유물은 세이브 레벨 맵에 키를 저장하지 않되 보유 시 내부 레벨 값을 최고 레벨(Lv5)로 파생해 읽는다.
  레벨 규칙은 `bounty-hunting.md` 5b절을 따른다. 레벨은 유물 보유 목록과 따로 유물 id별 레벨 맵(`artifactLevels`)에 두고, 세이브 버전은 올리지 않는다. 맵이 없는 세이브는 모든 보유 희귀·영웅 유물을 Lv1로 읽는다.
- `first`(첫 조우일)는 **KST 기준 날짜를 주입**받는다. `caughtAt`(UTC)에서 잘라 쓰면
  오전 9시 이전 캐치가 전날로 찍힌다.
- **가방 상한은 래칫이다.** `bagCapacity(boat, bag) = max(capOfBoat(boat), bag.length)` —
  배별 `bagCap`과 맨발 `WALK_BAG_CAP`은 `content/boats.ts`가 정한다. 이미 넘겨
  들고 있으면 그 수가 상한이 된다. 넘치면 가장 안 특별한 개체(등급이 낮은 개체, 같은 등급 안에서는 판매가가 낮은 개체, 판매가가 같으면 크기가 작은 개체, 그다음 uid 순)를
  내보내되 **잠근 개체는 후보가 아니다.** 내보낸 개체는 요리 해금과 관계없이 놓아준다. 예외는 하나다. 가공 플랜트선을 가진 플레이어(게스트 제외)는 내보낼 개체가 해역 기운 대상 설정의 대상이면 놓아주는 대신 그 개체에서 기운을 얻고, 대상이 아니면 놓아준다. 놓아준 개체는 놓아줌 이벤트(`autoRelease`)로, 기운으로 바꾼 개체는 자동 기운 얻기 이벤트(`autoExtractEnergy`)로 따로 기록한다. 조건, 양, 이벤트에 남기는 내용은 `cooking.md` 3.5가 정한다. 어느 경우에도 명성과 도감은 남는다(개체만 사라진다).
- **눈사람 머리·몸은 코스튬으로 한 번만 이관한다.** 세이브 이관의 최종 위생 처리에서 `hats`·`outfits`·`look`의 legacy `snowman-head`·`snowman-body`를 먼저 읽어 `costumes`에 `snowman`을 더하고 legacy id를 지운다. 착용 중이었고 `look.costume`이 비어 있으면 `snowman`으로 채운다. 이 이관은 멱등이며 세이브 버전을 올리지 않는다. legacy id를 지우는 위생 함수보다 먼저 실행해야 지급 근거를 잃지 않는다.
- **저장 위치는 이 타입과 분리돼 있다.** blob ↔ 컬럼/테이블 이동은 `stateRow`/`assemble`만
  바뀌므로 `v`를 올리지 않는다 — 유저에게 무영향이다. `bag`/`exhibit`가 그 사례다 —
  `0006_normalize`부터 `fish_instances` 테이블이 정본이고 로드 시 `assemble`이 조립한다.

## 2. 서버 저장소

| 테이블 | 역할 | 쓰기 주체 |
|---|---|---|
| `saves_current` | 현재 상태, 유저당 1행. `version` 컬럼이 낙관 락. `last_catch_at`(직전 캐치 시각)·`active_client`(마지막으로 액션을 저장한 창 식별자)·`active_client_at`(그 창이 마지막으로 액션한 시각)는 서버의 페이싱·창 제한 표시이며 게임 상태가 아니다(0020, 0068) | 서버만 |
| `fish_instances` | 가방·전시 개체(uid 영속) — 0006 정규화부터 blob 밖. `slot`=전시, RLS "본인 OR 전시 공개" | 서버만 |
| `events` | append-only 사건 스트림 (액션마다). `counted boolean not null default false` 열은 확정 문장에서 업적 카운터를 올린 이벤트이면 `true`다 | 서버만 |
| `saves` | 스냅샷 아카이브 (500액션마다, `bag`·`exhibit` 제외) — 롤백 안전망 **+ 미이관 유저의 유일한 정본** | 서버만 |
| `records` | 종×폼 기록 = **통계 정본** | 서버만 |
| `achievement_counters` | 업적 카운터. 사용자와 키별 누적값. 상세는 `achievements.md` | 서버만 |

`achievement_counters`는 `user_id uuid PK FK auth.users on delete cascade`, `key text PK`, `value bigint not null default 0 check (value >= 0)`, `updated_at timestamptz not null default now()`로 구성한다. RLS를 켜고 정책을 두지 않아 서버 전용이다.

`records(user_id, fish_id, form)` PK + `count · max_size · first_caught`.
인덱스 두 개로 세 가지 조회를 덮는다 — 개인기록(PK 선두) · 종별 세계기록
(`fish_id, form, max_size desc`) · 최초발견(`fish_id, form, first_caught`).

**절대값 upsert**다(증분 아님). 한 번 실패해도 다음 캐치가 자가 치유한다.
이사 코드 수입 시에는 도감 전체를 재시딩한다.

`records.first_caught`는 **nullable이어야 한다** — 구버전에서 이관된 도감에는 첫 조우일이
없는 종이 있어서, NOT NULL로 두면 그 유저의 재시딩이 통째로 실패한다.

`saves.schema_version`은 손으로 채우는 컬럼이 아니라 `data->>'v'`에서 계산되는
**생성 컬럼**이다. 손 관리로 두면 blob과 어긋나고, 어긋난 값으로 롤백 대상을 고르면 사고가 난다.

## 3. 마이그레이션

`vN → vN+1` 함수를 순차 적용하는 체인. 옛 세이브는 항상 최신 스키마에 도달한다
(하위호환 절대 규칙).

- `migrate(raw, uidGen)`는 **uid 생성기를 주입**받는다. 순수성 유지가 목적이고 전역 난수는
  기본값으로만 쓴다 — 테스트가 결정적이어야 이관 결과를 검증할 수 있다.
- 서버가 로드 시 `migrate()`를 돌린다 → **DB 일괄 이관 작업이 필요 없다.** 유저별 첫 액션에서 처리.
- 위생 처리: 개체는 `uid`·`fishId`가 성립해야 살아남고, 도감은 **모르는 폼 키를 버리지 않는다**
  (새 폼이 붙은 세이브를 구 코드가 열었다 돌아와도 기록이 보존되도록).
- **v8→v9는 미끼 환불이다.** 이전 미끼 4종의 보유 개수를 `cooking.md` 6절의 정가로 골드에 더하고 그 아이템 행과 `activeBait`를 지운다. 환불한 것이 있으면 `baitRefund`에 골드 합계와 미끼별 개수를 남기고, 없으면 null이다. `cooking`은 null, 두 슬롯은 비운 상태, `energyTargets`는 빈 맵으로 시작한다.
  - 서버와 HTTP 어댑터는 저장 blob의 `v`를 따라 이관한다. `v`가 없는 구 행만 v8로 보고 이관한다.
- **v9→v10은 기운 단위 이관이다.** 기운 키 넷의 정수 수량에만 10을 곱해 10분의 1 단위로 옮긴다(`cooking.md` 3.1). 완성 요리와 그 밖의 아이템 키, 모르는 키는 그대로 둔다. 깨진 값(음수, 소수, 숫자가 아닌 값)은 곱하지 않고 위생 처리에서 버린다. 버전을 올리는 링크라 한 번만 일어난다. `items`의 위생 상한은 기운 키가 저장 단위 10,000,000(화면 단위 1,000,000), 그 밖의 키는 1,000,000이다.
  - 구버전 코드가 v10 저장을 다시 쓰면 `v`가 9로 되돌아가 다음 로드에서 기운이 한 번 더 옮겨진다. 코드만 되돌리는 롤백을 하지 않는다는 배포 규칙이 이 경로를 막는다.
  - 위생 처리: `cooking`은 콘텐츠에 있는 대기가 있는 레시피이고, 수량이 1 이상 보관함 상한(`cooking.md` 4.3) 이하의 정수이며, `bonus` 길이가 수량과 같은 불리언 목록이고, `startedAt`이 ISO 시각일 때만 살리고(`id`가 비어 있으면 새 id 보정) 아니면 null로 둔다. `cookingQueue`는 각 항목이 유효한 대기 레시피·수량·`bonus`를 만족하는 것만 남기고 전체 `cooking`+`cookingQueue` 수량 합계가 보관함 상한을 넘지 않도록 잘라낸다(단 `cooking`이 비어 있으면 비운다). 슬롯은 그 슬롯에 넣는 종류의 요리 id이고 `endsAt`이 ISO 시각일 때만 살리고, 슬롯 종류와 요리 종류가 다르거나 모르는 요리 id면 비운다. `baitRefund`는 골드가 0 이상의 정수일 때 이전 미끼 id의 양의 정수 개수만 남기고, 남은 개수가 없으면 null로 둔다.
- `computeFame`은 **v3→v4 마이그레이션 전용**이다 — 명성 도입 전 유저에게 도감으로 소급
  보상하는 용도. 검증용이 아니다(그 개념은 폐기됐다).

## 4. 데이터 보관

| 테이블 | 보관 |
|---|---|
| `saves_current` · `records` · `achievement_counters` | 영구 |
| `saves` | **확정**: 최근 7일 + 유저별 최신 1행 hot, 그 이전은 콜드 아카이브 |
| `events` | **확정**: 최근 7일 hot, 이전은 콜드 아카이브. 통계 정본은 `records`라 지워도 무손 |
| `letters` | 계정이 있는 동안 보존. 편지는 콜드 아카이브 대상이 아니다. 계정 삭제 때 함께 지워진다 |

⚠️ **`saves`를 "부차적인 아카이브"로 오해하면 안 된다.** `saves_current` 행이 없는 유저는
`saves`의 최신 행에서 시딩된다 — **아직 한 번도 액션을 하지 않은 유저에게는 그것이 유일한
정본**이다. 전 유저가 이관되기 전에 정리하면 그들의 진행이 사라진다.

또 하나: 주기 스냅샷은 500액션마다 저장하며, 개체 전용 표(`fish_instances`)에 실시간 저장되는 `bag`·`exhibit`는 제외한다(운영 DB 시점 복구와 병행). 단, `saves_current`가 없는 미이관 유저의 기존 `saves` 최신 1행은 그대로 시딩 원본으로 유지한다.

`saves`의 정리 조건: 최근 7일 + 유저별 최신 1행만 DB에 두고 나머지는
콜드 아카이브로 넘긴다. "영구"는 최신 1행과 아카이브 사본에만 해당한다.

**이관 폴백은 필드마다 정책이 다르다.** 크기 기록이 없으면 분포 평균(상위 50%)으로 **추정해
표시**하고, 날짜 기록이 없으면 "알 수 없음"으로 **비워 둔다** — 크기 추정은 자연스럽지만
날짜 추정은 거짓이기 때문이다.

**1회성 UI 플래그는 세이브에 넣지 않는다.** 넛지를 봤는지 같은 값은 게임 상태가 아니라
그 브라우저의 사정이다 — 로컬 저장소에 둔다. 세이브에 넣으면 스키마·마이그레이션·서버 왕복이
따라붙는다.
예외는 미끼 환불 영수증(`baitRefund`)이다. 환불은 서버의 이관이 처음 로드할 때 세이브에 일으킨 골드 변경이고, 어느 기기가 먼저 접속할지와 얼마를 돌려줬는지를 브라우저가 알 수 없다. 그래서 이관이 영수증을 세이브에 남기고, 안내를 닫으면 서버 액션이 null로 지운다. 이관 결과를 알리는 이 용도 밖에서는 이 예외를 쓰지 않는다.

업적 판정은 `events`를 직접 읽지 않는다. 영구 상태(`saves_current`, `records`, 영구 표)와 `achievement_counters`만 읽는다. 기존 `events`는 카운터를 도입할 때 `counted = false`인 행을 1회 하한으로 소급하는 데만 쓴다. 그래서 `events`를 콜드 아카이브로 옮기거나 지워도 업적 판정은 영향을 받지 않는다.
