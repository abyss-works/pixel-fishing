import { DEFAULT_LOOK, LEGACY_SNOWMAN_ITEMS, outfitById } from '../../game/content/wardrobe';
import { NOTCH_SM } from './notch';
import { cx } from './cx';
import PersonSprite from './PersonSprite';

/** 우편 첨부 의상 배지 — 의상 그림과 이름을 함께 보인다 */
export default function OutfitBadge({ id, className }: { id: string; className?: string }) {
  const outfit = outfitById(id);
  const legacyName = LEGACY_SNOWMAN_ITEMS[id]?.name ?? null;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 shrink-0 max-w-full whitespace-nowrap border border-gold/60 bg-bg px-1.5 py-0.5 text-xs text-text',
        NOTCH_SM,
        className,
      )}
    >
      <PersonSprite look={{ ...DEFAULT_LOOK, outfit: outfit?.id ?? DEFAULT_LOOK.outfit }} scale={2} className="shrink-0" />
      <span className="truncate">{outfit?.name ?? legacyName ?? id}</span>
    </span>
  );
}
