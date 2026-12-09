import type { ReactNode } from 'react';
import { cx } from './cx';

const HAS_TEXT_SIZE = /(?:^|\s)text-(?:xs|sm|base|md|lg|xl|2xl|\[)/;
const HAS_TEXT_COLOR = /(?:^|\s)text-(?:accent|gold|danger|muted|mutation|named|guild|text(?:-dim)?|orange|epic|rare|legend|common|special|white|\[)/;
const HAS_MB = /(?:^|\s)(?:mb|my|m)-/;

// 목록·표 위의 작은 소제목 — 보조색, 밑줄 없음. 가방 미끼·전시대, 도감 수역, 스탯 낚싯대처럼
// 한 화면 안에서 묶음을 가르는 자리에 쓴다. 화면 제목은 PageTitle, 본문 섹션은 SectionTitle.
export default function Subheading({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <h5 className={cx(
      (!className || !HAS_TEXT_SIZE.test(className)) && 'text-md font-bold',
      (!className || !HAS_TEXT_COLOR.test(className)) && 'text-text-dim',
      (!className || !HAS_MB.test(className)) && 'mb-1',
      className,
    )}>
      {children}
    </h5>
  );
}
