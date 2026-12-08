import { logbookDays } from '../../../../features/guild/model/guild';
import type { GuildLogItem, LogEntry, LogPart } from '../../../../features/guild/model/guild';
import { cx } from '../../../ui/cx';
import EmptyState from '../../../ui/EmptyState';
import Frame from '../../../ui/Frame';
import Inset from '../../../ui/Inset';
import PixelIcon from '../../../ui/PixelIcon';
import Subheading from '../../../ui/Subheading';
import type { GlyphId } from '../../../ui/PixelIcon';
import { SCROLL_Y } from '../../../ui/scrollArea';

// 항해일지 탭: 한국 날짜마다 금색 날짜 머리를 두고, 기록은 세로 줄로 잇는다.
// 기록마다 종류를 알리는 픽셀 표식과 한국 시각을 붙이고, 이름과 전설, 네임드, 길드 스킬은 색과 굵기로 세운다.
// 떠남과 내보냄은 낮춘 색으로 보인다.
const MARK: Record<LogEntry['kind'], { glyph: GlyphId; tone: string; bg?: string }> = {
  join: { glyph: 'people', tone: 'text-accent' },
  leave: { glyph: 'exit', tone: 'text-text-dim' },
  kick: { glyph: 'exit', tone: 'text-text-dim' },
  legendary: { glyph: 'star', tone: 'text-gold border-gold-dark', bg: 'bg-[color-mix(in_oklab,var(--c-gold)_12%,var(--c-surface-2))]' },
  named: { glyph: 'target', tone: 'text-named border-named', bg: 'bg-[color-mix(in_oklab,var(--c-named)_12%,var(--c-surface-2))]' },
  donate: { glyph: 'coin', tone: 'text-gold' },
  'bonus-up': { glyph: 'upload', tone: 'text-gold border-gold-dark' },
  rename: { glyph: 'book', tone: 'text-text' },
  enhance: { glyph: 'sparkle', tone: 'text-accent' },
  'enhance-reset': { glyph: 'gear', tone: 'text-text-dim' },
};

const TONE: Record<NonNullable<LogPart['tone']>, string> = {
  nick: 'font-bold text-text',
  me: 'font-bold text-gold',
  legend: 'font-bold text-legend',
  variant: 'font-bold text-mutation',
  named: 'font-bold text-named',
  skill: 'font-bold text-gold',
  enhance: 'pf-accent text-xs text-guild',
  num: 'pf-accent text-xs',
};

export default function GuildLogbookTab({ logbook, me }: { logbook: readonly GuildLogItem[]; me: string }) {
  const days = logbookDays(logbook, me);
  return (
    <Inset className="flex flex-1 min-h-0 flex-col px-4 pt-3 pb-4">
      <div className={`${SCROLL_Y} min-h-0 flex-1`}>
        {days.length === 0 && <EmptyState framed={false} className="py-10" glyph="book" message="아직 기록이 없어요." />}
        {days.map((d, i) => (
          <section key={d.day} aria-label={d.day} className={cx(i > 0 && 'mt-4')}>
            <Subheading className="flex items-center gap-3 mb-2 pf-accent text-xs font-normal text-gold
                                   after:content-[''] after:flex-1 after:h-px after:bg-linear-to-r after:from-gold-dark/60 after:to-transparent">
              {d.day}
            </Subheading>
            <ul className="m-0 ml-[11px] pl-[22px] list-none border-l border-line/80">
              {d.items.map(item => <LogLine key={item.id} item={item} />)}
            </ul>
          </section>
        ))}
      </div>
    </Inset>
  );
}

function LogLine({ item }: { item: LogEntry }) {
  const mark = item.kind === 'legendary' && item.variant
    ? { glyph: 'sparkle' as const, tone: 'text-gold border-gold-dark', bg: 'bg-[color-mix(in_oklab,var(--c-gold)_12%,var(--c-surface-2))]' }
    : MARK[item.kind];
  return (
    <li className="relative grid grid-cols-[minmax(0,1fr)_44px] items-start gap-3 py-[7px] text-sm leading-relaxed">
      <Frame as="span" className={cx('absolute -left-[35px] top-1.5 size-6 flex items-center justify-center',
        mark.bg ?? 'bg-surface-2', mark.tone)} aria-hidden="true">
        <PixelIcon glyph={mark.glyph} size={12} />
      </Frame>
      <span className={cx(item.quiet && 'text-text-dim')}>
        {item.parts.map((p, i) => <span key={i} className={p.tone ? TONE[p.tone] : undefined}>{p.text}</span>)}
      </span>
      <time className="pf-accent text-2xs text-text-dim text-right pt-[3px]">{item.time}</time>
    </li>
  );
}
