import { useCallback, useState } from 'react';
import type { AccountLockState } from '../../../../features/display/model/menuLock';
import {
  EVENTS_GATE_COPY,
  partitionEventList,
  selectEndedSettleableChampionshipId,
  selectEventChampionshipView,
  selectEventDrawView,
  selectEventList,
  selectEventTrioView,
  selectUnrevealedEventIds,
  summarizePersonalReveal,
  type EventListGroup,
  type EventListItemView,
} from '../../../../features/events/model/events';
import { useEvents } from '../../../../features/events/service/useEvents';
import { emitEventPullCue, type PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import type { Look } from '../../../../game/content/wardrobe';
import type { GameState } from '../../../../game/rules/logic';
import { MarkDot } from '../../../ui/AttentionMark';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import EmptyState from '../../../ui/EmptyState';
import Frame from '../../../ui/Frame';
import Inset from '../../../ui/Inset';
import Modal from '../../../ui/Modal';
import ModalCard from '../../../ui/ModalCard';
import PixelIcon from '../../../ui/PixelIcon';
import Skeleton from '../../../ui/Skeleton';
import TabBar from '../../../ui/TabBar';
import { SCROLL_Y } from '../../../ui/scrollArea';
import EventLuckDetail from './EventLuckDetail';
import EventTourneyDetail, { type TourneyTab } from './EventTourneyDetail';
import EventTrioDetail from './EventTrioDetail';

function LiveEventCard({ item, onSelect }: { item: EventListItemView; onSelect: () => void }) {
  const inlineBadge = item.badges.length === 1 ? item.badges[0] : null;
  return (
    <Frame
      as="button"
      type="button"
      onClick={onSelect}
      className="w-full p-3 mobile:p-2.5 flex items-center gap-3 text-left cursor-pointer hover:border-gold min-h-[78px] mobile:min-h-[70px]"
    >
      <Inset
        tone="light"
        border="line"
        className="relative size-[46px] mobile:size-[40px] shrink-0 flex items-center justify-center"
      >
        <PixelIcon glyph={item.glyph} size={22} className="text-gold" />
        {item.hasAlert && <MarkDot tone="gold" />}
      </Inset>
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <span className="text-sm font-bold text-text truncate">{item.title}</span>
        <span className="text-xs text-text-dim truncate">{item.summary}</span>
        {item.badges.length >= 2 && (
          <div className="flex flex-wrap items-center gap-1">
            {item.badges.map(b => (
              <Badge key={b.label} tone={b.tone} size="2xs" inline>
                {b.label}
              </Badge>
            ))}
          </div>
        )}
      </div>
      <span className="ml-auto shrink-0 inline-flex items-center gap-1.5 text-xs font-bold text-gold whitespace-nowrap">
        {(inlineBadge || item.remainingText) && (
          <span className="flex items-center gap-1.5 mobile:flex-col mobile:items-end mobile:gap-0.5">
            {inlineBadge && (
              <Badge tone={inlineBadge.tone} size="2xs" inline>
                {inlineBadge.label}
              </Badge>
            )}
            {item.remainingText && <span>{item.remainingText}</span>}
          </span>
        )}
        <PixelIcon glyph="caretRight" size={12} className="text-text-dim" />
      </span>
    </Frame>
  );
}

function PastEventCard({ item, onSelect }: { item: EventListItemView; onSelect: () => void }) {
  const highlight = item.unrevealedResult || item.hasAlert;
  const inlineBadge = item.badges.length === 1 ? item.badges[0] : null;
  return (
    <Inset
      as="button"
      type="button"
      tone="deep"
      border={highlight ? 'gold' : 'line-dim'}
      hoverAccent
      onClick={onSelect}
      className="w-full p-3 mobile:p-2.5 flex items-center gap-3 text-left cursor-pointer min-h-[78px] mobile:min-h-[70px]"
    >
      <Inset
        tone="deep"
        border={highlight ? 'gold' : 'line-dim'}
        className="relative size-[42px] mobile:size-[38px] shrink-0 flex items-center justify-center"
      >
        <PixelIcon glyph={item.glyph} size={20} className={highlight ? 'text-gold' : 'text-text-dim'} />
        {highlight && <MarkDot tone="gold" />}
      </Inset>
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <span className={cx('text-sm font-bold truncate', highlight ? 'text-text' : 'text-text-dim')}>
          {item.title}
        </span>
        <span className="text-xs text-text-dim truncate">{item.summary}</span>
        {item.badges.length >= 2 && (
          <div className="flex flex-wrap items-center gap-1">
            {item.badges.map(b => (
              <Badge key={b.label} tone={b.tone} size="2xs" inline>
                {b.label}
              </Badge>
            ))}
          </div>
        )}
      </div>
      <span className="ml-auto shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap">
        {inlineBadge && (
          <Badge tone={inlineBadge.tone} size="2xs" inline>
            {inlineBadge.label}
          </Badge>
        )}
        <PixelIcon glyph="caretRight" size={12} className="text-text-dim" />
      </span>
    </Inset>
  );
}

/** 이벤트 창 (1단계 진행 중/지난 이벤트 목록과 2단계 이벤트별 상세 화면, 연속 결과 확인을 제공한다) */
export default function EventsModal({
  accountState,
  game,
  nickname = null,
  busy = false,
  initialEventId = null,
  initialTourneyTab,
  onEnterEventZone,
  onLeaveEventZone,
  onSettleEventReward,
  onConnectGoogle,
  onClose,
}: {
  accountState: AccountLockState;
  game: Pick<GameState, 'boat' | 'hats' | 'location'> & { look?: Look };
  nickname?: string | null;
  busy?: boolean;
  initialEventId?: string | null;
  initialTourneyTab?: TourneyTab;
  onEnterEventZone: (eventId: string) => void;
  onLeaveEventZone: () => void;
  onSettleEventReward: (eventId: string) => void;
  onConnectGoogle?: () => void;
  onClose: () => void;
}) {
  const { snap, loaded, failed, offline, refresh, reveal } = useEvents({ enabled: accountState === 'account' });
  const [selectedId, setSelectedId] = useState<string | null>(initialEventId);
  const [tourneyTab, setTourneyTab] = useState<TourneyTab>(initialTourneyTab ?? 'rank');
  const [selectedTab, setSelectedTab] = useState<EventListGroup | null>(null);
  const [dialogHost, setDialogHost] = useState<HTMLDivElement | null>(null);

  const handlePullSfx = useCallback((cue: PullRevealSfxCue = 'hook') => {
    emitEventPullCue(cue);
  }, []);

  const handleBackToList = useCallback(() => {
    setTourneyTab('rank');
    setSelectedId(null);
  }, []);

  const selectedEvent = snap?.events.find(e => e.id === selectedId) ?? null;
  const unrevealedIds = selectUnrevealedEventIds(snap, accountState);
  const settleableChampId = selectEndedSettleableChampionshipId(snap, accountState);

  const renderBody = () => {
    if (accountState === 'guest') {
      return (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4 text-center">
          <Inset tone="deep" className="size-12 flex items-center justify-center">
            <PixelIcon glyph="trophy" size={24} className="text-gold" />
          </Inset>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-bold text-text">{EVENTS_GATE_COPY.guestTitle}</span>
            <span className="text-xs text-text-dim">{EVENTS_GATE_COPY.guestDesc}</span>
          </div>
          {onConnectGoogle && (
            <Button variant="primary" onClick={onConnectGoogle}>
              {EVENTS_GATE_COPY.guestAction}
            </Button>
          )}
        </div>
      );
    }

    if (accountState === 'unverified') {
      return (
        <EmptyState
          glyph="lock"
          message={EVENTS_GATE_COPY.unverifiedDesc}
        />
      );
    }

    if (!loaded) {
      return (
        <div className="flex flex-col gap-2 py-2">
          <Skeleton className="h-[78px] w-full" />
          <Skeleton className="h-[78px] w-full" />
          <Skeleton className="h-[78px] w-full" />
        </div>
      );
    }

    if (failed) {
      return (
        <EmptyState
          glyph="warn"
          iconTone="danger"
          message="이벤트를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요."
          action={<Button size="sm" onClick={refresh}>다시 불러오기</Button>}
        />
      );
    }

    if (offline || !snap || snap.events.length === 0) {
      return (
        <EmptyState
          glyph="trophy"
          message="열린 이벤트가 없어요."
        />
      );
    }

    if (selectedEvent) {
      const remainingIds = unrevealedIds.filter(id => id !== selectedEvent.id);
      const remainingCount = remainingIds.length;
      const nextEventId = remainingIds[0] ?? null;
      const onNextEvent = nextEventId
        ? () => {
            setTourneyTab('rank');
            setSelectedId(nextEventId);
          }
        : undefined;
      const onGoSettle = settleableChampId
        ? () => {
            setTourneyTab('settle');
            setSelectedId(settleableChampId);
          }
        : undefined;
      const onRequestReveal = async () => {
        const res = await reveal(selectedEvent.id);
        return summarizePersonalReveal(selectedEvent.kind, res.reveal);
      };

      if (selectedEvent.kind === 'trio') {
        const trioView = selectEventTrioView(snap, selectedEvent.id, undefined, game.look, nickname);
        if (trioView) {
          return (
            <EventTrioDetail
              key={selectedEvent.id}
              view={trioView}
              remainingCount={remainingCount}
              dialogHost={dialogHost}
              onRequestReveal={onRequestReveal}
              onNextEvent={onNextEvent}
              onGoSettle={onGoSettle}
              onPullSfx={handlePullSfx}
              onBack={handleBackToList}
            />
          );
        }
      } else if (selectedEvent.kind === 'championship') {
        const champView = selectEventChampionshipView(snap, selectedEvent.id, game, undefined, nickname);
        if (champView) {
          return (
            <EventTourneyDetail
              key={selectedEvent.id}
              view={champView}
              busy={busy}
              activeTab={tourneyTab}
              onTabChange={setTourneyTab}
              remainingCount={remainingCount}
              dialogHost={dialogHost}
              onEnterZone={() => onEnterEventZone(selectedEvent.id)}
              onLeaveZone={onLeaveEventZone}
              onSettle={() => onSettleEventReward(selectedEvent.id)}
              onRequestReveal={onRequestReveal}
              onNextEvent={onNextEvent}
              onGoSettle={onGoSettle}
              onPullSfx={handlePullSfx}
              onBack={handleBackToList}
            />
          );
        }
      } else {
        const drawView = selectEventDrawView(snap, selectedEvent.id, undefined, nickname, game.look);
        if (drawView) {
          return (
            <EventLuckDetail
              key={selectedEvent.id}
              view={drawView}
              remainingCount={remainingCount}
              dialogHost={dialogHost}
              onRequestReveal={onRequestReveal}
              onNextEvent={onNextEvent}
              onGoSettle={onGoSettle}
              onPullSfx={handlePullSfx}
              onBack={handleBackToList}
            />
          );
        }
      }
    }

    const items = selectEventList(snap, accountState);
    const partition = partitionEventList(items);
    const activeTab: EventListGroup = selectedTab ?? partition.defaultTab;
    const visibleItems = activeTab === 'live' ? partition.live : partition.past;

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2.5">
        <TabBar
          inline
          tabs={[
            {
              key: 'live' as EventListGroup,
              label: '진행 중',
              count: partition.live.length,
              alert: partition.liveHasAlert,
            },
            {
              key: 'past' as EventListGroup,
              label: '지난 이벤트',
              count: partition.past.length,
              alert: partition.pastHasAlert,
            },
          ]}
          activeKey={activeTab}
          onSelect={setSelectedTab}
        />
        {visibleItems.length === 0 ? (
          <EmptyState
            glyph="trophy"
            message={activeTab === 'live' ? '진행 중인 이벤트가 없어요.' : '지난 이벤트가 없어요.'}
          />
        ) : (
          <div
            className={`flex-1 min-h-0 flex flex-col gap-2 pr-1 ${SCROLL_Y}`}
            aria-label={activeTab === 'live' ? '진행 중인 이벤트 목록' : '지난 이벤트 목록'}
          >
            {visibleItems.map(item => (
              activeTab === 'live' ? (
                <LiveEventCard
                  key={item.id}
                  item={item}
                  onSelect={() => {
                    setTourneyTab('rank');
                    setSelectedId(item.id);
                  }}
                />
              ) : (
                <PastEventCard
                  key={item.id}
                  item={item}
                  onSelect={() => {
                    setTourneyTab('rank');
                    setSelectedId(item.id);
                  }}
                />
              )
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal layer="stage" md height={560} mobileFixed onClose={onClose}>
      <ModalCard title="이벤트" onClose={onClose} fixed>
        {renderBody()}
      </ModalCard>
      <div ref={setDialogHost} />
    </Modal>
  );
}
