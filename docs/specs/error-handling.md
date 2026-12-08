# 실패·거부 처리 명세

상위: `game.md`
범위: 인프라 실패와 규칙 거부를 각각 어떻게 표현하고 어디서 처리하는가.

> 이 문서는 **현재 시스템의 서술**이다.

## 1. 두 축을 구분한다

| | 인프라 실패 | 규칙 거부 |
|---|---|---|
| 무엇 | 네트워크·타임아웃·5xx·비JSON·401·403·409 재충돌·423·426·429 | 골드 부족·명성 미달·잠긴 해역·재료 부족·쿠폰 오류 (HTTP 422) |
| 성격 | 예외적 사고. 유저 잘못이 아니다 | **게임 규칙의 정상적인 답** |
| 표현 | **던진다** (`AppError`) | **값으로 돌려준다** (`RuleCheck`) |
| 처리 | 정책 한 곳 | 호출자가 문구 표시 |

## 2. 인프라 실패 — 던지고, 한 곳에서 받는다

```ts
type FailureKind =
  | 'network' | 'unauthorized' | 'outdated' | 'replaced'
  | 'restricted' | 'forbidden' | 'guest-village-only' | 'account-only'
  | 'rate-limited' | 'auth-rate-limited' | 'server' | 'bug';
class AppError extends Error { kind: FailureKind; context: Record<string, unknown> }
```

액션 응답 상태 코드와 `FailureKind`·규칙 거부 분류는 다음과 같다.

| 응답 조건 | 분류 | 대응 |
|---|---|---|
| 네트워크 예외·타임아웃(10초) | `network` | 저장 실패 안내 창(`unsaved`) |
| 429 (액션·읽기 요청, 본문 형식 무관) | `rate-limited` | 메시지 창 한 줄(부팅·계정 교체 초기 읽기/접속은 재시도) |
| 429 (초기 `getSession`·익명 세션 생성·초기 인증 요청) | `auth-rate-limited` | 혼잡 안내 창(`rate-limited`, 잠시 뒤 다시 시도 안내) |
| 비JSON 응답(`content-type`이 `application/json`이 아님, 429 제외) | `server` | 저장 실패 안내 창(`unsaved`) |
| 409 첫 충돌 | 자동 복구 | `load()`로 최신 상태를 다시 읽은 뒤 같은 액션 1회 재시도 |
| 409 재시도 재충돌 | `server` | 저장 실패 안내 창(`unsaved`) |
| 422 | 규칙 거부(`rejected`) | `REJECT_TEXT`에 등록된 고유 키만 통과, 그 외는 `bad-request` |
| 403 (`error: 'guest-village-only'` 또는 `'account-only'`) | 해당 `FailureKind` | 안내 창·슬롯 없이 호출부가 계정 연결 안내 |
| 403 (`error: 'restricted'`, 제재 계정) | `restricted` | 전용 이용 제한 차단 안내 창(`restricted`) |
| 403 (그 밖의 권한 없는 요청) | `forbidden` | 메시지 창 한 줄 |
| 423 (다른 창이 최근에 조작함) | `replaced` | 세션 교체 안내 창(`replaced`, 새로고침 안내) |
| 426 (버전·빌드 불일치) | `outdated` | 업데이트 안내 창(`update`, 새로고침 안내) |
| 401 (세션 없음·만료) | `unauthorized` | 저장 실패 안내 창(`unsaved`) |
| 5xx 및 그 밖의 처리되지 않은 상태 코드 | `server` | 저장 실패 안내 창(`unsaved`) |

**정책 표**(`POLICY: Record<FailureKind, FailureResponse>`)가 종류별 대응을 혼자 정한다 —
모달 · 유저 문구 · 보고 수준 · 메시지 창 안내 여부. 새 실패 종류 = 표에 행 하나. 이사 코드 구조 안내는 없다.
`Record`라 문구 누락이 컴파일 에러가 된다.

**입구가 셋이다.** React ErrorBoundary는 렌더 예외만 잡는다 — 이 게임의 실패는 거의 전부
비동기(dispatch)·이벤트 핸들러(캔버스 클릭)·타이머(낚시 상태머신)에서 난다.

```
① ErrorBoundary  ② window.onerror  ③ unhandledrejection
                    ↓ 셋 다 같은 곳
              fail(err) → 정책 표 → UX 결정 + 보고
```

**지역 복구는 구독으로 한다.** 지점마다 try/catch를 되살리지 않으면서 지역 정리를 하는 장치:

```ts
useEffect(() => subscribeFailure(err => {
  if (err.kind === 'rate-limited') {
    if (err.context.action === 'catch') recoverRef.current();
    return;
  }
  cancelRef.current();
}), []);  // 일반 실패는 낚시 취소, 429(rate-limited)는 wait/bite를 유지하고 catch에서 발생한 429만 wait로 복구
```

이게 없으면 일반 실패 시 catch 페이즈가 응답을 기다리며 영구 정지하고, 429 시 진행 중인 낚시가 끊기거나 catch 대기가 멈춘다(홀드 설계의 짝).

**서버도 같은 모양이다.** `ApiError(status, code)`를 던지고 핸들러 최상단 한 곳에서 응답으로
변환한다. 5xx만 보고한다 — 4xx는 정상적인 프로토콜 응답이라 노이즈가 된다.

## 3. 규칙 거부 — 판정을 값으로

```ts
type RejectReason =
  | 'not-enough-gold' | 'not-enough-fame' | 'max-boat'
  | 'spot-locked' | 'zone-locked'
  | 'coupon-invalid' | 'coupon-used' | 'relief-invalid' | 'mail-unavailable'
  | 'nickname-taken' | 'no-license' | 'daily-cleared'
  | 'quest-incomplete' | 'quest-active' | 'dex-incomplete'
  | 'material-missing' | 'ticket-missing' | 'ticket-expired'
  | 'hat-owned' | 'hat-not-owned' | 'achievement-hat-only'
  | 'achievement-already-claimed' | 'achievement-not-claimable' | 'no-claimable-achievements'
  | 'account-only' | 'slot-taken' | 'bag-full'
  | 'item-not-owned' | 'not-at-home' | 'not-at-sale-base'
  | 'cooking-locked' | 'energy-locked'
  | 'not-enough-energy' | 'cooking-busy' | 'storage-full'
  | 'debug-forbidden' | 'bad-request';
type RuleCheck = { ok: true } | { ok: false; reason: RejectReason };
```

판정 함수(`canUpgradeRod` · `canBuyBoat` · `canFish`)는 상태 변경과 분리된 순수 함수이고,
**세 소비자가 같은 함수를 부른다**:

| 소비자 | 용도 |
|---|---|
| 리듀서 | 거부 + 타입 있는 사유 반환 |
| UI 버튼 | 비활성 여부 + 왜 안 되는지 안내 |
| 토스트 | `REJECT_TEXT[reason]` |

**규칙은 한 곳에만 있다.** UI가 조건을 다시 쓰면 밸런스 변경 시 "버튼은 활성인데 서버가
거부"하는 불일치가 난다.

`REJECT_TEXT: Record<RejectReason, string>`가 유저 문구의 단일 근원이다 — 내부 코드가
화면에 노출되지 않고, 새 사유를 추가하면 문구 누락이 컴파일 에러가 된다.

## 4. 실패가 UI에 거는 요구

- **낙관 락 409는 풀재동기(`load()`)로 캐시를 최신화한 뒤 자동으로 1회 재시도한다.** `load()` 자체가 실패해도 재시도를 막지 않으며, 재시도에서도 409가 돌아오면 `server` 실패로 분류한다. 그래서 상태 변경 버튼에는 **in-flight 가드가 필수**다 — 없으면 더블클릭이 재시도 경로를 타고 이중 적용된다.
- **다른 창이 최근에 조작한 423 응답은 `replaced` 실패로 분류해 세션 교체 안내 창을 띄운다.** 판정은 게임 액션을 보낼 때만 하고, 기준은 그 계정에서 마지막으로 저장된 액션을 보낸 창 식별자다. 마지막 조작 뒤 2분이 지나면 다른 창의 액션이 인계받는다. 저장 문장이 없는 액션(대기 시작 등)은 창을 바꾸지 않는다. 접속(`boot`)·조회·실시간 연결은 창 식별자를 바꾸지 않으므로 다른 기기로 접속만 해서는 이 창이 끊기지 않는다. 액션은 적용되지 않으며, 이 안내의 [이 창에서 계속하기]를 누르면 다시 조작 권한을 가진다(다음 접속이 인계를 한 번 요청한다).
- **403 응답은 본문 코드로 게스트 제한, 제재 계정, 일반 권한 거부를 가른다.** `guest-village-only`와 `account-only`는 각각 게스트 제한 실패로 분류해 안내 창이나 메시지 창 슬롯을 쓰지 않고 호출부가 계정 연결을 안내한다. `error === 'restricted'`는 제재(`restricted`)로 분류하고, 그 밖의 403은 권한 거부(`forbidden`)로 분류한다.
- **429를 제외한 비JSON 응답은 플랫폼 장애로 보고 `server` 실패로 분류한다.**
- **제재 계정(`restricted`)은 불투명 전용 진입 배경 위에 닫을 수 없는 전면 차단 안내 창(`restricted`)을 띄운다.** 창 상단에 좌측 정렬 브랜드 표식을 두고, 본문에 진행·보유 자산 유지 안내, 계정·마스킹된 계정 ID 표시 및 ID 복사 버튼, 운영정책 새 탭 링크, 문의 이메일(`contact@abyssworks.dev`), 로그아웃(게스트 계정은 새 게스트로 시작) 인라인 확인 전환을 제공한다.
- **저장되지 않은 실패(network, unauthorized, server)는 저장 실패 안내 창 하나를 띄운다**. 공용 앱 모달이고 닫을 수 없으며 버튼은 [새로고침] 하나다. 문구는 "서버에 연결하지 못해 이번 행동이 저장되지 않았어요." 다음 줄 "새로고침하면 마지막으로 저장된 상태에서 이어져요."다. 한 번 뜨면 새로고침 전까지 남는다. 이사 코드 생성과 복사, 브라우저 기본 경고창은 쓰지 않는다. 개발 도구(`devtools.md`)의 이사 코드만 남는다.
- **안내 창이 없는 실패 중 권한 거부(`forbidden`), 요청 속도 초과(`rate-limited`), 예상 못 한 예외(`bug`)는 정책 문구를 메시지 창에 한 줄로 남긴다.** 메시지 창이 접혀 있으면 입력 줄 위 오류 자리에도 잠시 보인다. 같은 문구가 보이는 동안은 다시 알리지 않는다.
- **상태 429 응답은 본문 형식과 관계없이 요청 속도 초과(`rate-limited`)로 분류한다.** 진입점이 보내는 텍스트 본문의 429도 같다. 액션과 읽기 요청 모두에 적용하고, 저장 실패 안내 창을 띄우지 않는다. 진행 중인 낚시(`wait`·`bite`)는 `rate-limited`로 중단하지 않으며, 서버 응답을 기다리는 `catch` 대기 단계에서 발생한 `action === 'catch'`의 `rate-limited`만 `wait` 단계로 복구한다(다른 액션이나 액션 미지정 읽기 요청의 `rate-limited`는 진행 중인 낚시 단계를 건드리지 않는다). 단 부팅과 계정 교체의 세이브 읽기와 접속 액션은 예외다. 이 요청이 요청 속도 초과를 받으면 로딩 표시를 유지한 채 1초, 2초, 4초 뒤에 최대 세 번 다시 시도하고, 그래도 실패하면 저장 실패 안내 창을 띄운다. 기본 상태로 게임을 열지 않는다.
- **부팅·계정 교체의 `boot` 액션 실패는 429·약관 미동의(`consent-required`) 외 오류라도 삼키지 않고 전파한다.** 네트워크·타임아웃·5xx·비JSON·401·423·426 등 모든 실패를 정책 표에 따라 복구·재시도 또는 차단 안내 창(`unsaved`, `replaced`, `update` 등)으로 처리하며, 실패하면 플레이 화면을 열지 않는다. 인계 요청이 없는 `boot`는 창 식별자를 갱신하지 않으므로, 접속만으로는 다른 기기의 조작 권한을 가져오지 않는다.
- **브라우저 프리렌더·프리페치의 세션 선점을 막는다.** 클라이언트는 `document.prerendering`이 참인 동안 익명 세션 생성과 `boot` 액션을 시작하지 않고 활성화(`prerenderingchange`) 뒤 실행하며, 서버도 `Sec-Purpose` 프리페치·프리렌더 요청의 세션 발급과 게임 액션을 거부해 프리렌더가 저장 상태나 활성 창 판정에 영향을 주지 않게 한다.
- **게스트 구글 계정 전환 1회 티켓 실패는 폴백과 비폴백 오류 안내를 구분해 처리한다.** `account.md` 1절의 전환 확정(`POST /api/auth/confirm-google-switch`)·취소(`POST /api/auth/cancel-google-switch`)가 1회용 전환 티켓의 만료(`switch_ticket_expired`)·누락(`switch_ticket_missing`) 응답을 돌려주면 `unsaved` 치명 실패로 보내지 않고 기존 2차 구글 재로그인 경로(`/api/auth/sign-in/social`)로 폴백한다(폴백 시작 실패 시 구글 인증 시작 실패 안내 표시). 반면 `429`(`rate_limited`), 세션 불일치(`switch_session_mismatch`), 네트워크·5xx 등 비폴백 오류 응답에서는 2차 구글 재로그인으로 폴백하지 않고 출항 복귀 표지를 정리한 뒤 오류 유형별 전용 안내 문구(`rate_limited` 혼잡 문구 또는 전환·구글 시작 실패 안내)를 표시한다.
- **초기 세션 조회(`getSession`)·익명 세션 생성·초기 인증 요청이 상태 429 응답을 받으면 `auth-rate-limited`로 분류한다.** 초기 `getSession`의 429 응답도 `unauthorized`로 삼키지 않고 `auth-rate-limited`로 전파하며, 자동 재시도를 하지 않고 닫을 수 없는 혼잡 안내 창(`rate-limited`, 버튼 `[새로고침]` 하나)을 띄워 저장 실패 안내 창(`unsaved`)과 구분한다.
- **연결이 끊기면 낚시를 포함한 모든 액션이 멈춘다.** 서버 권위 구조라 클라이언트가 로컬에서 진행한 뒤
  나중에 서버와 맞추는 경로는 없다. 연결이 돌아오면 다음 액션부터 다시 처리된다.
- **몰래 우회하는 폴백을 두지 않는다.** 실패는 실패로 표면화한다. 정규 경로가 막혔을 때
  클라이언트가 다른 경로로 직접 쓰기를 시도하면, 장애가 조용히 숨겨지거나 대량 거부로 증폭된다.
- **서버와 인그레스가 직접 반환하는 `404`·`503` 오류 페이지도 게임 테마 자립형 HTML로 통일한다.**
  - `404`: `/api`·`/api/*` 미등록 경로는 기존 JSON(`{ "error": "not-found" }`)을 유지하고, 그 밖의 HTML 경로는 `noindex`와 `Cache-Control: no-store`를 붙여 게임 테마 안내 카드(처음 화면 복귀 버튼)를 반환한다.
  - `503`: 재배포·점검 등으로 백엔드에 연결할 수 없을 때는 전용 정적 오류 백엔드가 `Cache-Control: no-store`, `Retry-After: 5`와 함께 게임 테마 안내 카드를 반환한다. 카드는 5초마다 `GET /api/action` 상태를 자동 재확인해 정상이면 자동 새로고침하고, 수동 `다시 연결하기`와 `처음 화면으로` 버튼을 제공한다.

## 5. 중복처럼 보이지만 의도된 것

- **게이트 검사는 클라와 서버가 둘 다 한다.** 클라는 즉시 안내(UX), 서버는 권위 재검증이다.
  **같은 함수를 부르므로 드리프트가 없다** — 제거 대상이 아니다.
- **`tryUpgrade`·`tryBuyBoat`는 `null` 반환 시그니처를 유지한다.** 판정의 단일 근원이
  `can*`로 옮겨간 것이 요점이고, 반환 형태까지 바꾸면 이득 없이 테스트 계약만 흔든다.
- **로컬 백엔드의 dispatch는 동기 반환**이다. `MaybePromise` + `when()`으로 감싸 둔 이유가
  이것 — 오프라인·테스트에서 상태 반영이 같은 틱에 끝나야 타이밍 계약이 성립한다.

## 6. 경계에서의 신뢰

서버가 준 사유 문자열은 **`REJECT_TEXT`의 고유 키(`Object.hasOwn`)인 아는 코드만 통과**시킨다. 미등록 문자열, 비문자열, 프로토타입 키(`__proto__` 등)는 모두 `bad-request`로 수렴한다 — 응답을 그대로 믿지 않는다.
