import { artifactOfNamed } from '../../../game/content/artifacts';
import { BOUNTY_PORT_ZONE, hasBountyBoard, portOfZone } from '../../../game/content/bounties';
import type { BountyKind, BountyPort, BountyQuest, BountyZone } from '../../../game/content/bounties';
import type { RarityId } from '../../../game/content/rarity';
import { zoneShortNameOrFallback } from '../../../game/content/catalogLabels';
import { subtreeSpots } from '../../../game/content/zones';
import type { GameState } from '../../../game/rules/logic';
import type { Stat } from '../../../game/rules/stats';
import { BASE_PACKS } from '../../../game/world';
import { canAbandonQuestInSnapshot } from './abandon';
import { clearsStatus, heldQuests, questLabel, selectNamedBountyCardData } from './panel';
import { ticketMinsOf } from './ticket';
import type { BountySnapshot } from './types';

// 현재 의뢰 정보 - 메뉴 줄의 의뢰를 눌러 여는 창이 보이는 값. 수주 중인 의뢰(갈래마다 하나)의 이름, 목표, 진행도,
// 보상, 교환 재료, 흔적 남은 시간, 마치는 곳을 모은다. 규칙(남은 시간, 한도)은 규칙 함수가 정한 값을 그대로 쓴다.

export interface QuestInfoGeneral {
  quest: BountyQuest;
  title: string;
  zoneName: string;
  watersSummary: string;
  grade: RarityId;
  count: number;
  /** 목표를 넘겨 보이지 않는다 */
  progress: number;
  /** 목표를 채웠고 수배판 보상 수령만 남았다 */
  done: boolean;
  canAbandon: boolean;
  reward: number;
  /** 의뢰를 마치러 갈 곳 - 의뢰 구역의 항구 수배판 */
  finishAt: string;
}

export interface QuestInfoNamed {
  quest: BountyQuest;
  /** 발견하기 전에는 ??? */
  title: string;
  zoneName: string;
  /** 나타나는 곳 */
  haunt: string;
  count: number;
  progress: number;
  /** 토벌을 마쳤고 보상만 남았다 */
  done: boolean;
  canAbandon: boolean;
  hasTicket: boolean;
  /** 보상 감소를 적용한 내역 */
  reward: Stat;
  /** 구역 유물의 교환 재료 식별자 */
  materialId: string | null;
  /** 구역 유물의 교환 재료 이름 */
  materialName: string | null;
  /** 흔적이 남아 있으면 남은 분, 아니면 null. 토벌을 마친 뒤에도 null */
  traceMins: number | null;
  finishAt: string;
}

export interface QuestInfoData {
  /** 오늘 남은 클리어 횟수. 스냅샷이 없으면 null */
  left: { general: number; named: number } | null;
  caps: Record<BountyKind, number>;
  general: QuestInfoGeneral | null;
  named: QuestInfoNamed | null;
  /** 수배판이 있는 항구 이름 - 받은 의뢰가 없을 때 어디서 받는지 안내한다 */
  boardPorts: string[];
}

// 수배판 안내는 실제 의뢰 행이 있는 구역의 항구만 보인다 — 모든 구역에 행이 있다
const PORTS = (Object.keys(BOUNTY_PORT_ZONE) as BountyPort[]).filter(port => hasBountyBoard(port));
const portName = (port: BountyPort): string => BASE_PACKS[port].name;
/** 의뢰 구역의 수배판이 있는 항구 이름. 수배 구역은 모두 창구 항구가 있다 */
export const boardPortNameOf = (zone: BountyZone): string => portName(portOfZone(zone)!);
// 수배판이 없는 구역이면 항구 이름 없이 "수배판"만 보인다
const finishAtOf = (zone: BountyZone): string => {
  const port = portOfZone(zone);
  return port ? `${portName(port)} 수배판` : '수배판';
};

export function selectQuestInfo({ game, snapshot, nowMs }: {
  game: GameState; snapshot: BountySnapshot | null; nowMs: number;
}): QuestInfoData {
  const held = heldQuests(snapshot);
  const progressOf = (quest: BountyQuest): number => {
    const progress = snapshot?.progress.find(row => row.questId === quest.id)?.progress ?? 0;
    return Math.min(progress, quest.count);
  };

  const g = held.general;
  let general: QuestInfoGeneral | null = null;
  if (g && g.grade) {
    const progress = progressOf(g);
    const zoneName = zoneShortNameOrFallback(g.zone);
    const watersSummary = subtreeSpots(g.zone).map(spot => spot.name).join(', ');
    general = {
      quest: g,
      title: questLabel(g),
      zoneName,
      watersSummary,
      grade: g.grade,
      count: g.count,
      progress,
      done: progress >= g.count,
      canAbandon: canAbandonQuestInSnapshot(game, g.id, snapshot),
      reward: g.reward,
      finishAt: finishAtOf(g.zone),
    };
  }

  const n = held.named;
  let named: QuestInfoNamed | null = null;
  if (n) {
    const progress = progressOf(n);
    const card = selectNamedBountyCardData(game, n, progress);
    const traceMins = card.done ? null : ticketMinsOf(snapshot, n.id, nowMs);
    const relic = artifactOfNamed(n.targetFish ?? '');
    named = {
      quest: n,
      title: card.found && card.name ? card.name : '???',
      zoneName: card.zoneName,
      haunt: card.haunt,
      count: n.count,
      progress,
      done: card.done,
      canAbandon: canAbandonQuestInSnapshot(game, n.id, snapshot),
      hasTicket: traceMins !== null,
      reward: card.reward,
      materialId: relic?.materialId ?? null,
      materialName: relic?.materialName ?? null,
      traceMins,
      finishAt: finishAtOf(n.zone),
    };
  }

  return {
    ...clearsStatus(game, snapshot),
    general,
    named,
    boardPorts: PORTS.map(portName),
  };
}
