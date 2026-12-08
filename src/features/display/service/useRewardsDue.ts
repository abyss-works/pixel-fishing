import type { GameState } from '../../../game/rules/logic';
import { claimableCount } from '../../achievement/model/achievements';
import { useBounty } from '../../bounty/service/useBounty';
import {
  selectEndedSettleableChampionshipId,
  selectUnrevealedEventIds,
} from '../../events/model/events';
import { useEvents } from '../../events/service/useEvents';
import { useMailbox } from '../../mailbox/service/useMailbox';
import { selectRewardsDue } from '../model/rewardsDue';
import type { RewardsDue } from '../model/rewardsDue';
import type { AccountLockState } from '../model/menuLock';

// 받을 보상 모음 - 받을 보상 카드와 메뉴 표식이 같은 값을 읽는다.
export function useRewardsDue(game: GameState, accountState: AccountLockState): RewardsDue {
  const { snap } = useBounty();
  const { pending } = useMailbox();
  const { snap: eventsSnap } = useEvents({ enabled: accountState === 'account' });
  const eventUnrevealed = selectUnrevealedEventIds(eventsSnap, accountState).length;
  const eventSettlePending = selectEndedSettleableChampionshipId(eventsSnap, accountState) !== null;
  return selectRewardsDue({
    snapshot: snap,
    claimable: claimableCount(game),
    mailPending: pending,
    eventUnrevealed,
    eventSettlePending,
    accountState,
  });
}
