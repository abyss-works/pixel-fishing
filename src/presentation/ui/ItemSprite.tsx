import SpriteCanvas from './SpriteCanvas';
import { cx } from './cx';
import PixelIcon from './PixelIcon';
import { OUTLINE_DARK } from '../../game/content/sprites/common';
import { itemSprite } from '../../game/content/sprites/itemSprites';
import type { ItemSpriteKind } from '../../game/content/sprites/itemSprites';
import { SPRITE_TARGETS } from '../../game/content/sprites/targets';

// 아이템 스프라이트 — 도시락, 미끼, 생명의 기운, 비약, 유물, 교환 재료(16x16 공용 격자). 한 줄(1x), 목록/카드(2x), 상세 헤더(3x).
// 여섯 대상은 같은 격자와 프리셋을 쓰므로 호출자는 종류와 id만 넘긴다.
const TARGETS = {
  lunch: SPRITE_TARGETS.dish,
  bait: SPRITE_TARGETS.bait,
  energy: SPRITE_TARGETS.dish,
  potion: SPRITE_TARGETS.dish,
  artifact: SPRITE_TARGETS.artifact,
  material: SPRITE_TARGETS.artifact,
} as const;
type Preset = keyof typeof SPRITE_TARGETS.dish.layout.presets;

export default function ItemSprite({ kind, id, preset, ariaLabel, className }: {
  kind: ItemSpriteKind; id: string; preset: Preset; ariaLabel?: string; className?: string;
}) {
  const { w, h, scale } = TARGETS[kind].layout.presets[preset];
  const art = itemSprite(kind, id);
  if (!art) {
    return (
      <span
        data-sprite-fallback="item"
        className={cx('shrink-0 inline-flex items-center justify-center overflow-hidden', className)}
        style={{ width: w, height: h }}
        {...(ariaLabel ? { 'aria-label': ariaLabel, role: 'img' } : { 'aria-hidden': true })}
      >
        <PixelIcon glyph="gem" size={12} className="text-text-dim" />
      </span>
    );
  }
  return (
    <SpriteCanvas sprite={art.sprite} colors={art.colors} scale={scale} w={w} h={h}
                  outline={OUTLINE_DARK} ariaLabel={ariaLabel} className={className} />
  );
}
