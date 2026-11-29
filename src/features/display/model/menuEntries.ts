// 메뉴 줄 - 항목 순서와 줄·버튼 표식의 단일 출처. 줄의 모양과 열 창은 표현 계층이 정한다.
import { enhancePoolSummary } from '../../guild/model/guild';
import type { GuildInfo } from '../../guild/model/guild';
import { isMarkable } from './menuLock';
import type { AccountLockState } from './menuLock';
import type { RewardLine } from './rewardsDue';

export type MenuKey = 'fortune' | 'ranking' | 'achievements' | 'quests' | 'guild' | 'friends' | 'mailbox';
export type MenuGroupKey = 'status' | 'activity' | 'social';

export interface MenuGroupDef {
  key: MenuGroupKey;
  label: string;
  keys: MenuKey[];
}

export interface MenuOpenFlags {
  ranking?: boolean;
  guild: boolean;
  friends: boolean;
  mailbox: boolean;
}

/** 메뉴 묶음과 순서를 돌려준다. 정보(운세·랭킹), 활동(업적·의뢰), 소통(길드·친구·우편함) 순이다 */
export function menuGroups(open: MenuOpenFlags): MenuGroupDef[] {
  const statusKeys: MenuKey[] = ['fortune'];
  if (open.ranking) statusKeys.push('ranking');
  const groups: MenuGroupDef[] = [
    { key: 'status', label: '정보', keys: statusKeys },
    { key: 'activity', label: '활동', keys: ['achievements', 'quests'] },
  ];
  const socialKeys: MenuKey[] = [];
  if (open.guild) socialKeys.push('guild');
  if (open.friends) socialKeys.push('friends');
  if (open.mailbox) socialKeys.push('mailbox');
  if (socialKeys.length > 0) {
    groups.push({ key: 'social', label: '소통', keys: socialKeys });
  }
  return groups;
}

/** 메뉴 줄에 오를 항목을 위에서부터 돌려준다. */
export function menuKeys(open: MenuOpenFlags): MenuKey[] {
  return menuGroups(open).flatMap(g => g.keys);
}

/** 메뉴 줄 표식 - reward는 받을 보상(금색 테두리), mail은 읽지 않은 우편(빨간 점), accent는 그 밖에 강조할 것(금색 점) */

export type MenuBadgeTone = 'gold' | 'danger' | 'named' | 'guild';
export interface MenuBadge { tone: MenuBadgeTone; count: number }
export type MenuAlertTone = 'gold' | 'danger';

export type ClearsLeft = { general: number; named: number } | null;

/** 의뢰 줄 배지 - 일반 의뢰는 gold, 네임드 토벌은 named. 숫자는 오늘 남은 클리어이고 0이거나 모르면 그 배지는 없다 */
export function questBadges(left: ClearsLeft): MenuBadge[] {
  if (!left) return [];
  const badges: MenuBadge[] = [];
  if (left.general > 0) badges.push({ tone: 'gold', count: left.general });
  if (left.named > 0) badges.push({ tone: 'named', count: left.named });
  return badges;
}

/** 의뢰 줄의 접근성 이름 - 배지로 보이는 남은 클리어를 함께 싣는다 */
export function questMenuLabel(left: ClearsLeft): string {
  const parts: string[] = [];
  if (left && left.general > 0) parts.push(`일반 ${left.general}`);
  if (left && left.named > 0) parts.push(`네임드 ${left.named}`);
  return parts.length ? `의뢰, 오늘 남은 클리어 ${parts.join(' ')}` : '의뢰';
}

/** 길드 줄 배지 - 길드장의 대기 가입 신청은 danger, Lv.6 이상 남은 개인 강화 포인트는 guild */
export function guildMenuBadges(guild: GuildInfo | null): MenuBadge[] {
  if (!guild) return [];
  const badges: MenuBadge[] = [];
  if (guild.role === 'leader' && guild.requests.length > 0) {
    badges.push({ tone: 'danger', count: guild.requests.length });
  }
  const remaining = enhancePoolSummary(guild).remaining;
  if (remaining > 0) badges.push({ tone: 'guild', count: remaining });
  return badges;
}

/** 길드 줄의 접근성 이름 - 배지로 보이는 대기 신청과 남은 개인 강화 포인트를 함께 싣는다 */
export function guildMenuLabel(guild: GuildInfo | null): string {
  if (!guild) return '길드';
  const parts: string[] = [];
  if (guild.role === 'leader' && guild.requests.length > 0) parts.push(`가입 신청 ${guild.requests.length}건`);
  const remaining = enhancePoolSummary(guild).remaining;
  if (remaining > 0) parts.push(`개인 강화 포인트 ${remaining}개`);
  return parts.length ? `길드, ${parts.join(', ')}` : '길드';
}

/** 메뉴 줄 배지 - 의뢰 남은 클리어, 업적 수령 가능 수, 길드 신청과 개인 강화 포인트, 친구 요청, 읽지 않은 우편 */
export function menuBadges({ clears, claimable, friendRequests, guild, mailboxPending }: {
  clears: ClearsLeft;
  claimable: number;
  friendRequests: number;
  guild: GuildInfo | null;
  mailboxPending: number;
}): Partial<Record<MenuKey, MenuBadge[]>> {
  const badges: Partial<Record<MenuKey, MenuBadge[]>> = {};
  const quest = questBadges(clears);
  if (quest.length > 0) badges.quests = quest;
  if (claimable > 0) badges.achievements = [{ tone: 'gold', count: claimable }];
  const guildBadges = guildMenuBadges(guild);
  if (guildBadges.length > 0) badges.guild = guildBadges;
  if (friendRequests > 0) badges.friends = [{ tone: 'danger', count: friendRequests }];
  if (mailboxPending > 0) badges.mailbox = [{ tone: 'danger', count: mailboxPending }];
  return badges;
}

/** 새 알림이 있는 줄 - 업적 수령 가능, 친구 요청, 길드장의 가입 신청, 읽지 않은 우편만 켠다. 남은 클리어와 개인 강화 포인트는 배지만 둔다 */
export function menuAlerts({ claimable, friendRequests, guild, mailboxPending }: {
  claimable: number;
  friendRequests: number;
  guild: GuildInfo | null;
  mailboxPending: number;
}): Partial<Record<MenuKey, MenuAlertTone>> {
  const alerts: Partial<Record<MenuKey, MenuAlertTone>> = {};
  if (claimable > 0) alerts.achievements = 'gold';
  if (friendRequests > 0) alerts.friends = 'danger';
  if (guild?.role === 'leader' && guild.requests.length > 0) alerts.guild = 'danger';
  if (mailboxPending > 0) alerts.mailbox = 'danger';
  return alerts;
}

export type MenuMark = 'reward' | 'mail' | 'accent';

export interface MenuMarks {
  items: Partial<Record<MenuKey, MenuMark>>;
  /** 접힌 메뉴 버튼의 점 - reward는 깜빡이는 금색 점, accent는 정적 금색 점, mail은 빨간 점. 금색 점과 빨간 점이 함께 켜질 상태이면 빨간 점만 보인다 */
  button: 'reward' | 'accent' | 'mail' | null;
}

/** 메뉴 줄과 접힌 메뉴 버튼의 표식을 한 곳에서 정한다. 잠긴 줄은 알릴 것이 없다 */
export function menuMarks({ lines, friendRequests, guild, accountState }: {
  lines: readonly Pick<RewardLine, 'window'>[];
  friendRequests: number;
  guild: GuildInfo | null;
  accountState: AccountLockState;
}): MenuMarks {
  const items: MenuMarks['items'] = {};
  if (lines.some(l => l.window === 'quests')) items.quests = 'reward';
  if (lines.some(l => l.window === 'achievements')) items.achievements = 'reward';
  if (lines.some(l => l.window === 'mailbox')) items.mailbox = 'mail';
  if (friendRequests > 0 && isMarkable('friends', accountState)) items.friends = 'accent';
  const guildRequests = guild?.role === 'leader' ? guild.requests.length : 0;
  const guildOpen = isMarkable('guild', accountState);
  if (guild && guildOpen && (guildRequests > 0 || enhancePoolSummary(guild).remaining > 0)) items.guild = 'accent';
  const reward = items.quests || items.achievements;
  const accent = items.friends || (guildOpen && guildRequests > 0);
  return { items, button: items.mailbox ? 'mail' : reward ? 'reward' : accent ? 'accent' : null };
}
