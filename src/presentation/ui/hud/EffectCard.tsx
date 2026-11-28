// 적용 중인 효과 카드 - 오른쪽 아래 열에서 흔적 카드 아래, 미니맵 위에 놓이는 지속 정보.
// 제목 없이 도시락, 미끼, 비약, 오늘의 운세 네 자리를 항상 이 순서로 보이고, 자리마다 아이콘과 막대만 둔다(이름과 남은 시간 글자는 없다).
// 꺼진 자리는 흐린 아이콘과 빈 막대다. 요리가 열리기 전이고 활성 효과도 없으면 네 자리가 모두 꺼진 흐린 잠금 카드이고 오른쪽 위 모서리에 자물쇠가 붙으며 부엌 해금 조건을 툴팁으로 알린다.
// 카드를 누르면 적용 중인 효과 창을 연다. 호버 요약은 두지 않는다. 쌓기 단계와 모바일 레이아웃에서는 네 자리를 한 줄로 나란히 놓는다.
// 막대 비율과 잠금 조건은 기능 모델(selectEffectCard)이 정하고 이 컴포넌트는 그 결과만 그린다.
import type { GameState } from '../../../game/rules/logic';
import type { AccountLockState } from '../../../features/display/model/menuLock';
import { useNow } from '../../../features/gameplay/service/useGameTime';
import { selectEffectCard, slotPollIntervalMs } from '../../../features/kitchen/model/slots';
import type { EffectCardKind } from '../../../features/kitchen/model/slots';
import { cx } from '../cx';
import Locked from '../Locked';
import PixelIcon from '../PixelIcon';
import type { GlyphId } from '../PixelIcon';
import ProgressMeter from '../ProgressMeter';
import HudPanel from './HudPanel';
import { STACK_COMPACT_ROW_CLASS } from './stackTier';

const CARD_TITLE = '적용 중인 효과';
const CARD_SUBTITLE = '도시락, 미끼, 비약, 운세 현황';
const CARD = 'pointer-events-auto flex w-full gap-1.5 px-2 py-1.5 text-xs';

const GLYPH: Record<EffectCardKind, GlyphId> = { lunch: 'lunch', bait: 'bait', potion: 'sparkle', fortune: 'clover' };

export default function EffectCard({ game, accountState, onOpenEffects }: {
  game: GameState;
  accountState: AccountLockState;
  onOpenEffects?: () => void;
}) {
  const now = useNow(current => slotPollIntervalMs(game, current));
  const card = selectEffectCard(game, now, accountState);

  const seats = card.items.map(item => (
    <span key={item.id} data-effect-kind={item.kind} data-on={item.on} className={cx('flex min-w-0 flex-1 items-center gap-1.5', !item.on && 'text-text-dim')}>
      <PixelIcon glyph={GLYPH[item.kind]} size={12} className="shrink-0" />
      <ProgressMeter current={item.ratio} target={1} ratio={item.ratio} ariaLabel={item.name} heightClass="h-1.5" />
    </span>
  ));

  if (card.state === 'locked') {
    return (
      <Locked lines={card.lines} title={CARD_TITLE} description={CARD_SUBTITLE} label={`${CARD_TITLE} 잠김`} className="flex w-full">
        <HudPanel className={cx(CARD, 'flex-col items-stretch text-text-dim', STACK_COMPACT_ROW_CLASS)}>{seats}</HudPanel>
      </Locked>
    );
  }

  const count = card.items.filter(item => item.on).length;
  return (
    <HudPanel as="button" aria-label={count === 0 ? '적용 중인 효과 없음' : `적용 중인 효과 ${count}개`} onClick={onOpenEffects}
              className={cx(CARD, 'flex-col items-stretch cursor-pointer text-accent hover:border-accent', STACK_COMPACT_ROW_CLASS)}>
      {seats}
    </HudPanel>
  );
}
