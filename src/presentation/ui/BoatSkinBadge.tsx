import { boatSkinName } from '../../features/wardrobe/model/wardrobe';
import { NOTCH_SM } from './notch';
import { cx } from './cx';
import BoatSprite from './BoatSprite';

/** 우편 첨부 배 스킨 배지 — 배 스킨 그림과 이름을 함께 보인다 */
export default function BoatSkinBadge({ id, className }: { id: string; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 shrink-0 max-w-full whitespace-nowrap border border-gold/60 bg-bg px-1.5 py-0.5 text-xs text-text',
        NOTCH_SM,
        className,
      )}
    >
      <BoatSprite tier={1} skinId={id} preset="thumb" className="shrink-0" />
      <span className="truncate">{boatSkinName(id)}</span>
    </span>
  );
}
