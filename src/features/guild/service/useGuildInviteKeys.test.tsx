import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  GuildInviteKeyCreated, GuildInviteKeyIssueResult, GuildInviteKeyRevokeResult, GuildInviteKeyView,
} from '../../../platform/api';

const api = vi.hoisted(() => ({
  readGuildInviteKeys: vi.fn<(guildId: string) => Promise<GuildInviteKeyView[]>>(),
  createGuildInviteKey: vi.fn<(guildId: string) => Promise<GuildInviteKeyIssueResult>>(),
  revokeGuildInviteKey: vi.fn<(guildId: string, inviteId: string) => Promise<GuildInviteKeyRevokeResult>>(),
}));

vi.mock('../../../platform/api', () => ({
  readGuildInviteKeys: (guildId: string) => api.readGuildInviteKeys(guildId),
  createGuildInviteKey: (guildId: string) => api.createGuildInviteKey(guildId),
  revokeGuildInviteKey: (guildId: string, inviteId: string) => api.revokeGuildInviteKey(guildId, inviteId),
}));

import { useGuildInviteKeys } from './useGuildInviteKeys';

const view = (id: string): GuildInviteKeyView => ({
  id,
  uid: 'u1',
  nick: '나루',
  createdAt: '2026-11-29T00:00:00.000Z',
  expiresAt: '2026-11-30T00:00:00.000Z',
});

afterEach(() => {
  cleanup();
  api.readGuildInviteKeys.mockReset();
  api.createGuildInviteKey.mockReset();
  api.revokeGuildInviteKey.mockReset();
});

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('useGuildInviteKeys', () => {
  it('목록을 읽고, 새 링크를 만들면 키 평문을 이 접속 메모리에만 둔 뒤 목록을 다시 읽는다', async () => {
    api.readGuildInviteKeys.mockResolvedValue([view('i1')]);
    const created: GuildInviteKeyCreated = {
      id: 'i2', key: 'InviteKey_0123456789ab', createdAt: '2026-11-29T01:00:00.000Z', expiresAt: '2026-11-30T01:00:00.000Z',
    };
    api.createGuildInviteKey.mockResolvedValue({ ok: true, invite: created });
    const { client, wrapper } = setup();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useGuildInviteKeys('g1'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.keys.map(k => k.id)).toEqual(['i1']);
    expect(result.current.sessionKey('i2')).toBeNull();

    let res!: GuildInviteKeyIssueResult;
    await act(async () => { res = await result.current.create(); });
    expect(res).toEqual({ ok: true, invite: created });
    expect(api.createGuildInviteKey).toHaveBeenCalledWith('g1');
    expect(result.current.sessionKey('i2')).toBe(created.key);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['guildInviteKeys', 'g1'] });
  });

  it('창을 다시 열면 목록을 다시 읽는다', async () => {
    api.readGuildInviteKeys.mockResolvedValue([view('i1')]);
    const { wrapper } = setup();
    const first = renderHook(() => useGuildInviteKeys('g1'), { wrapper });
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(api.readGuildInviteKeys).toHaveBeenCalledTimes(1);

    first.unmount();
    const second = renderHook(() => useGuildInviteKeys('g1'), { wrapper });
    await waitFor(() => expect(api.readGuildInviteKeys).toHaveBeenCalledTimes(2));
    second.unmount();
  });

  it('상한 거부는 오류 코드를 돌려주고 목록을 다시 읽는다', async () => {
    api.readGuildInviteKeys.mockResolvedValue([]);
    api.createGuildInviteKey.mockResolvedValue({ ok: false, error: 'invite-limit' });
    const { client, wrapper } = setup();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useGuildInviteKeys('g1'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let res!: GuildInviteKeyIssueResult;
    await act(async () => { res = await result.current.create(); });
    expect(res).toEqual({ ok: false, error: 'invite-limit' });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['guildInviteKeys', 'g1'] });
  });

  it('폐기하면 이 접속의 키 평문을 지우고 목록을 다시 읽는다', async () => {
    api.readGuildInviteKeys.mockResolvedValue([view('i3')]);
    api.createGuildInviteKey.mockResolvedValue({
      ok: true,
      invite: { id: 'i3', key: 'InviteKey_0123456789ab', createdAt: '2026-11-29T00:00:00.000Z', expiresAt: '2026-11-30T00:00:00.000Z' },
    });
    api.revokeGuildInviteKey.mockResolvedValue({ ok: true });
    const { client, wrapper } = setup();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useGuildInviteKeys('g1'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.create(); });
    expect(result.current.sessionKey('i3')).not.toBeNull();

    let res!: GuildInviteKeyRevokeResult;
    await act(async () => { res = await result.current.revoke('i3'); });
    expect(res).toEqual({ ok: true });
    expect(api.revokeGuildInviteKey).toHaveBeenCalledWith('g1', 'i3');
    expect(result.current.sessionKey('i3')).toBeNull();
    expect(spy).toHaveBeenCalledWith({ queryKey: ['guildInviteKeys', 'g1'] });
  });

  it('폐기 거부는 오류 코드를 돌려주고 이 접속의 키 평문을 남긴다', async () => {
    api.readGuildInviteKeys.mockResolvedValue([view('i4')]);
    api.createGuildInviteKey.mockResolvedValue({
      ok: true,
      invite: { id: 'i4', key: 'InviteKey_0123456789ab', createdAt: '2026-11-29T00:00:00.000Z', expiresAt: '2026-11-30T00:00:00.000Z' },
    });
    api.revokeGuildInviteKey.mockResolvedValue({ ok: false, error: 'no-invite' });
    const { wrapper } = setup();
    const { result } = renderHook(() => useGuildInviteKeys('g1'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.create(); });

    let res!: GuildInviteKeyRevokeResult;
    await act(async () => { res = await result.current.revoke('i4'); });
    expect(res).toEqual({ ok: false, error: 'no-invite' });
    expect(result.current.sessionKey('i4')).not.toBeNull();
  });
});
