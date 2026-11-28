import { useEffect, useRef } from 'react';
import { drawBoat, drawHead, drawPerson } from '../../game/rendering/pixel/sprites/actors';
import type { Look } from '../../game/content/wardrobe';
import { FIELD_BOAT_PREVIEW } from '../../game/rendering/pixel/sprites/fieldBoat';
import { cx } from './cx';

// 사람 그림 캔버스 — 외형(Look)을 필드와 같은 그림 함수로 그린다. boatTier가 있으면 그 단계의 필드용 배 그림 위에 선 모습이고,
// headOnly면 모자를 쓴 머리만 그린다(업적 보상 칸). 캔버스 크기는 그림 단위(사람 16x22, 배 위 48x배 높이+모자 여유, 머리 12x10)에 정수 배율을 곱한 값이다.
const UNITS = {
  person: { w: 16, h: 22, x: 7, y: 21 },
  boat: FIELD_BOAT_PREVIEW,
  head: { w: 12, h: 10, x: 6, y: 10 },
} as const;

export default function PersonSprite({
  look, scale, boatTier, headOnly = false, mystery = false, ariaLabel, className,
}: {
  look: Look;
  /** 정수 배율(픽셀아트) */
  scale: number;
  /** 있으면 그 단계의 필드용 배 위에 선 모습을 그린다 */
  boatTier?: number;
  /** 모자를 쓴 머리만 그린다 — boatTier와 함께 쓰지 않는다 */
  headOnly?: boolean;
  /** 미발견 스포일러 보호용 물음표 실루엣 (headOnly와 함께 쓴다) */
  mystery?: boolean;
  /** 없으면 장식 취급(aria-hidden) */
  ariaLabel?: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const u = headOnly ? UNITS.head : boatTier !== undefined ? UNITS.boat : UNITS.person;
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return; // jsdom
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, u.w * scale, u.h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (headOnly && mystery) {
      const x = u.x;
      const y = u.y + 10;
      ctx.fillStyle = '#1d3252';
      ctx.fillRect(u.x - 3, u.y - 6, 6, 6);
      ctx.fillStyle = '#1a2d47';
      ctx.fillRect(x - 4, y - 19, 8, 3);
      ctx.fillStyle = '#2b4568';
      ctx.fillRect(x - 5, y - 17, 10, 1);
      ctx.fillStyle = '#93a8c4';
      ctx.fillRect(x - 1, y - 19, 2, 1);
      ctx.fillRect(x, y - 18, 1, 1);
      ctx.fillRect(x - 1, y - 16, 1, 1);
      return;
    }
    if (headOnly) drawHead(ctx, u.x, u.y, look);
    else if (boatTier !== undefined) drawBoat(ctx, u.x, u.y, 0, look, boatTier);
    else drawPerson(ctx, u.x, u.y, look);
  }, [look, scale, boatTier, headOnly, mystery, u]);
  return (
    <canvas ref={ref} width={u.w * scale} height={u.h * scale}
            className={cx('block [image-rendering:pixelated]', className)}
            {...(ariaLabel ? { 'aria-label': ariaLabel, role: 'img' } : { 'aria-hidden': true })} />
  );
}
