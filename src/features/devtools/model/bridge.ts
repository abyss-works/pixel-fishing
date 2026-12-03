// 개발 도구 UI 브리지 계약 — 표현 계층(GameView)과 앱 최상위(App)가 DevTools에 제공하는 화면 제어 인터페이스.
// 기능 모델 규칙상 React를 참조하지 않는 순수 타입 모듈이다.
import type { AwaySummary } from '../../../game/rules/away';

/** 개발 도구에 전달하는 현재 계정 요약 */
export interface DevAccountInfo {
  isGuest: boolean;
  email: string | null;
  uid: string | null;
}

/** 실제 계정 상태를 바꾸지 않고 화면으로 미리 볼 수 있는 앱 차단 모달 종류 */
export type DevBlockerPreview =
  | 'consent'
  | 'replaced'
  | 'update'
  | 'rate-limited'
  | 'restricted';

/** 개발 도구에서 직접 열어 확인할 수 있는 오버레이 창 대상 */
export type DevOverlayTarget =
  | 'guild'
  | 'quests'
  | 'fortunePopup'
  | 'fortuneCalendar'
  | 'whatsNew'
  | 'tutorial';

/** 개발 도구에서 직접 열어 확인할 수 있는 거점 시설 패널 대상 */
export type DevFacilityTarget =
  | 'sell'
  | 'rod'
  | 'boat'
  | 'bounty'
  | 'wardrobe'
  | 'kitchen';

/** GameView가 노출하는 개발 도구 UI 제어 브리지 */
export interface DevUiBridge {
  openEncounter(questId: string): void;
  openAwayReport(summary: AwaySummary, mode?: 'notice' | 'modal'): void;
  openFacility(panel: DevFacilityTarget): void;
  openOverlay(target: DevOverlayTarget, arg?: string): void;
}
