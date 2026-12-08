import type { ReactNode } from 'react';
import {
  itemNameOrFallback,
  resolveItemDetail,
  resolveItemDisplay,
} from '../../features/inventory/model/items';
import {
  resolveBoatSkinDisplay,
  resolveCostumeDisplay,
  resolveHatDisplay,
  resolveOutfitDisplay,
} from '../../features/wardrobe/model/wardrobe';
import { fmtGold, fmtNum } from '../../shared/lib/format';
import Badge from './Badge';
import BoatSprite from './BoatSprite';
import { cx } from './cx';
import { GradeName } from './fish/RarityTag';
import Frame from './Frame';
import ItemSprite from './ItemSprite';
import { NOTCH_SM } from './notch';
import PersonSprite from './PersonSprite';
import PixelIcon from './PixelIcon';
import SpriteSlot from './SpriteSlot';
import Tip, { TipCard } from './Tip';

export type RewardSpec =
  | { kind: 'gold'; amount: number; label?: string }
  | { kind: 'fame'; amount: number; label?: string }
  | { kind: 'item'; id: string; qty?: number; onClick?: () => void }
  | { kind: 'hat'; id: string }
  | { kind: 'outfit'; id: string }
  | { kind: 'costume'; id: string }
  | { kind: 'boatSkin'; id: string }
  | { kind: 'photo'; label?: string };

export interface RewardChipProps {
  spec: RewardSpec;
  className?: string;
}

export interface RewardChipListProps {
  items: readonly RewardSpec[];
  className?: string;
  /** 칩 사이 간격 클래스(기본 'gap-1.5') */
  gap?: string;
}

const CHIP_BASE = cx(
  'inline-flex h-7 items-center gap-1.5 shrink-0 max-w-full whitespace-nowrap border px-2 text-xs text-text leading-none',
  NOTCH_SM,
);

function wrapWithTip(chip: ReactNode, tip: ReactNode | null, interactive: boolean): ReactNode {
  if (!tip) return chip;
  if (interactive) {
    return (
      <Tip wraps hoverOnly className="inline-flex max-w-full" text={tip}>
        {chip}
      </Tip>
    );
  }
  return (
    <Tip plain className="inline-flex max-w-full" text={tip}>
      {chip}
    </Tip>
  );
}

/** 공용 보상 칩 — 화폐·아이템·외형·사진 첨부를 단일 28px 고정 높이 노치 칩과 고정 그림 칸으로 통일한다 */
export function RewardChip({ spec, className }: RewardChipProps) {
  if (spec.kind === 'gold') {
    return (
      <span data-reward-chip="gold" className={cx(CHIP_BASE, 'border-gold/60 bg-bg', className)}>
        <SpriteSlot size="sm">
          <PixelIcon glyph="coin" size={12} className="text-gold" />
        </SpriteSlot>
        <span className="pf-accent text-gold">{spec.label ?? fmtGold(spec.amount)}</span>
      </span>
    );
  }

  if (spec.kind === 'fame') {
    return (
      <span data-reward-chip="fame" className={cx(CHIP_BASE, 'border-accent/60 bg-bg', className)}>
        <SpriteSlot size="sm">
          <PixelIcon glyph="star" size={12} className="text-accent" />
        </SpriteSlot>
        <span className="pf-accent text-accent">{spec.label ?? fmtNum(spec.amount)}</span>
      </span>
    );
  }

  if (spec.kind === 'photo') {
    return (
      <span data-reward-chip="photo" className={cx(CHIP_BASE, 'border-line bg-bg', className)}>
        <SpriteSlot size="sm">
          <PixelIcon glyph="ticket" size={12} className="text-text-dim" />
        </SpriteSlot>
        <span className="truncate">{spec.label ?? '사진 첨부'}</span>
      </span>
    );
  }

  if (spec.kind === 'item') {
    const info = resolveItemDisplay(spec.id);
    const detail = resolveItemDetail(spec.id);
    const name = info?.name ?? itemNameOrFallback(spec.id);
    const body = (
      <>
        <SpriteSlot size="chip" fallback={!info?.spriteKind} fallbackGlyph="gem" fallbackClassName="text-accent">
          {info?.spriteKind ? <ItemSprite kind={info.spriteKind} id={spec.id} preset="row" /> : null}
        </SpriteSlot>
        <span className="truncate">{name}</span>
        {spec.qty !== undefined && spec.qty > 1 && (
          <span className="pf-accent text-2xs text-gold">×{fmtNum(spec.qty)}</span>
        )}
      </>
    );
    const chipClass = cx(
      CHIP_BASE,
      'border-line bg-bg',
      spec.onClick && 'cursor-pointer hover:border-accent hover:bg-surface-2',
      className,
    );
    const chip = spec.onClick ? (
      <Frame as="button" type="button" data-reward-chip="item" onClick={spec.onClick} className={chipClass}>
        {body}
      </Frame>
    ) : (
      <span data-reward-chip="item" className={chipClass}>
        {body}
      </span>
    );
    const tip = detail ? (
      <TipCard
        title={<GradeName name={detail.name} grade={detail.grade} />}
        badge={<Badge tone="dim-plain" size="2xs">{detail.kindLabel}</Badge>}
        description={detail.description ?? detail.note ?? undefined}
      />
    ) : null;
    return wrapWithTip(chip, tip, Boolean(spec.onClick));
  }

  if (spec.kind === 'hat') {
    const info = resolveHatDisplay(spec.id);
    const chip = (
      <span data-reward-chip="hat" className={cx(CHIP_BASE, 'border-gold/60 bg-bg', className)}>
        <SpriteSlot size="chip" fallback={!info.look} fallbackGlyph="star" fallbackClassName="text-gold">
          {info.look ? <PersonSprite headOnly look={info.look} scale={2} /> : null}
        </SpriteSlot>
        <span className="truncate">{info.name}</span>
      </span>
    );
    const tip = info.look ? (
      <TipCard
        title={info.name}
        badge={<Badge tone="gold-plain" size="2xs">모자</Badge>}
        description={(
          <span className="flex justify-center py-1">
            <PersonSprite headOnly look={info.look} scale={3} ariaLabel={info.name} />
          </span>
        )}
      />
    ) : (
      <TipCard
        title={info.name}
        badge={<Badge tone="dim-plain" size="2xs">모자</Badge>}
        note="미리보기를 지원하지 않는 항목이에요."
      />
    );
    return wrapWithTip(chip, tip, false);
  }

  if (spec.kind === 'costume') {
    const info = resolveCostumeDisplay(spec.id);
    const chip = (
      <span data-reward-chip="costume" className={cx(CHIP_BASE, 'border-gold/60 bg-bg', className)}>
        <SpriteSlot size="chip" fallback={!info.look} fallbackGlyph="star" fallbackClassName="text-gold">
          {info.look ? <PersonSprite headOnly look={info.look} scale={2} /> : null}
        </SpriteSlot>
        <span className="truncate">{info.name}</span>
      </span>
    );
    const tip = info.look ? (
      <TipCard
        title={info.name}
        badge={<Badge tone="gold-plain" size="2xs">코스튬</Badge>}
        description={(
          <span className="flex justify-center py-1">
            <PersonSprite look={info.look} scale={3} ariaLabel={info.name} />
          </span>
        )}
      />
    ) : (
      <TipCard
        title={info.name}
        badge={<Badge tone="dim-plain" size="2xs">코스튬</Badge>}
        note="미리보기를 지원하지 않는 항목이에요."
      />
    );
    return wrapWithTip(chip, tip, false);
  }

  if (spec.kind === 'outfit') {
    const info = resolveOutfitDisplay(spec.id);
    const chip = (
      <span data-reward-chip="outfit" className={cx(CHIP_BASE, 'border-gold/60 bg-bg', className)}>
        <SpriteSlot size="chip" align="top" fallback={!info.look} fallbackGlyph="star" fallbackClassName="text-gold">
          {info.look ? <PersonSprite look={info.look} scale={1} /> : null}
        </SpriteSlot>
        <span className="truncate">{info.name}</span>
      </span>
    );
    const tip = info.look ? (
      <TipCard
        title={info.name}
        badge={<Badge tone="gold-plain" size="2xs">의상</Badge>}
        description={(
          <span className="flex justify-center py-1">
            <PersonSprite look={info.look} scale={3} ariaLabel={info.name} />
          </span>
        )}
      />
    ) : (
      <TipCard
        title={info.name}
        badge={<Badge tone="dim-plain" size="2xs">의상</Badge>}
        note="미리보기를 지원하지 않는 항목이에요."
      />
    );
    return wrapWithTip(chip, tip, false);
  }

  const info = resolveBoatSkinDisplay(spec.id);
  const chip = (
    <span data-reward-chip="boatSkin" className={cx(CHIP_BASE, 'border-gold/60 bg-bg', className)}>
      <SpriteSlot size="boatChip" fallback={!info.registered} fallbackGlyph="boat" fallbackClassName="text-gold">
        {info.registered ? <BoatSprite tier={1} skinId={spec.id} preset="thumb" /> : null}
      </SpriteSlot>
      <span className="truncate">{info.name}</span>
    </span>
  );
  const tip = info.registered ? (
    <TipCard
      title={info.name}
      badge={<Badge tone="gold-plain" size="2xs">배 스킨</Badge>}
      description={(
        <span className="flex justify-center py-1">
          <BoatSprite tier={1} skinId={spec.id} preset="row" ariaLabel={info.name} />
        </span>
      )}
    />
  ) : (
    <TipCard
      title={info.name}
      badge={<Badge tone="dim-plain" size="2xs">배 스킨</Badge>}
      note="미리보기를 지원하지 않는 항목이에요."
    />
  );
  return wrapWithTip(chip, tip, false);
}

function rewardSpecKey(spec: RewardSpec, index: number): string {
  switch (spec.kind) {
    case 'gold':
    case 'fame':
      return `${spec.kind}-${spec.amount}-${index}`;
    case 'photo':
      return `photo-${spec.label ?? ''}-${index}`;
    default:
      return `${spec.kind}-${spec.id}-${index}`;
  }
}

/** 공용 보상 칩 묶음 — 보상 목록을 일정한 간격과 줄바꿈으로 나열한다 */
export function RewardChipList({ items, className, gap = 'gap-1.5' }: RewardChipListProps) {
  if (items.length === 0) return null;
  return (
    <div data-reward-chip-list className={cx('flex flex-wrap items-center', gap, className)}>
      {items.map((item, i) => (
        <RewardChip key={rewardSpecKey(item, i)} spec={item} />
      ))}
    </div>
  );
}

export default RewardChip;
