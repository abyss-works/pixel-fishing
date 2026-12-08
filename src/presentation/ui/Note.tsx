import type { ReactNode } from 'react';
import { cx } from './cx';

const SIZE = { sm: 'text-sm', xs: 'text-xs', '2xs': 'text-2xs leading-[1.6]' } as const;
const HAS_TEXT_COLOR = /(?:^|\s)text-(?:accent|gold|danger|muted|mutation|named|guild|text(?:-dim)?|orange|epic|rare|legend|common|special|white|\[)/;
const HAS_MY = /(?:^|\s)(?:my|m)-/;
const HAS_MT = /(?:^|\s)mt-/;
const HAS_MB = /(?:^|\s)mb-/;

// 낮은 톤 안내문 (구 .panel-note) — warn은 위험색. 본문은 sm, 표·카드 밑 보조 설명은 xs/2xs.
// 세로 여백은 기본 my-2이고, 호출자가 my-*/mt-*/mb-*를 주면 충돌하지 않게 조정한다.
export default function Note({ tone = 'info', size = 'sm', className, children }: {
  tone?: 'info' | 'warn'; size?: keyof typeof SIZE; className?: string; children: ReactNode;
}) {
  const hasMy = className !== undefined && HAS_MY.test(className);
  const hasMt = className !== undefined && HAS_MT.test(className);
  const hasMb = className !== undefined && HAS_MB.test(className);
  const margin = hasMy || (hasMt && hasMb)
    ? undefined
    : hasMt ? 'mb-2'
    : hasMb ? 'mt-2'
    : 'my-2';
  const hasColor = className !== undefined && HAS_TEXT_COLOR.test(className);
  return (
    <p className={cx(SIZE[size], 'whitespace-pre-line', margin,
                     !hasColor && (tone === 'warn' ? 'text-danger' : 'text-text-dim'), className)}>
      {children}
    </p>
  );
}
