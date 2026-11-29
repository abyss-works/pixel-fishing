import { GUILD_INVITE_ACTIVE_LIMIT, GUILD_INVITE_KEY_TTL_MS, formatGuildCooldownRemaining, guildInviteRemainingMs } from '../../../game/rules/guild';
import type { GuildInviteKeyView } from '../../../platform/api';
import { guildLinkUrl, inviteShareText, memberName } from './guild';

// 초대 링크 창의 화면 모델: 유효한 링크 목록의 만든 사람과 남은 시간, 이 접속에서 만든 링크만 복사할 수 있는지,
// 내가 폐기할 수 있는지, 새 링크 상한(내가 만든 링크 수), 복사할 링크 문구를 계산한다.

/** 링크 하나가 유효한 시간과 쓸 수 있는 횟수 안내 */
export const INVITE_KEY_RULE_TEXT = `링크는 ${GUILD_INVITE_KEY_TTL_MS / 3_600_000}시간 동안 유효하고 여러 번 쓸 수 있어요.`;

/** 내가 만들 수 있는 링크 수의 상한 안내 */
export const INVITE_KEY_LIMIT_NOTE = `이 길드원의 링크가 ${GUILD_INVITE_ACTIVE_LIMIT}개예요. 하나가 만료되거나 폐기되면 새 링크를 만들 수 있어요.`;

/** 상한에 닿아 새 링크 만들기가 비활성일 때의 이유 */
export const INVITE_KEY_LIMIT_TOOLTIP = '링크가 가득 차서 더 만들 수 없어요. 하나가 만료되거나 폐기되면 새 링크를 만들 수 있어요.';

/** 이 접속에서 만든 링크가 아니라 복사할 수 없을 때의 이유 */
export const INVITE_KEY_NO_COPY_TOOLTIP = '이 접속에서 만든 링크만 복사할 수 있어요.';

/** 목록 아래 폐기 권한 안내 */
export const INVITE_KEY_FOOTNOTE = '폐기한 링크는 바로 쓸 수 없어요. 만든 사람은 자기 링크를, 길드장은 모든 링크를 폐기할 수 있어요.';

/** 초대 링크 한 줄 — 만든 사람, 내 링크 여부, 폐기 권한, 남은 시간 */
export interface InviteKeyRow {
  id: string;
  maker: string;
  mine: boolean;
  canRevoke: boolean;
  remainingText: string;
}

/** 남은 유효 시간 문구. 지났으면 만료됨 */
export function inviteKeyRemainingText(expiresAtISO: string, nowISO: string): string {
  const remainingMs = guildInviteRemainingMs(expiresAtISO, nowISO);
  return remainingMs <= 0 ? '만료됨' : `${formatGuildCooldownRemaining(remainingMs)} 남음`;
}

/** 유효한 링크 목록을 화면 줄로 바꾼다. 만든 사람은 자기 링크를, 길드장은 모든 링크를 폐기할 수 있다 */
export function inviteKeyRows(
  keys: readonly GuildInviteKeyView[],
  opts: { myUid: string; myRole: 'leader' | 'member'; nowISO: string },
): InviteKeyRow[] {
  return keys.map(key => ({
    id: key.id,
    maker: memberName(key),
    mine: key.uid === opts.myUid,
    canRevoke: key.uid === opts.myUid || opts.myRole === 'leader',
    remainingText: inviteKeyRemainingText(key.expiresAt, opts.nowISO),
  }));
}

/** 새 링크를 만들 수 있는가 — 한 길드원이 동시에 가진 유효 링크 수의 상한 안이다 */
export function canCreateInviteKey(keys: readonly GuildInviteKeyView[], myUid: string): boolean {
  return keys.filter(key => key.uid === myUid).length < GUILD_INVITE_ACTIVE_LIMIT;
}

/** 복사할 문구 — 권유 문구 다음 줄에 초대 키를 붙인 링크 */
export function inviteKeyCopyText(pitch: string | null, origin: string, code: string, key: string): string {
  return inviteShareText(pitch, guildLinkUrl(origin, code, key));
}
