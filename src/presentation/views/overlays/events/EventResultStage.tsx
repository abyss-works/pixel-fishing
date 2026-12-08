import { Fragment, useCallback, useState, type ReactNode } from 'react';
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
import Divider from '../../../ui/Divider';
import Inset from '../../../ui/Inset';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import ProgressCount from '../../../ui/ProgressCount';
import { RewardChipList } from '../../../ui/RewardChip';
import EventPullReveal from './EventPullReveal';
import { EventPodium } from './eventParts';

function splitScoreUnit(text: string): { num: string; unit: string } | null {
  const m = /^([\d,]+)(.+)$/.exec(text.trim());
  return m ? { num: m[1], unit: m[2] } : null;
}

function WinnerCardGrid({
  catches,
  scoreIcon = 'none',
}: {
  catches: readonly EventPullCatch[];
  scoreIcon?: 'none' | 'clover';
}) {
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
      {catches.map((c, idx) => {
        const showSubtext = Boolean(c.subtext && c.subtext !== c.badge);
        const scoreParts = showSubtext && scoreIcon === 'clover' ? splitScoreUnit(c.subtext) : null;
        return (
          <Inset
            key={`${c.rank ?? idx}-${c.nickname}-${idx}`}
            tone={c.me ? 'light' : 'base'}
            border={c.me ? 'accent' : 'line'}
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
              <div className="inline-flex items-baseline gap-1.5 flex-wrap justify-center mobile:justify-start text-2xs text-text-dim">
                <span>{c.badge}</span>
                {showSubtext && (
                  scoreIcon === 'clover' ? (
                    <span className="inline-flex items-baseline gap-0.5 whitespace-nowrap">
                      <PixelIcon glyph="clover" size={11} className="text-gold shrink-0 self-center mr-0.5" />
                      {scoreParts ? (
                        <>
                          <span className="pf-accent text-xs text-gold">{scoreParts.num}</span>
                          <span className="text-2xs text-text-dim">{scoreParts.unit}</span>
                        </>
                      ) : (
                        <span className="pf-accent text-xs text-gold">{c.subtext}</span>
                      )}
                    </span>
                  ) : (
                    <span>{c.subtext}</span>
                  )
                )}
              </div>
            </div>
          </Inset>
        );
      })}
    </div>
  );
}

/** 공용 이벤트 결과 발표 컨테이너 (개봉 연출, 주인공 발표 무대, 내 참여 결과 3분기를 통합 제공한다) */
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
        promptText={stage.pullPrompt}
        catches={stage.catches}
        onComplete={handleComplete}
        onPullSfx={handlePullSfx}
      />
    );
  }

  const soloCatch = stage.mode === 'single-winner' ? (stage.catches[0] ?? null) : null;
  const soloScoreParts = soloCatch ? splitScoreUnit(soloCatch.subtext) : null;
  const my = stage.myOutcome;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {stage.participantSummary && (
            <span className="text-xs text-text-dim">{stage.participantSummary}</span>
          )}
          {stage.tieBadge ? (
            <Badge tone="gold" size="2xs">{stage.tieBadge}</Badge>
          ) : (
            stage.mode === 'single-winner' && soloCatch ? (
              <Badge tone="dim" size="2xs">단독 1위</Badge>
            ) : null
          )}
        </div>
        {stage.catches.length > 0 && (
          <Button size="xs" variant="ghost" onClick={() => setReplaying(true)}>
            <PixelIcon glyph="refresh" size={11} />
            연출 다시 보기
          </Button>
        )}
      </div>

      {stage.mode === 'podium' ? (
        stage.podium && <EventPodium podium={stage.podium} scoreIcon={stage.scoreIcon ?? 'none'} />
      ) : stage.mode === 'single-winner' ? (
        soloCatch ? (
          <Inset
            tone="light"
            border="gold"
            className="px-3.5 py-3.5 flex items-center justify-center gap-4 flex-wrap"
          >
            <PersonSprite look={soloCatch.look} scale={3} ariaLabel={soloCatch.nickname} className="shrink-0" />
            <div className="flex flex-col gap-1 text-left">
              <div className="flex items-center gap-1.5 flex-wrap">
                <PixelIcon glyph="crown" size={13} className="text-gold shrink-0" />
                <span className={cx('text-sm font-bold', soloCatch.me ? 'text-accent' : 'text-gold')}>
                  {soloCatch.nickname}
                </span>
                {soloCatch.me && <Badge tone="accent" size="2xs">나</Badge>}
              </div>
              <span className="inline-flex items-baseline gap-0.5">
                {stage.scoreIcon === 'clover' && (
                  <PixelIcon glyph="clover" size={12} className="text-gold shrink-0 self-center mr-0.5" />
                )}
                {soloScoreParts ? (
                  <>
                    <span className="pf-accent text-sm text-gold">{soloScoreParts.num}</span>
                    <span className="text-2xs text-text-dim">{soloScoreParts.unit}</span>
                  </>
                ) : (
                  <span className="pf-accent text-sm text-gold">{soloCatch.subtext}</span>
                )}
              </span>
            </div>
          </Inset>
        ) : (
          <span className="text-xs text-text-dim">발표된 당첨자가 없어요.</span>
        )
      ) : (
        <WinnerCardGrid catches={stage.catches} scoreIcon={stage.scoreIcon ?? 'none'} />
      )}

      <Inset
        tone={my.kind === 'won' ? 'light' : 'deep'}
        border={my.kind === 'won' ? 'line' : 'line-dim'}
        className="px-3 py-2.5 flex flex-col gap-2"
        aria-label="내 참여 결과"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            {my.kind === 'won' && <PixelIcon glyph="trophy" size={14} className="text-gold shrink-0" />}
            {my.kind === 'participated' && <PixelIcon glyph="fish" size={14} className="text-accent shrink-0" />}
            <span
              className={cx(
                'text-xs font-bold break-keep',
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

          {my.metrics.length > 0 && (
            <div className="flex items-center gap-2.5 flex-wrap text-xs" aria-label="내 참여 기록">
              {my.metrics.map((m, idx) => (
                <Fragment key={m.label}>
                  {idx > 0 && <Divider vertical className="h-3 self-center" />}
                  <span className="inline-flex items-baseline gap-1">
                    <span className="text-text-dim">{m.label}</span>
                    <ProgressCount value={m.value} />
                  </span>
                </Fragment>
              ))}
            </div>
          )}
        </div>

        {my.metrics.length === 0 && my.body && (
          <p className="m-0 text-xs text-text-dim leading-relaxed break-keep">{my.body}</p>
        )}

        {((my.inGameRewards && my.inGameRewards.length > 0) || my.inGameRewardLabel || my.extraHint) && (
          <div className="border-t border-line pt-2 flex items-center justify-between gap-2 flex-wrap">
            {my.inGameRewards && my.inGameRewards.length > 0 ? (
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                <span className="text-2xs text-text-dim shrink-0">지급 보상</span>
                <RewardChipList items={my.inGameRewards} />
              </div>
            ) : my.inGameRewardLabel ? (
              <div className="inline-flex items-baseline gap-1.5">
                <span className="text-2xs text-text-dim">지급 보상</span>
                <span className="text-xs font-bold text-gold">{my.inGameRewardLabel}</span>
              </div>
            ) : null}
            {my.extraHint && (
              <span className="text-2xs text-text-dim break-keep">{my.extraHint}</span>
            )}
          </div>
        )}
      </Inset>

      {children}
    </div>
  );
}
