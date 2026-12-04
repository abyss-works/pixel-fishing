import { useCallback, useState, type ReactNode } from 'react';
import {
  markEventResultRevealed,
  type EventPullCatch,
  type EventResultStageModel,
} from '../../../../features/events/model/events';
import { useRevealedEventIds } from '../../../../features/events/service/useEvents';
import { emitEventPullCue, type PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import Badge from '../../../ui/Badge';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import Inset from '../../../ui/Inset';
import Note from '../../../ui/Note';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import EventPullReveal from './EventPullReveal';
import { EventPodium, EventWinnerRewardBox } from './eventParts';

function WinnerCardGrid({ catches }: { catches: readonly EventPullCatch[] }) {
  if (catches.length === 0) {
    return <span className="text-xs text-text-dim">발표된 당첨자가 없어요.</span>;
  }
  const colsClass = catches.length === 1
    ? 'grid-cols-1'
    : catches.length === 2
      ? 'grid-cols-2 mobile:grid-cols-1'
      : 'grid-cols-3 mobile:grid-cols-1';
  return (
    <div className={cx('grid gap-2', colsClass)}>
      {catches.map((c, idx) => (
        <Inset
          key={`${c.rank ?? idx}-${c.nickname}-${idx}`}
          tone="light"
          border={c.me ? 'accent' : 'gold'}
          className="p-2.5 flex flex-col mobile:flex-row items-center gap-1.5 mobile:gap-2.5 text-center mobile:text-left"
        >
          <PersonSprite look={c.look} scale={2} ariaLabel={c.nickname} className="shrink-0" />
          <div className="flex flex-col items-center mobile:items-start gap-0.5 min-w-0">
            <div className="inline-flex items-center gap-1 flex-wrap justify-center mobile:justify-start">
              <span className={cx('text-xs font-bold break-keep', c.me ? 'text-accent' : 'text-text')}>
                {c.nickname}
              </span>
              {c.me && <Badge tone="accent" size="2xs">나</Badge>}
            </div>
            <span className="text-2xs text-text-dim">
              {c.badge} ({c.subtext})
            </span>
          </div>
        </Inset>
      ))}
    </div>
  );
}

/** 공용 이벤트 결과 발표 컨테이너 — 개봉 연출, 주인공 발표 무대, 내 참여 결과 3분기를 통합 제공한다 */
export default function EventResultStage({
  stage,
  onPullSfx,
  children,
}: {
  stage: EventResultStageModel;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
  children?: ReactNode;
}) {
  const revealedIds = useRevealedEventIds();
  const [replaying, setReplaying] = useState(false);

  const revealed = revealedIds.includes(stage.eventId);
  const showReveal = stage.catches.length > 0 && (!revealed || replaying);

  const handleComplete = useCallback(() => {
    markEventResultRevealed(stage.eventId);
    setReplaying(false);
  }, [stage.eventId]);

  const handlePullSfx = useCallback((cue?: PullRevealSfxCue) => {
    if (onPullSfx) onPullSfx(cue);
    else emitEventPullCue(cue ?? 'hook');
  }, [onPullSfx]);

  if (showReveal) {
    return (
      <EventPullReveal
        mode={stage.mode}
        stageTitle={stage.stageTitle}
        promptText={stage.pullPrompt}
        catches={stage.catches}
        onComplete={handleComplete}
        onPullSfx={handlePullSfx}
      />
    );
  }

  const soloCatch = stage.mode === 'single-winner' ? (stage.catches[0] ?? null) : null;
  const my = stage.myOutcome;

  return (
    <div className="flex flex-col gap-2.5">
      <Inset tone="base" className="p-3 flex flex-col gap-2.5" aria-label={stage.stageTitle}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <PixelIcon
              glyph={stage.mode === 'single-winner' ? 'crown' : 'trophy'}
              size={14}
              className="text-gold shrink-0"
            />
            <span className="text-xs font-bold text-text">{stage.stageTitle}</span>
            {stage.tieBadge && <Badge tone="gold" size="2xs">{stage.tieBadge}</Badge>}
            {stage.participantSummary && (
              <span className="text-2xs text-text-dim whitespace-nowrap">
                {stage.participantSummary}
              </span>
            )}
          </div>
          {stage.catches.length > 0 && (
            <Button size="xs" onClick={() => setReplaying(true)}>
              <PixelIcon glyph="refresh" size={11} />
              연출 다시 보기
            </Button>
          )}
        </div>

        {stage.note && (
          <Note size="xs" className="my-0">{stage.note}</Note>
        )}

        {stage.mode === 'podium' ? (
          stage.podium && <EventPodium podium={stage.podium} scoreIcon={stage.scoreIcon ?? 'none'} />
        ) : stage.mode === 'single-winner' ? (
          <div className="flex flex-col gap-2.5">
            {soloCatch ? (
              <Inset
                tone="light"
                border={soloCatch.me ? 'accent' : 'gold'}
                className="p-3 flex items-center justify-center gap-3.5 flex-wrap"
              >
                <PersonSprite look={soloCatch.look} scale={3} ariaLabel={soloCatch.nickname} className="shrink-0" />
                <div className="flex flex-col gap-1 text-left">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={cx('text-sm font-bold', soloCatch.me ? 'text-accent' : 'text-gold')}>
                      {soloCatch.nickname}
                    </span>
                    {soloCatch.me && <Badge tone="accent" size="2xs">나</Badge>}
                    <Badge tone="gold" size="2xs">{soloCatch.badge}</Badge>
                  </div>
                  <span className="inline-flex items-center gap-1 pf-accent text-xs font-bold text-gold">
                    {stage.scoreIcon === 'clover' && <PixelIcon glyph="clover" size={12} className="shrink-0" />}
                    {soloCatch.subtext}
                  </span>
                </div>
              </Inset>
            ) : (
              <span className="text-xs text-text-dim">발표된 당첨자가 없어요.</span>
            )}
            {stage.podium && <EventPodium podium={stage.podium} scoreIcon={stage.scoreIcon ?? 'none'} />}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <WinnerCardGrid catches={stage.catches} />
            {stage.podium && <EventPodium podium={stage.podium} scoreIcon={stage.scoreIcon ?? 'none'} />}
          </div>
        )}
      </Inset>

      <Inset
        tone={my.kind === 'won' ? 'light' : 'deep'}
        border={my.kind === 'won' ? 'gold' : my.kind === 'participated' ? 'line' : 'line-dim'}
        className="p-3 flex flex-col gap-2.5"
        aria-label="내 참여 결과"
      >
        <div className="flex items-center gap-1.5">
          {my.kind === 'won' && <PixelIcon glyph="trophy" size={15} className="text-gold shrink-0" />}
          {my.kind === 'participated' && <PixelIcon glyph="fish" size={14} className="text-accent shrink-0" />}
          <span
            className={cx(
              'text-sm font-bold break-keep',
              my.kind === 'won'
                ? 'text-gold'
                : my.kind === 'participated'
                  ? 'text-text'
                  : 'text-text-dim',
            )}
          >
            {my.title}
          </span>
        </div>

        <p className="m-0 text-xs text-text-dim leading-relaxed break-keep">{my.body}</p>

        {my.metrics.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5 mobile:grid-cols-1" aria-label="내 참여 기록">
            {my.metrics.map(m => (
              <Inset
                key={m.label}
                tone="deep"
                className="px-2.5 py-1.5 flex items-center justify-between gap-2"
              >
                <span className="text-2xs text-text-dim">{m.label}</span>
                <span className="text-xs font-bold text-gold tabular-nums">{m.value}</span>
              </Inset>
            ))}
          </div>
        )}

        {my.inGameRewardLabel && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge tone="gold" size="2xs">지급 보상</Badge>
            <span className="text-xs font-bold text-text">{my.inGameRewardLabel}</span>
          </div>
        )}

        {(my.imageAttachment || my.pinReward) && (
          <EventWinnerRewardBox
            imageAttachment={my.imageAttachment}
            rewardPin={my.pinReward?.pin ?? null}
            expiryText={my.pinReward?.expiryText ?? null}
            showRetentionNotice={!my.extraHint}
          />
        )}

        {my.extraHint && (
          <p className="m-0 text-2xs text-text-dim break-keep">{my.extraHint}</p>
        )}
      </Inset>

      {children}
    </div>
  );
}
