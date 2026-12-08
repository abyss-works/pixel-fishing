import type { ReactNode } from 'react';
import { cx } from './cx';
import PixelIcon from './PixelIcon';
import type { GlyphId } from './PixelIcon';

export type SpriteSlotSize =
  | 'chip'
  | 'boatChip'
  | 'sm'
  | 'md'
  | 'card'
  | 'hero'
  | 'avatar'
  | 'rankAvatar'
  | 'profileAvatar';

const SLOT_SIZE: Record<SpriteSlotSize, string> = {
  chip: 'w-6 h-5',
  boatChip: 'w-8 h-5',
  sm: 'size-4',
  md: 'size-8',
  card: 'size-10',
  hero: 'size-12',
  avatar: 'w-9 h-[46px]',
  rankAvatar: 'w-8 h-11',
  profileAvatar: 'w-11 h-12',
};

const SLOT_ALIGN = {
  center: 'items-center',
  top: 'items-start',
  bottom: 'items-end',
} as const;

export interface SpriteSlotProps {
  /** 고정 외곽 치수 프리셋 */
  size: SpriteSlotSize;
  /** 세로 정렬 — 기본 center. 상반신 정수 크롭(의상 칩 등)에서 top을 쓴다 */
  align?: keyof typeof SLOT_ALIGN;
  /** children이 없거나 fallback이 참일 때 그릴 기본 픽셀 아이콘 글리프(기본 'gem') */
  fallbackGlyph?: GlyphId;
  /** 참이면 children 대신 동일 치수의 기본 픽셀 아이콘 폴백을 그린다 */
  fallback?: boolean;
  /** 폴백 픽셀 아이콘 크기(기본 12) */
  fallbackSize?: number;
  /** 폴백 픽셀 아이콘 추가 클래스 */
  fallbackClassName?: string;
  className?: string;
  children?: ReactNode;
}

/** 고정 그림 칸 — 모든 픽셀 캔버스·스프라이트·아이콘을 고정 외곽 치수와 shrink-0·overflow-hidden 안에 담아 행 높이와 열 시작선 흔들림을 막는다 */
export function SpriteSlot({
  size,
  align = 'center',
  fallbackGlyph = 'gem',
  fallback = false,
  fallbackSize = 12,
  fallbackClassName,
  className,
  children,
}: SpriteSlotProps) {
  const showFallback = fallback || children === null || children === undefined || children === false;
  return (
    <span
      data-sprite-slot={size}
      data-sprite-fallback={showFallback ? 'true' : undefined}
      className={cx(
        'shrink-0 overflow-hidden inline-flex justify-center',
        showFallback ? 'items-center' : SLOT_ALIGN[align],
        SLOT_SIZE[size],
        className,
      )}
    >
      {showFallback ? (
        <PixelIcon glyph={fallbackGlyph} size={fallbackSize} className={cx('text-text-dim', fallbackClassName)} />
      ) : (
        children
      )}
    </span>
  );
}

export default SpriteSlot;
