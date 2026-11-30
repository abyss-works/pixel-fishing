import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MailItem } from '../../../../platform/api';
import { NO_GUILD_EFFECTS } from '../../../../game/rules/guild';
import { newState } from '../../../../game/rules/logic';
import type { GuildInfo } from '../../../../features/guild/model/guild';
import { resetKeyScopes } from '../../../ui/hotkeys';

const state = vi.hoisted(() => ({ mails: null as MailItem[] | null }));
vi.mock('../../../../platform/api', async importOriginal => {
  const mod = await importOriginal<typeof import('../../../../platform/api')>();
  return { ...mod, readMails: async () => state.mails };
});

const bounty = vi.hoisted(() => ({ snap: null as null | { clearsToday: { general: number; named: number }; progress: { questId: string; progress: number }[] } }));
vi.mock('../../../../features/bounty/service/useBounty', () => ({
  useBounty: () => ({ snap: bounty.snap, loaded: true, refresh: () => {} }),
}));

const layout = vi.hoisted(() => ({ mobile: false }));
vi.mock('../../../layouts/useMobileLayout', () => ({ useMobileLayout: () => layout.mobile }));

const guildState = vi.hoisted(() => ({ available: false, guild: null as GuildInfo | null }));
vi.mock('../../../../features/guild/service/useGuild', () => ({
  useGuild: () => ({ available: guildState.available, guild: guildState.guild }),
}));

import GameMenu from './GameMenu';

const mail = (over: Partial<MailItem>): MailItem => ({
  id: 1, title: '우편', body: '본문', gold: 0, items: [], createdAt: '2026-10-23T00:00:00.000Z', readAt: null, claimedAt: null, ...over,
});

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  return { ...view, again: (next: ReactNode) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}

const handlers = () => ({ game: newState(), accountState: 'account' as const, onQuests: vi.fn(), onAchievements: vi.fn(), onFortune: vi.fn(), onRanking: vi.fn(), onGuild: vi.fn(), onFriends: vi.fn(), onMailbox: vi.fn(), setToast: vi.fn() });

afterEach(() => { cleanup(); resetKeyScopes(); bounty.snap = null; state.mails = null; layout.mobile = false; guildState.available = false; guildState.guild = null; });

describe('게임 메뉴', () => {
  it('길드, 친구, 우편함, 랭킹을 열 수 없어도(로컬 모드) 운세·업적·의뢰 때문에 메뉴 버튼은 늘 있다', async () => {
    const h = handlers();
    wrap(<GameMenu account={null} {...h} />);
    fireEvent.click(await screen.findByRole('button', { name: '메뉴 열기' }));
    await waitFor(() => expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['운세', '업적', '의뢰']));
    expect(screen.getByText('정보')).toBeInTheDocument();
    expect(screen.getByText('활동')).toBeInTheDocument();
    expect(screen.queryByText('소통')).not.toBeInTheDocument();
    expect(h.setToast).not.toHaveBeenCalled();
  });

  // 접속 안내는 계정마다 한 번만 판정한다(모듈 단위 기록). 우편이 있는 테스트 가운데 가장 먼저 둔다
  it('받지 않은 우편이 있으면 처음 확인했을 때 안내를 한 번만 띄운다', async () => {
    state.mails = [mail({ id: 1, gold: 100 })];
    const h = handlers();
    const view = wrap(<GameMenu account={null} {...h} />);
    await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' });
    view.again(<GameMenu account={null} {...h} />);
    await waitFor(() => expect(h.setToast).toHaveBeenCalledTimes(1));
    expect(h.setToast).toHaveBeenCalledWith('받지 않은 우편이 있어요. 오른쪽 위 메뉴의 우편함에서 확인해 주세요.', 'gold');
  });
  it('접힌 상태에서는 메뉴 버튼 하나만 보이고, 알릴 것이 있으면 버튼 이름에 싣는다', async () => {
    state.mails = [mail({ id: 1, gold: 100 }), mail({ id: 2 })];
    wrap(<GameMenu account={null} {...handlers()} />);
    const button = await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  });

  it('펼치면 그룹별 입구 줄이 라벨만 보이고, 랭킹과 우편함을 누르면 해당 창을 열며 메뉴를 접는다', async () => {
    state.mails = [mail({ id: 1, gold: 100 }), mail({ id: 2 })];
    const h = handlers();
    wrap(<GameMenu account={null} {...h} />);
    fireEvent.click(await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' }));
    const items = screen.getAllByRole('menuitem');
    expect(items.map(i => i.textContent)).toEqual(['운세', '랭킹', '업적', '의뢰', '우편함2']);
    expect(screen.getByText('정보')).toBeInTheDocument();
    expect(screen.getByText('활동')).toBeInTheDocument();
    expect(screen.getByText('소통')).toBeInTheDocument();
    expect(items[4]).toHaveAccessibleName('우편함, 받지 않은 우편 2통');
    fireEvent.click(items[1]);
    expect(h.onRanking).toHaveBeenCalled();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '메뉴 열기, 새 알림 있음' }));
    fireEvent.click(screen.getAllByRole('menuitem')[4]);
    expect(h.onMailbox).toHaveBeenCalled();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  });

  it('펼친 상태에서 Esc를 누르면 메뉴가 접히고, 잠금 툴팁이 열려 있으면 툴팁부터 닫힌다', async () => {
    wrap(<GameMenu account={null} {...handlers()} accountState="guest" />);
    fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
    expect(screen.getAllByRole('menuitem')).toHaveLength(7);

    fireEvent.mouseEnter(screen.getAllByRole('menuitem')[2].parentElement!);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getAllByRole('menuitem')).toHaveLength(7);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  });


  it('PC 레이아웃의 메뉴 버튼은 헤더 단계가 크기를 정하는 정사각형이다', async () => {
    state.mails = [mail({ id: 1, gold: 100 })];
    wrap(<GameMenu account={null} {...handlers()} />);
    const cls = (await screen.findByRole('button', { name: /^메뉴 열기/ })).className;
    expect(cls).toContain('h-(--hdr-menu)');
    expect(cls).toContain('w-(--hdr-menu)');
  });

  it.each([['PC', false], ['모바일', true]])('%s 레이아웃의 펼친 메뉴 줄은 메뉴 버튼의 오른쪽 아래에 떠서 헤더 행의 높이를 바꾸지 않는다', async (_name, mobile) => {
    layout.mobile = mobile;
    state.mails = [mail({ id: 1, gold: 100 })];
    wrap(<GameMenu account={null} {...handlers()} />);
    fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
    const list = screen.getAllByRole('menuitem')[0].closest('[role="menu"]')!;
    for (const cls of ['absolute', 'right-0', 'top-full']) expect(list.className.split(' ')).toContain(cls);
  });

  it('모바일 레이아웃의 메뉴 버튼은 헤더 높이의 정사각형 버튼이다', async () => {
    layout.mobile = true;
    state.mails = [mail({ id: 1, gold: 100 })];
    wrap(<GameMenu account={null} {...handlers()} />);
    const cls = (await screen.findByRole('button', { name: /^메뉴 열기/ })).className;
    expect(cls).toContain('h-10');
    expect(cls).toContain('w-10');
    expect(cls).not.toContain('h-15');
  });

  describe('의뢰 줄', () => {
    it('누르면 의뢰 창을 열며 메뉴를 접는다', async () => {
      state.mails = [mail({ id: 1, gold: 100 })];
      const h = handlers();
      wrap(<GameMenu account={null} {...h} />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      const row = screen.getByRole('menuitem', { name: /^의뢰/ });
      expect(row).toHaveTextContent('의뢰');
      fireEvent.click(row);
      expect(h.onQuests).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    });

    const openRow = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      return screen.getByRole('menuitem', { name: /^의뢰/ });
    };

    it('오늘 남은 클리어가 있으면 의뢰 줄에 일반과 네임드 배지가 보이고 깜빡이지 않는다', async () => {
      bounty.snap = { clearsToday: { general: 0, named: 0 }, progress: [{ questId: 'pacific-easy-epic', progress: 1 }] };
      wrap(<GameMenu account={null} {...handlers()} />);
      const row = await openRow();
      expect(row).toHaveAccessibleName(/^의뢰, 오늘 남은 클리어/);
      expect(row.querySelectorAll('[data-badge]')).toHaveLength(2);
      expect(row.querySelector('[data-mark="border"]')).toBeNull();
      expect(screen.queryByRole('button', { name: /새 알림/ })).not.toBeInTheDocument();
    });

    it('목표를 채운 일반 의뢰가 있으면 메뉴 버튼에 금색 점이 켜지고, 의뢰 줄은 배지만 보인다', async () => {
      bounty.snap = { clearsToday: { general: 0, named: 0 }, progress: [{ questId: 'pacific-easy-epic', progress: 2 }] };
      wrap(<GameMenu account={null} {...handlers()} />);
      const button = await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' });
      expect(button.querySelector('[data-mark="gold"]')).not.toBeNull();
      fireEvent.click(button);
      const row = screen.getByRole('menuitem', { name: /^의뢰, 오늘 남은 클리어/ });
      expect(row.querySelectorAll('[data-badge]')).toHaveLength(2);
      expect(row.querySelector('[data-mark="border"]')).toBeNull();
    });

    it('토벌을 마친 네임드 의뢰도 같은 버튼 표식을 켜고 의뢰 줄 배지는 그대로다', async () => {
      bounty.snap = { clearsToday: { general: 0, named: 0 }, progress: [{ questId: 'pacific-named-megalodon', progress: 1 }] };
      wrap(<GameMenu account={null} {...handlers()} />);
      fireEvent.click(await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' }));
      const row = screen.getByRole('menuitem', { name: /^의뢰, 오늘 남은 클리어/ });
      expect(row.querySelectorAll('[data-badge]')).toHaveLength(2);
      expect(row.querySelector('[data-mark="border"]')).toBeNull();
    });

    it('남은 클리어를 모르면(스냅샷 없음) 의뢰 줄에 배지가 없다', async () => {
      bounty.snap = null;
      wrap(<GameMenu account={null} {...handlers()} />);
      const row = await openRow();
      expect(row).toHaveAccessibleName('의뢰');
      expect(row.querySelector('[data-badge]')).toBeNull();
    });

    it('의뢰 배지와 우편 알림이 함께 켜지면 메뉴 버튼은 빨간 점만 보이고, 우편 줄만 깜빡인다', async () => {
      bounty.snap = { clearsToday: { general: 0, named: 0 }, progress: [{ questId: 'pacific-easy-epic', progress: 2 }] };
      state.mails = [mail({ id: 1, gold: 100 })];
      wrap(<GameMenu account={null} {...handlers()} />);
      const button = await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' });
      await waitFor(() => expect(button.querySelector('[data-mark="danger"]')).not.toBeNull());
      expect(button.querySelector('[data-mark="gold"]')).toBeNull();
      fireEvent.click(button);
      const quest = screen.getByRole('menuitem', { name: /^의뢰, 오늘 남은 클리어/ });
      expect(quest.querySelector('[data-badge]')).not.toBeNull();
      expect(quest.querySelector('[data-mark="border"]')).toBeNull();
      expect(screen.getByRole('menuitem', { name: '우편함, 받지 않은 우편 1통' }).querySelector('[data-mark="border"]')).not.toBeNull();
    });
  });

  describe('업적 줄', () => {
    it('활동 그룹 첫 줄이고 누르면 업적 창을 열며 메뉴를 접는다', async () => {
      const h = handlers();
      wrap(<GameMenu account={null} {...h} />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      const row = screen.getByRole('menuitem', { name: /^업적/ });
      expect(row).toHaveTextContent('업적');
      expect(row).toHaveAccessibleName('업적');
      fireEvent.click(row);
      expect(h.onAchievements).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    });

    it('받을 수 있는 업적이 있으면 업적 줄에 금색 테두리가, 메뉴 버튼에 금색 점이 켜진다', async () => {
      const h = handlers();
      h.game.achievements = { 'big-50': 'claimable', 'named-all': 'claimable' };
      wrap(<GameMenu account={null} {...h} />);
      const button = await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' });
      expect(button.querySelector('[data-mark="gold"]')).not.toBeNull();
      fireEvent.click(button);
      const row = screen.getByRole('menuitem', { name: '업적, 받을 수 있는 업적 2개' });
      expect(row.querySelector('[data-mark="border"]')).not.toBeNull();
      expect(row.querySelector('[data-badge="gold"]')).toHaveTextContent('2');
    });

    it('받을 수 있는 업적이 없으면 표식이 없다', async () => {
      wrap(<GameMenu account={null} {...handlers()} />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      const row = screen.getByRole('menuitem', { name: /^업적/ });
      expect(row.querySelector('[data-mark]')).toBeNull();
      expect(row).toHaveAccessibleName('업적');
    });
  });

  describe('운세 줄', () => {
    it('상태 그룹 첫 줄이고 누르면 운세 창을 열며 메뉴를 접는다', async () => {
      const h = handlers();
      wrap(<GameMenu account={null} {...h} />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      const items = screen.getAllByRole('menuitem');
      expect(items[0]).toHaveTextContent('운세');
      expect(items[0]).toHaveAccessibleName('운세');
      fireEvent.click(items[0]);
      expect(h.onFortune).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    });
  });

  // 게임 서버가 있는데 계정을 연결하지 않은 게스트: 업적, 의뢰, 길드, 친구 줄이 잠기고 운세(·랭킹) 줄은 열린다
  describe('게스트 잠금', () => {
    const guestMenu = async (h = handlers()) => {
      wrap(<GameMenu account={null} {...h} accountState="guest" />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      return h;
    };

    it('업적, 의뢰, 길드, 친구, 우편함은 aria-disabled 잠긴 줄이고 운세, 랭킹 줄은 열려 있다', async () => {
      await guestMenu();
      const items = screen.getAllByRole('menuitem');
      expect(items.map(i => i.getAttribute('aria-label'))).toEqual(['운세', '랭킹', '업적', '의뢰', '길드', '친구', '우편함']);
      for (const [idx, item] of items.entries()) {
        if (idx === 0 || idx === 1) {
          expect(item).not.toHaveAttribute('aria-disabled');
          expect(item.querySelector('[data-glyph="lock"]')).toBeNull();
        } else {
          expect(item).toHaveAttribute('aria-disabled', 'true');
          expect(item.querySelector('[data-glyph="lock"]')).not.toBeNull();
        }
        expect(item.closest('[title]')).toBeNull();
      }
    });

    it('잠긴 줄은 눌러도 열리지 않고 툴팁이 열리며, 운세 줄은 누르면 운세 창을 연다', async () => {
      const h = await guestMenu();
      const items = screen.getAllByRole('menuitem');
      for (const [idx, item] of items.entries()) {
        if (idx > 1) fireEvent.click(item);
      }
      expect(h.onQuests).not.toHaveBeenCalled();
      expect(h.onAchievements).not.toHaveBeenCalled();
      expect(h.onGuild).not.toHaveBeenCalled();
      expect(h.onFriends).not.toHaveBeenCalled();
      expect(h.onMailbox).not.toHaveBeenCalled();
      expect(screen.getAllByRole('menuitem')).toHaveLength(7);
      fireEvent.mouseEnter(items[2].parentElement!);
      expect(screen.getByRole('tooltip')).toHaveTextContent('태평양 항로가 열리면 쓸 수 있어요.');
      expect(screen.getByRole('tooltip')).toHaveTextContent('태평양 항로는 조각배(1단계)부터 열려요.');

      fireEvent.click(items[0]);
      expect(h.onFortune).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    });

    it('확인 실패 상태에서는 잠금 대상 줄이 확인 실패 전용 문안으로 잠기고 운세, 랭킹 줄은 열려 있다', async () => {
      const h = handlers();
      wrap(<GameMenu account={null} {...h} accountState="unverified" />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      const items = screen.getAllByRole('menuitem');
      expect(items.map(i => i.getAttribute('aria-label'))).toEqual(['운세', '랭킹', '업적', '의뢰', '길드', '친구', '우편함']);
      expect(items[0]).not.toHaveAttribute('aria-disabled');
      expect(items[1]).not.toHaveAttribute('aria-disabled');
      fireEvent.mouseEnter(items[2].parentElement!);
      expect(screen.getByRole('tooltip')).toHaveTextContent('계정을 확인하면 쓸 수 있어요.');
    });

    it('잠긴 줄에는 표식이 없고 접속 안내도 띄우지 않는다', async () => {
      bounty.snap = { clearsToday: { general: 0, named: 0 }, progress: [{ questId: 'pacific-easy-epic', progress: 2 }] };
      state.mails = [mail({ id: 1, gold: 100 })];
      const h = handlers();
      wrap(<GameMenu account={null} {...h} accountState="guest" />);
      const button = await screen.findByRole('button', { name: '메뉴 열기' });
      fireEvent.click(button);
      expect(document.querySelector('[data-mark]')).toBeNull();
      expect(screen.getByRole('menuitem', { name: '의뢰' })).toBeInTheDocument();
      expect(h.setToast).not.toHaveBeenCalled();
    });

    it('잠금을 적용하지 않는 상태(계정 사용자, 로컬 모드)는 잠기지 않는다', async () => {
      state.mails = [mail({ id: 1, gold: 100 })];
      wrap(<GameMenu account="me@example.com" {...handlers()} />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      for (const item of screen.getAllByRole('menuitem')) expect(item).not.toHaveAttribute('aria-disabled');
      cleanup();
      wrap(<GameMenu account={null} {...handlers()} />);
      fireEvent.click(await screen.findByRole('button', { name: /^메뉴 열기/ }));
      for (const item of screen.getAllByRole('menuitem')) expect(item).not.toHaveAttribute('aria-disabled');
    });
  });

  describe('길드 줄', () => {
    const makeGuild = (over: Partial<GuildInfo> = {}): GuildInfo => ({
      id: 'g1',
      name: '새벽선단',
      createdAt: '2026-11-05T00:00:00.000Z',
      role: 'leader',
      renamedAt: null,
      code: 'ABCD2345',
      joinMode: 'approval',
      pitch: null,
      requests: [],
      members: [],
      growth: { level: 5, total: 100_000, floor: 100_000, next: 200_000 },
      bonuses: [
        { id: 'sell', unlock: 1, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.02, nextEffect: 0.04, mine: 0 },
      ],
      effects: NO_GUILD_EFFECTS,
      enhanceResetCount: 0,
      donors: [],
      logbook: [],
      ...over,
    });
    it('길드장에게 대기 가입 신청이 있으면 길드 줄과 메뉴 버튼에 금색 점이 켜진다', async () => {
      guildState.available = true;
      guildState.guild = makeGuild({
        requests: [{ uid: 'r1', nick: '산호', requestedAt: '2026-11-05T00:00:00.000Z' }],
      });
      wrap(<GameMenu account="me@example.com" {...handlers()} />);
      const button = await screen.findByRole('button', { name: '메뉴 열기, 새 알림 있음' });
      expect(button.querySelector('[data-mark="gold"]')).not.toBeNull();
      fireEvent.click(button);
      const row = screen.getByRole('menuitem', { name: '길드, 가입 신청 1건' });
      expect(row.querySelector('[data-mark="border"]')).toHaveAttribute('data-tone', 'danger');
      expect(row.querySelector('[data-badge="danger"]')).toHaveTextContent('1');
    });

    it('Lv.6 이상에서 남은 개인 강화 포인트가 있으면 길드 줄에만 금색 점이 켜지고 메뉴 버튼은 켜지지 않는다', async () => {
      guildState.available = true;
      guildState.guild = makeGuild({
        role: 'member',
        growth: { level: 7, total: 350_000, floor: 350_000, next: 550_000 },
      });
      wrap(<GameMenu account="me@example.com" {...handlers()} />);
      const button = await screen.findByRole('button', { name: '메뉴 열기' });
      expect(button.querySelector('[data-mark]')).toBeNull();
      fireEvent.click(button);
      const row = screen.getByRole('menuitem', { name: /^길드, 개인 강화 포인트/ });
      expect(row.querySelector('[data-mark="border"]')).toBeNull();
      expect(row.querySelector('[data-badge="guild"]')).not.toBeNull();
    });
  });
});
