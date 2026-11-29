// 실패 처리 일원화 
// 규칙: 실패한 곳은 **던지기만** 한다. 무엇을 보여줄지는 여기 정책 표가 혼자 정한다.
//
// ⚠️ React ErrorBoundary만으로는 부족하다 — 렌더 예외만 잡고 비동기·이벤트 핸들러·타이머는
// 놓친다. 이 게임의 실패는 거의 전부 그쪽이라(dispatch, 캔버스 클릭, 낚시 타이머) 입구를
// 셋 다 열어 같은 정책으로 모은다: ErrorBoundary · window.onerror · unhandledrejection.
import { reportIssue } from '../platform/observability';

/** 실패 종류 — 인프라 실패만 여기 온다. 규칙 거부(골드 부족 등)는 에러가 아니라 값이다 */
export type FailureKind =
  | 'network'       // 순단·타임아웃·플랫폼 장애
  | 'unauthorized'  // 세션 없음/만료
  | 'outdated'      // 426 — 배포 후 새로고침 안 한 낡은 탭
  | 'replaced'      // 423 — 다른 창이 최근에 플레이해 이 창이 조작 창이 아니다
  | 'restricted'    // 403 — 제재 계정(0008)
  | 'forbidden'     // 403 — 권한 없는 요청(import 게이트 등)
  | 'consent-required' // 403 — 시행일 이후 이용약관 미수락 계정
  | 'guest-village-only' // 403 — 게스트가 마을 밖으로 나가려 함
  | 'account-only'  // 403 — 게스트에게 열리지 않은 기능
  | 'rate-limited'  // 429 — 매크로 페이싱 게이트(최소 액션 간격)나 인그레스의 요청 한도
  | 'auth-rate-limited' // 429 — 익명 가입·인증 경로의 요청 한도 초과
  | 'server'        // 5xx
  | 'bug';          // 예상 못 한 예외

export class AppError extends Error {
  // 생성자 파라미터 프로퍼티는 못 쓴다 — tsconfig의 erasableSyntaxOnly(타입 지우면 곧 JS) 제약
  readonly kind: FailureKind;
  readonly context: Record<string, unknown>;

  constructor(
    kind: FailureKind,
    message: string,
    context: Record<string, unknown> = {},
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AppError';
    this.kind = kind;
    this.context = context;
  }
}

/** 화면 전체를 덮어 진행을 막는 모달 — update·replaced·unsaved·rate-limited는 새로고침, consent는 약관 수락, restricted는 제한 안내가 출구다 */
export type BlockingModal = 'update' | 'replaced' | 'unsaved' | 'consent' | 'rate-limited' | 'restricted';

/** 종류별 대응 — 새 실패 종류 = 여기 행 하나. UI 문구를 각 지점에 흩지 않는다 */
export interface FailureResponse {
  /** 전체를 덮는 모달 */
  modal?: BlockingModal;
  /** 유저에게 보일 한 줄 */
  message: string;
  /** 참이면 메시지 창에 문구를 남기고, 접혀 있으면 오류 자리에도 보인다. 전체 모달이 없는 종류 가운데 호출부가 따로 알리지 않는 종류다 */
  slot?: true;
  /** Sentry 보고 수준 — outdated는 정상 동작이라 warning */
  level: 'warning' | 'error';
}

export const POLICY: Record<FailureKind, FailureResponse> = {
  network: {
    modal: 'unsaved', level: 'error',
    message: '서버에 연결하지 못해 이번 행동이 저장되지 않았어요.',
  },
  unauthorized: {
    modal: 'unsaved', level: 'error',
    message: '로그인이 만료되어 저장되지 않았어요. 새로고침 후 다시 로그인해 주세요.',
  },
  outdated: {
    // 진행은 서버에 안전하다 — 구조 불필요, 새로고침만 안내
    modal: 'update', level: 'warning',
    message: '새 버전이 배포되었어요. 새로고침하면 이어서 플레이할 수 있어요.',
  },
  replaced: {
    // 진행은 서버에 안전. 계속하기를 누르면 이 창이 조작 권한을 되찾는다
    modal: 'replaced', level: 'warning',
    message: '다른 창에서 최근에 플레이했어요. 이 창에서 계속하려면 계속하기를 눌러 주세요.',
  },
  restricted: {
    // 제재 계정(0008) — 진행과 보유 자산은 안전. 전용 차단 안내 모달을 연다.
    modal: 'restricted', level: 'error',
    message: '운영정책에 따라 지금은 이 계정으로 게임을 플레이할 수 없어요.',
  },
  forbidden: {
    // 권한 없는 요청(import 게이트 등). 진행은 서버에 안전 — 문의 유도.
    level: 'warning', slot: true,
    message: '지금 이 계정으로는 이용할 수 없어요. 개발자에게 문의해 주세요.',
  },
  'consent-required': {
    // 시행일 이후 이용약관 미수락 계정 — 수락할 때까지 게임 진행을 막고 확인 창을 연다.
    modal: 'consent', level: 'warning',
    message: '이용약관에 동의해야 이어서 플레이할 수 있어요.',
  },
  'guest-village-only': {
    // 게스트의 바다 이동·낚시 거부 — 액션은 적용되지 않았다. 태평양 항로 해금을 안내한다.
    level: 'warning',
    message: '바다로 나가려면 태평양 항로를 열어야 해요.',
  },
  'account-only': {
    // 게스트에게 열리지 않은 기능 — 액션은 적용되지 않았다. 태평양 항로 해금을 안내한다.
    level: 'warning',
    message: '태평양 항로가 열리면 쓸 수 있어요.',
  },
  'rate-limited': {
    // 429(매크로 페이싱, 인그레스 요청 한도) — 요청은 적용되지 않았으니 진행은 안전. 재시도 타이밍은 유저 몫.
    // 부팅과 계정 교체의 세이브 읽기와 접속(boot)은 서비스 계층이 기다렸다 다시 시도하고, 끝내 실패하면 network로 바꿔 올린다.
    level: 'warning', slot: true,
    message: '너무 빠르게 연달아 시도하고 있어요. 잠시 후에 다시 해 주세요.',
  },
  'auth-rate-limited': {
    // 익명 가입·인증 경로의 HTTP 429 한도 초과 — 일반 인증 실패(unsaved)와 구분해 혼잡 안내 차단 창을 연다.
    modal: 'rate-limited', level: 'warning',
    message: '같은 네트워크에서 접속이 잠시 몰려 있어요. 잠시 뒤 다시 시도해 주세요.',
  },
  server: {
    modal: 'unsaved', level: 'error',
    message: '서버에 문제가 생겨 이번 행동이 저장되지 않았어요.',
  },
  bug: {
    // 안내 창 없음: 서버 권위라 완료된 액션은 이미 저장돼 있다. 클라 버그로 잃을 진행이 없고,
    // 렌더 예외면 ErrorBoundary 화면이 이미 떠 있어 경고창까지 겹치면 소음이다. 메시지 창 한 줄로만 알린다.
    level: 'error', slot: true,
    message: '예상치 못한 문제가 생겼어요. 새로고침하면 이어서 플레이할 수 있어요.',
  },
};

/** 알 수 없는 예외를 AppError로 정규화 — 정책 표가 항상 답을 갖도록 */
export function asAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const message = e instanceof Error ? e.message : String(e);
  return new AppError('bug', message, {}, { cause: e });
}

// ---------- 싱크 (모든 입구가 여기로 모인다) ----------

type Listener = (err: AppError) => void;
const listeners = new Set<Listener>();

/**
 * 지역 복구 구독 — 예: Field가 "실패하면 낚시를 취소한다"를 한 줄로 표현한다.
 * 지점마다 try/catch를 되살리지 않으면서도 지역 정리를 할 수 있게 하는 장치.
 */
export function subscribeFailure(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 유일한 처리 지점 — 보고 + 정책 적용 + 구독자 통지 */
export function fail(e: unknown): AppError {
  const err = asAppError(e);
  const policy = POLICY[err.kind];
  reportIssue(`${err.kind}: ${err.message}`, policy.level, err.context);
  for (const fn of listeners) {
    try { fn(err); } catch { /* 구독자 하나가 죽어도 나머지 처리는 계속 */ }
  }
  return err;
}

/** 비동기·이벤트 핸들러·타이머 예외를 정책으로 끌어온다 (화면 컴포넌트에서 1회) */
export function installGlobalFailureHandlers(): void {
  window.addEventListener('unhandledrejection', e => { fail(e.reason); });
  window.addEventListener('error', e => { fail(e.error ?? e.message); });
}
