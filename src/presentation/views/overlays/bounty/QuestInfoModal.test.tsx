import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bountyById } from '../../../../game/content/bounties';
import { REJECT_TEXT, newState } from '../../../../game/rules/logic';
import { namedById } from '../../../../game/content/named';
import type { BountySnapshot } from '../../../../features/bounty/model/types';
import { fmtGold } from '../../../ui/format';
import type { ConfirmDialogFn } from './abandonQuest';

let snap: BountySnapshot | null = null;
let loaded = true;
let failed = false;
const refresh = vi.fn();
vi.mock('../../../../features/bounty/service/useBounty', () => ({
  useBounty: () => ({ snap, loaded, failed, offline: loaded && !failed && snap === null, refresh }),
}));

import QuestInfoModal from './QuestInfoModal';

const general = bountyById('pacific-easy-common')!;
const named = bountyById('pacific-named-megalodon')!;
const snapshot = (over: Partial<BountySnapshot> = {}): BountySnapshot => ({
  clearsToday: { general: 0, named: 0 }, progress: [], tickets: [], ...over,
});
const open = (opts: {
  dispatch?: ReturnType<typeof vi.fn>;
  setToast?: ReturnType<typeof vi.fn>;
  confirm?: ConfirmDialogFn;
} = {}) => render(
  <QuestInfoModal
    game={newState()}
    dispatch={opts.dispatch as never}
    setToast={opts.setToast as never}
    confirm={opts.confirm}
    onClose={() => {}}
  />,
);
const dialog = () => screen.getByRole('dialog');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-13T00:01:00.000Z'));
  snap = snapshot();
  loaded = true;
  failed = false;
  refresh.mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('의뢰 창', () => {
  it('제목 "의뢰" 아래 고정 정보 줄에 오늘 남은 클리어를 두고, 그 아래에 일반 의뢰, 네임드 토벌 두 탭이 있다', () => {
    snap = snapshot({ clearsToday: { general: 0, named: 1 } });
    open();
    expect(within(dialog()).getByText('의뢰')).toBeInTheDocument();
    const fixed = screen.getByText('오늘 남은 클리어').closest('[class*="h-10"]')!;
    expect(within(fixed as HTMLElement).getByLabelText('오늘 남은 일반 의뢰')).toHaveTextContent('1/1');
    expect(within(fixed as HTMLElement).getByLabelText('오늘 남은 네임드 토벌')).toHaveTextContent('0/1');
    // 값 이름은 메뉴 줄의 의뢰 배지처럼 줄인다. 탭 이름은 그대로다
    expect((fixed as HTMLElement).textContent).toContain('일반');
    expect((fixed as HTMLElement).textContent).not.toContain('일반 의뢰');
    expect((fixed as HTMLElement).textContent).not.toContain('네임드 토벌');
    expect(fixed.compareDocumentPosition(screen.getByRole('button', { name: '일반 의뢰' })))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole('button', { name: '네임드 토벌' })).toBeInTheDocument();
  });

  it('받은 의뢰가 없어도 열리고, 빈 카드가 수배판이 있는 항구를 안내한다', () => {
    open();
    expect(screen.getByText('수주한 일반 의뢰가 없어요.')).toBeInTheDocument();
    expect(dialog()).toHaveTextContent('수배판은 부산항, 마닐라항, 콜롬보항, 투아마시나항, 월비스베이항, 리스본항, 니올레순항에 있어요.');
    fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
    expect(screen.getByText('수주한 네임드 토벌이 없어요.')).toBeInTheDocument();
    expect(dialog()).toHaveTextContent('수배판은 부산항, 마닐라항, 콜롬보항, 투아마시나항, 월비스베이항, 리스본항, 니올레순항에 있어요.');
  });

  it('탭은 한 장씩 보인다 - 일반 의뢰가 먼저고, 네임드 토벌 탭을 누르면 바뀐다', () => {
    snap = snapshot({ progress: [{ questId: general.id, progress: 0 }, { questId: named.id, progress: 0 }] });
    open();
    expect(screen.getByText('태평양 쉬움 의뢰')).toBeInTheDocument();
    expect(screen.queryByText('???')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
    expect(screen.queryByText('태평양 쉬움 의뢰')).not.toBeInTheDocument();
    expect(screen.getByText('???')).toBeInTheDocument();
  });

  it('진행 중인 일반 의뢰는 이름, 목표, 대상 해역, 진행도, 보상, 마치는 곳을 보인다', () => {
    snap = snapshot({ progress: [{ questId: general.id, progress: 3 }] });
    open();
    const card = dialog();
    expect(card).toHaveTextContent('태평양 쉬움 의뢰');
    expect(card).toHaveTextContent(`${general.count}마리`);
    expect(card).toHaveTextContent('대상 해역');
    expect(card).toHaveTextContent('태평양 (태평양 연안, 마리아나 해구)');
    expect(within(card).getByRole('meter', { name: '진행' })).toHaveAttribute('aria-valuenow', '3');
    expect(card).toHaveTextContent(`3/${general.count}`);
    expect(card).toHaveTextContent(fmtGold(general.reward));
    expect(card).toHaveTextContent('마치는 곳');
    expect(card).toHaveTextContent('부산항 수배판');
  });

  it('진행 중인 네임드 토벌은 미발견이면 ???, 나타나는 곳, 보상, 교환 재료, 흔적 남은 시간, 마치는 곳을 보인다', () => {
    snap = snapshot({
      progress: [{ questId: named.id, progress: 0 }],
      tickets: [{ questId: named.id, issuedAt: '2026-10-13T00:00:00.000Z' }],
    });
    open();
    fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
    const card = dialog();
    expect(card).toHaveTextContent('???');
    expect(card).toHaveTextContent('나타나는 곳');
    expect(card).toHaveTextContent('태평양 전체');
    expect(card).toHaveTextContent(fmtGold(named.reward));
    expect(card).toHaveTextContent('교환 재료');
    expect(card).toHaveTextContent('돌이 된 이빨');
    expect(card).toHaveTextContent('0/1');
    expect(card).toHaveTextContent('흔적');
    expect(card).toHaveTextContent('부산항 수배판');
  });

  it('도전권이라는 말은 화면에 쓰지 않는다 - 흔적 설명 툴팁을 열어도 마찬가지다', () => {
    snap = snapshot({
      progress: [{ questId: named.id, progress: 0 }],
      tickets: [{ questId: named.id, issuedAt: '2026-10-13T00:00:00.000Z' }],
    });
    open();
    fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
    expect(dialog().textContent).not.toContain('도전권');
    fireEvent.mouseEnter(screen.getByText('흔적'));
    expect(screen.getByRole('tooltip').textContent).toContain('흔적이 남아 있어요');
    expect(screen.getByRole('tooltip').textContent).not.toContain('도전권');
  });

  it('네임드 토벌의 수배 문구(수배서)는 의뢰 창에 두지 않는다 - 수배판에서만 읽힌다', () => {
    snap = snapshot({ progress: [{ questId: named.id, progress: 0 }] });
    open();
    fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
    const poster = namedById(named.targetFish!)!.poster;
    expect(dialog().textContent).not.toContain(poster.slice(0, 12));
    expect(dialog().querySelector('p')).toBeNull();
  });

  it('흔적이 없으면 흔적 줄을 그리지 않는다', () => {
    snap = snapshot({ progress: [{ questId: named.id, progress: 0 }] });
    open();
    fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
    expect(dialog().textContent).not.toContain('흔적');
  });

  it('미완료 일반 의뢰 포기 시 확인 창을 거쳐 abandonQuest를 보내고 토스트를 띄운다', async () => {
    snap = snapshot({ progress: [{ questId: general.id, progress: 1 }] });
    const confirm = vi.fn().mockResolvedValue(true);
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const setToast = vi.fn();
    open({ confirm: confirm as ConfirmDialogFn, dispatch, setToast });

    fireEvent.click(screen.getByRole('button', { name: '의뢰 포기' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith({
      layer: 'stage',
      title: '의뢰 포기',
      body: '지금 진행 중인 의뢰를 포기할까요?\n지금까지 쌓은 진행도는 사라지며 되돌릴 수 없어요.',
      confirmLabel: '포기',
    }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({ type: 'abandonQuest', questId: general.id }));
    expect(setToast).toHaveBeenCalledWith('의뢰를 포기했어요.');
  });

  it('미완료 네임드 토벌 포기는 흔적 유무에 따라 다른 확인 문구를 보이고 취소 시 액션을 보내지 않는다', async () => {
    snap = snapshot({ progress: [{ questId: named.id, progress: 0 }] });
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const setToast = vi.fn();
    const view = open({ confirm: confirm as ConfirmDialogFn, dispatch, setToast });

    fireEvent.click(screen.getByRole('button', { name: '의뢰 포기' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith({
      layer: 'stage',
      title: '의뢰 포기',
      body: '진행 중인 네임드 토벌을 포기할까요?\n이미 입힌 네임드의 상처는 그대로 남아요.',
      confirmLabel: '포기',
    }));
    expect(dispatch).not.toHaveBeenCalled();

    snap = snapshot({
      progress: [{ questId: named.id, progress: 0 }],
      tickets: [{ questId: named.id, issuedAt: '2026-10-13T00:00:00.000Z' }],
    });
    view.rerender(
      <QuestInfoModal game={newState()} dispatch={dispatch as never} setToast={setToast as never}
                      confirm={confirm as ConfirmDialogFn} onClose={() => {}} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '의뢰 포기' }));
    await waitFor(() => expect(confirm).toHaveBeenLastCalledWith({
      layer: 'stage',
      title: '의뢰 포기',
      body: '진행 중인 네임드 토벌을 포기하면 남아 있는 흔적이 함께 사라져요.\n이미 입힌 네임드의 상처는 그대로 유지돼요.',
      confirmLabel: '포기',
    }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({ type: 'abandonQuest', questId: named.id }));
  });

  it('포기 액션이 규칙 거부되면 REJECT_TEXT 사유를 알린다', async () => {
    snap = snapshot({ progress: [{ questId: general.id, progress: 1 }] });
    const confirm = vi.fn().mockResolvedValue(true);
    const dispatch = vi.fn().mockResolvedValue({ status: 'rejected', error: 'quest-already-complete' });
    const setToast = vi.fn();
    open({ confirm: confirm as ConfirmDialogFn, dispatch, setToast });

    fireEvent.click(screen.getByRole('button', { name: '의뢰 포기' }));
    await waitFor(() => expect(setToast).toHaveBeenCalledWith(REJECT_TEXT['quest-already-complete'], 'warn'));
  });

  it('목표를 모두 채워 보상 대기 중인 의뢰는 포기 버튼을 숨기고 수배판 보상 안내를 보인다', () => {
    snap = snapshot({
      progress: [
        { questId: general.id, progress: general.count },
        { questId: named.id, progress: named.count },
      ],
    });
    open();
    for (const tab of ['일반 의뢰', '네임드 토벌']) {
      fireEvent.click(screen.getByRole('button', { name: tab }));
      expect(screen.queryByRole('button', { name: /포기/ })).not.toBeInTheDocument();
      expect(dialog()).toHaveTextContent('목표를 모두 채워 포기할 수 없어요. 수배판에서 보상을 받아 주세요.');
    }
  });

  it('불러오는 중에는 빈 카드가 아니라 스켈레톤을 보이고, 오프라인이면 그렇게 안내한다', () => {
    loaded = false;
    snap = null;
    const view = open();
    expect(screen.getByRole('status')).toHaveTextContent('불러오는 중이에요.');
    expect(dialog()).not.toHaveTextContent('수주한 일반 의뢰가 없어요.');
    loaded = true;
    view.rerender(<QuestInfoModal game={newState()} onClose={() => {}} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(dialog()).toHaveTextContent('오프라인에서는 의뢰를 볼 수 없어요.');
    expect(screen.getByLabelText('오늘 남은 일반 의뢰')).toHaveTextContent('-');
  });

  it('조회에 실패하면 오프라인이 아니라 실패 안내와 다시 시도 버튼을 보인다', () => {
    snap = null;
    failed = true;
    open();
    expect(dialog()).toHaveTextContent('의뢰를 불러오지 못했어요.');
    expect(dialog()).not.toHaveTextContent('오프라인');
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  describe('처음 보이는 탭', () => {
    const activeTab = () => [...document.querySelectorAll('.pf-tabbar button')].find(b => b.classList.contains('active'))!.textContent;

    it('일반 의뢰가 있으면 일반 의뢰, 둘 다 없어도 일반 의뢰다', () => {
      snap = snapshot({ progress: [{ questId: general.id, progress: 0 }, { questId: named.id, progress: 0 }] });
      open();
      expect(activeTab()).toBe('일반 의뢰');
      cleanup();
      snap = snapshot();
      open();
      expect(activeTab()).toBe('일반 의뢰');
    });

    it('일반 의뢰가 없고 네임드 토벌만 있으면 네임드 토벌 탭이 열린다 - 캐시된 값이 있으면 처음부터다', () => {
      snap = snapshot({ progress: [{ questId: named.id, progress: 0 }] });
      open();
      expect(activeTab()).toBe('네임드 토벌');
      expect(screen.getByText('???')).toBeInTheDocument();
    });

    it('데이터가 늦게 오면 스켈레톤을 보이다가 데이터가 오는 순간 그 값으로 탭이 정해진다', () => {
      loaded = false;
      snap = null;
      const view = open();
      expect(screen.getByRole('status')).toBeInTheDocument();
      loaded = true;
      snap = snapshot({ progress: [{ questId: named.id, progress: 0 }] });
      view.rerender(<QuestInfoModal game={newState()} onClose={() => {}} />);
      expect(activeTab()).toBe('네임드 토벌');
      expect(screen.getByText('???')).toBeInTheDocument();
    });

    it('사용자가 탭을 직접 고른 뒤에는 데이터가 바뀌어도 덮어쓰지 않는다', () => {
      snap = snapshot({ progress: [{ questId: named.id, progress: 0 }] });
      const view = open();
      fireEvent.click(screen.getByRole('button', { name: '일반 의뢰' }));
      expect(activeTab()).toBe('일반 의뢰');
      snap = snapshot({ progress: [{ questId: named.id, progress: 0 }, { questId: general.id, progress: 1 }] });
      view.rerender(<QuestInfoModal game={newState()} onClose={() => {}} />);
      expect(activeTab()).toBe('일반 의뢰');
      fireEvent.click(screen.getByRole('button', { name: '네임드 토벌' }));
      snap = snapshot();
      view.rerender(<QuestInfoModal game={newState()} onClose={() => {}} />);
      expect(activeTab()).toBe('네임드 토벌');
    });
  });

  it('창 높이는 고정이고(모바일 레이아웃도 자동 높이로 풀지 않는다) 본문 안에서 스크롤한다', () => {
    open();
    expect(dialog().className).toMatch(/h-\[min\(\d+px,calc\(100%-32px\)\)\]/);
    expect(dialog().className).not.toContain('h-auto');
    const body = dialog().querySelector('.pf-vscroll')!;
    expect(body.className).toContain('pf-scroll-panel');
    expect(body.className).toContain('[scrollbar-gutter:stable]');
  });

  it('닫기를 누르면 닫는다', () => {
    const onClose = vi.fn();
    render(<QuestInfoModal game={newState()} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /닫기/ }));
    expect(onClose).toHaveBeenCalled();
  });
});
