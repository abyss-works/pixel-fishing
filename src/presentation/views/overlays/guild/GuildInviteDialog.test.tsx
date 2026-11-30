import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GuildInvitePreview } from '../../../../features/guild/model/guild';
import GuildInviteDialog from './GuildInviteDialog';

const state = vi.hoisted(() => ({
  preview: null as GuildInvitePreview | null,
  settled: false,
  failed: false,
  loading: false,
  inviteRefresh: vi.fn(),
  guild: null as { name: string } | null,
  cooldownUntil: null as string | null,
  guildLoading: false,
  guildFailed: false,
  guildRefresh: vi.fn(),
  act: vi.fn(async (): Promise<{ ok: true } | { ok: false; error: string }> => ({ ok: true })),
}));

vi.mock('../../../../features/guild/service/useGuildInvite', () => ({
  useGuildInvite: () => ({
    preview: state.preview,
    settled: state.settled,
    failed: state.failed,
    loading: state.loading,
    refresh: state.inviteRefresh,
  }),
}));

vi.mock('../../../../features/guild/service/useGuild', () => ({
  useGuild: () => ({
    guild: state.guild,
    cooldownUntil: state.cooldownUntil,
    loading: state.guildLoading,
    failed: state.guildFailed,
    refresh: state.guildRefresh,
    act: state.act,
  }),
}));

afterEach(() => {
  cleanup();
  state.preview = null;
  state.settled = false;
  state.failed = false;
  state.loading = false;
  state.guild = null;
  state.cooldownUntil = null;
  state.guildLoading = false;
  state.guildFailed = false;
  vi.clearAllMocks();
});

describe('GuildInviteDialog 비동기 상태 구분', () => {
  it('초대 또는 길드 조회 중일 때만 불러오는 중을 보이고, 실패 시 오류 문구를 보인다', () => {
    state.loading = true;
    const { rerender } = render(
      <GuildInviteDialog code="K7QX2MAB" inviteKey={null} account="u@example.com" onAccount={vi.fn()} onClose={vi.fn()} setToast={vi.fn()} />,
    );
    expect(screen.getByText('초대를 불러오는 중이에요.')).toBeTruthy();

    state.loading = false;
    state.failed = true;
    rerender(<GuildInviteDialog code="K7QX2MAB" inviteKey={null} account="u@example.com" onAccount={vi.fn()} onClose={vi.fn()} setToast={vi.fn()} />);
    expect(screen.getByText('길드 초대 정보를 열지 못했어요.')).toBeTruthy();
    expect(screen.queryByText('초대를 불러오는 중이에요.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(state.inviteRefresh).toHaveBeenCalledTimes(1);

    state.failed = false;
    state.settled = true;
    state.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 4, cap: 10, joinMode: 'open' };
    state.guildFailed = true;
    rerender(<GuildInviteDialog code="K7QX2MAB" inviteKey={null} account="u@example.com" onAccount={vi.fn()} onClose={vi.fn()} setToast={vi.fn()} />);
    expect(screen.getByText('길드 초대 정보를 열지 못했어요.')).toBeTruthy();
    expect(screen.queryByText('초대를 불러오는 중이에요.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(state.guildRefresh).toHaveBeenCalledTimes(1);
  });

  it('재가입 대기 중이면 가입 버튼을 비활성화하고 남은 시간 안내 한 줄을 보인다', () => {
    vi.useFakeTimers();
    const baseNow = new Date('2026-11-27T00:00:00.000Z');
    vi.setSystemTime(baseNow);
    state.settled = true;
    state.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 4, cap: 10, joinMode: 'open', key: 'valid' };
    state.cooldownUntil = new Date(baseNow.getTime() + 19 * 3_600_000 + 42 * 60_000).toISOString();

    render(<GuildInviteDialog code="K7QX2MAB" inviteKey="InviteKey_0123456789ab" account="u@example.com" onAccount={vi.fn()} onClose={vi.fn()} setToast={vi.fn()} />);

    expect(screen.getByText('재가입 대기 중이라 19시간 42분 뒤에 가입할 수 있어요.')).toBeTruthy();
    expect((screen.getByRole('button', { name: '들어가기' }) as HTMLButtonElement).disabled).toBe(true);
    vi.useRealTimers();
  });

  it('유효한 키의 승인 가입 길드는 승인 없이 들어가기 버튼을 보이고, 가입 요청에 키를 싣는다', async () => {
    const onClose = vi.fn();
    state.settled = true;
    state.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 4, cap: 10, joinMode: 'approval', key: 'valid' };
    render(<GuildInviteDialog code="K7QX2MAB" inviteKey="InviteKey_0123456789ab" account="u@example.com"
                              onAccount={vi.fn()} onClose={onClose} setToast={vi.fn()} />);

    expect(screen.getByText('초대 링크로 들어오면 승인 없이 바로 길드에 들어가요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '들어가기' }));
    await waitFor(() => expect(state.act).toHaveBeenCalledWith({ op: 'join', code: 'K7QX2MAB', key: 'InviteKey_0123456789ab' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('가입이 초대 만료로 거부되면 가입 버튼을 즉시 숨기고 만료 안내를 보이며 미리보기를 다시 읽는다', async () => {
    const onClose = vi.fn();
    state.settled = true;
    state.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 4, cap: 10, joinMode: 'approval', key: 'valid' };
    state.act.mockResolvedValueOnce({ ok: false, error: 'invite-expired' });
    render(<GuildInviteDialog code="K7QX2MAB" inviteKey="InviteKey_0123456789ab" account="u@example.com"
                              onAccount={vi.fn()} onClose={onClose} setToast={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '들어가기' }));
    await waitFor(() => expect(state.inviteRefresh).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: '들어가기' })).toBeNull();
    expect(screen.getByText('초대 링크가 만료됐어요. 길드원에게 새 링크를 받아 주세요.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('링크 기간이 지났어요.\n길드원에게 새 링크를 받아 주세요.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('키가 없거나 만료된 링크는 가입 버튼 없이 만료 안내만 보이고 확인으로 닫는다', () => {
    const onClose = vi.fn();
    state.settled = true;
    state.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 4, cap: 10, joinMode: 'approval' };
    const { rerender } = render(
      <GuildInviteDialog code="K7QX2MAB" inviteKey={null} account="u@example.com" onAccount={vi.fn()} onClose={onClose} setToast={vi.fn()} />,
    );
    expect(screen.getByRole('status').textContent).toBe('링크 기간이 지났어요.\n길드원에게 새 링크를 받아 주세요.');
    expect(screen.queryByRole('button', { name: '들어가기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    state.preview = { ...state.preview, key: 'expired' };
    rerender(<GuildInviteDialog code="K7QX2MAB" inviteKey="InviteKey_0123456789ab" account="u@example.com"
                                onAccount={vi.fn()} onClose={onClose} setToast={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('링크 기간이 지났어요.\n길드원에게 새 링크를 받아 주세요.');
    expect(screen.queryByRole('button', { name: '들어가기' })).toBeNull();
    expect(state.act).not.toHaveBeenCalled();
  });

  it('닫힘과 만석은 키 판정보다 먼저 막는다', () => {
    state.settled = true;
    state.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 4, cap: 10, joinMode: 'closed' };
    const { rerender } = render(
      <GuildInviteDialog code="K7QX2MAB" inviteKey="InviteKey_0123456789ab" account="u@example.com" onAccount={vi.fn()} onClose={vi.fn()} setToast={vi.fn()} />,
    );
    expect(screen.getByText('이 길드는 지금 새 길드원을 받지 않아요.')).toBeTruthy();
    expect(screen.queryByText(/링크 기간이 지났어요/)).toBeNull();

    state.preview = { ...state.preview, joinMode: 'approval', members: 10 };
    rerender(<GuildInviteDialog code="K7QX2MAB" inviteKey="InviteKey_0123456789ab" account="u@example.com"
                                onAccount={vi.fn()} onClose={vi.fn()} setToast={vi.fn()} />);
    expect(screen.getByText('길드 인원이 가득 찼어요.')).toBeTruthy();
    expect(screen.queryByText(/링크 기간이 지났어요/)).toBeNull();
  });
});
