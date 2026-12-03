// 개발 도구 패널 위치와 표시 모드를 브라우저 저장소로 관리한다.
import type { GameState } from '../../../game/rules/logic';
import type { DevAccountInfo, DevBlockerPreview, DevOverlayTarget } from '../../../features/devtools/model/bridge';
import type { useDevTools } from '../../../features/devtools/service/useDevTools';

export const PANEL_POSITION_KEY = 'pf-devtools-pos';
export const PANEL_MODE_KEY = 'pf-devtools-mode';

export const PANEL_W = 420;
export const PANEL_H = 860;
export const STUDIO_W = 780;
export const STUDIO_H = 600;
export const DOCK_W = 560;
export const MINI_BAR_CLEARANCE = 56;

export type DevPanelMode = 'collapsed' | 'mini' | 'studio' | 'dock-right';
const VALID_MODES: readonly DevPanelMode[] = ['collapsed', 'mini', 'studio', 'dock-right'];

export interface Point2 { x: number; y: number }
export interface Size2 { width: number; height: number }

export interface DevTabProps {
  game: GameState;
  tools: ReturnType<typeof useDevTools>;
  accountInfo: DevAccountInfo;
  query: string;
  onAutoCollapse: () => void;
  previewBlocker?: DevBlockerPreview | null;
  onPreviewBlocker?: (modal: DevBlockerPreview | null) => void;
  onOpenOverlay?: (target: DevOverlayTarget, arg?: string) => void;
}

/** 머리줄 높이: 화면 아래로 끌어도 이만큼은 남아 다시 잡을 수 있다 */
const HANDLE = 40;
const MARGIN = 16;

export const defaultPanelPosition = (viewport: Size2, size: Size2): Point2 =>
  ({ x: Math.max(0, viewport.width - size.width - MARGIN), y: MARGIN });

/** 중앙 스튜디오 창 기본 위치 (상단 미니 바 아래에 배치) */
export function defaultStudioPosition(vw: number, vh: number, topClearance = MINI_BAR_CLEARANCE): Point2 {
  const width = Math.min(STUDIO_W, Math.max(320, vw - MARGIN));
  const height = Math.min(STUDIO_H, Math.max(320, vh - topClearance - MARGIN));
  return {
    x: Math.max(0, Math.round((vw - width) / 2)),
    y: Math.max(topClearance, Math.round(topClearance + (vh - topClearance - height) / 2)),
  };
}

/** 패널 왼쪽은 화면 안, 머리줄은 지정된 상단 여백과 화면 아래 안에 둔다 */
export function clampPanel(pos: Point2, viewport: Size2, size: Size2, minY = 0): Point2 {
  const maxY = Math.max(minY, viewport.height - HANDLE);
  return {
    x: Math.min(Math.max(0, pos.x), Math.max(0, viewport.width - size.width)),
    y: Math.min(Math.max(minY, pos.y), maxY),
  };
}

/** 기존 패널 위치 클램프 호환 래퍼 */
export function clampPos(
  pos: Point2,
  viewport: Size2,
  size: Size2 = { width: PANEL_W, height: PANEL_H },
): Point2 {
  return clampPanel(pos, viewport, size);
}

/** 중앙 스튜디오 창(780x600 상한) 위치를 상단 미니 바 아래 뷰포트 안에 가둔다 */
export function clampStudioPos(pos: Point2, vw: number, vh: number, topClearance = MINI_BAR_CLEARANCE): Point2 {
  const width = Math.min(STUDIO_W, Math.max(320, vw - MARGIN));
  const height = Math.min(STUDIO_H, Math.max(320, vh - topClearance - MARGIN));
  return clampPanel(pos, { width: vw, height: vh }, { width, height }, topClearance);
}

export function loadPanelPosition(): Point2 | null {
  try {
    const raw = localStorage.getItem(PANEL_POSITION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Point2>;
    return typeof v.x === 'number' && typeof v.y === 'number' ? { x: v.x, y: v.y } : null;
  } catch {
    return null;
  }
}

export function savePanelPosition(pos: Point2): void {
  try { localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(pos)); } catch { /* 저장 실패 무해 */ }
}

export const loadPos = loadPanelPosition;
export const savePos = savePanelPosition;

export function loadPanelMode(fallback: DevPanelMode = 'mini'): DevPanelMode {
  try {
    const raw = localStorage.getItem(PANEL_MODE_KEY);
    if (raw === 'docked') return 'dock-right';
    if (raw && (VALID_MODES as readonly string[]).includes(raw)) {
      return raw as DevPanelMode;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function savePanelMode(mode: DevPanelMode): void {
  try { localStorage.setItem(PANEL_MODE_KEY, mode); } catch { /* 저장 실패 무해 */ }
}
