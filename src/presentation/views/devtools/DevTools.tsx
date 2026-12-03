import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { GameState } from '../../../game/rules/logic';
import type { GameAction } from '../../../game/rules/actions';
import type { BaseId } from '../../../game/content/places';
import type { SpotId } from '../../../game/content/spots';
import type { DispatchResult, MaybePromise } from '../../../features/gameplay/service/types';
import type {
  DevAccountInfo,
  DevBlockerPreview,
  DevOverlayTarget,
  DevUiBridge,
} from '../../../features/devtools/model/bridge';
import { useDevTools } from '../../../features/devtools/service/useDevTools';
import type { DevTeleportOptions } from '../../../features/devtools/service/useDevTools';
import { HOTKEY_TIER, useKeyScope } from '../../ui/hotkeys';
import { cx } from '../../ui/cx';
import Frame from '../../ui/Frame';
import IconButton from '../../ui/IconButton';
import PixelIcon from '../../ui/PixelIcon';
import { SCROLL_Y, SCROLL_Y_ROWS } from '../../ui/scrollArea';
import TextInput from '../../ui/TextInput';
import ToggleChip from '../../ui/ToggleChip';
import type { Notify } from '../../ui/hud/messageFeed';
import { canSeeDevTools } from '../admin/gate';
import { useDevEnv } from './devEnv';
import { DEV_SECTIONS, DevChipButton, matchesDevQuery } from './DevSection';
import type { DevSectionKey } from './DevSection';
import MiniQaBar from './MiniQaBar';
import TabScenarios from './TabScenarios';
import TabMoveStats from './TabMoveStats';
import TabFishingIdle from './TabFishingIdle';
import TabBountyRelic from './TabBountyRelic';
import TabKitchenFortune from './TabKitchenFortune';
import TabWardrobeAch from './TabWardrobeAch';
import TabGuildSocial from './TabGuildSocial';
import TabEventsSystem from './TabEventsSystem';
import {
  MINI_BAR_CLEARANCE,
  STUDIO_H,
  STUDIO_W,
  clampPanel,
  defaultStudioPosition,
  loadPanelMode,
  loadPanelPosition,
  savePanelMode,
  savePanelPosition,
} from './panelPosition';
import type { DevPanelMode, Point2, Size2 } from './panelPosition';

const DEFAULT_ACCOUNT_INFO: DevAccountInfo = { isGuest: true, email: null, uid: null };

const viewport = (): Size2 => ({ width: window.innerWidth, height: window.innerHeight });

const studioSize = (topClearance: number): Size2 => ({
  width: Math.min(STUDIO_W, Math.max(280, window.innerWidth - 16)),
  height: Math.min(STUDIO_H, Math.max(320, window.innerHeight - topClearance - 16)),
});

// 개발 도구 스튜디오: 상단 상시 미니 QA 바, 중앙 780x600 창, 우측 560px 도킹, 우상단 접힘 칩 4종 모드를 제공한다.
// 노출은 비운영 빌드에서 로컬 오리진이거나 서버가 내려 준 사용 판정이 참일 때만이고,
// 서버 명령의 허용 판정은 서버가 따로 한다(운영 빌드에는 번들 및 렌더에서 완전히 빠진다).
export default function DevTools({
  game,
  dispatch,
  setToast,
  granted,
  onTeleportBase,
  onTeleportSpot,
  onAccountPromoted,
  onAccountReset,
  onConsentRequired,
  onConsentGranted,
  onReload,
  bridgeRef,
  accountInfo,
  previewBlocker = null,
  onPreviewBlocker,
  onStateSynced,
}: {
  game: GameState;
  dispatch: (a: GameAction) => MaybePromise<DispatchResult>;
  setToast: Notify;
  /** 서버가 내려 준 개발 도구 사용 판정 */
  granted: boolean;
  onTeleportBase?: (base: BaseId, opts?: DevTeleportOptions) => MaybePromise<boolean>;
  onTeleportSpot?: (spot: SpotId, opts?: DevTeleportOptions) => MaybePromise<boolean>;
  onAccountPromoted?: (email: string) => MaybePromise<void>;
  onAccountReset?: (state: GameState) => MaybePromise<void>;
  onConsentRequired?: () => MaybePromise<void>;
  onConsentGranted?: () => MaybePromise<void>;
  onReload?: () => void;
  bridgeRef?: { current: DevUiBridge | null };
  accountInfo?: DevAccountInfo;
  previewBlocker?: DevBlockerPreview | null;
  onPreviewBlocker?: (blocker: DevBlockerPreview | null) => void;
  onStateSynced?: (state?: GameState) => MaybePromise<void>;
}) {
  const { restricted } = useDevEnv();
  const visible = !restricted && canSeeDevTools(granted);

  const [mode, setMode] = useState<DevPanelMode>(() => loadPanelMode('mini'));
  const [section, setSection] = useState<DevSectionKey>('scenarios');
  const [query, setQuery] = useState('');
  const [logExpanded, setLogExpanded] = useState(false);
  const [topClearance, setTopClearance] = useState<number>(MINI_BAR_CLEARANCE);
  const [size, setSize] = useState<Size2>(() => studioSize(MINI_BAR_CLEARANCE));
  const [pos, setPos] = useState<Point2>(() => {
    const vp = viewport();
    const nextSize = studioSize(MINI_BAR_CLEARANCE);
    return clampPanel(
      loadPanelPosition() ?? defaultStudioPosition(vp.width, vp.height, MINI_BAR_CLEARANCE),
      vp,
      nextSize,
      MINI_BAR_CLEARANCE,
    );
  });

  const miniBarWrapRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef(game);
  const posRef = useRef<Point2>(pos);
  const modeRef = useRef<DevPanelMode>(mode);
  const clearanceRef = useRef<number>(topClearance);
  const lastExpandedRef = useRef<'studio' | 'dock-right'>(
    mode === 'dock-right' ? 'dock-right' : 'studio',
  );
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    gameRef.current = game;
  }, [game]);

  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

  useEffect(() => {
    clearanceRef.current = topClearance;
  }, [topClearance]);

  useEffect(() => {
    modeRef.current = mode;
    if (mode === 'studio' || mode === 'dock-right') {
      lastExpandedRef.current = mode;
    }
  }, [mode]);

  const setModeAndSave = (next: DevPanelMode) => {
    if (next === 'studio' || next === 'dock-right') {
      lastExpandedRef.current = next;
    }
    modeRef.current = next;
    setMode(next);
    savePanelMode(next);
  };

  const handleAutoCollapse = () => {
    setModeAndSave('mini');
  };

  const resolvedAccountInfo = accountInfo ?? DEFAULT_ACCOUNT_INFO;
  const syncHandler = onStateSynced ?? onAccountReset;
  const tools = useDevTools(dispatch, {
    accountInfo: resolvedAccountInfo,
    onTeleportBase,
    onTeleportSpot,
    onAccountPromoted,
    onAccountReset,
    onConsentRequired,
    onConsentGranted,
    onReload,
    bridgeRef,
    onAutoCollapse: handleAutoCollapse,
    onStateSynced: syncHandler ? ({ state }) => syncHandler(state) : undefined,
    setToast: msg => setToast(msg),
    game,
    getGame: () => gameRef.current,
  });

  useKeyScope(e => {
    if (!visible) return;
    if (e.key === 'F9') {
      e.preventDefault();
      const cur = modeRef.current;
      const next: DevPanelMode = cur === 'studio' || cur === 'dock-right'
        ? 'mini'
        : lastExpandedRef.current;
      setModeAndSave(next);
      return true;
    }
    if (e.key === 'Escape' && (modeRef.current === 'studio' || modeRef.current === 'dock-right')) {
      e.preventDefault();
      setModeAndSave('mini');
      return true;
    }
  }, { tier: HOTKEY_TIER.BLOCKER });

  // 상단 미니 바 높이를 측정해 스튜디오 창이 미니 바와 겹치지 않도록 상단 여백을 맞춘다
  useEffect(() => {
    if (!visible || mode === 'collapsed') return;
    const measure = () => {
      const bottom = miniBarWrapRef.current?.getBoundingClientRect().bottom ?? 0;
      const nextClearance = Math.max(MINI_BAR_CLEARANCE, bottom > 0 ? Math.ceil(bottom) + 6 : MINI_BAR_CLEARANCE);
      if (nextClearance !== clearanceRef.current) {
        clearanceRef.current = nextClearance;
        setTopClearance(nextClearance);
        const vp = viewport();
        const nextSize = studioSize(nextClearance);
        setSize(nextSize);
        setPos(prev => {
          const clamped = clampPanel(prev, vp, nextSize, nextClearance);
          posRef.current = clamped;
          return clamped;
        });
      }
    };
    measure();
    const el = miniBarWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, mode]);

  // 창 크기가 바뀌면 스튜디오 크기와 위치를 다시 가둔다
  useEffect(() => {
    const onResize = () => {
      const vp = viewport();
      const clearance = clearanceRef.current;
      const nextSize = studioSize(clearance);
      setSize(nextSize);
      setPos(prev => {
        const clamped = clampPanel(prev, vp, nextSize, clearance);
        posRef.current = clamped;
        return clamped;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!visible) return null;

  const isStudioOpen = mode === 'studio' || mode === 'dock-right';
  const isDocked = mode === 'dock-right';
  const hasQuery = query.trim().length > 0;

  const handleOpenOverlay = (target: DevOverlayTarget, arg?: string) => {
    void tools.openModal(target, arg).then(ok => {
      if (ok) handleAutoCollapse();
    });
  };

  const handlePreviewBlocker = onPreviewBlocker
    ? (next: DevBlockerPreview | null) => {
        onPreviewBlocker(next);
        if (next !== null) handleAutoCollapse();
      }
    : undefined;

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mode !== 'studio') return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    drag.current = { dx: e.clientX - posRef.current.x, dy: e.clientY - posRef.current.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = clampPanel(
      { x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy },
      viewport(),
      size,
      clearanceRef.current,
    );
    posRef.current = next;
    setPos(next);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    savePanelPosition(posRef.current);
  };

  const latestLog = tools.log[0] ?? null;

  const renderSection = () => {
    switch (section) {
      case 'scenarios':
        return (
          <TabScenarios
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
            previewBlocker={previewBlocker}
            onPreviewBlocker={handlePreviewBlocker}
            onOpenOverlay={handleOpenOverlay}
          />
        );
      case 'moveStats':
        return (
          <TabMoveStats
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
            previewBlocker={previewBlocker}
            onPreviewBlocker={handlePreviewBlocker}
            onOpenOverlay={handleOpenOverlay}
          />
        );
      case 'fishingIdle':
        return (
          <TabFishingIdle
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
            previewBlocker={previewBlocker}
            onPreviewBlocker={handlePreviewBlocker}
            onOpenOverlay={handleOpenOverlay}
            dispatch={dispatch}
            setToast={setToast}
          />
        );
      case 'bountyRelic':
        return (
          <TabBountyRelic
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
          />
        );
      case 'kitchenFortune':
        return (
          <TabKitchenFortune
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
            bridgeRef={bridgeRef}
            onOpenOverlay={handleOpenOverlay}
          />
        );
      case 'wardrobeAch':
        return (
          <TabWardrobeAch
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
          />
        );
      case 'guildSocial':
        return (
          <TabGuildSocial
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
            previewBlocker={previewBlocker}
            onPreviewBlocker={handlePreviewBlocker}
            openOverlay={handleOpenOverlay}
            bridgeRef={bridgeRef}
          />
        );
      case 'eventsSystem':
        return (
          <TabEventsSystem
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            query={query}
            onAutoCollapse={handleAutoCollapse}
            previewBlocker={previewBlocker}
            onPreviewBlocker={handlePreviewBlocker}
            openOverlay={handleOpenOverlay}
            bridgeRef={bridgeRef}
            dispatch={dispatch}
            setToast={setToast}
          />
        );
    }
  };

  return (
    <>
      {mode === 'collapsed' && (
        <Frame
          as="button"
          type="button"
          aria-label="개발 도구"
          aria-pressed={false}
          onClick={() => setModeAndSave(lastExpandedRef.current)}
          className="fixed top-2 right-2 z-(--z-devtools) border-gold-dark shadow-(--shadow-panel) px-2.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer text-xs font-bold text-gold hover:border-gold"
        >
          <PixelIcon glyph="key" size={12} />
          <span className="pf-accent">QA F9</span>
        </Frame>
      )}

      {mode !== 'collapsed' && (
        <div
          ref={miniBarWrapRef}
          className="fixed top-2 left-2 right-2 z-(--z-devtools) mx-auto max-w-[1220px] pointer-events-none"
        >
          <MiniQaBar
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            studioOpen={isStudioOpen}
            previewBlocker={previewBlocker}
            onClearBlockerPreview={() => onPreviewBlocker?.(null)}
            onToggleStudio={() => setModeAndSave(isStudioOpen ? 'mini' : lastExpandedRef.current)}
            onMinimizeToIcon={() => setModeAndSave('collapsed')}
          />
        </div>
      )}

      {isStudioOpen && (
        <Frame
          role="dialog"
          aria-label="테스트 스튜디오"
          className={cx(
            'fixed z-(--z-devtools) border-gold-dark shadow-(--shadow-panel) flex flex-col text-sm overflow-hidden',
            isDocked && 'right-2 top-14 bottom-2 w-[min(560px,calc(100vw-16px))]',
          )}
          style={
            isDocked
              ? (topClearance > MINI_BAR_CLEARANCE ? { top: topClearance } : undefined)
              : {
                  left: pos.x,
                  top: Math.max(topClearance, pos.y),
                  width: size.width,
                  height: size.height,
                }
          }
        >
          {/* 1줄 컴팩트 헤더 (중앙 모드에서는 드래그 핸들 겸용) */}
          <div
            className={cx(
              'bg-bg border-b border-line px-3 py-2 flex items-center justify-between gap-2 shrink-0 select-none',
              !isDocked && 'cursor-move touch-none',
            )}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div className="flex items-center gap-2 min-w-0">
              <PixelIcon glyph="key" size={14} className="text-gold shrink-0" />
              <span className="pf-accent text-sm font-bold text-gold whitespace-nowrap">QA STUDIO</span>
              <kbd className="px-1.5 py-0.5 text-2xs bg-surface border border-line text-text-dim pf-accent shrink-0">
                F9
              </kbd>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <TextInput
                compact="sm"
                value={query}
                placeholder="기능 검색"
                aria-label="테스트 스튜디오 검색"
                className="w-44 mobile:w-28"
                onChange={e => setQuery(e.target.value)}
              />
              {hasQuery && (
                <IconButton
                  type="button"
                  glyph="close"
                  size={11}
                  tone="dim"
                  boxed
                  aria-label="지우기"
                  className="min-h-[26px] min-w-[26px] px-1 border-line hover:border-accent hover:text-text"
                  onClick={() => setQuery('')}
                />
              )}
              <DevChipButton
                onClick={() => setModeAndSave(isDocked ? 'studio' : 'dock-right')}
              >
                {isDocked ? '중앙 창' : '우측 도킹'}
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                onClick={() => setModeAndSave('mini')}
              >
                미니 바
              </DevChipButton>
            </div>
          </div>

          {/* 본문: PC 및 우측 560px 도킹은 좌측 w-44 레일, 모바일(768px 미만)은 상단 2x4 격자 */}
          <div className="flex-1 min-h-0 flex mobile:flex-col">
            <div className="w-44 shrink-0 border-r border-line bg-bg p-2 flex flex-col min-h-0 mobile:w-full mobile:border-r-0 mobile:border-b mobile:p-1.5">
              <nav
                aria-label="테스트 스튜디오 구역"
                className={cx(
                  'flex-1 min-h-0 flex flex-col gap-1 mobile:grid mobile:grid-cols-2 mobile:gap-1',
                  SCROLL_Y,
                )}
              >
                {DEV_SECTIONS.map(item => {
                  const active = section === item.key;
                  const matched = !hasQuery || matchesDevQuery(query, `${item.label} ${item.keywords}`);
                  return (
                    <ToggleChip
                      key={item.key}
                      pressed={active}
                      emphasis={active}
                      variant="toggle"
                      className={cx(
                        'justify-start gap-2 px-2.5 py-2 w-full text-xs whitespace-nowrap',
                        active
                          ? 'bg-surface-2 border-l-2 border-l-gold border-gold/50 text-gold font-bold'
                          : 'bg-bg border-transparent text-text/85 font-medium hover:bg-surface-2/60 hover:text-text',
                        hasQuery && !matched && 'opacity-45',
                      )}
                      onClick={() => setSection(item.key)}
                    >
                      <PixelIcon glyph={item.icon} size={12} className="shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {hasQuery && matched && (
                        <span aria-hidden="true" className="ml-auto w-1.5 h-1.5 bg-gold shrink-0" />
                      )}
                    </ToggleChip>
                  );
                })}
              </nav>
            </div>
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-3">
              <div className={cx('flex-1 min-h-0', SCROLL_Y)}>
                {renderSection()}
              </div>
            </div>
          </div>

          {/* 하단 1줄 실행 로그 바 */}
          <div
            className="shrink-0 bg-bg border-t border-line flex flex-col"
            aria-label="실행 기록"
          >
            <div className="px-3 py-1.5 flex items-center gap-2 text-xs">
              <span
                aria-hidden="true"
                className={cx(
                  'w-2 h-2 shrink-0',
                  tools.busy
                    ? 'bg-gold'
                    : !latestLog
                      ? 'bg-line'
                      : latestLog.ok
                        ? 'bg-special'
                        : 'bg-danger',
                )}
              />
              <span
                className={cx(
                  'flex-1 min-w-0 truncate',
                  tools.busy
                    ? 'text-gold'
                    : latestLog && !latestLog.ok
                      ? 'text-danger'
                      : latestLog
                        ? 'text-text'
                        : 'text-text-dim',
                )}
              >
                {tools.busy
                  ? '실행 중...'
                  : latestLog
                    ? latestLog.text
                    : '실행 기록 없음 (스테이징 또는 로컬 서버에서 동작)'}
              </span>
              <DevChipButton
                disabled={tools.busy || !tools.lastScenario}
                aria-label={tools.lastScenario ? `마지막 시나리오 반복: ${tools.lastScenario.label}` : '반복할 시나리오 없음'}
                onClick={() => void tools.repeatLast()}
              >
                <PixelIcon glyph="refresh" size={10} />
                반복
              </DevChipButton>
              <DevChipButton
                variant="ghost"
                aria-expanded={logExpanded}
                onClick={() => setLogExpanded(prev => !prev)}
              >
                {`이력 ${tools.log.length}`}
              </DevChipButton>
            </div>
            {logExpanded && (
              <div className="border-t border-line-dim/70 px-3 py-1.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-2xs text-text-dim">
                  <span>최근 실행 이력</span>
                  <DevChipButton
                    variant="ghost"
                    disabled={tools.log.length === 0}
                    onClick={() => tools.clearLog()}
                  >
                    비우기
                  </DevChipButton>
                </div>
                <ul
                  className={cx('max-h-36 flex flex-col gap-1 text-xs', SCROLL_Y_ROWS)}
                  aria-label="실행 기록 목록"
                >
                  {tools.log.length === 0 ? (
                    <li className="text-text-dim">기록된 실행 결과가 없다.</li>
                  ) : (
                    tools.log.map(entry => (
                      <li
                        key={entry.id}
                        className={cx(
                          'flex items-start gap-2',
                          entry.ok ? 'text-text' : 'text-danger',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cx('mt-1.5 w-1.5 h-1.5 shrink-0', entry.ok ? 'bg-special' : 'bg-danger')}
                        />
                        <span>{entry.text}</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )}
          </div>
        </Frame>
      )}
    </>
  );
}
