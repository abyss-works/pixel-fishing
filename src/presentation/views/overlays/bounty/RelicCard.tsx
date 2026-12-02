// 유물 카드: 수배판 유물 탭의 교환과 즉시 강화 카드.
// 보유한 레벨 유물은 이름 옆에 보유 레벨(Lv.N)과 다음 레벨 효과 비교를 보이고, 전설 유물은 보너스와 페널티를 보인다.
import type { ReactNode } from 'react';
import { REJECT_TEXT } from '../../../../game/rules/logic.js';
import { artifactHasLevel } from '../../../../game/content/artifacts.js';
import type { Artifact } from '../../../../game/content/artifacts.js';
import { LEVEL_UP_TEXT, levelText } from '../../../../features/inventory/model/artifactLevel';
import type { ArtifactLevelView } from '../../../../features/inventory/model/artifactLevel';
import Button from '../../../ui/Button';
import Inset from '../../../ui/Inset';
import ItemSprite from '../../../ui/ItemSprite';
import PixelIcon from '../../../ui/PixelIcon';
import PressRow from '../../../ui/PressRow';
import ProgressCount from '../../../ui/ProgressCount';
import Tip from '../../../ui/Tip';
import { cx } from '../../../ui/cx';
import { GradeName, RarityText } from '../../../ui/fish/RarityTag';
import { artifactEffectKeys, artifactEffectLine, artifactEffectValue, artifactSystemLines } from '../../../ui/artifactEffects';
import { BoardRows } from './boardParts';

export default function RelicCard({ artifact, owned, level, materialCount, levelView, busy, onOpenDetail, onExchange, onUpgrade }: {
  artifact: Artifact;
  owned: boolean;
  /** 효과 문장에 쓸 레벨 - 갖지 않았으면 1 */
  level: number;
  materialCount: number;
  levelView?: ArtifactLevelView;
  busy: boolean;
  onOpenDetail?: () => void;
  onExchange: () => void;
  onUpgrade?: () => void;
}) {
  const status = levelView?.status ?? (!owned ? 'unowned' : !artifactHasLevel(artifact) ? 'legendary' : 'max');
  const currentLevel = levelView ? Math.max(1, levelView.level) : level;
  const have = levelView ? levelView.material.have : materialCount;
  const next = levelView?.next ?? null;
  const showUpgradePreview = (status === 'ready' || status === 'short') && next !== null;

  const { bonus, penalty } = artifactSystemLines(artifact);
  const effectRows: { value: ReactNode; wrap?: boolean }[] = [];
  for (const effect of artifactEffectKeys(artifact)) {
    const currentLine = artifactEffectLine(artifact, effect, currentLevel);
    if (!currentLine) continue;
    const nextValue = showUpgradePreview ? artifactEffectValue(artifact, effect, next.level) : null;
    effectRows.push(nextValue
      ? {
        wrap: true,
        value: (
          <span className="inline-flex flex-wrap items-center justify-end gap-x-1">
            <span className="text-accent">{currentLine}</span>
            <span className="inline-flex items-center gap-1 shrink-0">
              <PixelIcon glyph="arrowRight" size={10} className="text-text-dim" />
              <span className="text-gold">{nextValue}</span>
            </span>
          </span>
        ),
      }
      : { value: <span className="text-accent">{currentLine}</span> });
  }
  if (bonus) effectRows.push({ value: <span className="text-accent">{bonus}</span> });
  if (penalty) effectRows.push({ value: <span className="text-danger">{penalty}</span> });

  const canExchange = status === 'unowned' && have >= 1;
  const highlighted = canExchange || status === 'ready';
  const tone = highlighted ? 'light' : status === 'max' || status === 'legendary' ? 'deep' : 'base';
  const border = highlighted ? 'gold' : 'line';

  const materialRow = status === 'unowned'
    ? {
      key: 'material',
      label: '교환 재료',
      value: <>{artifact.materialName} <ProgressCount current={have} target={1} tight /></>,
    }
    : showUpgradePreview
      ? {
        key: 'material',
        label: LEVEL_UP_TEXT.materialLabel,
        value: <>{artifact.materialName} <ProgressCount current={have} target={next.cost} tight /></>,
      }
      : {
        key: 'material',
        label: LEVEL_UP_TEXT.ownedMaterialLabel,
        value: <>{artifact.materialName} <ProgressCount value={have} suffix="개" tone="dim" /></>,
      };

  const exchange = (
    <Button variant="primary" full disabled={!canExchange || busy} onClick={onExchange}
            aria-label={`${artifact.name} 교환`}>
      교환
    </Button>
  );
  let action: ReactNode;
  if (status === 'unowned') {
    action = canExchange
      ? exchange
      : <Tip wraps text={REJECT_TEXT['material-missing']} className="block">{exchange}</Tip>;
  } else if (status === 'ready') {
    action = (
      <Button variant="primary" full disabled={busy} onClick={onUpgrade}
              aria-label={`${artifact.name} 강화`}>
        {LEVEL_UP_TEXT.button}
      </Button>
    );
  } else if (status === 'short') {
    action = (
      <Tip wraps text={LEVEL_UP_TEXT.notice.short} className="block">
        <Button full disabled aria-label={`${artifact.name} 강화`}>{LEVEL_UP_TEXT.button}</Button>
      </Tip>
    );
  } else if (status === 'max') {
    action = <Button full disabled>{LEVEL_UP_TEXT.maxButton}</Button>;
  } else {
    action = <Button full disabled>보유 중</Button>;
  }

  const head = (
    <div className="flex items-center gap-2 min-h-8">
      <ItemSprite kind="artifact" id={artifact.id} preset="list" className="shrink-0" />
      <div className="flex items-baseline gap-2 min-w-0 flex-1">
        <b className="text-base truncate"><GradeName name={artifact.name} grade={artifact.grade} emphasized /></b>
        {status !== 'unowned' && artifactHasLevel(artifact) && <span className="text-xs text-text-dim shrink-0">{levelText(currentLevel)}</span>}
      </div>
    </div>
  );

  return (
    <Inset tone={tone}
           border={border}
           className={cx('p-3 flex flex-col gap-2 flex-1 min-h-0', highlighted && 'bg-[color-mix(in_oklab,var(--c-gold)_8%,var(--inset-light))]')}>
      {onOpenDetail
        ? <PressRow onPress={onOpenDetail} ariaLabel={`${artifact.name} 상세 보기`} className="px-1 -mx-1">{head}</PressRow>
        : head}
      <BoardRows rows={[
        { key: 'grade', label: '등급', value: <><RarityText rarity={artifact.grade} /> 유물</> },
        ...effectRows.map(({ value, wrap }, i) => ({
          key: `effect-${i}`, label: i === 0 ? '효과' : '', value, wrap,
        })),
        materialRow,
      ]} />
      <div className="mt-auto">{action}</div>
    </Inset>
  );
}
