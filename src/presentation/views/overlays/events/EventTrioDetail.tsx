import { useState } from 'react';
import {
  isEventResultRevealed,
  markEventResultRevealed,
  type EventTrioView,
} from '../../../../features/events/model/events';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import Inset from '../../../ui/Inset';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import FishSprite from '../../../ui/fish/FishSprite';
import { RarityText } from '../../../ui/fish/RarityTag';
import { fmtNum } from '../../../ui/format';
import { SCROLL_Y } from '../../../ui/scrollArea';
import EventBobberReveal from './EventBobberReveal';
import { EventDepthHeader, EventRewardPinBlock } from './eventParts';

/** 이벤트 1(삼총사를 낚아라) 상세 화면 — 수배 어종 3칸과 자동 응모, 추첨 개봉 연출, 당첨 결과 안내 */
export default function EventTrioDetail({
  view,
  onBack,
}: {
  view: EventTrioView;
  onBack: () => void;
}) {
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
        badge={<Badge tone={view.statusTone}>{view.statusLabel}</Badge>}
        onBack={onBack}
      />
      <div className={`flex-1 min-h-0 flex flex-col gap-3 pr-1 ${SCROLL_Y}`}>
        <div className="grid grid-cols-3 gap-2 mobile:grid-cols-1" aria-label="목표 어종 목록">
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

        {view.drawn ? (
          !revealed ? (
            <EventBobberReveal onReveal={handleReveal} />
          ) : (
            <div className="flex flex-col gap-2.5">
              <Inset tone="base" className="p-3 flex flex-col gap-2.5" aria-label="당첨자 발표">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <PixelIcon glyph="trophy" size={14} className="text-gold shrink-0" />
                    <span className="text-xs font-bold text-text">당첨자 발표</span>
                    {view.eligibleCount > 0 && (
                      <span className="text-2xs text-text-dim whitespace-nowrap">
                        총 {fmtNum(view.eligibleCount)}명 응모
                      </span>
                    )}
                  </div>
                  <Button size="xs" onClick={() => setRevealed(false)}>
                    다시 보기
                  </Button>
                </div>
                {view.winners.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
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
                  </div>
                ) : (
                  <span className="text-xs text-text-dim">발표된 당첨자가 없어요.</span>
                )}
              </Inset>

              {view.won ? (
                <Inset tone="light" border="gold" className="p-3 flex flex-col items-center gap-2.5 text-center">
                  <div className="inline-flex items-center gap-1.5 text-sm font-bold text-gold break-keep">
                    <PixelIcon glyph="trophy" size={16} className="shrink-0" />
                    <span>
                      {view.rewardPin
                        ? '당첨을 축하해요! 교환권은 우편함에서도 확인할 수 있어요.'
                        : '당첨을 축하해요! 보상은 우편함에서 확인해 주세요.'}
                    </span>
                  </div>
                  {view.rewardPin && (
                    <EventRewardPinBlock rewardPin={view.rewardPin} expiryText={view.expiryText} />
                  )}
                </Inset>
              ) : (
                <Inset tone="deep" className="p-3 flex flex-col gap-1 text-xs text-text-dim">
                  <p className="m-0 text-text font-bold break-keep">
                    {view.completed
                      ? '이번 추첨에는 아쉽게 당첨되지 않았어요. 다음 이벤트에서 또 만나요.'
                      : '이번 추첨 대상에는 들지 못했지만 발표된 당첨 결과를 확인할 수 있어요.'}
                  </p>
                </Inset>
              )}
            </div>
          )
        ) : view.status === 'ended' ? (
          <Inset tone="deep" className="p-3 flex flex-col gap-1.5 text-xs text-text-dim">
            <p className="m-0 text-text font-bold break-keep">
              {view.completed
                ? '자동 응모가 완료됐어요. 추첨 결과가 나오면 이곳에서 확인할 수 있어요.'
                : '기간 안에 목표 어종 3종을 모두 낚지 못해 이번 추첨 대상에는 들지 못했어요.'}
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
                {view.rewardPin
                  ? '당첨을 축하해요'
                  : '당첨을 축하해요! 보상은 우편함에서 확인해 주세요.'}
              </span>
            </div>
            {view.rewardPin && (
              <EventRewardPinBlock rewardPin={view.rewardPin} expiryText={view.expiryText} />
            )}
          </Inset>
        ) : (
          <Inset tone="deep" className="p-3 flex flex-col gap-1.5 text-xs text-text-dim">
            <p className="m-0 text-text font-bold">
              {view.completed
                ? '세 어종을 모두 낚아 자동 응모가 완료됐어요.'
                : '목표 어종 3마리를 모두 낚으면 추첨에 자동 응모돼요.'}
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
    </div>
  );
}
