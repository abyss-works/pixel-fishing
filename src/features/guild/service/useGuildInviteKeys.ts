import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createGuildInviteKey, readGuildInviteKeys, revokeGuildInviteKey } from '../../../platform/api';
import type { GuildInviteKeyIssueResult, GuildInviteKeyRevokeResult } from '../../../platform/api';
import { forgetInviteKey, recallInviteKey, rememberInviteKey } from './inviteKeyMemory';

export const guildInviteKeysKey = (guildId: string) => ['guildInviteKeys', guildId];

/**
 * 길드의 유효한 초대 링크 목록. 길드장은 모든 길드원의 링크를, 길드원은 자기 링크만 받는다(서버가 고른다).
 * 새 링크를 만들면 키 평문을 이 접속 메모리에만 두고 목록을 다시 읽는다. 폐기하면 그 평문도 지운다.
 */
export function useGuildInviteKeys(guildId: string) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: guildInviteKeysKey(guildId),
    queryFn: () => readGuildInviteKeys(guildId),
    // 창을 열 때마다 유효한 목록을 다시 읽는다. 캐시를 신뢰하면 이미 폐기·만료된 링크가 남는다
    staleTime: 0,
  });
  const refresh = () => client.invalidateQueries({ queryKey: guildInviteKeysKey(guildId) });

  const create = async (): Promise<GuildInviteKeyIssueResult> => {
    const result = await createGuildInviteKey(guildId);
    if (result.ok) rememberInviteKey(result.invite.id, result.invite.key);
    // 상한 거부는 다른 곳에서 만든 링크가 있어서일 수 있으니 목록을 다시 읽는다
    if (result.ok || result.error === 'invite-limit') await refresh();
    return result;
  };

  const revoke = async (inviteId: string): Promise<GuildInviteKeyRevokeResult> => {
    const result = await revokeGuildInviteKey(guildId, inviteId);
    if (result.ok) forgetInviteKey(inviteId);
    await refresh();
    return result;
  };

  return {
    keys: q.data ?? [],
    loading: q.isPending,
    failed: q.isError,
    refresh: () => { void q.refetch(); },
    create,
    revoke,
    /** 이 접속에서 만든 링크면 그 키 평문, 아니면 null */
    sessionKey: (inviteId: string): string | null => recallInviteKey(inviteId),
  };
}
