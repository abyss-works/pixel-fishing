import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GuildInvitePreview } from '../../../platform/api';

const api = vi.hoisted(() => ({
  landing: null as { code: string; key: string | null } | null,
  readGuildInvite: vi.fn<(code: string, key?: string) => Promise<GuildInvitePreview | null>>(),
}));

vi.mock('../../../platform/api', () => ({
  readGuildInvite: (code: string, key?: string) => api.readGuildInvite(code, key),
  takeGuildInviteLanding: () => api.landing,
}));

import { useGuildInvite, useGuildInviteLanding } from './useGuildInvite';

const KEY = 'InviteKey_0123456789ab';

afterEach(() => {
  cleanup();
  api.landing = null;
  api.readGuildInvite.mockReset();
});

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('초대 착지', () => {
  it('주소에서 꺼낸 코드와 키를 들고 있다가 clear로 함께 비운다', () => {
    api.landing = { code: 'K7QX2MAB', key: KEY };
    const { result } = renderHook(() => useGuildInviteLanding());
    expect(result.current.code).toBe('K7QX2MAB');
    expect(result.current.key).toBe(KEY);
    act(() => result.current.clear());
    expect(result.current.code).toBeNull();
    expect(result.current.key).toBeNull();
  });

  it('키 없는 옛 링크는 키가 null이다', () => {
    api.landing = { code: 'K7QX2MAB', key: null };
    const { result } = renderHook(() => useGuildInviteLanding());
    expect(result.current.code).toBe('K7QX2MAB');
    expect(result.current.key).toBeNull();
  });
});

describe('초대 미리보기', () => {
  it('키가 있으면 미리보기 요청에 키를 넘기고, 쿼리 키에는 키 값을 넣지 않고 존재 여부만 넣는다', async () => {
    api.readGuildInvite.mockResolvedValue({ code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 6, cap: 10, joinMode: 'approval', key: 'valid' });
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useGuildInvite('K7QX2MAB', KEY), { wrapper });
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(api.readGuildInvite).toHaveBeenCalledWith('K7QX2MAB', KEY);
    const keys = client.getQueryCache().getAll().map(q => q.queryKey);
    expect(keys).toContainEqual(['guildInvite', 'K7QX2MAB', true]);
    expect(JSON.stringify(keys)).not.toContain(KEY);
  });

  it('키가 없으면 미리보기 요청에 키를 넘기지 않는다', async () => {
    api.readGuildInvite.mockResolvedValue({ code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 6, cap: 10, joinMode: 'open' });
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useGuildInvite('K7QX2MAB'), { wrapper });
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(api.readGuildInvite).toHaveBeenCalledWith('K7QX2MAB', undefined);
    const keys = client.getQueryCache().getAll().map(q => q.queryKey);
    expect(keys).toContainEqual(['guildInvite', 'K7QX2MAB', false]);
  });
});
