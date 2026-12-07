// 우편 구역 — 칩 기반 수신자 선택, 우측 요약 내역, 상세 보기 전체 표, 미리보기·보내기를 검사한다.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryProvider } from '../../../../core/QueryProvider';
import { AdminAuthCtx } from '../../../../features/admin/service/accessContext';
import { AdminViewModeCtx } from '../viewMode';
import type { AdminViewMode } from '../viewMode';
import MailTab from './MailTab';

const USER = '30e63c95-12de-4ba6-b397-e8b69ce0311c';
const USER_B = 'e747e6c9-f0c2-4192-a462-9cd26e8a812a';
const mocks = vi.hoisted(() => ({
  mail: vi.fn(),
}));
vi.mock('../../../../platform/api', () => ({
  api: {
    admin: {
      sentMails: vi.fn(async () => [
        { id: 1, userId: '30e63c95-12de-4ba6-b397-e8b69ce0311c', title: '지난 우편', body: '첫 번째 본문', gold: 500, items: [],
          createdAt: '2026-10-22T00:00:00Z', readAt: '2026-10-22T01:00:00Z', claimedAt: null },
        { id: 2, userId: '30e63c95-12de-4ba6-b397-e8b69ce0311c', title: '비약 지급', body: '둘째 본문', gold: 0,
          items: [{ id: 'luck-small', qty: 2 }],
          createdAt: '2026-10-23T00:00:00Z', readAt: null, claimedAt: null },
        { id: 3, userId: 'e747e6c9-f0c2-4192-a462-9cd26e8a812a', title: '산타 선물 우편', body: '첫째 줄\n둘째 줄', gold: 1200,
          items: [{ id: 'energy-common', qty: 1 }], hats: ['santa-hat'], boatSkins: ['angler-raft'],
          imageAttachment: { id: '22222222-2222-4222-8222-222222222222', mimeType: 'image/png', filename: 'santa-gift.png', sizeBytes: 4096 },
          createdAt: '2026-10-24T00:00:00Z', readAt: '2026-10-24T01:00:00Z', claimedAt: '2026-10-24T02:00:00Z' },
      ]),
      users: vi.fn(async () => [
        { user_id: '30e63c95-12de-4ba6-b397-e8b69ce0311c', email: 'friend@example.com', nickname: '바다친구', is_anonymous: false },
        { user_id: 'e747e6c9-f0c2-4192-a462-9cd26e8a812a', email: null, nickname: '민물러', is_anonymous: true },
      ]),
      searchAdminUsers: vi.fn(async (term: string) => {
        const all = [
          { user_id: '30e63c95-12de-4ba6-b397-e8b69ce0311c', email: 'friend@example.com', nickname: '바다친구', is_anonymous: false },
          { user_id: 'e747e6c9-f0c2-4192-a462-9cd26e8a812a', email: null, nickname: '민물러', is_anonymous: true },
        ];
        return all.filter(u => (u.nickname ?? '').includes(term) || (u.email ?? '').includes(term));
      }),
      mail: mocks.mail,
    },
  },
}));

function show(viewMode: AdminViewMode = 'summary', to: string | null = null) {
  render(
    <QueryProvider>
      <AdminAuthCtx.Provider value={{ access: 'granted', uid: 'u', role: 'admin', canViewEmail: true, showStaffBadge: false, setStaffBadge: async () => {} }}>
        <AdminViewModeCtx.Provider value={{ viewMode, setViewMode: () => {} }}>
          <MailTab to={to} />
        </AdminViewModeCtx.Provider>
      </AdminAuthCtx.Provider>
    </QueryProvider>,
  );
}

function openBulkInput() {
  fireEvent.click(screen.getByRole('button', { name: '대량 텍스트 입력' }));
  return screen.getByLabelText(/받는 사람\(/);
}

describe('MailTab', () => {
  afterEach(() => { cleanup(); mocks.mail.mockReset(); });

  it('요약 보기에서는 우측 간결 리스트만 보이고 상세 보낸 우편 표는 숨긴다', async () => {
    show('summary');
    expect(await screen.findByText('지난 우편')).toBeTruthy();
    expect(screen.getAllByText('바다친구(friend@example.com)').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('비약 지급')).toBeTruthy();
    expect(screen.getByText('읽음')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '보낸 우편 상세 내역' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('상세 보기에서는 하단에 전체 보낸 우편 상세 표를 그리고 첨부 아이템과 상태를 표시한다', async () => {
    show('detail');
    expect(screen.getByRole('heading', { name: '보낸 우편 상세 내역' })).toBeTruthy();
    expect(await screen.findByText('작은 바다 영약')).toBeTruthy();
    expect(screen.getByText('×2')).toBeTruthy();
    expect(screen.getAllByText('읽음').length).toBeGreaterThanOrEqual(1);
  });

  it('보내기는 미리보기 뒤에만 열리고, 확인하면 같은 멱등 키 요청으로 보낸다', async () => {
    mocks.mail.mockImplementation(async (op: string) => (op === 'preview'
      ? { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 6309483, capExceeded: false, maxTotalGold: 500_000_000, missing: [] } }
      : { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 6309483, capExceeded: false, maxTotalGold: 500_000_000, missing: [] }, sent: 1 }));
    show();
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '강화비 차액' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '돌려드려요.' } });
    const bulk = openBulkInput();
    fireEvent.change(bulk, { target: { value: `${USER} 6309483` } });
    const send = screen.getByRole('button', { name: '보내기' });
    expect(send).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText(/대상 1명이에요\. 골드 합계 6,309,483G/)).toBeTruthy();
    const request = {
      title: '강화비 차액', body: '돌려드려요.',
      target: { kind: 'users', recipients: [{ userId: USER, gold: 6309483 }] },
      idempotencyKey: expect.any(String),
    };
    expect(mocks.mail).toHaveBeenLastCalledWith('preview', request);
    const previewKey = mocks.mail.mock.calls[0][1].idempotencyKey;

    fireEvent.click(screen.getByRole('button', { name: '보내기' }));
    const dialogs = await screen.findAllByRole('button', { name: '보내기' });
    fireEvent.click(dialogs[dialogs.length - 1]);
    await waitFor(() => expect(mocks.mail).toHaveBeenLastCalledWith('send', { ...request, idempotencyKey: previewKey }));
  });

  it('중복 수신자와 배치 골드 상한 초과는 경고와 함께 미리보기·보내기를 막는다', async () => {
    show();
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '안내' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '본문' } });
    const bulk = openBulkInput();
    fireEvent.change(bulk, { target: { value: `${USER} 10\n${USER.toUpperCase()} 20` } });
    expect(screen.getByText(/중복된 계정 id/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '미리보기' })).toBeDisabled();

    mocks.mail.mockResolvedValueOnce({
      problems: ['totalGold'],
      preview: { count: 1, recipientCount: 1, totalGold: 600_000_000, capExceeded: true, maxTotalGold: 500_000_000, missing: [] },
    });
    fireEvent.change(bulk, { target: { value: `${USER} 600000000` } });
    expect(screen.getByText(/일괄 발송 상한.*초과해 발송할 수 없어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText(/600,000,000G.*500,000,000G.*초과해 발송할 수 없어요/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled();
  });

  it('받는 사람 형식이 틀리면 줄 번호를 알려 주고 미리보기를 막는다', async () => {
    show();
    const bulk = openBulkInput();
    fireEvent.change(bulk, { target: { value: 'nope 1' } });
    expect(screen.getByText('형식이 틀린 줄: 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: '미리보기' })).toBeDisabled();
  });

  it('칩 기반 수신자 선택기에서 검색으로 추가하고 x 버튼으로 제거할 수 있다', async () => {
    mocks.mail.mockResolvedValue({
      problems: [],
      preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] },
    });
    show();
    await screen.findByText('지난 우편');
    const search = screen.getByLabelText(/계정 찾기/);
    fireEvent.change(search, { target: { value: '바다' } });
    fireEvent.click(screen.getByRole('option', { name: /^바다친구\(friend@example\.com\)/ }));
    fireEvent.change(search, { target: { value: '민물' } });
    fireEvent.click(screen.getByRole('option', { name: /^민물러\(게스트\)/ }));

    const chips = screen.getByLabelText('선택된 수신자 칩');
    expect(within(chips).getByText('바다친구(friend@example.com)')).toBeTruthy();
    expect(within(chips).getByText('민물러(게스트)')).toBeTruthy();

    fireEvent.click(within(chips).getByRole('button', { name: '민물러(게스트) 수신자 제거' }));
    expect(within(chips).queryByText('민물러(게스트)')).toBeNull();

    fireEvent.change(search, { target: { value: 'nobody' } });
    expect(screen.getByText('찾는 계정이 없어요.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '안내' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '본문' } });
    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    await waitFor(() => expect(mocks.mail).toHaveBeenLastCalledWith('preview', {
      title: '안내', body: '본문',
      target: { kind: 'users', recipients: [{ userId: USER, gold: 0 }] },
      idempotencyKey: expect.any(String),
    }));
  });

  it('다른 화면의 우편 보내기로 열리면 그 계정을 수신자 칩으로 넣어 둔다', async () => {
    show('summary', USER);
    const chips = await screen.findByLabelText('선택된 수신자 칩');
    expect(await within(chips).findByText('바다친구(friend@example.com)')).toBeTruthy();
  });

  it('아이템을 찾아 수량과 함께 첨부하고 빼며, items 포함 요청으로 보낸다', async () => {
    mocks.mail.mockImplementation(async (op: string) => (op === 'preview'
      ? { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] } }
      : { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] }, sent: 1 }));
    show('summary', USER);
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '비약 선물' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '행운이 함께하길!' } });

    fireEvent.change(screen.getByLabelText('아이템 수량'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/아이템 찾기/), { target: { value: '바다 영약' } });
    fireEvent.click(screen.getByRole('option', { name: /작은 바다 영약/ }));

    expect(screen.getByLabelText('첨부된 아이템')).toHaveTextContent('작은 바다 영약×3');

    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText(/작은 바다 영약 3개/)).toBeTruthy();
    expect(mocks.mail).toHaveBeenLastCalledWith('preview', {
      title: '비약 선물',
      body: '행운이 함께하길!',
      target: { kind: 'users', recipients: [{ userId: USER, gold: 0 }] },
      items: [{ id: 'luck-small', qty: 3 }],
      idempotencyKey: expect.any(String),
    });

    fireEvent.click(screen.getByRole('button', { name: '보내기' }));
    const sendButtons = await screen.findAllByRole('button', { name: '보내기' });
    fireEvent.click(sendButtons[sendButtons.length - 1]);
    await waitFor(() => expect(mocks.mail).toHaveBeenLastCalledWith('send', expect.objectContaining({
      items: [{ id: 'luck-small', qty: 3 }],
    })));
  });

  it('골드·아이템·모자·코스튬·배 스킨이 모두 없는 우편은 empty 안내를 보이고 보내기를 막는다', async () => {
    mocks.mail.mockResolvedValueOnce({
      problems: ['empty'],
      preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] },
    });
    show('summary', USER);
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '빈 보상' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '본문' } });
    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText('골드, 아이템, 모자, 코스튬, 배 스킨, 기프티콘 사진 중 하나 이상을 보내야 해요.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled();
  });

  it('모자를 찾아 첨부하고 빼며, hats 포함 요청으로 미리보기와 보내기를 실행한다', async () => {
    mocks.mail.mockImplementation(async (op: string) => (op === 'preview'
      ? { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] } }
      : { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] }, sent: 1 }));
    show('summary', USER);
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '산타 선물' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '산타모자를 드려요.' } });

    fireEvent.change(screen.getByLabelText(/모자 찾기/), { target: { value: '산타' } });
    fireEvent.click(screen.getByRole('option', { name: /산타모자/ }));
    expect(screen.getByLabelText('첨부된 모자')).toHaveTextContent('모자 산타모자');

    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText(/1인당 첨부 모자 산타모자/)).toBeTruthy();
    expect(mocks.mail).toHaveBeenLastCalledWith('preview', {
      title: '산타 선물',
      body: '산타모자를 드려요.',
      target: { kind: 'users', recipients: [{ userId: USER, gold: 0 }] },
      hats: ['santa-hat'],
      idempotencyKey: expect.any(String),
    });

    fireEvent.click(screen.getByRole('button', { name: '보내기' }));
    const sendButtons = await screen.findAllByRole('button', { name: '보내기' });
    fireEvent.click(sendButtons[sendButtons.length - 1]);
    await waitFor(() => expect(mocks.mail).toHaveBeenLastCalledWith('send', expect.objectContaining({
      hats: ['santa-hat'],
    })));
  });

  it('코스튬을 찾아 첨부하고 빼며, costumes 포함 요청으로 미리보기를 실행한다', async () => {
    mocks.mail.mockResolvedValueOnce({
      problems: [],
      preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] },
    });
    show('summary', USER);
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '눈사람 선물' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '눈사람 코스튬을 드려요.' } });

    fireEvent.change(screen.getByLabelText(/코스튬 찾기/), { target: { value: '눈사람' } });
    fireEvent.click(screen.getByRole('option', { name: /눈사람/ }));
    expect(screen.getByLabelText('첨부된 코스튬')).toHaveTextContent('눈사람');

    fireEvent.click(screen.getByRole('button', { name: /눈사람 첨부 빼기/ }));
    expect(screen.queryByLabelText('첨부된 코스튬')).toBeNull();

    fireEvent.change(screen.getByLabelText(/코스튬 찾기/), { target: { value: '눈사람' } });
    fireEvent.click(screen.getByRole('option', { name: /눈사람/ }));
    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText(/1인당 첨부 코스튬 눈사람/)).toBeTruthy();
    expect(mocks.mail).toHaveBeenLastCalledWith('preview', {
      title: '눈사람 선물',
      body: '눈사람 코스튬을 드려요.',
      target: { kind: 'users', recipients: [{ userId: USER, gold: 0 }] },
      costumes: ['snowman'],
      idempotencyKey: expect.any(String),
    });
  });

  it('배 스킨을 찾아 첨부하고 빼며, boatSkins 포함 요청으로 미리보기와 보내기를 실행한다', async () => {
    mocks.mail.mockImplementation(async (op: string) => (op === 'preview'
      ? { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] } }
      : { problems: [], preview: { count: 1, recipientCount: 1, totalGold: 0, capExceeded: false, maxTotalGold: 500_000_000, missing: [] }, sent: 1 }));
    show('summary', USER);
    expect(screen.queryByLabelText(/의상 찾기/)).toBeNull();
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '대회 1위 보상' } });
    fireEvent.change(screen.getByLabelText('본문'), { target: { value: '강태공 뗏목을 드려요.' } });

    fireEvent.change(screen.getByLabelText(/배 스킨 찾기/), { target: { value: '뗏목' } });
    fireEvent.click(screen.getByRole('option', { name: /강태공 뗏목/ }));
    expect(screen.getByLabelText('첨부된 배 스킨')).toHaveTextContent('강태공 뗏목');

    fireEvent.click(screen.getByRole('button', { name: /강태공 뗏목 첨부 빼기/ }));
    expect(screen.queryByLabelText('첨부된 배 스킨')).toBeNull();

    fireEvent.change(screen.getByLabelText(/배 스킨 찾기/), { target: { value: '강태공' } });
    fireEvent.click(screen.getByRole('option', { name: /강태공 뗏목/ }));
    fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
    expect(await screen.findByText(/1인당 첨부 배 스킨 강태공 뗏목/)).toBeTruthy();
    expect(mocks.mail).toHaveBeenLastCalledWith('preview', {
      title: '대회 1위 보상',
      body: '강태공 뗏목을 드려요.',
      target: { kind: 'users', recipients: [{ userId: USER, gold: 0 }] },
      boatSkins: ['angler-raft'],
      idempotencyKey: expect.any(String),
    });

    fireEvent.click(screen.getByRole('button', { name: '보내기' }));
    const sendButtons = await screen.findAllByRole('button', { name: '보내기' });
    fireEvent.click(sendButtons[sendButtons.length - 1]);
    await waitFor(() => expect(mocks.mail).toHaveBeenLastCalledWith('send', expect.objectContaining({
      boatSkins: ['angler-raft'],
    })));
  });

  it('상세 보기에서 보낸 우편을 제목·본문·받는 사람으로 검색하고 걸러진 건수를 표시한다', async () => {
    show('detail');
    expect(await screen.findByText('3/3건')).toBeTruthy();
    const filterInput = screen.getByPlaceholderText('제목 또는 본문 또는 받는 사람 검색');

    fireEvent.change(filterInput, { target: { value: '둘째 줄' } });
    expect(screen.getByText('1/3건')).toBeTruthy();
    expect(screen.getAllByText('산타 선물 우편').length).toBeGreaterThanOrEqual(1);

    fireEvent.change(filterInput, { target: { value: 'friend@example' } });
    expect(screen.getByText('2/3건')).toBeTruthy();
    expect(screen.getAllByText('지난 우편').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('비약 지급').length).toBeGreaterThanOrEqual(1);

    fireEvent.change(filterInput, { target: { value: '없는검색어' } });
    expect(screen.getByText('0/3건')).toBeTruthy();
    expect(screen.getByText('검색 결과가 없어요.')).toBeTruthy();
  });

  it('보낸 우편의 보기 버튼을 누르면 본문 전체, 받는 사람, 첨부, 발송·읽음·수령 시각 상세 모달을 연다', async () => {
    show('detail');
    const titleCells = await screen.findAllByText('산타 선물 우편');
    const row = titleCells.map(el => el.closest('tr')).find(Boolean)!;
    fireEvent.click(within(row).getByRole('button', { name: '보기' }));

    const dialog = await screen.findByRole('dialog', { name: '보낸 우편 상세: 산타 선물 우편' });
    expect(within(dialog).getByText((_, node) => node?.textContent === '첫째 줄\n둘째 줄' && node.className.includes('whitespace-pre-wrap'))).toBeTruthy();
    expect(within(dialog).getByText('민물러(게스트)')).toBeTruthy();
    expect(within(dialog).getByText(USER_B.slice(0, 8))).toBeTruthy();
    expect(within(dialog).getByText('1,200G')).toBeTruthy();
    expect(within(dialog).getByText('일반 생명의 기운')).toBeTruthy();
    expect(within(dialog).getByText('×1')).toBeTruthy();
    expect(within(dialog).getByText('모자 산타모자')).toBeTruthy();
    expect(within(dialog).getByText('강태공 뗏목')).toBeTruthy();
    expect(within(dialog).queryByText('일반 생명의 기운 1개')).toBeNull();
    expect(within(dialog).getByText('10-24 09:00')).toBeTruthy();
    expect(within(dialog).getByText('10-24 10:00')).toBeTruthy();
    expect(within(dialog).getByText('10-24 11:00')).toBeTruthy();

    // 보낸 우편 상세 안 첨부 사진 크게 보기는 부모 .pf-frame 바깥(document.body 포털)에 열리고 단일 닫기 X만 가진다
    fireEvent.click(within(dialog).getByRole('button', { name: '크게 보기' }));
    const zoomDialog = screen.getByRole('dialog', { name: '첨부 사진: santa-gift.png' });
    expect(zoomDialog.closest('.pf-frame')).toBe(zoomDialog);
    expect(zoomDialog.parentElement?.parentElement).toBe(document.body);
    expect(within(zoomDialog).getAllByRole('button', { name: '닫기' })).toHaveLength(1);
    fireEvent.click(within(zoomDialog).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog', { name: '첨부 사진: santa-gift.png' })).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
