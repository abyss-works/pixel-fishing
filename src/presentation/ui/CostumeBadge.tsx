import { DEFAULT_LOOK } from '../../game/content/wardrobe';
import { costumeName } from '../../features/wardrobe/model/wardrobe';
import { NOTCH_SM } from './notch';
import { cx } from './cx';
import PersonSprite from './PersonSprite';

/** 우편 첨부 코스튬 배지 — 전신 코스튬 그림과 이름을 함께 보인다. 은퇴한 id는 과거 이름으로 푼다 */
export default function CostumeBadge({ id, className }: { id: string; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 shrink-0 max-w-full whitespace-nowrap border border-gold/60 bg-bg px-1.5 py-0.5 text-xs text-text',
        NOTCH_SM,
        className,
      )}
    >
      <PersonSprite look={{ ...DEFAULT_LOOK, costume: id }} scale={2} className="shrink-0" />
      <span className="truncate">{costumeName(id)}</span>
    </span>
  );
}
