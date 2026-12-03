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
import Badge from '../../ui/Badge';
import Button from '../../ui/Button';
import Frame from '../../ui/Frame';
import IconButton from '../../ui/IconButton';
import PixelIcon from '../../ui/PixelIcon';
import TextInput from '../../ui/TextInput';
import type { Notify } from '../../ui/hud/messageFeed';
import { canSeeDevTools } from '../admin/gate';
import { useDevEnv } from './devEnv';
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

type SectionKey =
  | 'scenarios'
  | 'moveStats'
  | 'fishingIdle'
  | 'bountyRelic'
  | 'kitchenFortune'
  | 'wardrobeAch'
  | 'guildSocial'
  | 'eventsSystem';

const SECTIONS: readonly { key: SectionKey; label: string }[] = [
  { key: 'scenarios', label: '원클릭 시나리오' },
  { key: 'moveStats', label: '이동과 스탯' },
  { key: 'fishingIdle', label: '낚시와 방치' },
  { key: 'bountyRelic', label: '수배와 유물' },
  { key: 'kitchenFortune', label: '부엌과 운세' },
  { key: 'wardrobeAch', label: '옷장과 업적' },
  { key: 'guildSocial', label: '길드와 소셜' },
  { key: 'eventsSystem', label: '이벤트와 시스템' },
];

const DEFAULT_ACCOUNT_INFO: DevAccountInfo = { isGuest: true, email: null, uid: null };

const viewport = (): Size2 => ({ width: window.innerWidth, height: window.innerHeight });

const studioSize = (): Size2 => ({
  width: Math.min(STUDIO_W, Math.max(280, window.innerWidth - 16)),
  height: Math.min(STUDIO_H, Math.max(320, window.innerHeight - 32)),
});

// 개발 도구 스튜디오 — 8구역 2단 창, 우측 도킹, 미니 QA 바, 접힘 런처 4종 모드를 제공한다.
// 노출은 비운영 빌드에서 로컬 오리진이거나 서버가 내려 준 사용 판정이 참일 때만이고,
// 서버 명령의 허용 판정은 서버가 따로 한다(운영 빌드에는 번들·렌더에서 완전히 빠진다).
export default function DevTools({
  game,
  dispatch,
  setToast,
  granted,
  onTeleportBase,
  onTeleportSpot,
  onAccountPromoted,
  onAccountReset,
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
  onReload?: () => void;
  bridgeRef?: { current: DevUiBridge | null };
  accountInfo?: DevAccountInfo;
  previewBlocker?: DevBlockerPreview | null;
  onPreviewBlocker?: (blocker: DevBlockerPreview | null) => void;
  onStateSynced?: (state?: GameState) => MaybePromise<void>;
}) {
  const { restricted } = useDevEnv();
  const visible = !restricted && canSeeDevTools(granted);

  const [mode, setMode] = useState<DevPanelMode>(() => loadPanelMode('collapsed'));
  const [section, setSection] = useState<SectionKey>('scenarios');
  const [query, setQuery] = useState('');
  const [logExpanded, setLogExpanded] = useState(false);
  const [viewportW, setViewportW] = useState<number>(() => window.innerWidth);
  const [size, setSize] = useState<Size2>(studioSize);
  const [pos, setPos] = useState<Point2>(() => {
    const vp = viewport();
    const nextSize = studioSize();
    return clampPanel(
      loadPanelPosition() ?? defaultStudioPosition(vp.width, vp.height),
      vp,
      nextSize,
    );
  });

  const posRef = useRef<Point2>(pos);
  const modeRef = useRef<DevPanelMode>(mode);
  const lastExpandedRef = useRef<'studio' | 'dock-right'>(
    mode === 'dock-right' ? 'dock-right' : 'studio',
  );
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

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

  const syncHandler = onStateSynced ?? onAccountReset;
  const tools = useDevTools(dispatch, {
    onTeleportBase,
    onTeleportSpot,
    onAccountPromoted,
    onAccountReset,
    onReload,
    bridgeRef,
    onAutoCollapse: handleAutoCollapse,
    onStateSynced: syncHandler ? ({ state }) => syncHandler(state) : undefined,
    setToast: msg => setToast(msg),
    game,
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

  // 창 크기가 바뀌면 스튜디오 크기와 위치를 다시 가둔다
  useEffect(() => {
    const onResize = () => {
      const vp = viewport();
      const nextSize = studioSize();
      setViewportW(vp.width);
      setSize(nextSize);
      setPos(prev => {
        const clamped = clampPanel(prev, vp, nextSize);
        posRef.current = clamped;
        return clamped;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!visible) return null;

  const resolvedAccountInfo = accountInfo ?? DEFAULT_ACCOUNT_INFO;
  const isStudioOpen = mode === 'studio' || mode === 'dock-right';
  const isDocked = mode === 'dock-right';
  const useTopMenu = isDocked || viewportW < 640;

  const handleOpenOverlay = (target: DevOverlayTarget, arg?: string) => {
    if (bridgeRef?.current) {
      bridgeRef.current.openOverlay(target, arg);
      return;
    }
    tools.pushLog(false, `오버레이 열기 실패 (${target}) — 화면 브리지 미연결`);
  };

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mode !== 'studio') return;
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { dx: e.clientX - posRef.current.x, dy: e.clientY - posRef.current.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = clampPanel(
      { x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy },
      viewport(),
      size,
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
            onPreviewBlocker={onPreviewBlocker}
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
            onPreviewBlocker={onPreviewBlocker}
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
            onPreviewBlocker={onPreviewBlocker}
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
            onPreviewBlocker={onPreviewBlocker}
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
            onPreviewBlocker={onPreviewBlocker}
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
          className="fixed right-3 bottom-3 z-(--z-devtools) p-2 cursor-pointer text-text-dim hover:text-gold"
        >
          <PixelIcon glyph="key" size={20} />
        </Frame>
      )}

      {mode === 'mini' && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-3 z-(--z-devtools) max-w-[calc(100vw-16px)]">
          <MiniQaBar
            game={game}
            tools={tools}
            accountInfo={resolvedAccountInfo}
            previewBlocker={previewBlocker}
            onClearBlockerPreview={() => onPreviewBlocker?.(null)}
            onOpenStudio={() => setModeAndSave(lastExpandedRef.current)}
            onMinimizeToIcon={() => setModeAndSave('collapsed')}
          />
        </div>
      )}

      {isStudioOpen && (
        <Frame
          role="dialog"
          aria-label="테스트 스튜디오"
          className={cx(
            'fixed z-(--z-devtools) bg-bg flex flex-col text-sm',
            isDocked && 'right-2 top-2 bottom-2 w-[min(480px,calc(100vw-16px))]',
          )}
          style={
            isDocked
              ? undefined
              : { left: pos.x, top: pos.y, width: size.width, height: size.height }
          }
        >
          {/* 머리줄 — 중앙 스튜디오 모드에서는 끌어서 이동한다 */}
          <div
            className={cx(
              'flex flex-wrap items-center gap-2 px-3 py-2 border-b border-line select-none',
              !isDocked && 'cursor-move touch-none',
            )}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <PixelIcon glyph="key" size={14} className="text-gold shrink-0" />
              <span className="pf-accent text-base text-gold truncate">테스트 스튜디오</span>
              <Badge tone={resolvedAccountInfo.isGuest ? 'orange' : 'gold'} size="xs">
                {resolvedAccountInfo.isGuest ? '게스트' : '정식 계정'}
              </Badge>
              {!isDocked && (
                <span className="text-2xs text-text-dim whitespace-nowrap">F9 · 끌어서 이동</span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setModeAndSave(isDocked ? 'studio' : 'dock-right')}
              >
                {isDocked ? '중앙 창' : '우측 도킹'}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setModeAndSave('mini')}
              >
                미니 바로
              </Button>
              <IconButton
                type="button"
                glyph="close"
                size={14}
                tone="dim"
                aria-label="닫기"
                className="p-1"
                onClick={() => setModeAndSave('collapsed')}
              />
            </div>
          </div>

          {/* 상단 검색 줄 */}
          <div className="px-3 py-2 border-b border-line flex items-center gap-1.5 shrink-0">
            <TextInput
              value={query}
              placeholder="키워드 검색 (시나리오·해역·어종·의뢰·유물·길드·이벤트)"
              aria-label="테스트 스튜디오 검색"
              className="flex-1 min-w-0"
              onChange={e => setQuery(e.target.value)}
            />
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={query.length === 0}
              onClick={() => setQuery('')}
            >
              지우기
            </Button>
          </div>

          {/* 본문 — PC 중앙 스튜디오는 좌측 8구역 메뉴 + 우측 본문, 우측 도킹·모바일은 상단 2줄 격자 메뉴 + 하단 본문 */}
          {useTopMenu ? (
            <div className="flex-1 min-h-0 flex flex-col">
              <div
                className="grid grid-cols-4 gap-1 px-3 py-2 border-b border-line shrink-0"
                role="navigation"
                aria-label="테스트 스튜디오 구역"
              >
                {SECTIONS.map(item => (
                  <Button
                    key={item.key}
                    type="button"
                    size="xs"
                    full
                    variant={section === item.key ? 'primary' : 'ghost'}
                    pressed={section === item.key}
                    onClick={() => setSection(item.key)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <div className="flex-1 min-h-0 pf-scroll-panel pf-vscroll px-3 py-3">
                {renderSection()}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex">
              <div
                className="w-40 shrink-0 border-r border-line p-2 flex flex-col gap-1 pf-scroll-panel pf-vscroll"
                role="navigation"
                aria-label="테스트 스튜디오 구역"
              >
                {SECTIONS.map(item => (
                  <Button
                    key={item.key}
                    type="button"
                    size="xs"
                    full
                    variant={section === item.key ? 'primary' : 'ghost'}
                    pressed={section === item.key}
                    className="justify-start text-left"
                    onClick={() => setSection(item.key)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <div className="flex-1 min-h-0 pf-scroll-panel pf-vscroll px-3 py-3">
                {renderSection()}
              </div>
            </div>
          )}

          {/* 하단 1줄 접이식 실행 상태·로그 바 */}
          <div
            className="shrink-0 border-t border-line flex flex-col"
            aria-label="실행 기록"
          >
            <div className="px-3 py-1.5 flex items-center gap-2 text-xs">
              {latestLog && (
                <PixelIcon
                  glyph={latestLog.ok ? 'checkOn' : 'checkOff'}
                  size={12}
                  className={cx('shrink-0', latestLog.ok ? 'text-accent' : 'text-danger')}
                />
              )}
              <span
                className={cx(
                  'flex-1 min-w-0 truncate',
                  latestLog && !latestLog.ok ? 'text-danger' : 'text-text-dim',
                )}
              >
                {tools.busy
                  ? '실행 중...'
                  : latestLog
                    ? latestLog.text
                    : '실행 기록 없음 · 서버 명령은 스테이징·로컬 서버에서만 동작한다'}
              </span>
              <Badge tone="dim" size="2xs">{tools.log.length}건</Badge>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-expanded={logExpanded}
                onClick={() => setLogExpanded(prev => !prev)}
              >
                {logExpanded ? '접기' : '펼치기'}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={tools.log.length === 0}
                onClick={() => tools.clearLog()}
              >
                비우기
              </Button>
            </div>
            {logExpanded && (
              <ul
                className="max-h-36 border-t border-line/60 px-3 py-1.5 pf-scroll-panel pf-vscroll flex flex-col gap-0.5 text-xs"
                aria-label="실행 기록 목록"
              >
                {tools.log.length === 0 ? (
                  <li className="text-text-dim">기록된 실행 결과가 없다.</li>
                ) : (
                  tools.log.map(entry => (
                    <li
                      key={entry.id}
                      className={cx(
                        'flex items-start gap-1.5',
                        entry.ok ? 'text-text' : 'text-danger',
                      )}
                    >
                      <PixelIcon
                        glyph={entry.ok ? 'checkOn' : 'checkOff'}
                        size={12}
                        className="mt-0.5 shrink-0"
                      />
                      <span>{entry.text}</span>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        </Frame>
      )}
    </>
  );
}
