import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { GuildInviteKeyIssueResult, GuildInviteKeyRevokeResult, GuildInviteKeyView } from '../../../../platform/api';
import type { GuildInfo } from '../../../../features/guild/model/guild';
import GuildInviteKeysModal from './GuildInviteKeysModal';

const s = vi.hoisted(() => ({
  keys: [] as GuildInviteKeyView[],
  loading: false,
  failed: false,
  refresh: vi.fn(),
  create: vi.fn<() => Promise<GuildInviteKeyIssueResult>>(),
  revoke: vi.fn<(inviteId: string) => Promise<GuildInviteKeyRevokeResult>>(),
  session: new Map<string, string>(),
}));

vi.mock('../../../../features/guild/service/useGuildInviteKeys', () => ({
  useGuildInviteKeys: () => ({
    keys: s.keys,
    loading: s.loading,
    failed: s.failed,
    refresh: s.refresh,
    create: s.create,
    revoke: s.revoke,
    sessionKey: (inviteId: string) => s.session.get(inviteId) ?? null,
  }),
}));

vi.mock('../../../../features/gameplay/service/useGameTime', () => ({
  useNow: () => '2026-11-29T12:00:00.000Z',
}));

const GUILD: GuildInfo = {
  id: 'g1', name: '심해선단', createdAt: '2026-11-05T00:00:00.000Z', role: 'leader', renamedAt: null,
  code: 'ABCD2345', joinMode: 'approval', pitch: '같이 가요', requests: [],
  members: [{ uid: 'me', nick: '나루', role: 'leader', joinedAt: '2026-11-05T00:00:00.000Z', leftAt: null, online: true, contribution: { total: 0, today: 0 } }],
  growth: { level: 1, total: 0, floor: 0, next: 10_000 }, bonuses: [],
  effects: { sell: 0, bag: 0, named: 0, rare: 0, mutation: 0 }, enhanceResetCount: 0, donors: [], logbook: [],
};

const key = (id: string, uid: string, over: Partial<GuildInviteKeyView> = {}): GuildInviteKeyView => ({
  id, uid, nick: uid === 'me' ? '나루' : '가람',
  createdAt: '2026-11-29T00:00:00.000Z', expiresAt: '2026-11-30T00:00:00.000Z', ...over,
});

const createdAt = { id: 'new', key: 'InviteKey_0123456789ab', createdAt: '2026-11-29T12:00:00.000Z', expiresAt: '2026-11-30T12:00:00.000Z' };

beforeEach(() => {
  s.keys = [];
  s.loading = false;
  s.failed = false;
  s.create.mockReset();
  s.create.mockResolvedValue({ ok: true, invite: createdAt });
  s.revoke.mockReset();
  s.revoke.mockResolvedValue({ ok: true });
  s.session.clear();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderModal = (guild: GuildInfo = GUILD) =>
  render(<GuildInviteKeysModal guild={guild} me="me" setToast={vi.fn()} onClose={vi.fn()} />);

describe('GuildInviteKeysModal', () => {
  it('목록을 불러오는 중, 실패, 빈 목록을 구분한다', () => {
    s.loading = true;
    const { rerender } = renderModal();
    expect(screen.getByRole('status', { name: '초대 링크를 불러오는 중이에요' })).toBeTruthy();

    s.loading = false;
    s.failed = true;
    rerender(<GuildInviteKeysModal guild={GUILD} me="me" setToast={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('초대 링크를 불러오지 못했어요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(s.refresh).toHaveBeenCalledTimes(1);

    s.failed = false;
    rerender(<GuildInviteKeysModal guild={GUILD} me="me" setToast={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('유효한 초대 링크가 없어요.')).toBeTruthy();
  });

  it('내가 만든 링크가 상한이면 새 링크 만들기를 비활성화하고 이유를 툴팁으로 보인다', () => {
    s.keys = [key('i1', 'me'), key('i2', 'me'), key('i3', 'me')];
    renderModal();
    expect(screen.getByText(/이 길드원의 링크가 3개예요/)).toBeTruthy();
    const create = screen.getByRole('button', { name: '새 링크 만들기' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.mouseEnter(create.parentElement!);
    expect(screen.getByRole('tooltip').textContent).toContain('하나가 만료되거나 폐기되면 새 링크를 만들 수 있어요');
    fireEvent.mouseLeave(create.parentElement!);

    // 다른 길드원의 링크는 내 상한을 채우지 않는다
    s.keys = [key('i4', 'other'), key('i5', 'other'), key('i6', 'other')];
    cleanup();
    renderModal();
    expect((screen.getByRole('button', { name: '새 링크 만들기' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('목록은 만든 사람과 남은 시간을 보이고, 이 접속에서 만든 링크만 권유 문구와 키 링크로 복사한다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    s.keys = [key('i1', 'me'), key('i2', 'other'), key('i3', 'me')];
    s.session.set('i1', 'InviteKey_0123456789ab');
    const toast = vi.fn();
    render(<GuildInviteKeysModal guild={GUILD} me="me" setToast={toast} onClose={vi.fn()} />);

    expect(screen.getAllByText('나루')).toHaveLength(2);
    expect(screen.getAllByText('내가 만든 링크')).toHaveLength(2);
    expect(screen.getByText('길드원이 만든 링크')).toBeTruthy();
    expect(screen.getAllByText('12시간 남음')).toHaveLength(3);

    const copyButtons = screen.getAllByRole('button', { name: '복사' }) as HTMLButtonElement[];
    expect(copyButtons.map(b => b.disabled)).toEqual([false, true, true]);
    fireEvent.click(copyButtons[0]);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(
      `같이 가요\n${window.location.origin}/g/ABCD2345#InviteKey_0123456789ab`,
    ));
    expect(toast).toHaveBeenCalledWith('초대 링크를 복사했어요.');
  });

  it('복사가 막히면 복사 버튼을 다시 누르라고 알린다', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    s.keys = [key('i1', 'me')];
    s.session.set('i1', 'InviteKey_0123456789ab');
    const toast = vi.fn();
    render(<GuildInviteKeysModal guild={GUILD} me="me" setToast={toast} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '복사' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('복사하지 못했어요. 복사 버튼을 다시 눌러 주세요.', 'warn'));
  });

  it('새 링크를 만들고, 폐기는 확인 창을 거쳐 보낸다', async () => {
    const toast = vi.fn();
    s.keys = [key('i1', 'me'), key('i2', 'other')];
    s.revoke.mockResolvedValueOnce({ ok: false, error: 'no-invite' });
    render(<GuildInviteKeysModal guild={GUILD} me="me" setToast={toast} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '새 링크 만들기' }));
    await waitFor(() => expect(s.create).toHaveBeenCalledTimes(1));
    expect(toast).toHaveBeenCalledWith('새 초대 링크를 만들었어요.');

    // 길드장은 다른 길드원의 링크도 폐기할 수 있다
    fireEvent.click(screen.getAllByRole('button', { name: '폐기' })[1]);
    const dialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(dialog.getByText('초대 링크 폐기')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: '폐기' }));
    await waitFor(() => expect(s.revoke).toHaveBeenCalledWith('i2'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('이미 없어진 링크예요. 목록을 다시 확인해 주세요.', 'warn'));
    expect(screen.queryByText('초대 링크 폐기')).toBeNull();
  });

  it('길드원은 자기 링크만 폐기할 수 있다', () => {
    s.keys = [key('i1', 'me')];
    renderModal({ ...GUILD, role: 'member' });
    expect(screen.getAllByRole('button', { name: '폐기' })).toHaveLength(1);
    expect(screen.getByText('내가 만든 링크')).toBeTruthy();
  });
});
