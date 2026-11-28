// 관리자 계정 조치의 확인 창 문구 단일 출처. 제재와 해제, 세션 강제 종료, 무결성 오탐 해제는
// 어느 화면에서 실행해도 대상과 동작과 결과를 같은 말로 보인다.
import { adminUserLabel } from './adminViews';
import type { AdminIdentity } from './adminViews';

export interface UserActionConfirmSpec {
  title: string;
  body: string;
  confirmLabel: string;
}

/** 제재 적용 또는 해제. restricted가 현재 제재 여부다 */
export function restrictConfirmSpec(user: AdminIdentity, restricted: boolean): UserActionConfirmSpec {
  const label = adminUserLabel(user);
  return restricted
    ? {
        title: '제재 해제',
        confirmLabel: '해제하기',
        body: `${label} 계정의 제재를 풀어요. 다시 게임을 진행할 수 있어요.`,
      }
    : {
        title: '계정 제재',
        confirmLabel: '제재하기',
        body: `${label} 계정의 게임 진행을 막아요. 자산과 기록은 그대로 남고, 나중에 해제할 수 있어요.`,
      };
}

/** 활성 로그인 세션 전체 강제 종료 */
export function revokeSessionsConfirmSpec(user: AdminIdentity): UserActionConfirmSpec {
  return {
    title: '세션 강제 종료',
    confirmLabel: '종료하기',
    body: `${adminUserLabel(user)} 계정의 활성 로그인 세션을 모두 종료해요. 진행 중인 게임을 포함한 모든 로그인 세션이 풀려요.`,
  };
}

/** 무결성 감등 단계와 압력 초기화 */
export function integrityReleaseConfirmSpec(user: AdminIdentity): UserActionConfirmSpec {
  return {
    title: '무결성 오탐 해제',
    confirmLabel: '해제하기',
    body: `${adminUserLabel(user)} 계정의 무결성 감등을 해제해요. 추첨 가중치가 정상으로 돌아가요.`,
  };
}
