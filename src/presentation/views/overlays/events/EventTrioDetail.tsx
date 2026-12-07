import type { EventTrioView } from '../../../../features/events/model/events';
import type { PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import Badge from '../../../ui/Badge';
import { cx } from '../../../ui/cx';
import Inset from '../../../ui/Inset';
import PixelIcon from '../../../ui/PixelIcon';
import FishSprite from '../../../ui/fish/FishSprite';
import { RarityText } from '../../../ui/fish/RarityTag';
import { fmtNum } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';
import EventResultOverlay, { EventResultButton, useEventResultOverlay } from './EventResultOverlay';
import { EventDepthHeader, EventWinnerRewardBox } from './eventParts';

function trioSlotGridClass(count: number): string {
  if (count <= 1) return 'grid-cols-1';
  if (count === 2 || count === 4) return 'grid-cols-2 mobile:grid-cols-1';
  return 'grid-cols-3 mobile:grid-cols-1';
}

/** 목표 어종 추첨형 이벤트 상세 화면 (1~5종 가변 슬롯과 결과 확인 전용 오버레이) */
export default function EventTrioDetail({
  view,
  dialogHost,
  onPullSfx,
  onBack,
}: {
  view: EventTrioView;
  dialogHost?: HTMLElement | null;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
  onBack: () => void;
}) {
  const { open, openOverlay, closeOverlay, revealed } = useEventResultOverlay(view.resultStage);

  return (
    <div className="flex flex-col gap-2.5 flex-1 min-h-0">
      <EventDepthHeader
        title={view.title}
        summary={view.summary}
        remainingText={view.remainingText}
        badge={<Badge tone={view.statusTone}>{view.statusLabel}</Badge>}
        action={view.resultStage ? <EventResultButton revealed={revealed} onClick={openOverlay} /> : undefined}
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
              {slot.fish && (
                <FishSprite
                  fish={slot.fish}
                  preset="icon"
                  form={slot.form}
                  discovered
                  ariaLabel={slot.name}
                  className="my-0.5"
                />
              )}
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

        {view.resultStage ? (
          <Inset tone="deep" className="p-3 flex flex-col gap-1.5 text-xs text-text-dim">
            <p className="m-0 text-text font-bold break-keep">
              추첨 결과가 발표됐어요. 오른쪽 위 결과 확인 버튼에서 당첨자와 내 참여 결과를 확인할 수 있어요.
            </p>
            {view.eligibleCount > 0 && (
              <p className="m-0">
                총 응모 인원 {fmtNum(view.eligibleCount)}명
              </p>
            )}
          </Inset>
        ) : view.status === 'ended' ? (
          <Inset tone="deep" className="p-3 flex flex-col gap-1.5 text-xs text-text-dim">
            <p className="m-0 text-text font-bold break-keep">
              {view.completed
                ? '자동 응모가 완료됐어요. 추첨 결과가 나오면 이곳에서 확인할 수 있어요.'
                : `기간 안에 목표 어종 ${view.totalCount}종을 모두 낚지 못해 이번 추첨 대상에는 들지 못했어요.`}
            </p>
            {view.completed && (
              <p className="m-0">
                총 응모 인원 {fmtNum(view.eligibleCount)}명
              </p>
            )}
          </Inset>
        ) : view.won ? (
          <Inset tone="light" border="gold" className="p-3 flex flex-col items-center gap-2.5 text-center">
            <div className="inline-flex items-center gap-1.5 text-base font-bold text-gold break-keep">
              <PixelIcon glyph="trophy" size={16} className="shrink-0" />
              <span>
                {view.rewardPin || view.imageAttachment
                  ? '당첨을 축하해요'
                  : '당첨을 축하해요! 보상은 우편함에서 확인해 주세요.'}
              </span>
            </div>
            {(view.rewardPin || view.imageAttachment) && (
              <EventWinnerRewardBox
                imageAttachment={view.imageAttachment}
                rewardPin={view.rewardPin}
                expiryText={view.expiryText}
              />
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
              당첨되면 게임 내 우편함과 이 화면에서 교환권 번호를 바로 확인할 수 있어요.
            </p>
          </Inset>
        )}
      </div>
      <EventResultOverlay
        open={open}
        stage={view.resultStage}
        dialogHost={dialogHost}
        onClose={closeOverlay}
        onPullSfx={onPullSfx}
      />
    </div>
  );
}
