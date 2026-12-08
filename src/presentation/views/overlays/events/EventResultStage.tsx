import { Fragment, useCallback, useState } from 'react';
import type {
  EventPersonalPullSummary,
  EventPersonalResultModel,
} from '../../../../features/events/model/events';
import { emitEventPullCue, type PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import Button from '../../../ui/Button';
import ButtonRow from '../../../ui/ButtonRow';
import { cx } from '../../../ui/cx';
import Divider from '../../../ui/Divider';
import Inset from '../../../ui/Inset';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import ProgressCount from '../../../ui/ProgressCount';
import { RewardChipList } from '../../../ui/RewardChip';
import EventPullReveal from './EventPullReveal';

/** 본인 결과 전용 발표 무대 (연타 낚아올림, 본인 결과 카드, 연속 확인 하단 버튼을 제공한다) */
export default function EventResultStage({
  stage,
  remainingCount = 0,
  onRequestReveal,
  onNextEvent,
  onGoSettle,
  onGoList,
  onCloseDetail,
  onPullSfx,
}: {
  stage: EventPersonalResultModel;
  /** 현재 이벤트를 제외한 남은 미개봉 종료 이벤트 건수 */
  remainingCount?: number;
  onRequestReveal?: () => Promise<EventPersonalPullSummary>;
  onNextEvent?: () => void;
  onGoSettle?: () => void;
  onGoList?: () => void;
  onCloseDetail?: () => void;
  onPullSfx?: (cue?: PullRevealSfxCue) => void;
}) {
  const [pullingActive, setPullingActive] = useState<boolean>(() =>
    Boolean(stage.canPull && !stage.revealed),
  );
  const [replayMode, setReplayMode] = useState(false);

  const handlePullComplete = useCallback(() => {
    setPullingActive(false);
    setReplayMode(false);
  }, []);

  const handleReplay = useCallback(() => {
    setReplayMode(true);
    setPullingActive(true);
  }, []);

  const handlePullSfx = useCallback((cue?: PullRevealSfxCue) => {
    if (onPullSfx) onPullSfx(cue);
    else emitEventPullCue(cue ?? 'hook');
  }, [onPullSfx]);

  if (pullingActive && stage.canPull) {
    return (
      <EventPullReveal
        myLook={stage.myLook}
        myNickname={stage.myNickname}
        revealed={replayMode || stage.revealed}
        celebrated={stage.celebrated}
        pullBadgeLabel={stage.pullBadgeLabel}
        onRequestReveal={replayMode ? undefined : onRequestReveal}
        onComplete={handlePullComplete}
        onPullSfx={handlePullSfx}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-2xs text-text-dim">본인 확인 전용 결과</span>
        {stage.canPull && (
          <Button size="xs" variant="ghost" onClick={handleReplay}>
            <PixelIcon glyph="refresh" size={11} />
            연출 다시 보기
          </Button>
        )}
      </div>

      <Inset
        tone={stage.tone === 'win' ? 'light' : 'deep'}
        border={stage.tone === 'win' ? 'gold' : 'line-dim'}
        className="p-3.5 flex flex-col gap-3"
        aria-label="내 참여 결과"
      >
        <div className="flex items-center gap-3.5">
          <Inset
            tone="deep"
            border={stage.tone === 'win' ? 'gold' : 'line-dim'}
            className="size-[68px] shrink-0 flex items-center justify-center"
          >
            <PersonSprite look={stage.myLook} scale={2} ariaLabel={stage.myNickname} />
          </Inset>
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {stage.celebrated && (
                <PixelIcon glyph="trophy" size={14} className="text-gold shrink-0" />
              )}
              <span
                className={cx(
                  'text-base font-bold break-keep',
                  stage.tone === 'win'
                    ? 'text-gold'
                    : stage.tone === 'neutral'
                      ? 'text-text'
                      : 'text-text-dim',
                )}
              >
                {stage.title}
              </span>
            </div>
            <p className="m-0 text-xs text-text leading-relaxed break-keep">
              {stage.body}
            </p>
          </div>
        </div>

        {stage.metrics.length > 0 && (
          <Inset
            tone="deep"
            className="px-2.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs"
            aria-label="내 참여 기록"
          >
            {stage.metrics.map((m, idx) => (
              <Fragment key={m.label}>
                {idx > 0 && <Divider vertical className="h-3 self-center" />}
                <span className="inline-flex items-baseline gap-1.5">
                  <span className="text-text-dim">{m.label}</span>
                  <ProgressCount value={m.value} />
                </span>
              </Fragment>
            ))}
          </Inset>
        )}

        {stage.inGameRewards.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-2xs text-text-dim">지급 보상</span>
            <RewardChipList items={stage.inGameRewards} />
          </div>
        )}

        {stage.noticeLines.length > 0 && (
          <div className="border-t border-line-dim pt-2 flex flex-col gap-1 text-2xs text-text-dim">
            {stage.noticeLines.map(line => (
              <p key={line} className="m-0 break-keep">{line}</p>
            ))}
          </div>
        )}
      </Inset>

      <ButtonRow>
        {remainingCount > 0 && onNextEvent ? (
          <>
            {onCloseDetail && (
              <Button size="sm" onClick={onCloseDetail}>
                이벤트 상세 보기
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={onNextEvent}>
              다음 결과 {remainingCount}건 보기
            </Button>
          </>
        ) : stage.canSettleChampionship && onGoSettle ? (
          <>
            {onGoList && (
              <Button size="sm" onClick={onGoList}>
                이벤트 목록으로
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={onGoSettle}>
              남은 보상 정산하기
            </Button>
          </>
        ) : (
          <>
            {onCloseDetail && (
              <Button size="sm" onClick={onCloseDetail}>
                이벤트 상세 보기
              </Button>
            )}
            {onGoList && (
              <Button size="sm" variant="primary" onClick={onGoList}>
                이벤트 목록으로
              </Button>
            )}
          </>
        )}
      </ButtonRow>
    </div>
  );
}
