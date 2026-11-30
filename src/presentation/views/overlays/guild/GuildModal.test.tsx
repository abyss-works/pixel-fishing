// 길드 창: 길드가 없으면 코드로 찾아 들어가기와 만들기. 길드가 있으면 제목 아래 고정 정보 줄(레벨, 진행, 인원)이 탭을 바꿔도 남고,
// 길드원 탭(표, 떠나기), 길드 스킬 탭(트리, 고른 스킬, 기부 창), 항해일지 탭(날짜별 기록), 길드장의 관리 탭(가입 방식, 코드와 링크, 신청)이 있다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { registerNoticeSink } from '../../../../features/display/model/toastPolicy';
import type { GuildInfo, PublicGuildItem } from '../../../../features/guild/model/guild';
import GuildModal from './GuildModal';

const s = vi.hoisted(() => ({
  guild: null as GuildInfo | null,
  you: 'L' as string | null,
  loading: false,
  failed: false,
  refresh: vi.fn(),
  act: vi.fn(async (_op: unknown): Promise<{ ok: true; result?: 'joined' | 'requested'; recovered?: number } | { ok: false; error: string }> => ({ ok: true })),
  request: null as { code: string; name: string; requestedAt: string } | null,
  cooldownUntil: null as string | null,
  preview: null as unknown,
  publicGuilds: [] as PublicGuildItem[],
  publicLoading: false,
  publicFailed: false,
  publicRefresh: vi.fn(),
  guildRefresh: vi.fn(),
  publicQueries: [] as Array<{ q: string; sort: string; enabled: boolean }>,
}));
vi.mock('../../../../features/guild/service/useGuild', () => ({
  useGuild: () => ({
    available: true,
    guild: s.guild,
    request: s.request,
    cooldownUntil: s.cooldownUntil,
    loading: s.loading,
    failed: s.failed,
    you: s.you,
    act: s.act,
    refresh: () => { s.refresh(); s.guildRefresh(); },
  }),
}));
vi.mock('../../../../features/guild/service/useGuildInvite', () => ({
  useGuildInvite: (code: string | null) => ({ preview: code ? s.preview : null, settled: code !== null, failed: false, refresh: vi.fn() }),
}));
vi.mock('../../../../features/guild/service/useGuildInviteKeys', () => ({
  useGuildInviteKeys: () => ({
    keys: [], loading: false, failed: false, refresh: vi.fn(),
    create: vi.fn(async () => ({ ok: true, invite: { id: 'inv-new', key: 'InviteKey_0123456789ab', createdAt: at, expiresAt: at } })),
    revoke: vi.fn(async () => ({ ok: true })),
    sessionKey: () => null,
  }),
}));
vi.mock('../../../../features/guild/service/usePublicGuilds', () => ({
  usePublicGuilds: (q: string, sort: string, enabled: boolean) => {
    s.publicQueries.push({ q, sort, enabled });
    return {
      guilds: s.publicGuilds, loading: s.publicLoading, fetching: false, failed: s.publicFailed, refresh: s.publicRefresh,
    };
  },
}));

const at = '2026-11-05T00:00:00.000Z';
const GUILD: GuildInfo = {
  id: 'g1', name: '심해선단', createdAt: at, role: 'leader', renamedAt: null,
  code: 'ABCD2345', joinMode: 'approval', pitch: null,
  requests: [{ uid: 'R', nick: '바다거북', requestedAt: at }],
  members: [
    { uid: 'L', nick: '가람', role: 'leader', joinedAt: at, leftAt: null, online: true, contribution: { total: 1_900, today: 900 } },
    { uid: 'M', nick: '나루', role: 'member', joinedAt: at, leftAt: null, online: false, contribution: { total: 0, today: 0 } },
    { uid: 'X', nick: '다온', role: 'member', joinedAt: at, leftAt: at, online: false, contribution: { total: 29_100, today: 0 } },
  ],
  growth: { level: 3, total: 31_000, floor: 25_000, next: 50_000 },
  bonuses: [
    { id: 'sell', unlock: 1, rank: 2, enhanceRank: 0, totalRank: 2, cap: 3, pool: 125_000, next: 500_000, effect: 0.04, nextEffect: 0.06, mine: 100_000 },
    { id: 'bag', unlock: 2, rank: 3, enhanceRank: 0, totalRank: 3, cap: 3, pool: 0, next: 1_500_000, effect: 0.12, nextEffect: 0.16, mine: 0 },
    { id: 'named', unlock: 3, rank: 1, enhanceRank: 0, totalRank: 1, cap: 3, pool: 0, next: 150_000, effect: 0.05, nextEffect: 0.1, mine: 0 },
    { id: 'rare', unlock: 4, rank: 0, enhanceRank: 0, totalRank: 0, cap: 0, pool: 0, next: null, effect: 0, nextEffect: 0.02, mine: 0 },
    { id: 'mutation', unlock: 5, rank: 0, enhanceRank: 0, totalRank: 0, cap: 0, pool: 0, next: null, effect: 0, nextEffect: 0.01, mine: 0 },
  ],
  effects: { sell: 0.04, bag: 0.12, named: 0.05, rare: 0, mutation: 0 },
  enhanceResetCount: 0,
  donors: [{ uid: 'M', nick: '나루', gold: 900_000 }, { uid: 'L', nick: '가람', gold: 100_000 }],
  logbook: [
    { id: 2, kind: 'legendary', uid: 'L', nick: '가람', detail: 'goldcarp', value: null, at },
    { id: 1, kind: 'join', uid: 'M', nick: '나루', detail: null, value: null, at },
  ],
};

describe('GuildModal', () => {
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    s.guild = null;
    s.you = 'L';
    s.loading = false;
    s.failed = false;
    s.request = null;
    s.cooldownUntil = null;
    s.preview = null;
    s.publicGuilds = [];
    s.publicLoading = false;
    s.publicFailed = false;
    s.publicQueries = [];
    s.publicRefresh.mockReset();
    s.refresh.mockReset();
    s.guildRefresh.mockReset();
    s.act.mockReset();
    s.act.mockImplementation(async () => ({ ok: true }));
    vi.clearAllMocks();
  });

  it('길드가 없으면 2탭(길드 목록, 길드 만들기) 구조이고 길드 만들기 탭에서 이름으로 만든다', async () => {
    const toast = vi.fn();
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: '길드 목록' })).toHaveClass('active');
    expect(screen.queryByRole('button', { name: '공개 길드' })).toBeNull();
    expect(screen.queryByRole('button', { name: '코드로 가입' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: '길드 만들기' })[0]);
    fireEvent.change(screen.getByLabelText('길드 이름'), { target: { value: ' 심해선단 ' } });
    fireEvent.click(screen.getByRole('button', { name: '만들기' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('심해선단 길드를 만들었어요.'));
    expect(s.act).toHaveBeenCalledWith({ op: 'create', name: '심해선단' });
  });

  it('인라인 초대 코드 바: 길드 코드로 찾으면 요약과 가입 방식에 맞는 버튼이 뜨고, 승인 가입이면 가입 신청을 보낸다. 없는 코드는 찾지 못했다고 알린다', async () => {
    const toast = vi.fn();
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('길드 초대 코드'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('길드 코드는 8자리예요.')).toBeTruthy();

    s.preview = { code: 'K7QX2MAB', name: '새벽선단', level: 3, members: 6, cap: 10, joinMode: 'approval' };
    fireEvent.change(screen.getByLabelText('길드 초대 코드'), { target: { value: 'k7qx2mab' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('새벽선단')).toBeTruthy();
    s.act.mockResolvedValueOnce({ ok: true, result: 'requested' });
    fireEvent.click(screen.getByRole('button', { name: '가입 신청' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('가입 신청을 보냈어요. 길드장이 승인하면 들어가요.'));
    expect(s.act).toHaveBeenLastCalledWith({ op: 'join', code: 'K7QX2MAB' });
  });

  it('길드 목록 탭: 목록·로딩·실패·빈 상태를 분리하고, 검색·정렬·새로고침과 자유·승인·닫힘·만석 행 및 확인 창을 처리한다', async () => {
    const toast = vi.fn();
    // 1. 불러오는 중 스켈레톤
    s.publicLoading = true;
    const { rerender } = render(
      <GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByRole('status', { name: '길드 목록을 불러오는 중이에요' })).toBeTruthy();

    // 2. 불러오기 실패 + 다시 시도
    s.publicLoading = false;
    s.publicFailed = true;
    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('길드 목록을 불러오지 못했어요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(s.publicRefresh).toHaveBeenCalledTimes(1);

    // 3. 빈 상태 + 탭 전환 버튼
    s.publicFailed = false;
    s.publicGuilds = [];
    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('아직 등록된 길드가 없어요.')).toBeTruthy();
    fireEvent.click(within(screen.getByLabelText('길드 목록')).getByRole('button', { name: '길드 만들기' }));
    expect(screen.getByRole('button', { name: '길드 만들기' })).toHaveClass('active');
    fireEvent.click(screen.getByRole('button', { name: '길드 목록' }));

    // 4. 목록 표시(코드 비노출, 4종 상태 배지/사유), 정렬·검색, 기존 대기 신청 경고 포함 확인 창 -> 바로 가입 & 승인 신청
    s.request = { code: 'OLD12345', name: '은빛항구', requestedAt: new Date().toISOString() };
    s.publicGuilds = [
      {
        guildId: 'pub-1', name: '파도쉼터', level: 7, members: 8, cap: 10, joinMode: 'open',
        pitch: '다 같이 대어 노려요.', lastActivityAt: new Date().toISOString(),
      },
      {
        guildId: 'pub-2', name: '심해탐험', level: 9, members: 5, cap: 10, joinMode: 'approval',
        pitch: '꾸준히 하실 분 신청해요.', lastActivityAt: new Date().toISOString(),
      },
      {
        guildId: 'pub-3', name: '밤바다등대', level: 10, members: 6, cap: 10, joinMode: 'closed',
        pitch: '정비 중이에요.', lastActivityAt: new Date().toISOString(),
      },
      {
        guildId: 'pub-4', name: '황금갈매기', level: 10, members: 10, cap: 10, joinMode: 'open',
        pitch: '정원 마감 길드예요.', lastActivityAt: new Date().toISOString(),
      },
    ];
    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('파도쉼터')).toBeTruthy();
    expect(screen.getByText('자유 가입')).toBeTruthy();
    expect(screen.getByText('승인 가입')).toBeTruthy();
    expect(screen.getByText('닫힘')).toBeTruthy();
    expect(screen.getAllByText('만석').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('모집 닫힘')).toBeTruthy();
    expect(screen.getByText('정원 10/10')).toBeTruthy();
    expect((screen.getByRole('button', { name: '밤바다등대 길드 가입 불가' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '황금갈매기 길드 만석' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/전체/)).toHaveTextContent('전체 4개');
    expect(screen.queryByText(/OLD12345/)).toBeNull();

    fireEvent.change(screen.getByLabelText('길드명 검색'), { target: { value: '파도' } });
    fireEvent.click(screen.getByRole('button', { name: '검색어 지우기' }));
    expect((screen.getByLabelText('길드명 검색') as HTMLInputElement).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: '레벨순' }));
    expect(screen.getByRole('button', { name: '레벨순' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
    expect(s.publicRefresh).toHaveBeenCalledTimes(2);

    // 승인 가입 신청 흐름 (기존 대기 신청 변경 경고 포함)
    fireEvent.click(screen.getByRole('button', { name: '심해탐험 길드 가입 신청' }));
    const approvalDialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(approvalDialog.getByText('기존 가입 신청 변경')).toBeTruthy();
    s.act.mockResolvedValueOnce({ ok: true, result: 'requested' });
    fireEvent.click(approvalDialog.getByRole('button', { name: '가입 신청' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'joinPublic', guildId: 'pub-2' }));
    expect(toast).toHaveBeenCalledWith('심해탐험 길드에 가입 신청을 보냈어요. 길드장이 승인하면 들어가요.');

    // 자유 가입 바로 가입 흐름
    fireEvent.click(screen.getByRole('button', { name: '파도쉼터 길드 가입' }));
    const confirmDialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(confirmDialog.getByText('길드 가입 확인')).toBeTruthy();
    expect(confirmDialog.getByText('기존 가입 신청 자동 취소')).toBeTruthy();
    expect(confirmDialog.getByText(/은빛항구 길드에 보낸 승인 대기 신청은 바로 가입하면 자동으로 취소돼요/)).toBeTruthy();
    s.act.mockResolvedValueOnce({ ok: true, result: 'joined' });
    fireEvent.click(confirmDialog.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'joinPublic', guildId: 'pub-1' }));
    expect(toast).toHaveBeenCalledWith('파도쉼터 길드에 들어갔어요.');
  });

  it('넣어 둔 가입 신청이 있으면 맨 위에 보이고 거둘 수 있다', async () => {
    s.request = { code: 'K7QX2MAB', name: '새벽선단', requestedAt: new Date().toISOString() };
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/길드에 가입을 신청했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '신청 취소' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'cancelRequest' }));
  });

  it('길드장의 관리 탭: 처리할 신청 수를 탭에 붙이고, 가입 방식과 권유 문구 인라인 편집, 신청 승인·거절을 처리한다', async () => {
    s.guild = { ...GUILD, pitch: '기존 권유 문구' };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const toast = vi.fn();
    const onClose = vi.fn();
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /관리.*1건/ }));
    expect(screen.getByText('ABCD2345')).toBeTruthy();
    expect(screen.getByText('승인 가입이어도 초대 링크로 들어온 선원은 별도 승인 없이 바로 참가해요.')).toBeTruthy();
    expect(screen.getByText('대기 중인 가입 신청').parentElement).toHaveTextContent('1건');

    // 관리 탭은 바깥 단일 세로 스크롤만 두고 가입 신청 표는 가로 스크롤만 허용한다(중첩 세로 스크롤 금지)
    const manageScroll = screen.getByRole('radiogroup', { name: '가입 방식' }).closest('.pf-vscroll') as HTMLElement;
    expect(manageScroll).toBeTruthy();
    expect(Array.from(manageScroll.querySelectorAll(':scope > section')).map(el => el.getAttribute('aria-label'))).toEqual([
      '길드 이름',
      '가입 방식',
      '권유 문구',
      '고유 코드',
      '가입 신청',
    ]);
    expect(manageScroll.querySelectorAll('.overflow-auto')).toHaveLength(0);
    const reqBox = screen.getByRole('region', { name: '가입 신청' }).querySelector('.pf-scroll-panel') as HTMLElement;
    expect(reqBox.className).toContain('overflow-x-auto');
    expect(reqBox.className).toContain('overflow-y-visible');

    // 권유 문구 1줄 인라인 편집: 취소 버튼, 입력 밖 포커스 Esc(useKeyScope), 빈 값 저장(null), 일반 문구 저장
    const pitchInput = () => screen.getByRole('textbox', { name: '권유 문구' }) as HTMLInputElement;
    expect(pitchInput().disabled).toBe(true);
    expect(pitchInput().value).toBe('기존 권유 문구');

    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    expect(pitchInput().disabled).toBe(false);
    fireEvent.change(pitchInput(), { target: { value: '취소할 문구' } });
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(pitchInput().disabled).toBe(true);
    expect(pitchInput().value).toBe('기존 권유 문구');
    expect(s.act).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    fireEvent.change(pitchInput(), { target: { value: '임시 문구' } });
    const cancelBtn = screen.getByRole('button', { name: '취소' });
    cancelBtn.focus();
    fireEvent.keyDown(cancelBtn, { key: 'Escape' });
    expect(pitchInput().disabled).toBe(true);
    expect(pitchInput().value).toBe('기존 권유 문구');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('길드 정보')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    fireEvent.change(pitchInput(), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'settings', guildId: 'g1', pitch: null }));
    expect(toast).toHaveBeenCalledWith('기본 권유 문구를 써요.');

    fireEvent.click(screen.getByRole('button', { name: '변경' }));
    fireEvent.change(pitchInput(), { target: { value: '함께 항해해요!' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'settings', guildId: 'g1', pitch: '함께 항해해요!' }));
    expect(toast).toHaveBeenCalledWith('권유 문구를 바꿨어요.');

    fireEvent.click(screen.getByRole('button', { name: '코드 복사' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('길드 코드를 복사했어요.'));
    expect(screen.queryByRole('button', { name: '링크 복사' })).toBeNull();
    expect(screen.getByText('길드에 들어올 때 코드를 직접 넣을 수 있어요. 초대 링크는 길드원 탭에서 만들어요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /자유 가입/ }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'settings', guildId: 'g1', joinMode: 'open' }));
    fireEvent.click(screen.getByRole('button', { name: '승인' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'approve', guildId: 'g1', uid: 'R' }));
    fireEvent.click(screen.getByRole('button', { name: '거절' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'reject', guildId: 'g1', uid: 'R' }));
  });

  it('길드장은 접힌 관리 메뉴를 보고, 다른 길드원이 있으면 떠나기 버튼이 비활성이고 위임 안내 툴팁을 보인다', async () => {
    s.guild = GUILD;
    const toast = vi.fn();
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '길드원' }));
    // 떠난 선원은 길드원 표에 없다
    expect(screen.queryByText('다온')).toBeNull();
    expect(screen.getByText('길드를 떠나면 20시간 동안 모든 길드에 재가입할 수 없어요.')).toBeTruthy();
    const leaveBtn = screen.getByRole('button', { name: '길드 떠나기' });
    expect(leaveBtn).toBeDisabled();
    fireEvent.mouseEnter(leaveBtn.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('다른 길드원이 있으면 길드장을 넘긴 뒤에 떠날 수 있어요.');
    fireEvent.mouseLeave(leaveBtn.parentElement!);
    fireEvent.click(leaveBtn);
    expect(toast).not.toHaveBeenCalled();
    // 넘기기와 내보내기는 관리 메뉴를 펼쳐야 보인다. 나 자신의 행에는 메뉴가 없다
    expect(screen.queryByRole('button', { name: '가람 관리' })).toBeNull();
    expect(screen.queryByRole('button', { name: '내보내기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '나루 관리' }));
    expect(screen.getByRole('button', { name: '길드장 넘기기' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '내보내기' }));
    const kickDialog = screen.getAllByRole('dialog').at(-1) as HTMLElement;
    expect(within(kickDialog).getByText('내보내기 처리 시 20시간 동안 모든 길드에 재가입할 수 없어요.')).toBeTruthy();
    expect(kickDialog.textContent).not.toContain('이 길드의 개인 자유 강화가 사라지며');
    fireEvent.click(screen.getAllByRole('button', { name: '내보내기' }).at(-1) as HTMLElement);
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'remove', guildId: 'g1', uid: 'M' }));
  });

  it('길드원 탭 하단의 초대 링크 버튼이 초대 링크 창을 연다', () => {
    s.guild = GUILD;
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '길드원' }));
    fireEvent.click(screen.getByRole('button', { name: '초대 링크' }));
    const dialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(dialog.getByText('초대 링크')).toBeTruthy();
    expect(dialog.getByText('링크는 24시간 동안 유효하고 여러 번 쓸 수 있어요.')).toBeTruthy();
    expect(dialog.getByText('유효한 초대 링크가 없어요.')).toBeTruthy();
  });

  it('길드원은 관리 동작과 관리 탭 없이 떠나기만 한다', () => {
    s.guild = { ...GUILD, role: 'member', requests: [] };
    s.you = 'M';
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^관리/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '길드원' }));
    expect(screen.queryByRole('button', { name: /관리$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '길드 떠나기' }));
    const dialog = screen.getAllByRole('dialog').at(-1) as HTMLElement;
    expect(within(dialog).getByText(/길드를 떠날까요/)).toBeTruthy();
    expect(within(dialog).getByText('길드를 떠나면 20시간 동안 모든 길드에 재가입할 수 없어요.')).toBeTruthy();
    expect(dialog.textContent).not.toContain('이 길드의 개인 자유 강화가 사라지며');
  });

  it('길드원 표는 사람마다 오늘 기여, 누적 기여, 기부 합을 숫자로 보인다. 오늘 기여 머리의 툴팁은 하루 상한 목록이다', () => {
    s.guild = GUILD;
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '길드원' }));
    fireEvent.mouseEnter(screen.getByText('오늘 기여'));
    const tip = screen.getByRole('tooltip');
    expect(within(tip).getByText('일반 의뢰')).not.toHaveAttribute('data-rarity');
    expect(tip).toHaveTextContent('네임드 토벌');
    expect(within(tip).getByText('네임드')).toHaveClass('text-named');
    expect(tip.textContent).toContain('매일 새로 세요.');
    fireEvent.mouseLeave(screen.getByText('오늘 기여'));
    const row = screen.getByText('나루').closest('tr') as HTMLElement;
    expect(within(row).getByText('900,000')).toBeTruthy();
    const mine = screen.getByText('가람').closest('tr') as HTMLElement;
    expect(within(mine).getByText('900')).toBeTruthy();
    expect(within(mine).getByText('1,900')).toBeTruthy();
    expect(within(mine).getByText('100,000')).toBeTruthy();
  });

  it('창 제목은 길드 정보이고, 고정 정보 줄(길드 이름, 레벨, 진행, 인원)은 탭을 바꿔도 그대로 보인다. 레벨이 오르는 조건은 진행 막대의 툴팁이다', () => {
    s.guild = GUILD;
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('길드 정보')).toBeTruthy();
    const stays = () => {
      expect(screen.getByText('심해선단')).toBeTruthy();
      expect(screen.getByText('Lv.3')).toBeTruthy();
      const statusBar = screen.getByText('심해선단').parentElement as HTMLElement;
      expect(statusBar).toHaveTextContent('31,000 / 50,000');
      expect(statusBar).toHaveTextContent('2/10');
    };
    stays();
    fireEvent.mouseEnter(screen.getByRole('meter', { name: '다음 레벨까지 진행' }).parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toContain('길드 레벨이 올라요');
    fireEvent.click(screen.getByRole('button', { name: '길드원' }));
    stays();
    fireEvent.click(screen.getByRole('button', { name: '항해일지' }));
    stays();
  });

  it('스킬 탭 [공통]: 개인 강화 요소 없이 공용 기본 5단계 트리와 기부 버튼 1개만 보이고, Lv.5 이하 [개인]은 단일 잠금 안내를 보인다', () => {
    s.guild = GUILD;
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    const tree = screen.getByRole('group', { name: '길드 스킬 트리' });
    expect(within(tree).getByRole('button', { name: '희귀 어종 출현 비중 고르기' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.mouseEnter(within(tree).getByRole('button', { name: '희귀 어종 출현 비중 고르기' }).parentElement as HTMLElement);
    const lockedSkillTip = screen.getByRole('tooltip');
    expect(lockedSkillTip.textContent).toContain('희귀 어종 출현 비중');
    expect(lockedSkillTip.textContent).toContain('일반 등급 물고기가 걸릴 비중을 줄여요.');
    expect(lockedSkillTip.textContent).toContain('길드 Lv.4에 열려요.');
    expect(lockedSkillTip.querySelector('.border-t')).not.toBeNull();
    fireEvent.mouseLeave(within(tree).getByRole('button', { name: '희귀 어종 출현 비중 고르기' }).parentElement as HTMLElement);
    expect(within(tree).getByLabelText('판매가 보너스 3단계 모으는 중')).toBeTruthy();
    // [공통] 상단 바: 공용 기본 단계(5칸 슬롯 + 3 / 5)와 길드 Lv.3 배지, 툴팁
    const sharedLabel = screen.getByText('공용 기본 단계');
    const sharedTopBar = sharedLabel.closest('.border-b') as HTMLElement;
    expect(sharedTopBar.className).toContain('h-9');
    expect(sharedTopBar.className).toContain('mobile:min-h-9');
    expect(sharedTopBar).toHaveTextContent('3 / 5');
    expect(within(sharedTopBar).getByText('길드 Lv.3')).toBeTruthy();
    const sharedPips = sharedTopBar.querySelectorAll('[aria-hidden="true"] > span');
    expect(sharedPips).toHaveLength(5);
    expect([...sharedPips].filter(el => el.className.includes('bg-gold'))).toHaveLength(3);
    expect([...sharedPips].filter(el => el.className.includes('bg-bg'))).toHaveLength(2);
    fireEvent.mouseEnter(sharedLabel);
    expect(screen.getByRole('tooltip').textContent).toBe('기부한 골드를 모아 길드원 모두에게 적용되는 공용 기본 단계를 올려요.');
    fireEvent.mouseLeave(sharedLabel);

    expect(screen.getByText('현재(2단계)')).toBeTruthy();
    expect(screen.getByText('다음(3단계)')).toBeTruthy();
    expect(screen.getByText('모인 골드').parentElement).toHaveTextContent('125,000 / 500,000');
    // [공통] 서브탭에서는 개인 포인트·되돌리기·+1·강화 올리기 버튼이 혼합되지 않는다
    expect(screen.queryByText('남은 강화 포인트')).toBeNull();
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '강화 올리기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+1' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\+/ })).toBeNull();
    expect(within(tree).queryByRole('button', { name: /\+/ })).toBeNull();
    // 상한에 닿은 스킬을 고르면 기부를 열 수 없다
    fireEvent.click(screen.getByRole('button', { name: '가방 용량 증가 고르기' }));
    expect((screen.getByRole('button', { name: '기부' }) as HTMLButtonElement).disabled).toBe(true);

    // Lv.5 이하에서 [개인] 서브탭 전환 시 단일 잠금 안내와 오른쪽 길드 Lv.3 배지가 같은 높이 상단 바에 보인다
    fireEvent.click(screen.getByRole('button', { name: '개인' }));
    const lockNoteEl = screen.getAllByText('길드 Lv.6부터 개인 무료 자유 강화가 열려요.')[0];
    const lockedTopBar = lockNoteEl.closest('.border-b') as HTMLElement;
    expect(lockedTopBar.className).toContain('h-9');
    expect(lockedTopBar.className).toContain('mobile:min-h-9');
    expect(within(lockedTopBar).getByText('길드 Lv.3')).toBeTruthy();
    expect(screen.queryByText('남은 강화 포인트')).toBeNull();
    expect(screen.queryByRole('button', { name: '기부' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Lv.6 해금' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('기본 단계가 5 미만이고 next가 비어 있으면 5단계 완료 대신 현재 상한을 보인다', () => {
    s.guild = {
      ...GUILD,
      bonuses: GUILD.bonuses.map(b => (b.id === 'sell' ? { ...b, rank: 3, cap: 3, next: null } : b)),
    };
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '판매가 보너스 고르기' }));
    expect(screen.getByText('모인 골드').parentElement).toHaveTextContent('현재 상한');
    expect(screen.queryByText('5단계 완료')).toBeNull();
  });

  it('기부 창에서 기부하면 실제로 받을 골드를 알리고 게임 상태를 다시 읽는다. 빠른 금액은 입력에 더한다', async () => {
    s.guild = GUILD;
    const toast = vi.fn();
    const resync = vi.fn(async () => {});
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={resync} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '기부' }));
    const dialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    const input = dialog.getByLabelText('판매가 보너스 기부 골드') as HTMLInputElement;
    fireEvent.click(dialog.getByRole('button', { name: '+10만' }));
    fireEvent.click(dialog.getByRole('button', { name: '+50만' }));
    expect(input.value).toBe('600000');
    fireEvent.click(dialog.getByRole('button', { name: '남은 만큼' }));
    expect(input.value).toBe('375000');
    // 상한 3단계까지 필요한 골드는 375,000이고, 그 이상은 받지 않는다
    fireEvent.change(input, { target: { value: '1000000' } });
    fireEvent.click(dialog.getByRole('button', { name: '기부' }));
    await waitFor(() => expect(resync).toHaveBeenCalled());
    expect(s.act).toHaveBeenCalledWith({ op: 'donate', guildId: 'g1', bonus: 'sell', amount: 1_000_000 });
    expect(toast).toHaveBeenCalledWith('판매가 보너스에 375,000G를 기부했어요.');
  });

  it('기부가 거부되면 이유를 알리고 게임 상태를 다시 읽지 않는다', async () => {
    s.guild = GUILD;
    s.act.mockResolvedValueOnce({ ok: false, error: 'not-enough-gold' });
    const toast = vi.fn();
    const resync = vi.fn(async () => {});
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={resync} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '기부' }));
    const dialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    fireEvent.click(dialog.getByRole('button', { name: '기부' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('골드가 모자라요.', 'warn'));
    expect(s.act).toHaveBeenCalledWith({ op: 'donate', guildId: 'g1', bonus: 'sell', amount: 375_000 });
    expect(resync).not.toHaveBeenCalled();
  });

  it('항해일지는 한국 날짜 머리 아래에 시각과 강조한 이름, 전설 어종을 보이고 아이콘은 차분한 기본 색을 유지한다', () => {
    s.guild = {
      ...GUILD,
      logbook: [
        { id: 3, kind: 'named', uid: 'L', nick: '가람', detail: 'pacific-named-megalodon', value: null, at },
        ...GUILD.logbook,
      ],
    };
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '항해일지' }));
    const day = within(screen.getByRole('region', { name: '11월 5일' }));
    expect(day.getAllByText('09:00')).toHaveLength(3);
    expect(day.getByText('전설 황금 잉어')).toBeTruthy();
    expect(day.getByText('네임드 메갈로돈')).toHaveClass('text-named');
    // 네임드 로그 마크 아이콘은 네임드 강조 색 대신 차분한 골드 색을 유지한다
    const namedIconWrap = day.getByText('네임드 메갈로돈').closest('li')!.querySelector('[data-glyph="target"]')!.parentElement!;
    expect(namedIconWrap.className).toContain('text-gold');
    expect(namedIconWrap.className).not.toContain('text-named');
    expect(day.getByText('나루')).toBeTruthy();
  });

  it('항해일지의 전설 돌연변이는 전설 돌연변이 문구·돌연변이명과 자홍 강조(text-mutation)로 일반 전설(text-legend)과 구분된다', () => {
    const at = '2026-11-05T00:00:00.000Z';
    s.guild = {
      ...GUILD,
      logbook: [
        { id: 1, kind: 'legendary', uid: 'L', nick: '가람', detail: 'goldcarp', value: null, at },
        { id: 2, kind: 'legendary', uid: 'L', nick: '가람', detail: 'goldcarp|variant', value: null, at },
      ],
    };
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '항해일지' }));
    const day = within(screen.getByRole('region', { name: '11월 5일' }));
    expect(day.getByText('전설 황금 잉어').className).toContain('text-legend');
    expect(day.getByText('전설 돌연변이 무지개 잉어').className).toContain('text-mutation');
    const normalLi = day.getByText('전설 황금 잉어').closest('li')!;
    const variantLi = day.getByText('전설 돌연변이 무지개 잉어').closest('li')!;
    expect(normalLi.querySelector('[data-glyph="star"]')).not.toBeNull();
    expect(variantLi.querySelector('[data-glyph="sparkle"]')).not.toBeNull();
    expect(variantLi.querySelector('[data-glyph="sparkle"]')?.parentElement?.className).toContain('text-gold');
  });

  it('Lv.6 이상 길드에서는 [개인] 서브탭에서 스킬을 고른 뒤 강화 올리기와 초기화(? 툴팁 포함)를 할 수 있다', async () => {
    const lv8Guild: GuildInfo = {
      ...GUILD,
      role: 'member',
      requests: [],
      growth: { level: 8, total: 550_000, floor: 550_000, next: 800_000 },
      bonuses: [
        { id: 'sell', unlock: 1, rank: 5, enhanceRank: 0, totalRank: 5, cap: 5, pool: 0, next: null, effect: 0.1, nextEffect: 0.12, mine: 0 },
        { id: 'bag', unlock: 2, rank: 3, enhanceRank: 0, totalRank: 3, cap: 5, pool: 0, next: 1_500_000, effect: 0.12, nextEffect: 0.16, mine: 0 },
        { id: 'named', unlock: 3, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.05, nextEffect: 0.1, mine: 0 },
        { id: 'rare', unlock: 4, rank: 5, enhanceRank: 2, totalRank: 7, cap: 5, pool: 0, next: null, effect: 0.14, nextEffect: 0.16, mine: 0 },
        { id: 'mutation', unlock: 5, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.01, nextEffect: 0.02, mine: 0 },
      ],
    };
    s.guild = lv8Guild;
    s.you = 'M';
    const toast = vi.fn();
    const resync = vi.fn(async () => {});
    render(<GuildModal gold={100_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={resync} onClose={vi.fn()} />);

    // 상위 스킬 탭과 [개인] 서브탭에 남은 포인트 배지가 표시된다
    expect(screen.getByRole('button', { name: /스킬.*1포인트/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /개인.*\+1/ })).toBeTruthy();

    // [공통] 탭에서 기본 5단계 완료된 판매가 보너스 기부 버튼은 비활성 툴팁을 보인다
    fireEvent.click(screen.getByRole('button', { name: '판매가 보너스 고르기' }));
    fireEvent.mouseEnter(screen.getByRole('button', { name: '기부' }).parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('기본 단계 5단계를 모두 채웠어요.');
    fireEvent.mouseLeave(screen.getByRole('button', { name: '기부' }).parentElement as HTMLElement);

    // [개인] 서브탭으로 전환
    fireEvent.click(screen.getByRole('button', { name: /개인/ }));
    expect(screen.getByText('남은 강화 포인트')).toBeTruthy();
    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '기부' })).toBeNull();
    const personalTree = screen.getByRole('group', { name: '길드 스킬 트리' });
    expect(within(personalTree).queryByRole('button', { name: /\+/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\+1?$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /강화 1단계 올리기|강화 불가/ })).toBeNull();

    fireEvent.mouseEnter(screen.getByText('남은 강화 포인트'));
    const headerTip = screen.getByRole('tooltip').textContent ?? '';
    expect(headerTip).toContain('자유 강화 포인트와 효과는 길드원마다 따로 적용돼요.');
    expect(headerTip).toContain('기본 단계는 모든 길드원이 함께 받고');
    fireEvent.mouseLeave(screen.getByText('남은 강화 포인트'));

    fireEvent.click(screen.getByRole('button', { name: '희귀 어종 출현 비중 고르기' }));
    expect(screen.getByText('개인 2단계 (합산 7단계)')).toBeTruthy();
    const enhancedNode = screen.getByLabelText('희귀 어종 출현 비중 2단계 이룸');
    expect(enhancedNode).toBeTruthy();
    fireEvent.mouseEnter(enhancedNode.closest('[tabindex="0"]') as HTMLElement);
    const enhancedTip = screen.getByRole('tooltip').textContent ?? '';
    expect(enhancedTip).toContain('희귀 어종 출현 비중 개인 2단계');
    expect(enhancedTip).toContain('이룸');
    expect(enhancedTip).not.toMatch(/[·—–]/);
    fireEvent.mouseLeave(enhancedNode.closest('[tabindex="0"]') as HTMLElement);

    fireEvent.click(screen.getByRole('button', { name: '가방 용량 증가 고르기' }));
    fireEvent.click(screen.getByRole('button', { name: '강화 올리기' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'enhance', guildId: 'g1', bonus: 'bag' }));
    expect(toast).toHaveBeenCalledWith('가방 용량 증가 스킬의 내 자유 강화를 1단계로 올렸어요.');

    fireEvent.mouseEnter(screen.getByRole('button', { name: '되돌리기' }).parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('100,000G를 내고 내 자유 강화만 되돌릴 수 있어요.');
    fireEvent.mouseLeave(screen.getByRole('button', { name: '되돌리기' }).parentElement as HTMLElement);

    s.act.mockResolvedValueOnce({ ok: true, recovered: 2 });
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    const dialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(dialog.getByText(/내 자유 강화만 모두 0단계로 되돌려 포인트를 회수해요\./)).toBeTruthy();
    expect(dialog.getByText('2포인트')).toBeTruthy();
    expect(dialog.getAllByText('100,000G')).toHaveLength(2);
    expect(dialog.getByText('0G')).toBeTruthy();
    // 인라인 (N회차) 표기와 하단 누적 비용 상자가 없어야 한다
    expect((screen.getAllByRole('dialog').at(-1) as HTMLElement).textContent).not.toMatch(/\d+회차/);
    expect((screen.getAllByRole('dialog').at(-1) as HTMLElement).textContent).not.toMatch(/[·—–]/);

    // 초기화 비용 [?] 툴팁 확인
    const helpBtn = dialog.getByRole('button', { name: '초기화 비용 단계 안내' });
    fireEvent.mouseEnter(helpBtn.parentElement as HTMLElement);
    const costTip = screen.getByRole('tooltip').textContent ?? '';
    expect(costTip).toContain('누적 초기화 비용');
    expect(costTip).toContain('탈퇴 후 유지');
    expect(costTip).toContain('1회');
    expect(costTip).toContain('10만G');
    expect(costTip).toContain('5회 이상');
    expect(costTip).toContain('1,000만G');
    fireEvent.mouseLeave(helpBtn.parentElement as HTMLElement);

    fireEvent.click(dialog.getByRole('button', { name: '되돌리기' }));
    await waitFor(() => expect(s.act).toHaveBeenCalledWith({ op: 'resetEnhancements', guildId: 'g1' }));
    await waitFor(() => expect(resync).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith('내 길드 스킬 자유 강화를 되돌려 2포인트를 회수했어요.');
  });

  it('초기화 누적 횟수에 따라 툴팁과 확인 창 비용이 바뀌고 5회차 이상은 10,000,000G 상한이다', () => {
    const baseGuild: GuildInfo = {
      ...GUILD,
      role: 'member',
      requests: [],
      growth: { level: 7, total: 350_000, floor: 350_000, next: 550_000 },
      bonuses: [
        { id: 'sell', unlock: 1, rank: 5, enhanceRank: 1, totalRank: 6, cap: 5, pool: 0, next: null, effect: 0.12, nextEffect: 0.14, mine: 0 },
        { id: 'bag', unlock: 2, rank: 3, enhanceRank: 0, totalRank: 3, cap: 5, pool: 0, next: 1_500_000, effect: 0.12, nextEffect: 0.16, mine: 0 },
        { id: 'named', unlock: 3, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.05, nextEffect: 0.1, mine: 0 },
        { id: 'rare', unlock: 4, rank: 2, enhanceRank: 0, totalRank: 2, cap: 5, pool: 0, next: 300_000, effect: 0.04, nextEffect: 0.06, mine: 0 },
        { id: 'mutation', unlock: 5, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.01, nextEffect: 0.02, mine: 0 },
      ],
    };

    s.guild = { ...baseGuild, enhanceResetCount: 1 };
    const { rerender } = render(
      <GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /개인/ }));
    fireEvent.mouseEnter(screen.getByRole('button', { name: '되돌리기' }).parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('500,000G를 내고 내 자유 강화만 되돌릴 수 있어요.');
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    const dialog1 = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(dialog1.getAllByText('500,000G')).toHaveLength(2);
    fireEvent.click(dialog1.getByRole('button', { name: '닫기' }));

    s.guild = { ...baseGuild, enhanceResetCount: 5 };
    rerender(<GuildModal gold={9_999_999} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    const resetBtn = screen.getByRole('button', { name: '되돌리기' });
    expect(resetBtn).toBeDisabled();
    fireEvent.mouseEnter(resetBtn.parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toContain('10,000,000G를 내고 내 자유 강화만 되돌릴 수 있어요.');

    rerender(<GuildModal gold={10_000_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    const dialogCap = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    expect(dialogCap.getAllByText('10,000,000G')).toHaveLength(2);
  });

  it('개인 자유 강화 되돌리기 완료 시 플로팅 토스트 문구를 내 길드 스킬 자유 강화를 되돌렸어요 로 보낸다', async () => {
    s.guild = {
      ...GUILD,
      role: 'member',
      requests: [],
      growth: { level: 7, total: 350_000, floor: 350_000, next: 550_000 },
      bonuses: [
        { id: 'sell', unlock: 1, rank: 5, enhanceRank: 1, totalRank: 6, cap: 5, pool: 0, next: null, effect: 0.12, nextEffect: 0.14, mine: 0 },
        { id: 'bag', unlock: 2, rank: 3, enhanceRank: 0, totalRank: 3, cap: 5, pool: 0, next: 1_500_000, effect: 0.12, nextEffect: 0.16, mine: 0 },
        { id: 'named', unlock: 3, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.05, nextEffect: 0.1, mine: 0 },
        { id: 'rare', unlock: 4, rank: 2, enhanceRank: 0, totalRank: 2, cap: 5, pool: 0, next: 300_000, effect: 0.04, nextEffect: 0.06, mine: 0 },
        { id: 'mutation', unlock: 5, rank: 1, enhanceRank: 0, totalRank: 1, cap: 5, pool: 0, next: 150_000, effect: 0.01, nextEffect: 0.02, mine: 0 },
      ],
    };
    s.you = 'M';
    const noticeHandler = vi.fn();
    const sink = registerNoticeSink(vi.fn(), noticeHandler);
    s.act.mockResolvedValueOnce({ ok: true, recovered: 1 });
    render(<GuildModal gold={100_000} artifacts={{ artifacts: [] }} setToast={sink} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /개인/ }));
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    const dialog = within(screen.getAllByRole('dialog').at(-1) as HTMLElement);
    fireEvent.click(dialog.getByRole('button', { name: '되돌리기' }));
    await waitFor(() => expect(noticeHandler).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'guild.modalAction',
      toastText: '내 길드 스킬 자유 강화를 되돌렸어요.',
      text: '내 길드 스킬 자유 강화를 되돌려 1포인트를 회수했어요.',
    })));
  });

  it('길드 정보 불러오는 중, 조회 실패, 세션 미확보 상태를 구분해 보인다', () => {
    s.loading = true;
    const { rerender } = render(
      <GuildModal gold={0} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByText('길드 정보를 불러오는 중이에요.')).toBeTruthy();

    s.loading = false;
    s.failed = true;
    rerender(<GuildModal gold={0} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('길드 정보를 열지 못했어요.')).toBeTruthy();
    expect(screen.queryByText('길드 정보를 불러오는 중이에요.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(s.refresh).toHaveBeenCalledTimes(1);

    s.failed = false;
    s.guild = GUILD;
    s.you = null;
    rerender(<GuildModal gold={0} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('길드 정보를 열지 못했어요.')).toBeTruthy();
    expect(screen.queryByText('길드 정보를 불러오는 중이에요.')).toBeNull();
  });

  it('길드 스킬 탭의 기부·되돌리기 창과 관리 탭의 이름 바꾸기 창은 ModalCard 프레임과 스크롤 영역 밖에 뜬다', () => {
    const onClose = vi.fn();
    s.guild = {
      ...GUILD,
      growth: { level: 7, total: 350_000, floor: 350_000, next: 550_000 },
      bonuses: [
        { id: 'sell', unlock: 1, rank: 2, enhanceRank: 1, totalRank: 3, cap: 5, pool: 125_000, next: 500_000, effect: 0.06, nextEffect: 0.08, mine: 100_000 },
        ...GUILD.bonuses.slice(1),
      ],
    };
    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={onClose} />);

    // 1. 스킬 탭 [공통] - 기부 창 (Modal layer="stage")
    fireEvent.click(screen.getByRole('button', { name: '기부' }));
    const donateDialog = screen.getAllByRole('dialog').at(-1) as HTMLElement;
    expect(within(donateDialog).getByText('판매가 보너스 기부')).toBeTruthy();
    expect(donateDialog.closest('.pf-frame')).toBeNull();
    expect(donateDialog.closest('.pf-vscroll')).toBeNull();
    fireEvent.click(donateDialog.parentElement as HTMLElement);
    expect(screen.queryByText('판매가 보너스 기부')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // 2. 스킬 탭 [개인] - 자유 강화 되돌리기 확인 창 (ConfirmDialog layer="stage")
    fireEvent.click(screen.getByRole('button', { name: /개인/ }));
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    const resetDialog = screen.getAllByRole('dialog').at(-1) as HTMLElement;
    expect(within(resetDialog).getByText('내 자유 강화 되돌리기')).toBeTruthy();
    expect(resetDialog.closest('.pf-frame')).toBeNull();
    expect(resetDialog.closest('.pf-vscroll')).toBeNull();
    fireEvent.click(resetDialog.parentElement as HTMLElement);
    expect(screen.queryByText('내 자유 강화 되돌리기')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // 3. 관리 탭 - 길드 이름 바꾸기 창 (Modal layer="stage")
    fireEvent.click(screen.getByRole('button', { name: /관리.*1건/ }));
    fireEvent.click(screen.getByRole('button', { name: '이름 바꾸기' }));
    const renameDialog = screen.getAllByRole('dialog').at(-1) as HTMLElement;
    expect(within(renameDialog).getByText('길드 이름 바꾸기')).toBeTruthy();
    expect(renameDialog.closest('.pf-frame')).toBeNull();
    fireEvent.click(renameDialog.parentElement as HTMLElement);
    expect(screen.queryByText('길드 이름 바꾸기')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('길드 목록 UI 시안: 2탭 4면 테두리, 입력 칸 폭·폰트 분리, 중첩 없는 빈/오류 칸, 정렬 칩, 가입 확인 창 포털, 250ms 디바운스, 재시도를 지킨다', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const onRetry = vi.fn();
    s.request = { code: 'OLD12345', name: '은빛항구', requestedAt: new Date().toISOString() };
    s.publicGuilds = [
      {
        guildId: 'pub-1', name: '파도쉼터', level: 7, members: 8, cap: 10, joinMode: 'open',
        pitch: '아주 긴 길드 소개 문구여서 한 줄에서 잘리는 경우 툴팁으로 전체 내용을 보여 줍니다.', lastActivityAt: new Date().toISOString(),
      },
    ];
    const { rerender } = render(
      <GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={onClose} onRetry={onRetry} />,
    );

    // 1. 상단 2탭 4면 테두리 + 가로 배치
    const tabBar = screen.getByRole('button', { name: '길드 목록' }).parentElement as HTMLElement;
    expect(tabBar.className).toContain('border-line');
    expect(tabBar.className).toContain('[&_button]:flex-row');

    // 2. 검색 입력: 본문 폰트(pf-accent 없음), min-h-[30px], w-full min-w-0
    const searchInput = screen.getByLabelText('길드명 검색');
    expect(searchInput.className).toContain('w-full');
    expect(searchInput.className).toContain('min-w-0');
    expect(searchInput.className).toContain('min-h-[30px]');
    expect(searchInput.className).not.toContain('pf-accent');

    // 3. 정렬 칩: 체크 아이콘 없고 비활성은 테두리·바탕 유지, 활성은 font-bold 없이 테두리·글자 대비만 사용
    const activeChip = screen.getByRole('button', { name: '최근 활동순' });
    const inactiveChip = screen.getByRole('button', { name: '레벨순' });
    expect(activeChip.querySelector('[data-glyph="check"]')).toBeNull();
    expect(activeChip.className).toContain('border-gold');
    expect(activeChip.className).toContain('text-gold');
    expect(activeChip.className).not.toContain('font-bold');
    expect(inactiveChip.className).toContain('border-line');
    expect(inactiveChip.className).toContain('bg-surface-2');

    // 4. 가입 버튼 min-w-[62px], 말줄임 pitch 툴팁
    const joinBtn = screen.getByRole('button', { name: '파도쉼터 길드 가입' });
    expect(joinBtn.className).toContain('min-w-[62px]');
    const pitchEl = screen.getByText(/아주 긴 길드 소개/);
    Object.defineProperty(pitchEl, 'scrollWidth', { configurable: true, value: 300 });
    Object.defineProperty(pitchEl, 'clientWidth', { configurable: true, value: 120 });
    fireEvent.mouseEnter(pitchEl);
    expect(screen.getByRole('tooltip')).toHaveTextContent('아주 긴 길드 소개');
    fireEvent.mouseLeave(pitchEl);

    // 5. 검색어 250ms 디바운스 및 비움 뒤 재입력 시 옛 검색어 잔류 방지
    s.publicQueries = [];
    fireEvent.change(searchInput, { target: { value: '파도' } });
    expect(s.publicQueries.at(-1)?.q).toBe('');
    act(() => { vi.advanceTimersByTime(249); });
    expect(s.publicQueries.at(-1)?.q).toBe('');
    act(() => { vi.advanceTimersByTime(1); });
    expect(s.publicQueries.at(-1)?.q).toBe('파도');
    // 검색어 지우기 후 새 검색어 입력 시 이전 디바운스 값('파도')으로 돌아가지 않아야 한다
    fireEvent.click(screen.getByRole('button', { name: '검색어 지우기' }));
    expect(s.publicQueries.at(-1)?.q).toBe('');
    fireEvent.change(searchInput, { target: { value: '새' } });
    expect(s.publicQueries.at(-1)?.q).toBe('');
    act(() => { vi.advanceTimersByTime(250); });
    expect(s.publicQueries.at(-1)?.q).toBe('새');

    // 6. 바로 가입 ConfirmDialog가 dialogHost 포털로 ModalCard 밖에 뜨며 바깥 클릭 시 부모 모달이 닫히지 않는다
    fireEvent.click(joinBtn);
    const joinDialog = screen.getAllByRole('dialog').at(-1) as HTMLElement;
    expect(joinDialog.closest('.pf-frame')).toBeNull();
    expect(within(joinDialog).getByText('기존 가입 신청 자동 취소').parentElement?.className).toContain('border-danger');
    fireEvent.click(joinDialog.parentElement as HTMLElement);
    expect(screen.queryByText('길드 가입 확인')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // 7. 실패 EmptyState 이중 Inset 중첩 없음 + warn 아이콘 text-danger
    s.publicFailed = true;
    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={onClose} onRetry={onRetry} />);
    const listSection = screen.getByLabelText('길드 목록');
    expect(listSection.querySelector('.pf-notch')).toBeNull();
    expect(listSection.querySelector('[data-glyph="warn"]')?.getAttribute('class')).toContain('text-danger');
    s.publicFailed = false;
    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={onClose} onRetry={onRetry} />);

    // 8. 인라인 초대 코드 입력 칸(pf-accent 유지) & 요약 Lv.N text-gold, 길드 만들기 입력 칸(본문 폰트)
    expect(screen.getByLabelText('길드 초대 코드').className).toContain('pf-accent');
    s.preview = { name: '새벽선단', level: 4, members: 3, cap: 10, joinMode: 'open', pitch: null };
    fireEvent.change(screen.getByLabelText('길드 초대 코드'), { target: { value: 'ABCD2345' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(screen.getByText('Lv.4').className).toContain('text-gold');

    fireEvent.click(screen.getAllByRole('button', { name: '길드 만들기' })[0]);
    expect(screen.getByLabelText('길드 이름').className).not.toContain('pf-accent');
    expect(screen.getByLabelText('길드 이름').className).toContain('min-h-[30px]');

    // 9. 길드 정보 조회 실패 시 onRetry 없이도 useGuild().refresh()로 다시 시도하고, onRetry 주입 시 우선 사용한다
    s.failed = true;
    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(s.guildRefresh).toHaveBeenCalledTimes(1);

    rerender(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={onClose} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it('재가입 대기 중이면 상단 2줄 배너와 비활성 버튼·툴팁을 보이고, 만료 시 자동으로 해금된다', async () => {
    vi.useFakeTimers();
    const baseNow = new Date('2026-11-27T00:00:00.000Z');
    vi.setSystemTime(baseNow);
    s.cooldownUntil = new Date(baseNow.getTime() + 60_000).toISOString();
    s.publicGuilds = [
      { guildId: 'g-open', name: '푸른파도', level: 2, members: 3, cap: 10, joinMode: 'open', pitch: '함께 낚시해요', lastActivityAt: baseNow.toISOString() },
    ];
    s.preview = { name: '새벽선단', level: 4, members: 3, cap: 10, joinMode: 'open', pitch: null };

    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByText('길드 재가입 대기 중이라 지금은 가입하거나 새 길드를 만들 수 없어요.')).toBeTruthy();
    expect(screen.getByText('1분 뒤에 다시 이용할 수 있어요.')).toBeTruthy();

    const publicJoinBtn = screen.getByRole('button', { name: '푸른파도 길드 가입' }) as HTMLButtonElement;
    expect(publicJoinBtn.disabled).toBe(true);
    fireEvent.mouseEnter(publicJoinBtn.parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('재가입 대기 중이라 1분 뒤에 이용할 수 있어요.');
    fireEvent.mouseLeave(publicJoinBtn.parentElement as HTMLElement);

    fireEvent.change(screen.getByLabelText('길드 초대 코드'), { target: { value: 'ABCD2345' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    const codeJoinBtn = screen.getByRole('button', { name: '들어가기' }) as HTMLButtonElement;
    expect(codeJoinBtn.disabled).toBe(true);
    fireEvent.mouseEnter(codeJoinBtn.parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('재가입 대기 중이라 1분 뒤에 이용할 수 있어요.');
    fireEvent.mouseLeave(codeJoinBtn.parentElement as HTMLElement);

    fireEvent.click(screen.getAllByRole('button', { name: '길드 만들기' })[0]);
    const createBtn = screen.getByRole('button', { name: '만들기' }) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(true);
    fireEvent.mouseEnter(createBtn.parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('재가입 대기 중이라 1분 뒤에 이용할 수 있어요.');

    // 30초 타이머 두 번(60초 경과) 후 자동 해금
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.queryByText('길드 재가입 대기 중이라 지금은 가입하거나 새 길드를 만들 수 없어요.')).toBeNull();
    expect((screen.getByRole('button', { name: '만들기' }) as HTMLButtonElement).disabled).toBe(false);

    vi.useRealTimers();
  });

  it('길드장이 재가입 대기 중인 신청자를 승인하면 안내 문구를 보이고 신청 행을 유지한다', async () => {
    s.guild = GUILD;
    s.act.mockResolvedValueOnce({ ok: false, error: 'rejoin-cooldown' });
    const toast = vi.fn();

    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={toast} onGoldChanged={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /관리/ }));
    expect(screen.getByText('바다거북')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '승인' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('신청한 플레이어가 재가입 대기 중이라 승인할 수 없어요.', 'warn'));
    expect(screen.getByText('바다거북')).toBeTruthy();
  });

  it('길드 소속 상태: 상단 2탭(내 길드, 길드 목록)을 제공하고, 길드 목록에서는 초대 코드 바 없이 내 길드 구분과 비활성 툴팁을 보인다', () => {
    s.guild = GUILD;
    s.publicGuilds = [
      {
        guildId: 'g1', name: '심해선단', level: 3, members: 2, cap: 10, joinMode: 'approval',
        pitch: '우리 길드', lastActivityAt: at,
      },
      {
        guildId: 'g2', name: '푸른파도', level: 8, members: 6, cap: 10, joinMode: 'open',
        pitch: '자유 길드', lastActivityAt: at,
      },
      {
        guildId: 'g3', name: '만석길드', level: 10, members: 10, cap: 10, joinMode: 'open',
        pitch: '정원 마감', lastActivityAt: at,
      },
    ];

    render(<GuildModal gold={500_000} artifacts={{ artifacts: [] }} setToast={vi.fn()} onGoldChanged={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByRole('button', { name: '내 길드' })).toHaveClass('active');
    fireEvent.click(screen.getByRole('button', { name: '길드 목록' }));
    expect(screen.getByRole('button', { name: '길드 목록' })).toHaveClass('active');
    expect(screen.queryByLabelText('길드 초대 코드')).toBeNull();

    expect(within(screen.getByLabelText('길드 목록')).getByText('소속 중')).toBeTruthy();
    expect(within(screen.getByLabelText('길드 목록')).getByText('내 길드')).toBeTruthy();

    const otherJoinBtn = screen.getByRole('button', { name: '푸른파도 길드 가입' }) as HTMLButtonElement;
    expect(otherJoinBtn.disabled).toBe(true);
    fireEvent.mouseEnter(otherJoinBtn.parentElement as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toBe('이미 길드에 소속되어 있어요.');

    const fullBtn = screen.getByRole('button', { name: '만석길드 길드 만석' }) as HTMLButtonElement;
    expect(fullBtn.disabled).toBe(true);
    expect(screen.getByText('정원 10/10')).toBeTruthy();
  });
});
