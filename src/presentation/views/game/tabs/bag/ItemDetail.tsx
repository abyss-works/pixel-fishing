import type { EnergyCell, ItemRow, MaterialRow, PotionRow } from '../../../../../features/kitchen/model/bagItems';
import type { RecipeTitle } from '../../../../../features/kitchen/model/recipes';
import type { ItemSpriteKind } from '../../../../../game/content/sprites/itemSprites';
import { cx } from '../../../../ui/cx';
import Badge from '../../../../ui/Badge';
import Button from '../../../../ui/Button';
import Inset from '../../../../ui/Inset';
import ItemSprite from '../../../../ui/ItemSprite';
import KeyValueRow from '../../../../ui/KeyValueRow';
import Locked from '../../../../ui/Locked';
import LoreParagraph from '../../../../ui/LoreParagraph';
import Modal from '../../../../ui/Modal';
import Note from '../../../../ui/Note';
import PageTitle from '../../../../ui/PageTitle';
import SpriteSlot from '../../../../ui/SpriteSlot';
import { GradeName, HighlightRarityText } from '../../../../ui/fish/RarityTag';
import { fmtEffectDuration } from '../../../../../shared/lib/effectDuration';
import { fmtMinutes, fmtNum } from '../../../../ui/format';

export type ItemDetailTarget =
  | { kind: 'recipe'; row: ItemRow; lockLines: readonly string[] | null; onUse: (row: ItemRow) => void }
  | { kind: 'potion'; row: PotionRow; lockLines: readonly string[] | null; onUse: (row: PotionRow) => void }
  | { kind: 'energy'; cell: EnergyCell }
  | { kind: 'material'; row: MaterialRow };

// 아이템 상세 창 — 가방 아이템 탭에서 생명의 기운, 도시락, 미끼, 비약, 교환 재료 카드를 누르면 열린다.
// 48px 그림과 제목 헤더, 로어(설명), 효과·정보 표, 안내 문구, 소비 품목 한정 하단 실행 버튼 구성을 쓰며 우상단 X로만 닫는다.
export default function ItemDetail({ target, busy, onClose }: {
  target: ItemDetailTarget;
  busy: boolean;
  onClose: () => void;
}) {
  const spriteKind: ItemSpriteKind = target.kind === 'recipe'
    ? target.row.slot
    : target.kind;
  const id = target.kind === 'energy'
    ? target.cell.id
    : target.kind === 'material'
      ? target.row.id
      : target.kind === 'potion'
        ? target.row.potion.id
        : target.row.recipe.id;
  const categoryLabel = target.kind === 'energy'
    ? '생명의 기운'
    : target.kind === 'material'
      ? '교환 재료'
      : target.kind === 'potion'
        ? '비약'
        : target.row.slot === 'lunch'
          ? '도시락'
          : '미끼';
  const description = target.kind === 'energy'
    ? target.cell.description
    : target.kind === 'material'
      ? target.row.description
      : target.kind === 'potion'
        ? target.row.potion.description
        : target.row.recipe.description;
  const note = target.kind === 'energy'
    ? target.cell.note
    : target.row.note;
  const effects = target.kind === 'recipe' || target.kind === 'potion' ? target.row.effects : [];

  const footer = target.kind === 'recipe' || target.kind === 'potion' ? (() => {
    const isPotion = target.kind === 'potion';
    const title: RecipeTitle = isPotion
      ? { name: target.row.potion.name, grade: target.row.potion.grade }
      : target.row.title;
    const label = isPotion ? target.row.potion.name : target.row.label;
    const usable = target.lockLines === null && (isPotion ? target.row.usable : target.row.count > 0);
    const actionLabel = isPotion ? '사용' : target.row.verb;
    const handleUse = () => {
      if (isPotion) target.onUse(target.row);
      else target.onUse(target.row);
    };
    return (
      <ItemDetailFooter
        title={title}
        label={label}
        lockLines={target.lockLines}
        busy={busy}
        usable={usable}
        actionLabel={actionLabel}
        onUse={handleUse}
      />
    );
  })() : null;

  return (
    <Modal
      layer="app"
      onClose={onClose}
      header={
        <header className="mb-3 flex items-center gap-3 border-b border-line pb-2 pr-8">
          <SpriteSlot size="hero">
            <ItemSprite kind={spriteKind} id={id} preset="hero" />
          </SpriteSlot>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
            <PageTitle>
              {target.kind === 'material' ? (
                <GradeName name={target.row.name} grade={null} />
              ) : target.kind === 'energy' ? (
                <GradeName name={target.cell.title.name} grade={target.cell.title.grade} />
              ) : target.kind === 'potion' ? (
                <GradeName name={target.row.potion.name} grade={target.row.potion.grade} />
              ) : (
                <GradeName name={target.row.title.name} grade={target.row.title.grade} />
              )}
            </PageTitle>
            <Badge>{categoryLabel}</Badge>
          </div>
        </header>
      }
      footer={footer}
    >
      <div className="flex flex-col gap-3">
        {description && (
          <LoreParagraph className="text-xs leading-[1.8] text-text-dim">{description}</LoreParagraph>
        )}

        {effects.length > 0 && (
          <Inset divided>
            {effects.map(e => (
              'text' in e ? (
                <div key={e.text} className="px-2 py-1.5 text-sm text-accent">
                  {e.text}
                </div>
              ) : (
                <KeyValueRow
                  key={`${e.label}-${e.value}`}
                  label={<HighlightRarityText text={e.label} />}
                  value={e.value}
                  valueEnd
                  valueClassName={/\d/.test(e.value) ? 'pf-accent text-accent' : 'font-bold text-accent'}
                />
              )
            ))}
          </Inset>
        )}

        {target.kind === 'energy' ? (
          <Inset divided>
            <KeyValueRow
              label="보유 수량"
              value={target.cell.storedText}
              valueEnd
              valueClassName="pf-accent text-text"
            />
            <KeyValueRow
              label="획득처"
              value={<HighlightRarityText text={target.cell.source} />}
              valueEnd
              wrap
              valueClassName="text-text"
            />
            {target.cell.transmuteText && (
              <KeyValueRow
                label="변환 단계"
                value={<HighlightRarityText text={target.cell.transmuteText} />}
                valueEnd
                wrap
                valueClassName="text-text"
              />
            )}
          </Inset>
        ) : target.kind === 'material' ? (
          <Inset divided>
            <KeyValueRow
              label="연결 유물"
              value={<GradeName name={target.row.artifact.name} grade={target.row.artifact.grade} />}
              valueEnd
              wrap
              valueClassName="text-text"
            />
            <KeyValueRow
              label="획득처"
              value={<span>{target.row.zoneName} <span className="text-named">{target.row.namedName}</span> 토벌</span>}
              valueEnd
              wrap
              valueClassName="text-text"
            />
            <KeyValueRow
              label="보유 수량"
              value={`${fmtNum(target.row.count)}개`}
              valueEnd
              valueClassName="pf-accent text-text"
            />
          </Inset>
        ) : (
          <Inset divided>
            <KeyValueRow
              label="지속 시간"
              value={target.kind === 'potion' ? '하루 동안' : fmtMinutes(target.row.durationMinutes)}
              valueEnd
              valueClassName={target.kind === 'potion' ? 'font-bold text-text' : 'pf-accent text-text'}
            />
            <KeyValueRow
              label="보유 수량"
              value={`${fmtNum(target.row.count)}개`}
              valueEnd
              valueClassName="pf-accent text-text"
            />
            <KeyValueRow
              label="현재 상태"
              valueEnd
              value={target.row.active ? (
                <span className="inline-flex items-center justify-end gap-1.5">
                  <Badge tone="accent" size="2xs">사용 중</Badge>
                  {target.kind === 'recipe' && target.row.remainingMinutes !== null && (
                    <span className="pf-accent text-accent">남음 {fmtEffectDuration(target.row.remainingMinutes)}</span>
                  )}
                </span>
              ) : (
                <span className="text-text-dim">{target.row.count > 0 ? '미적용' : '미보유'}</span>
              )}
            />
          </Inset>
        )}

        {note && (
          <Inset tone="deep" className="px-3 py-2">
            {note.includes('\n') ? (
              <Note size="xs" className="my-0">
                {note.split('\n').map((line, i) => (
                  <span key={line} className={cx('flex items-baseline gap-1.5', i > 0 && 'mt-0.5')}>
                    <span aria-hidden="true">-</span>
                    <span><HighlightRarityText text={line} /></span>
                  </span>
                ))}
              </Note>
            ) : (
              <Note size="xs" className="my-0"><HighlightRarityText text={note} /></Note>
            )}
          </Inset>
        )}
      </div>
    </Modal>
  );
}

/** 하단 실행 버튼 — 잠금이면 공용 Locked로 감싸고, 우상단 X만 두는 닫기 규칙에 따라 닫기 버튼은 두지 않는다 */
function ItemDetailFooter({ title, label, lockLines, busy, usable, actionLabel, onUse }: {
  title: RecipeTitle;
  label: string;
  lockLines: readonly string[] | null;
  busy: boolean;
  usable: boolean;
  actionLabel: string;
  onUse: () => void;
}) {
  return (
    <div className="mt-3 border-t border-line pt-2">
      {lockLines ? (
        <Locked badge={false} lines={lockLines} title={<GradeName name={title.name} grade={title.grade} />} label={`${label} 잠김`} className="block">
          <Button variant="primary" full disabled>{actionLabel}</Button>
        </Locked>
      ) : (
        <Button variant="primary" full disabled={busy || !usable} onClick={onUse}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
