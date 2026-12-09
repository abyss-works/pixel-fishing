import { useCallback, useState } from 'react';
import type {
  EventPersonalPullSummary,
  EventPersonalResultModel,
} from '../../../../features/events/model/events';
import { emitEventPullCue, type PullRevealSfxCue } from '../../../../features/sound/service/soundEvents';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import Inset from '../../../ui/Inset';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import { RewardChipList } from '../../../ui/RewardChip';
import EventPullReveal from './EventPullReveal';

/** 본인 결과 전용 발표 무대 (연타 낚아올림과 시각 중심 본인 결과 히어로를 제공한다) */
export default function EventResultStage({
  stage,
  onRequestReveal,
  onPullSfx,
}: {
  stage: EventPersonalResultModel;
  onRequestReveal?: () => Promise<EventPersonalPullSummary>;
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

  const win = stage.visualKind === 'rank1' || stage.visualKind === 'win';

  return (
    <div className="flex flex-col items-center gap-3">
      <Inset
        tone={win ? 'light' : 'base'}
        border={win ? 'gold' : 'line'}
        className="w-full p-6 mobile:p-5 flex flex-col items-center gap-4 text-center"
        aria-label="내 참여 결과"
      >
        <div className="flex flex-col items-center">
          <PersonSprite look={stage.myLook} scale={3} ariaLabel={stage.myNickname} />
          <div
            aria-hidden="true"
            className={cx(
              'w-24 h-2.5 border',
              win
                ? 'bg-gold/25 border-gold'
                : 'bg-(--inset-deep) border-line',
            )}
          />
        </div>

        <div className="inline-flex items-center justify-center gap-2">
          {win && <PixelIcon glyph="trophy" size={18} className="text-gold shrink-0" />}
          <span
            className={cx(
              'text-2xl font-bold leading-none break-keep',
              win ? 'text-gold' : 'text-text',
            )}
          >
            {stage.title}
          </span>
        </div>

        {stage.inGameRewards.length > 0 && (
          <RewardChipList items={stage.inGameRewards} />
        )}

        {stage.payoutNotice && (
          <div className="inline-flex items-center justify-center gap-1.5 text-sm text-text break-keep">
            <PixelIcon glyph="letter" size={12} className="text-gold shrink-0" />
            <span>{stage.payoutNotice}</span>
          </div>
        )}
      </Inset>

      {stage.canPull && (
        <Button size="xs" variant="ghost" onClick={handleReplay}>
          <PixelIcon glyph="refresh" size={11} />
          연출 다시 보기
        </Button>
      )}
    </div>
  );
}
