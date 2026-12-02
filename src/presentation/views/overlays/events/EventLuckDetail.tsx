import { useState } from 'react';
import {
  isEventResultRevealed,
  markEventResultRevealed,
  type EventDrawDayBoardMyView,
  type EventDrawDayBoardRowView,
  type EventDrawDayBoardView,
  type EventDrawDayView,
  type EventDrawView,
} from '../../../../features/events/model/events';
import { fortuneShortName } from '../../../../features/fortune/model/fortune';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import Inset from '../../../ui/Inset';
import Note from '../../../ui/Note';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import TabBar from '../../../ui/TabBar';
import { cx } from '../../../ui/cx';
import { fmtNum } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';
import { FortuneMotifIcon } from '../fortune/fortuneParts';
import EventBobberReveal from './EventBobberReveal';
import { EventDepthHeader, EventPodium, EventRankRows, EventRewardPinBlock } from './eventParts';

type LuckTab = 'rank' | 'board';

/** 점괘판에서 처음 고를 날짜 — 오늘(없으면 가장 최근 지난 날) */
function initialLuckDay(view: EventDrawView): EventDrawDayView | null {
  const days = view.days;
  const today = days.find(d => d.day === view.todayDay);
  if (today) return today;
  const past = [...days].reverse().find(d => view.todayDay === null || d.day < view.todayDay);
  return past ?? days[0] ?? null;
}

function LuckRankTab({
  view,
  revealed,
  onReveal,
  onReplay,
}: {
  view: EventDrawView;
  revealed: boolean;
  onReveal: () => void;
  onReplay: () => void;
}) {
  if (view.drawn && !revealed) {
    return (
      <div className="flex flex-col gap-2.5">
        <EventBobberReveal onReveal={onReveal} />
      </div>
    );
  }

  if (view.drawn && revealed) {
    const tieDrawn = view.tieCount > 1;
    return (
      <div className="flex flex-col gap-2.5">
        <Note size="xs" className="my-0">
          {tieDrawn
            ? '공동 1위 후보 가운데 추첨으로 최종 1위가 정해졌어요.'
            : '집계 기록으로 이번 회차 단독 1위가 확정됐어요.'}
        </Note>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="text-xs font-bold text-text">최종 발표</span>
            {view.eligibleCount > 0 && (
              <span className="text-2xs text-text-dim whitespace-nowrap">
                총 {fmtNum(view.eligibleCount)}명 참여
              </span>
            )}
            {tieDrawn && <Badge tone="gold" size="2xs">동점 추첨 선정</Badge>}
          </div>
          <Button size="xs" onClick={onReplay}>다시 보기</Button>
        </div>
        {view.winners.length > 0 && (
          <Inset tone="base" className="p-2.5 flex flex-wrap items-center gap-2" aria-label="당첨자 발표">
            {view.winners.map((w, idx) => (
              <Inset
                key={`${w.rank}-${w.nickname}-${idx}`}
                tone="light"
                border={w.me ? 'accent' : 'gold'}
                className="px-2.5 py-1.5 flex items-center gap-2"
              >
                <PersonSprite look={w.look} scale={2} ariaLabel={w.nickname} />
                <span className={cx('text-xs font-bold', w.me ? 'text-accent' : 'text-text')}>
                  {w.nickname}
                </span>
                {w.me && <Badge tone="accent" size="2xs">나</Badge>}
              </Inset>
            ))}
          </Inset>
        )}
        <EventPodium podium={view.podium} scoreIcon="clover" />
        {view.won && (
          <Inset tone="light" border="gold" className="p-3 flex flex-col items-center gap-2.5 text-center">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-gold break-keep">
              <PixelIcon glyph="trophy" size={16} className="shrink-0" />
              <span>천하제일 행운왕 1위를 축하해요! 보상은 우편함에서 확인해 주세요.</span>
            </div>
            {view.rewardPin && (
              <EventRewardPinBlock rewardPin={view.rewardPin} expiryText={view.expiryText} />
            )}
          </Inset>
        )}
        <EventRankRows rows={view.rows} myRow={view.myRow} scoreIcon="clover" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <Note size="xs" className="my-0">
        {view.status === 'ended'
          ? '운세 점수 집계가 마감됐어요. 최종 발표가 나면 이곳에서 결과를 확인할 수 있어요.'
          : '매일 모은 오늘의 운세 누적 점수로 순위를 겨뤄요.'}
      </Note>
      <EventPodium podium={view.podium} scoreIcon="clover" />
      <EventRankRows rows={view.rows} myRow={view.myRow} scoreIcon="clover" />
    </div>
  );
}

function DayBoardRow({ row }: { row: EventDrawDayBoardRowView }) {
  return (
    <div
      className={cx(
        'grid grid-cols-[1.5rem_auto_minmax(0,1fr)_auto] items-center gap-2 py-1.5 text-xs',
        row.me && 'bg-accent/10 -mx-2.5 px-2.5',
      )}
    >
      <span className={cx('pf-accent text-center', row.rank === 1 ? 'text-gold' : 'text-text-dim')}>
        {row.rank}위
      </span>
      <PersonSprite look={row.look} scale={2} ariaLabel={`${row.rank}위 ${row.nickname}`} />
      <span className="min-w-0 flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className={cx('truncate text-sm font-bold', row.me ? 'text-accent' : 'text-text')}>
            {row.nickname}
          </span>
          {row.me && <Badge tone="accent" size="2xs">나</Badge>}
        </span>
        <span className="inline-flex items-center gap-1 min-w-0 text-2xs text-text-dim">
          <FortuneMotifIcon kind={row.kind} index={row.index} size={12} />
          <span className="truncate">{fortuneShortName({ kind: row.kind, index: row.index })}</span>
        </span>
      </span>
      <span className="pf-accent text-gold whitespace-nowrap">{fmtNum(row.score)}점</span>
    </div>
  );
}

/** 상위 10명 밖일 때 목록 맨 아래에 붙는 내 순위 줄 — 목록과 같은 칸 폭을 유지한다 */
function DayBoardMyRow({ my }: { my: EventDrawDayBoardMyView }) {
  return (
    <div className="grid grid-cols-[1.5rem_auto_minmax(0,1fr)_auto] items-center gap-2 py-1.5 text-xs bg-accent/10 -mx-2.5 px-2.5">
      <span className="pf-accent text-center text-text-dim">{my.rank}위</span>
      <span className="w-8" aria-hidden="true" />
      <span className="min-w-0 flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className="truncate text-sm font-bold text-accent">{my.nickname}</span>
          <Badge tone="accent" size="2xs">나</Badge>
        </span>
        <span className="inline-flex items-center gap-1 min-w-0 text-2xs text-text-dim">
          <FortuneMotifIcon kind={my.kind} index={my.index} size={12} />
          <span className="truncate">{fortuneShortName({ kind: my.kind, index: my.index })}</span>
        </span>
      </span>
      <span className="pf-accent text-gold whitespace-nowrap">{fmtNum(my.score)}점</span>
    </div>
  );
}

function DayBoardHead({
  board,
  selected,
  todayDay,
  dayIndex,
}: {
  board: EventDrawDayBoardView;
  selected: EventDrawDayView;
  todayDay: string | null;
  dayIndex: number;
}) {
  const missed = !board.upcoming && selected.status !== 'attended';
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <div className="inline-flex items-baseline gap-1.5 min-w-0">
        <span className="pf-accent text-sm font-bold text-gold">{board.label}</span>
        <span className="text-2xs text-text-dim whitespace-nowrap">
          {selected.day === todayDay ? '오늘' : `${dayIndex + 1}일째`}
        </span>
      </div>
      <span className="text-2xs text-text-dim whitespace-nowrap">
        {board.upcoming
          ? '아직 오지 않은 날'
          : missed
            ? `미출석, ${fmtNum(board.attendedCount)}명 기록`
            : `${fmtNum(board.attendedCount)}명 기록`}
      </span>
    </div>
  );
}

function LuckDayBoard({ view, activeDay }: { view: EventDrawView; activeDay: EventDrawDayView }) {
  const dayIndex = view.days.findIndex(d => d.day === activeDay.day);
  const found = view.dayBoards.find(b => b.day === activeDay.day);
  const board: EventDrawDayBoardView = found ?? {
    day: activeDay.day,
    label: activeDay.label,
    attendedCount: 0,
    upcoming: activeDay.status === 'upcoming',
    rows: [],
    my: null,
  };
  const showEmpty = board.rows.length === 0 && board.my === null;
  const emptyText = board.upcoming
    ? '아직 오지 않은 날이에요.'
    : activeDay.status === 'attended'
      ? '이 날짜에는 아직 기록이 없어요.'
      : '이 날짜에는 내 기록이 없어요.';

  return (
    <Inset tone="base" aria-label="날짜별 순위" className="px-0 py-0 overflow-hidden">
      <DayBoardHead board={board} selected={activeDay} todayDay={view.todayDay} dayIndex={dayIndex} />
      <div className="border-t border-line">
        {showEmpty ? (
          <p className="m-0 px-3 py-3 text-2xs text-text-dim">{emptyText}</p>
        ) : (
          <Inset divided borderless className="px-2.5 py-0">
            {board.rows.map(row => <DayBoardRow key={`${row.rank}-${row.nickname}`} row={row} />)}
            {board.my && <DayBoardMyRow my={board.my} />}
          </Inset>
        )}
      </div>
    </Inset>
  );
}

function LuckBoardTab({ view }: { view: EventDrawView }) {
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const selected = (pickedDay !== null ? view.days.find(d => d.day === pickedDay) : undefined)
    ?? initialLuckDay(view);
  return (
    <div className="flex flex-col gap-2.5">
      <Note size="xs" className="my-0">날짜를 고르면 그날의 점괘와 순위를 볼 수 있어요.</Note>
      <Inset tone="light" border="gold" className="px-3 py-2 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5">
          <PixelIcon glyph="clover" size={14} className="text-gold shrink-0" />
          <span className="text-xs text-text-dim">누적 점수</span>
          <span className="pf-accent text-base font-bold text-gold">{fmtNum(view.totalScore)}점</span>
        </div>
        <Badge tone="accent">출석 {view.attendedDays}일</Badge>
      </Inset>

      <div className="grid grid-cols-5 gap-2 mobile:grid-cols-3" aria-label="행운 출석 점괘판">
        {view.days.map(day => {
          const isSelected = selected?.day === day.day;
          return (
            <Inset
              as="button"
              type="button"
              key={day.day}
              tone={isSelected || day.status === 'attended' ? 'light' : 'deep'}
              border={isSelected ? 'gold' : day.status === 'upcoming' ? 'line-dim' : 'line'}
              data-day-status={day.status}
              aria-pressed={isSelected}
              onClick={() => setPickedDay(day.day)}
              hoverAccent={!isSelected}
              className={cx(
                'p-2 flex flex-col items-center justify-between gap-1 text-center min-h-[78px] cursor-pointer',
                day.status === 'upcoming' && 'border-dashed',
              )}
            >
              <span className={cx('text-2xs font-bold', isSelected ? 'text-gold' : 'text-text-dim')}>
                {day.label}
              </span>
              {day.status === 'attended' && day.kind && day.index ? (
                <>
                  <FortuneMotifIcon kind={day.kind} index={day.index} size={18} />
                  <span className="text-2xs font-bold text-text truncate max-w-full">{day.fortuneShort}</span>
                  <span className="inline-flex items-center gap-0.5 pf-accent text-xs font-bold text-gold">
                    <PixelIcon glyph="clover" size={10} className="text-gold shrink-0" />
                    {day.score}
                  </span>
                </>
              ) : day.status === 'upcoming' ? (
                <span className="text-2xs text-text-dim my-auto">예정</span>
              ) : (
                <span className="text-2xs text-text-dim my-auto">미출석</span>
              )}
            </Inset>
          );
        })}
      </div>

      {selected && <LuckDayBoard view={view} activeDay={selected} />}

      <Note size="xs" className="my-0">동점이면 기간 누적 점수, 출석 일수가 많은 쪽이 앞서요.</Note>
    </div>
  );
}

/** 이벤트 3(천하제일 행운왕) 상세 화면 */
export default function EventLuckDetail({
  view,
  onBack,
}: {
  view: EventDrawView;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<LuckTab>('rank');
  const [revealed, setRevealed] = useState(() => isEventResultRevealed(view.eventId));

  const handleReveal = () => {
    markEventResultRevealed(view.eventId);
    setRevealed(true);
  };

  return (
    <div className="flex flex-col gap-2.5 flex-1 min-h-0">
      <EventDepthHeader
        title={view.title}
        summary={view.summary}
        remainingText={view.remainingText}
        badge={view.statusLabel ? <Badge tone={view.statusTone}>{view.statusLabel}</Badge> : undefined}
        onBack={onBack}
      />

      <TabBar
        inline
        tabs={[
          { key: 'rank' as LuckTab, label: '순위', icon: <PixelIcon glyph="trophy" size={12} /> },
          { key: 'board' as LuckTab, label: '점괘판', icon: <PixelIcon glyph="clover" size={12} /> },
        ]}
        activeKey={tab}
        onSelect={setTab}
      />

      <div className={`flex-1 min-h-0 flex flex-col gap-2.5 pr-1 ${SCROLL_Y}`}>
        {tab === 'rank' ? (
          <LuckRankTab
            view={view}
            revealed={revealed}
            onReveal={handleReveal}
            onReplay={() => setRevealed(false)}
          />
        ) : (
          <LuckBoardTab view={view} />
        )}
      </div>
    </div>
  );
}
