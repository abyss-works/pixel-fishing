// 적용 중인 효과 카드 - 오른쪽 아래 열에서 흔적 카드 아래, 미니맵 위에 놓이는 지속 정보.
// 제목 없이 도시락, 미끼, 비약, 오늘의 운세 네 자리를 항상 이 순서로 2x2로 놓고(모든 폭 단계 공통), 자리마다 아이콘 오른쪽에 칸 끝까지 닿는 막대만 둔다(이름과 남은 시간 글자는 없다).
// 꺼진 자리는 흐린 아이콘과 빈 막대다. 요리가 열리기 전이고 활성 효과도 없으면 네 자리가 모두 꺼진 흐린 잠금 카드이고 오른쪽 위 모서리에 자물쇠가 붙으며 부엌 해금 조건을 툴팁으로 알린다.
// 카드를 누르면 적용 중인 효과 창을 연다. 자리별 툴팁은 없고 카드 전체의 마우스 호버와 키보드 포커스에 툴팁 하나가 네 자리를 묶어 보인다.
// 터치에서는 카드 툴팁을 띄우지 않고(누르면 창이 열린다) 같은 정보를 접근성 이름에 담는다.
// 막대 비율, 잠금 조건, 툴팁 묶음, 접근성 이름은 기능 모델(selectEffectCard, selectEffectCardDetail)이 정하고 이 컴포넌트는 그 결과만 그린다.
import type { GameState } from '../../../game/rules/logic';
import type { AccountLockState } from '../../../features/display/model/menuLock';
import { useNow } from '../../../features/gameplay/service/useGameTime';
import { selectEffectCard, selectEffectCardDetail, slotPollIntervalMs } from '../../../features/kitchen/model/slots';
import type { EffectCardDetail, EffectCardDetailSeat, EffectCardKind } from '../../../features/kitchen/model/slots';
import { cx } from '../cx';
import Locked from '../Locked';
import PixelIcon from '../PixelIcon';
import type { GlyphId } from '../PixelIcon';
import ProgressMeter from '../ProgressMeter';
import { GradeName, HighlightRarityText } from '../fish/RarityTag';
import Tip, { TipCard, TipList } from '../Tip';
import HudPanel from './HudPanel';

const CARD_TITLE = '적용 중인 효과';
const CARD_SUBTITLE = '도시락, 미끼, 비약, 운세 현황';
const CARD = 'pointer-events-auto grid w-full grid-cols-2 gap-x-2 gap-y-1.5 px-2 py-1.5 text-xs';

const GLYPH: Record<EffectCardKind, GlyphId> = { lunch: 'lunch', bait: 'bait', potion: 'sparkle', fortune: 'clover' };

const ON_TEXT = 'text-text';

/** 켜진 자리는 자리 이름과 값(효과 이름)을 본문색으로, 그 아래 남은 시간을 보조색으로 두고 효과 줄은 한 단 들여 같은 목록 꼴로 둔다. 꺼진 자리는 보조색 한 줄이다 */
function SeatRows({ seat }: { seat: EffectCardDetailSeat }) {
  if (!seat.on) return <TipList rows={[{ label: seat.seatName, value: <span className="text-text-dim">{seat.offValue}</span> }]} />;
  return (
    <>
      {seat.entries.map((entry, i) => (
        <span key={entry.id} className="flex flex-col">
          <TipList rows={[
            { label: <span className={ON_TEXT}>{i === 0 ? seat.seatName : ''}</span>, value: <GradeName name={entry.title.name} grade={entry.title.grade} /> },
            { label: '', value: <span className="text-text-dim">{entry.durationText}</span> },
          ]} />
          <span className="flex flex-col pl-3">
            {entry.lines.map((line, j) => 'text' in line
              ? <span key={j} className="py-0.5 text-text-dim leading-snug"><HighlightRarityText text={line.text} /></span>
              : <TipList key={j} rows={[{ label: line.label, value: line.value }]} />)}
          </span>
        </span>
      ))}
    </>
  );
}

function EffectTip({ detail }: { detail: EffectCardDetail }) {
  return (
    <TipCard title={CARD_TITLE} note={detail.note}
             description={<span className="flex flex-col">{detail.seats.map(seat => <SeatRows key={seat.kind} seat={seat} />)}</span>} />
  );
}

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
        <HudPanel className={cx(CARD, 'text-text-dim')}>{seats}</HudPanel>
      </Locked>
    );
  }

  const detail = selectEffectCardDetail(game, now, accountState);
  return (
    <Tip wraps hoverOnly className="block w-full"
         text={<EffectTip detail={detail} />}>
      <HudPanel as="button" aria-label={detail.ariaLabel} onClick={onOpenEffects}
                className={cx(CARD, 'cursor-pointer text-accent hover:border-accent')}>
        {seats}
      </HudPanel>
    </Tip>
  );
}
