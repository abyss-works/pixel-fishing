// 네임드 토벌 카드 — 수배판 네임드 토벌 탭의 카드 한 장. 머리에 대상 이름과 (흔적이 있으면) 도전권 남은 시간을 두고,
// 본문은 나타나는 곳, 진행, 보상, 교환 재료의 줄 목록, 맨 아래에 버튼이다.
// 수배서 문구(named.poster)는 이름의 툴팁이다. 도전은 바다에서 치르므로 여기서는 상태만 보인다.
import type { GameState } from '../../../../game/rules/logic.js';
import type { BountyQuest } from '../../../../game/content/bounties.js';
import { selectNamedBountyCardData } from '../../../../features/bounty/model/panel';
import { itemNameOrFallback, resolveItemDisplay } from '../../../../features/inventory/model/items';
import AdjustedAmount from '../../../ui/AdjustedAmount';
import Button from '../../../ui/Button';
import Inset from '../../../ui/Inset';
import ItemSprite from '../../../ui/ItemSprite';
import PressRow from '../../../ui/PressRow';
import ProgressCount from '../../../ui/ProgressCount';
import SpriteSlot from '../../../ui/SpriteSlot';
import Tip from '../../../ui/Tip';
import { cx } from '../../../ui/cx';
import { AcceptButton, BoardRows, NamedCardHead } from './boardParts';

export default function NamedCard({ game, quest, canAccept, canAbandon = false, reason, busy, progress, accepted, ticketMins, materialId, materialName, onOpenDetail, onAccept, onDeliver, onAbandon }: {
  game: GameState; quest: BountyQuest; canAccept: boolean; canAbandon?: boolean;
  /** 수주할 수 없는 이유 — 버튼의 툴팁으로 보인다 */
  reason: string | null;
  busy: boolean;
  progress: number; accepted: boolean;
  /** 흔적이 남아 있으면 남은 분 */
  ticketMins: number | null;
  /** 토벌 보상으로 받는 교환 재료 식별자 */
  materialId?: string | null;
  /** 토벌 보상으로 받는 교환 재료 이름 */
  materialName: string | null;
  onOpenDetail?: () => void;
  onAccept: () => void; onDeliver: () => void; onAbandon?: () => void;
}) {
  const { name, found, done, haunt, reward } = selectNamedBountyCardData(game, quest, progress);
  const title = found && name ? name : '???';
  const head = <NamedCardHead title={title} traceMins={!done ? ticketMins : null} />;
  const matDisplay = materialId ? resolveItemDisplay(materialId) : null;
  const matValue = materialId ? (
    <span className="inline-flex items-center gap-1 min-w-0 max-w-full align-middle">
      <SpriteSlot size="chip" fallback={!matDisplay?.spriteKind} fallbackGlyph="gem" fallbackClassName="text-accent">
        {matDisplay?.spriteKind ? <ItemSprite kind={matDisplay.spriteKind} id={materialId} preset="row" /> : null}
      </SpriteSlot>
      <span className="truncate">{matDisplay?.name ?? materialName ?? itemNameOrFallback(materialId)}</span>
    </span>
  ) : materialName;
  return (
    <Inset tone={done ? 'light' : 'base'} border={done ? 'gold' : 'named'}
           className={cx(
             'p-3 flex flex-col gap-2 flex-1 min-h-0',
             done
               ? 'bg-[color-mix(in_oklab,var(--c-gold)_8%,var(--inset-light))]'
               : 'bg-[color-mix(in_oklab,var(--c-named)_7%,var(--inset-base))]',
           )}>
      {onOpenDetail
        ? <PressRow onPress={onOpenDetail} ariaLabel={`${title} 상세 보기`} className="px-1 -mx-1">{head}</PressRow>
        : head}
      <BoardRows rows={[
        { key: 'haunt', label: '나타나는 곳', value: haunt, wrap: true },
        { key: 'progress', label: <Tip text={`${haunt}에서 낚시하면 아주 드물게 마주쳐요.`}>진행</Tip>,
          value: <ProgressCount current={Math.min(progress, quest.count)} target={quest.count} tight /> },
        { key: 'reward', label: '보상', value: <AdjustedAmount amount={reward} className="text-gold" /> },
        ...(matValue ? [{ key: 'material', label: '교환 재료', value: matValue }] : []),
      ]} />
      <div className="mt-auto">
        {done
          ? <Button variant="primary" full disabled={busy} onClick={onDeliver}>보상 받기</Button>
          : accepted
            ? <Button variant="danger" full disabled={busy || !canAbandon} onClick={onAbandon}>의뢰 포기</Button>
            : <AcceptButton disabled={!canAccept || busy} reason={reason} onClick={onAccept} />}
      </div>
    </Inset>
  );
}
