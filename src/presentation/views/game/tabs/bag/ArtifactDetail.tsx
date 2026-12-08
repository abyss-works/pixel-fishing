import { useState } from 'react';
import type { Artifact } from '../../../../../game/content/artifacts';
import type { GameAction } from '../../../../../game/rules/actions';
import type { GameState } from '../../../../../game/rules/logic';
import type { DispatchResult, MaybePromise } from '../../../../../features/gameplay/service/types';
import { LEVEL_UP_TEXT, levelText, selectArtifactLevel } from '../../../../../features/inventory/model/artifactLevel';
import { sendNotice } from '../../../../../features/display/model/toastPolicy';
import type { ArtifactLevelView } from '../../../../../features/inventory/model/artifactLevel';
import { levelUpArtifact } from '../../../../../features/inventory/service/levelUpArtifact';
import Badge from '../../../../ui/Badge';
import Button from '../../../../ui/Button';
import CostBox from '../../../../ui/CostBox';
import CostLine from '../../../../ui/CostLine';
import { cx } from '../../../../ui/cx';
import Inset from '../../../../ui/Inset';
import ItemSprite from '../../../../ui/ItemSprite';
import KeyValueRow from '../../../../ui/KeyValueRow';
import LoreParagraph from '../../../../ui/LoreParagraph';
import Modal from '../../../../ui/Modal';
import PageTitle from '../../../../ui/PageTitle';
import SpriteSlot from '../../../../ui/SpriteSlot';
import Subheading from '../../../../ui/Subheading';
import Tip, { TipBullets } from '../../../../ui/Tip';
import { splitTipLines } from '../../../../ui/tipText';
import { GradeName } from '../../../../ui/fish/RarityTag';
import type { Notify } from '../../../../ui/hud/messageFeed';
import { fmtNum } from '../../../../ui/format';
import {
  artifactEffectKeys, artifactEffectLabel, artifactEffectValue, artifactSystemLines,
} from '../../../../ui/artifactEffects';
import { CompareTable, ConfirmButton } from '../../../overlays/facility/facilityParts';

// 유물 상세 창 - 가방 탭의 유물 보기에서 유물 줄을 누르면 열린다. 강화 버튼은 이 창 안에만 있다.
// 위에서 아래로: 제목(이름과 등급), 로어, 지금 레벨과 강화 후 레벨의 비교 표(또는 전설 유물 보너스와 페널티),
// 미보유 유물은 비교 표와 강화 영역 없이 Lv.1 기준 효과만 흐리게 보인다.
// 그리고 아래 고정 영역의 잔액 칸(필요한 재료의 보유 → 강화 후)과 강화 버튼. 최고 레벨은 현재 열만 보이고 잔액 칸 없이 꺼진 버튼이 서며,
// 레벨이 없는 전설 유물은 보너스와 페널티 두 줄뿐이고 버튼이 없다.
export default function ArtifactDetail({ artifact, game, dispatch, setToast, onClose }: {
  artifact: Artifact;
  game: GameState;
  dispatch: (a: GameAction) => MaybePromise<DispatchResult>;
  setToast: Notify;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const view = selectArtifactLevel(game, artifact);
  const { next } = view;
  const unowned = view.status === 'unowned';

  const levelUp = async () => {
    setBusy(true);
    const outcome = await levelUpArtifact(dispatch, game, artifact.id);
    setBusy(false);
    if (outcome.ok) {
      sendNotice(setToast, {
        kind: 'artifact.levelUp',
        text: outcome.toast,
        toastText: `${artifact.name} Lv.${next?.level ?? ''} 달성!`,
      });
    } else if (outcome.notice) {
      sendNotice(setToast, { kind: 'system.modalRejected', text: outcome.notice });
    }
  };

  return (
    <Modal layer="app" onClose={onClose}
           header={
             <header className="mb-3 flex items-center gap-3 border-b border-line pb-2 pr-8">
               <SpriteSlot size="hero">
                 <ItemSprite kind="artifact" id={artifact.id} preset="hero"
                             className={cx(unowned && 'grayscale brightness-75')} />
               </SpriteSlot>
               <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
                 <PageTitle className="min-w-0">
                   <GradeName name={artifact.name} grade={artifact.grade} />
                 </PageTitle>
                 {unowned && <Badge>미보유</Badge>}
               </div>
             </header>
           }
           footer={<Footer view={view} busy={busy} onLevelUp={levelUp} />}>
      <div className="flex flex-col gap-3">
        <LoreParagraph className="text-xs leading-[1.8] text-text-dim">{artifact.lore}</LoreParagraph>
        {unowned && view.hasLevel ? (
          <div className="flex flex-col gap-1">
            <Subheading>Lv.1 기준</Subheading>
            <Inset divided>
              {artifactEffectKeys(artifact).map(effect => (
                <KeyValueRow key={effect} label={artifactEffectLabel(effect)}
                             value={<span className="pf-accent block text-right text-text-dim">{artifactEffectValue(artifact, effect, 1)}</span>} />
              ))}
            </Inset>
          </div>
        ) : view.hasLevel ? (
          <CompareTable
            heads={next
              ? [`현재(${levelText(view.level)})`, `강화 후(${levelText(next.level)})`]
              : [`현재(${levelText(view.level)})`]}
            rows={artifactEffectKeys(artifact).map(effect => ({
              label: artifactEffectLabel(effect),
              value: artifactEffectValue(artifact, effect, view.level),
              next: next ? artifactEffectValue(artifact, effect, next.level) : undefined,
            }))} />
        ) : <SystemRows artifact={artifact} dim={view.status === 'unowned'} />}
      </div>
    </Modal>
  );
}

/** 전설 유물의 효과 - 레벨 줄 없이 보너스와 페널티 두 줄 */
function SystemRows({ artifact, dim }: { artifact: Artifact; dim: boolean }) {
  const { bonus, penalty } = artifactSystemLines(artifact);
  return (
    <Inset divided>
      {bonus && <KeyValueRow label="보너스" value={<span className={`block text-right ${dim ? 'text-text-dim' : 'text-accent'}`}>{bonus}</span>} />}
      {penalty && <KeyValueRow label="페널티" value={<span className={`block text-right ${dim ? 'text-text-dim' : 'text-danger'}`}>{penalty}</span>} />}
    </Inset>
  );
}

/** 아래 고정 영역 - 확정 직전에 읽을 잔액 칸과 강화 버튼. 윗선으로 본문과 가른다 */
function Footer({ view, busy, onLevelUp }: { view: ArtifactLevelView; busy: boolean; onLevelUp: () => void }) {
  const { status, material, next } = view;
  if (status === 'legendary' || status === 'unowned') return null;
  if (status === 'max') {
    return (
      <div className="mt-3 border-t border-line pt-2">
        <Button full disabled>{LEVEL_UP_TEXT.maxButton}</Button>
      </div>
    );
  }
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-line pt-2">
      <div role="group" aria-label={LEVEL_UP_TEXT.materialLabel}>
        <Subheading>{LEVEL_UP_TEXT.materialLabel}</Subheading>
        <CostBox>
          <CostLine have={material.have} delta={-next!.cost} format={fmtNum}
                    label={<Tip text={<TipBullets items={splitTipLines(LEVEL_UP_TEXT.materialTip)} />}>{material.name}</Tip>} />
        </CostBox>
      </div>
      <ConfirmButton reason={status === 'short' ? LEVEL_UP_TEXT.notice.short : null}
                     disabled={status !== 'ready' || busy} onClick={onLevelUp}>
        {LEVEL_UP_TEXT.button}
      </ConfirmButton>
    </div>
  );
}
