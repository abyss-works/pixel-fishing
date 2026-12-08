import type { ReactNode } from 'react';
import { cx } from './cx';

const HAS_MB = /(?:^|\s)(?:mb|my|m)-/;
const HAS_TEXT_SIZE = /(?:^|\s)text-(?:2xs|xs|sm|base|lg|xl|2xl|\[)/;
const HAS_LEADING = /(?:^|\s)leading-/;

// 픽셀 사각 마커 목록 (구 .help-list) — 기본 불릿 대신 4px 사각 + 항목 간 여백.
// 자식은 <li> — 강조(b)는 골드로 자동 처리. 항목에 data-tone="danger"를 주면 위험색 마커로 그린다.
export default function PixelList({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <ul
      className={cx(
        'list-none text-text flex flex-col gap-1 [&_b]:text-gold',
        (!className || !HAS_MB.test(className)) && 'mb-2',
        (!className || !HAS_TEXT_SIZE.test(className)) && 'text-sm',
        (!className || !HAS_LEADING.test(className)) && 'leading-[1.7]',
        '[&>li]:relative [&>li]:pl-3',
        "[&>li]:before:content-[''] [&>li]:before:absolute [&>li]:before:left-0.5 [&>li]:before:top-[0.65em] [&>li]:before:size-1",
        "[&>li:not([data-tone='danger'])]:before:bg-accent [&>li[data-tone='danger']]:before:bg-danger",
        className,
      )}
    >
      {children}
    </ul>
  );
}
