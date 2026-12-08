// 친구 창: 친구, 요청, 차단 세 탭. 친구 표의 있는 곳 칸, 요청 탭의 닉네임 후보와 받은 요청 처리, 차단 해제.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { FriendItem } from '../../../../features/friends/model/friends';
import FriendsModal from './FriendsModal';

const s = vi.hoisted(() => ({
  groups: { friends: [], incoming: [], outgoing: [] } as { friends: FriendItem[]; incoming: FriendItem[]; outgoing: FriendItem[] } | null,
  failed: false,
  refresh: vi.fn(),
  act: vi.fn(async () => ({ ok: true, result: 'accepted' })),
}));
vi.mock('../../../../features/friends/service/useFriends', () => ({
  useFriends: () => ({ groups: s.groups, loading: false, failed: s.failed, refresh: s.refresh, act: s.act }),
}));
const moderation = vi.hoisted(() => ({
  blocks: [{ uid: 'b1', nick: '무례' }] as Array<{ uid: string; nick: string | null }> | string | null,
  loading: false,
  failed: false,
  reload: vi.fn(),
  unblock: vi.fn(async () => null),
}));
vi.mock('../../../../features/live/service/useChatModeration', () => ({
  useChatModeration: () => ({
    blocks: moderation.blocks,
    loading: moderation.loading,
    failed: moderation.failed,
    reload: moderation.reload,
    unblock: moderation.unblock,
  }),
}));
vi.mock('../../../../features/gameplay/service/useGameTime', () => ({ useNow: () => '2026-11-05T00:00:00.000Z' }));
vi.mock('../../../../features/friends/service/useNicknameSuggestions', () => ({
  useNicknameSuggestions: (text: string) => (text.trim() === ''
    ? []
    : [{ uid: 'a', nickname: '갈치' }, { uid: 'b', nickname: '갈매기' }].filter(p => p.nickname.startsWith(text.trim()))),
}));

const person = (uid: string, state: FriendItem['state'], extra: Partial<FriendItem> = {}): FriendItem =>
  ({ uid, nick: uid, state, lastActiveAt: null, online: false, region: null, zone: null, ...extra });

describe('FriendsModal(친구 창)', () => {
  afterEach(() => {
    cleanup();
    s.groups = { friends: [], incoming: [], outgoing: [] };
    s.failed = false;
    moderation.blocks = [{ uid: 'b1', nick: '무례' }];
    moderation.loading = false;
    moderation.failed = false;
    vi.clearAllMocks();
  });

  it('친구 탭은 친구 수를 탭 이름에 붙이고, 있는 곳 칸에 접속 중이면 바다를, 아니면 지난 시간을 쓴다', () => {
    s.groups = {
      friends: [
        person('바다사나이', 'friend', { online: true, region: 'village' }),
        person('물안개', 'friend', { lastActiveAt: '2026-11-04T21:00:00.000Z' }),
      ],
      incoming: [], outgoing: [],
    };
    render(<FriendsModal setToast={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: '친구 2' })).toBeTruthy();
    expect(within(screen.getByText('바다사나이').closest('tr')!).getByText('마을')).toBeTruthy();
    expect(within(screen.getByText('물안개').closest('tr')!).getByText('3시간 전')).toBeTruthy();
    expect(screen.queryByText(/접속 중 ·/)).toBeNull();
  });

  it('요청 탭은 받은 요청 수를 탭에 붙이고, 받은 요청을 수락한다', async () => {
    s.groups = { friends: [], incoming: [person('바다거북', 'incoming')], outgoing: [person('노을어부', 'outgoing')] };
    const setToast = vi.fn();
    render(<FriendsModal setToast={setToast} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /요청/ }));
    const incoming = screen.getByRole('region', { name: '받은 요청' });
    fireEvent.click(within(incoming).getByRole('button', { name: '수락' }));
    expect(s.act).toHaveBeenCalledWith({ op: 'accept', uid: '바다거북' });
    await waitFor(() => expect(setToast).toHaveBeenCalledWith('바다거북 님과 친구가 됐어요.'));
    expect(within(screen.getByRole('region', { name: '보낸 요청' })).getByRole('button', { name: '취소' })).toBeTruthy();
  });

  it('요청 탭에서 치는 동안 후보를 보이고, 고르면 입력을 채우며 같은 이름의 후보는 숨긴다', () => {
    render(<FriendsModal setToast={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '요청' }));
    expect(screen.getByText('받은 요청이 없어요.')).toBeTruthy();
    const input = screen.getByLabelText('친구 닉네임') as HTMLInputElement;
    expect(screen.queryByLabelText('닉네임 후보')).toBeNull();
    fireEvent.change(input, { target: { value: '갈' } });
    const list = screen.getByLabelText('닉네임 후보');
    expect(within(list).getAllByRole('option').map(b => b.textContent)).toEqual(['갈치', '갈매기']);
    fireEvent.click(within(list).getByRole('option', { name: '갈치' }));
    expect(input.value).toBe('갈치');
    expect(screen.queryByLabelText('닉네임 후보')).toBeNull();
  });

  it('차단 탭에서 차단한 사람을 보고 해제한다', async () => {
    const setToast = vi.fn();
    render(<FriendsModal setToast={setToast} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '차단' }));
    expect(screen.getByText('무례')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '해제' }));
    await waitFor(() => expect(setToast).toHaveBeenCalledWith('무례 님의 차단을 풀었어요.'));
    expect(moderation.unblock).toHaveBeenCalledWith('b1');
  });

  it('차단 탭은 불러오는 중, 불러오기 실패, 빈 목록을 구분해 보인다', () => {
    moderation.blocks = null;
    moderation.loading = true;
    moderation.failed = false;
    const { unmount } = render(<FriendsModal setToast={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '차단' }));
    expect(screen.getByRole('status', { name: '차단 목록을 불러오는 중이에요.' })).toBeTruthy();
    unmount();

    moderation.blocks = null;
    moderation.loading = false;
    moderation.failed = true;
    render(<FriendsModal setToast={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '차단' }));
    expect(screen.getByText('차단 목록을 열지 못했어요.')).toBeTruthy();
    expect(screen.queryByRole('status', { name: '차단 목록을 불러오는 중이에요.' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(moderation.reload).toHaveBeenCalledTimes(1);
    cleanup();

    moderation.blocks = [];
    moderation.loading = false;
    moderation.failed = false;
    render(<FriendsModal setToast={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '차단' }));
    expect(screen.getByText(/차단한 사람이 없어요\./)).toBeTruthy();
  });

  it('친구 목록 조회 실패 시 다시 시도 버튼으로 재조회를 요청한다', () => {
    s.groups = null;
    s.failed = true;
    render(<FriendsModal setToast={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/친구 목록을 열지 못했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });
});
