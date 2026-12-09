import { useCallback } from 'react';
import {
  UPCOMING_EVENT_NOTICE,
  type EventPersonalPullSummary,
  type EventTrioView,
} from '../../../../features/events/model/events';
import type { PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import Badge from '../../../ui/Badge';
import { cx } from '../../../ui/cx';
import Inset from '../../../ui/Inset';
import Note from '../../../ui/Note';
import PixelIcon from '../../../ui/PixelIcon';
import FishSprite from '../../../ui/fish/FishSprite';
import { RarityText } from '../../../ui/fish/RarityTag';
import { fmtNum } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';
import EventResultOverlay, { EventResultButton, useEventResultOverlay } from './EventResultOverlay';
import { EventDepthHeader } from './eventParts';

function trioSlotGridClass(count: number): string {
  if (count <= 1) return 'grid-cols-1';
  if (count === 2 || count === 4) return 'grid-cols-2 mobile:grid-cols-1';
  return 'grid-cols-3 mobile:grid-cols-1';
}

/** 목표 어종 추첨형 이벤트 상세 화면 (1~5종 가변 슬롯과 본인 결과 확인 전용 오버레이) */
export default function EventTrioDetail({
  view,
  remainingCount = 0,
  dialogHost,
  onRequestReveal,
  onNextEvent,
  onGoSettle,
  onPullSfx,
  onBack,
}: {
  view: EventTrioView;
  remainingCount?: number;
  dialogHost?: HTMLElement | null;
  onRequestReveal?: () => Promise<EventPersonalPullSummary>;
  onNextEvent?: () => void;
  onGoSettle?: () => void;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
  onBack: () => void;
}) {
  const { open, openOverlay, closeOverlay, revealed } = useEventResultOverlay(view.resultStage);
  const handleGoSettle = useCallback(() => {
    closeOverlay();
    onGoSettle?.();
  }, [closeOverlay, onGoSettle]);

  return (
    <div className="flex flex-col gap-2.5 flex-1 min-h-0">
      <EventDepthHeader
        title={view.title}
        summary={view.summary}
        remainingText={view.remainingText}
        badge={<Badge tone={view.statusTone}>{view.statusLabel}</Badge>}
        action={view.resultStage?.canPull ? <EventResultButton revealed={revealed} onClick={openOverlay} /> : undefined}
        onBack={onBack}
      />
      <div className={`flex-1 min-h-0 flex flex-col gap-3 pr-1 ${SCROLL_Y}`}>
        <div
          className={cx('grid gap-2', trioSlotGridClass(view.slots.length))}
          aria-label="목표 어종 목록"
        >
          {view.slots.map(slot => (
            <Inset
              key={`${slot.fishId}-${slot.form}`}
              tone={slot.completed ? 'light' : 'deep'}
              border={slot.rarity === 'legendary' ? 'legend' : slot.rarity}
              className="p-2.5 flex flex-col items-center gap-1.5 text-center"
            >
              <div className="w-full flex items-center justify-between gap-1 text-2xs">
                <RarityText rarity={slot.rarity} />
                <Badge tone={slot.completed ? 'gold' : 'dim'} size="2xs">
                  {slot.completed ? '완료' : '미달성'}
                </Badge>
              </div>
              <span className="inline-flex h-[44px] w-[84px] shrink-0 items-center justify-center my-0.5">
                {slot.fish ? (
                  <FishSprite
                    fish={slot.fish}
                    preset="icon"
                    form={slot.form}
                    discovered
                    ariaLabel={slot.name}
                  />
                ) : (
                  <PixelIcon glyph="fish" size={20} className="text-text-dim" />
                )}
              </span>
              <span className="text-sm font-bold text-text">{slot.name}</span>
              <span className="text-2xs text-text-dim">{slot.formLabel}</span>
              {slot.habitatLabel && (
                <span className="text-2xs text-accent leading-tight break-keep">
                  {slot.habitatLabel}
                </span>
              )}
            </Inset>
          ))}
        </div>

        {view.status === 'upcoming' ? (
          <Inset tone="deep" border="line-dim" className="p-3 flex flex-col gap-1 text-xs text-text-dim">
            <p className="m-0 break-keep">{UPCOMING_EVENT_NOTICE}</p>
          </Inset>
        ) : view.resultStage?.staticNotice ? (
          <Inset tone="deep" border="line-dim" className="p-3 flex flex-col gap-1 text-xs">
            <span className="font-bold text-text-dim">{view.resultStage.staticNotice.title}</span>
            <p className="m-0 text-text-dim break-keep">{view.resultStage.staticNotice.body}</p>
          </Inset>
        ) : view.resultStage ? (
          view.eligibleCount > 0 && (
            <Note size="xs" className="my-0">
              총 응모 인원 {fmtNum(view.eligibleCount)}명
            </Note>
          )
        ) : view.status === 'ended' ? (
          <Inset tone="deep" className="p-3 flex flex-col gap-1.5 text-xs text-text-dim">
            <p className="m-0 text-text font-bold break-keep">
              {view.completed
                ? '자동 응모가 완료됐어요. 결과 준비가 끝나면 직접 낚아 확인할 수 있어요.'
                : '기간 안에 목표 어종을 다 낚지 못해 응모되지 않았어요.'}
            </p>
            {view.completed && view.eligibleCount > 0 && (
              <p className="m-0">
                총 응모 인원 {fmtNum(view.eligibleCount)}명
              </p>
            )}
          </Inset>
        ) : (
          <Inset tone="deep" className="p-3 flex flex-col gap-1.5 text-xs text-text-dim">
            <p className="m-0 text-text font-bold">
              {view.completed
                ? `목표 어종 ${view.totalCount}종을 모두 낚아 자동 응모가 완료됐어요.`
                : `목표 어종 ${view.totalCount}마리를 모두 낚으면 추첨에 자동 응모돼요.`}
            </p>
            <p className="m-0">
              이벤트 기간 안에 정해진 형태로 새로 낚아야 달성할 수 있어요.
            </p>
            <p className="m-0">
              종료 뒤 결과 확인 창에서 직접 결과를 낚아 당첨 여부를 확인할 수 있어요.
            </p>
          </Inset>
        )}
      </div>
      <EventResultOverlay
        open={open}
        stage={view.resultStage}
        remainingCount={remainingCount}
        dialogHost={dialogHost}
        onRequestReveal={onRequestReveal}
        onNextEvent={onNextEvent}
        onGoSettle={onGoSettle ? handleGoSettle : undefined}
        onGoList={onBack}
        onClose={closeOverlay}
        onPullSfx={onPullSfx}
      />
    </div>
  );
}
