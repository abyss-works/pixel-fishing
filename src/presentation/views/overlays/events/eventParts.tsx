import type { ReactNode } from 'react';
import type {
  EventPodiumSlot,
  EventRankMeView,
  EventRankRowView,
} from '../../../../features/events/model/events';
import Button from '../../../ui/Button';
import { cx } from '../../../ui/cx';
import Inset from '../../../ui/Inset';
import PersonSprite from '../../../ui/PersonSprite';
import PixelIcon from '../../../ui/PixelIcon';
import ProgressCount from '../../../ui/ProgressCount';
import { RankMeBar } from '../../../ui/RankList';
import SpriteSlot from '../../../ui/SpriteSlot';
import { fmtNum } from '../../../ui/format';

/** 이벤트 2단계 상세 머리글 (목록으로 돌아가기, 제목, 한 줄 설명, 우측 보조 동작) */
export function EventDepthHeader({
  title,
  summary,
  remainingText,
  badge,
  action,
  onBack,
}: {
  title: string;
  summary: string;
  remainingText?: string;
  badge?: ReactNode;
  action?: ReactNode;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-line pb-2 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Button size="xs" variant="ghost" onClick={onBack}>
            <PixelIcon glyph="back" size={11} />
            목록
          </Button>
          <span className="text-base font-bold text-text truncate">{title}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {badge}
          {remainingText && (
            <span className="text-xs font-bold text-gold whitespace-nowrap">{remainingText}</span>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 text-xs text-text-dim truncate min-w-0 flex-1">{summary}</p>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}

/** 2-1-3 아바타 시상대 (참여자 수와 무관하게 3열 고정 배치하고 빈 자리는 점선 어두운 받침대로 표시한다) */
export function EventPodium({
  podium,
  scoreIcon = 'none',
}: {
  podium: readonly EventPodiumSlot[];
  scoreIcon?: 'none' | 'clover';
}) {
  const heightOf = (place: 1 | 2 | 3) => (
    place === 1
      ? 'min-h-[108px] mobile:min-h-[100px]'
      : place === 2
        ? 'min-h-[94px] mobile:min-h-[88px]'
        : 'min-h-[82px] mobile:min-h-[78px]'
  );
  return (
    <div className="grid grid-cols-3 gap-2 items-end" aria-label="순위 시상대">
      {podium.map(({ place, entry, mystery, rankLabel }) => {
        const label = rankLabel ?? `${place}위`;
        return (
          <div key={place} className="flex flex-col items-center justify-end gap-1.5 min-w-0">
            <SpriteSlot size="rankAvatar" align="bottom" fallback={false}>
              {entry ? (
                <PersonSprite look={entry.look} scale={2} ariaLabel={`${label} ${entry.nickname}`} />
              ) : (
                <span aria-hidden="true" />
              )}
            </SpriteSlot>
            {entry ? (
              <Inset
                tone={place === 1 ? 'light' : 'base'}
                border={entry.me ? 'accent' : place === 1 ? 'gold' : 'line'}
                data-place={place}
                className={cx(
                  'w-full px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center min-w-0',
                  heightOf(place),
                )}
              >
                <span className={cx('text-xs font-bold', place === 1 ? 'text-gold' : 'text-text-dim')}>
                  {label}
                </span>
                <span className={cx('text-xs font-bold truncate max-w-full', entry.me ? 'text-accent' : 'text-text')}>
                  {entry.nickname}
                </span>
                <span className="inline-flex items-baseline gap-0.5 text-xs whitespace-nowrap">
                  {scoreIcon === 'clover' && <PixelIcon glyph="clover" size={11} className="text-gold shrink-0 self-center mr-0.5" />}
                  <span className="pf-accent text-gold">{fmtNum(entry.score)}</span>
                  <span className="text-xs text-text-dim">점</span>
                </span>
              </Inset>
            ) : mystery ? (
              <Inset
                tone="deep"
                border="gold"
                data-place={place}
                data-mystery="true"
                className={cx(
                  'w-full px-2 py-1.5 flex flex-col items-center justify-center gap-1 text-center min-w-0 border-dashed',
                  heightOf(place),
                )}
              >
                <span className="text-xs font-bold text-gold">{label}</span>
                <PixelIcon glyph="question" size={18} className="text-gold shrink-0" />
                <span className="text-xs text-text-dim">추첨 중</span>
              </Inset>
            ) : (
              <Inset
                tone="deep"
                border="line-dim"
                data-place={place}
                className={cx(
                  'w-full px-2 py-1.5 flex flex-col items-center justify-center gap-1 text-center min-w-0 border-dashed',
                  heightOf(place),
                )}
              >
                <span className="text-xs font-bold text-text-dim">{label}</span>
                <span className="text-xs text-text-dim">기록 대기</span>
              </Inset>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 4위 이하 순위 표 + 하단 고정 내 순위 바(1~3위 단상 포함 시 생략) */
export function EventRankRows({
  rows,
  myRow,
  scoreIcon = 'none',
}: {
  rows: readonly EventRankRowView[];
  myRow: EventRankMeView | null;
  scoreIcon?: 'none' | 'clover';
}) {
  const showMyBar = myRow === null || myRow.rank > 3;
  return (
    <div className="flex flex-col gap-1.5">
      {rows.length > 0 && (
        <Inset divided className="px-2.5">
          {rows.map((row, idx) => (
            <div
              key={`${row.rank}-${row.nickname}-${idx}`}
              className={cx(
                'grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-2 py-1.5 text-xs',
                row.me && 'bg-accent/10 -mx-2.5 px-2.5',
              )}
            >
              <span className="pf-accent text-text-dim">{row.rank}위</span>
              <span className={cx('truncate font-bold', row.me ? 'text-accent' : 'text-text')}>
                {row.nickname}
              </span>
              <span className="inline-flex items-baseline justify-end gap-0.5 whitespace-nowrap">
                {scoreIcon === 'clover' && <PixelIcon glyph="clover" size={11} className="text-gold shrink-0 self-center mr-0.5" />}
                <span className="pf-accent text-gold">{fmtNum(row.score)}</span>
                <span className="text-xs text-text-dim">점</span>
              </span>
            </div>
          ))}
        </Inset>
      )}
      {showMyBar && (
        <RankMeBar
          me={myRow ? { rank: myRow.rank, value: myRow.score } : null}
          format={v => (
            <span className="inline-flex items-baseline justify-end gap-0.5">
              {scoreIcon === 'clover' && <PixelIcon glyph="clover" size={11} className="text-gold shrink-0 self-center mr-0.5" />}
              <ProgressCount value={fmtNum(v)} suffix="점" />
            </span>
          )}
        />
      )}
    </div>
  );
}
