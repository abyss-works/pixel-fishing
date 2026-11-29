import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { readGuildInvite, takeGuildInviteLanding } from '../../../platform/api';

/** 초대 링크로 열린 주소에서 꺼낸 길드 코드와 초대 키. 옛 링크는 키가 null이다 */
export interface GuildInviteLanding { code: string; key: string | null }

/**
 * 초대 링크로 열린 첫 화면의 길드 코드와 초대 키. 부팅 때 주소에서 한 번 꺼낸다(주소는 첫 화면으로 되돌린다).
 * clear로 초대를 마친다. 게스트가 계정을 만들 때까지는 지우지 않고 들고 있는다.
 */
export function useGuildInviteLanding(): { code: string | null; key: string | null; clear: () => void } {
  const [landing, setLanding] = useState<GuildInviteLanding | null>(() => takeGuildInviteLanding());
  const clear = useCallback(() => setLanding(null), []);
  return { code: landing?.code ?? null, key: landing?.key ?? null, clear };
}

/**
 * 초대 링크 미리보기 — 로그인 없이 읽는다. 키가 있으면 머리글로 보내 그 키의 상태를 함께 받는다.
 * 쿼리 키에는 키 값을 넣지 않고 존재 여부만 넣어, 키가 캐시 키나 로그에 남지 않게 한다. 없는 코드면 preview가 null이고 settled가 참이다.
 */
export function useGuildInvite(code: string | null, key: string | null = null) {
  const q = useQuery({
    queryKey: ['guildInvite', code, key !== null],
    queryFn: () => readGuildInvite(code as string, key ?? undefined),
    enabled: code !== null,
    staleTime: 30_000,
  });
  return {
    preview: q.data ?? null,
    settled: q.isSuccess,
    failed: q.isError,
    loading: code !== null && q.isPending && !q.isError,
    refresh: q.refetch,
  };
}
