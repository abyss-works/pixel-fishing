import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  signOutAccount: vi.fn<() => Promise<void>>(),
  clearPendingSailReturn: vi.fn(),
  copyText: vi.fn<(text: string) => Promise<boolean>>(),
}));

vi.mock('../../../../features/account/service/accountActions', () => ({
  signOutAccount: () => mocks.signOutAccount(),
}));

vi.mock('../../../../features/account/service/sailReturn', () => ({
  clearPendingSailReturn: () => mocks.clearPendingSailReturn(),
}));

vi.mock('../../../ui/copyText', () => ({
  copyText: (text: string) => mocks.copyText(text),
}));

import RestrictedModal from './RestrictedModal';
import { resetKeyScopes } from '../../../ui/hotkeys';
import { resetOpenWindows } from '../../../ui/openWindows';

describe('RestrictedModal', () => {
  beforeEach(() => {
    mocks.signOutAccount.mockReset().mockResolvedValue(undefined);
    mocks.clearPendingSailReturn.mockReset();
    mocks.copyText.mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    cleanup();
    resetOpenWindows();
    resetKeyScopes();
  });

  it('문의 이메일을 하단 링크 한 곳에만 표시하고 공용 copyText로 계정 ID를 복사한다', async () => {
    render(<RestrictedModal account="user@example.com" uid="uid-1234567890" />);

    expect(screen.getAllByText('contact@abyssworks.dev')).toHaveLength(1);
    const inquiryLink = screen.getByRole('link', { name: '문의' });
    expect(inquiryLink).toHaveAttribute('href', 'mailto:contact@abyssworks.dev');

    fireEvent.click(screen.getByRole('button', { name: '복사' }));
    await waitFor(() => expect(mocks.copyText).toHaveBeenCalledWith('uid-1234567890'));
    expect(await screen.findByRole('button', { name: '복사됨' })).toBeInTheDocument();
  });

  it('로그아웃 확인 단계에서 ButtonRow 균형 배치로 취소와 로그아웃을 실행한다', async () => {
    const onReload = vi.fn();
    render(<RestrictedModal account="user@example.com" uid="uid-1234567890" onReload={onReload} />);

    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    const cancelBtn = screen.getByRole('button', { name: '취소' });
    const confirmBtn = screen.getByRole('button', { name: '로그아웃' });
    expect(cancelBtn).not.toHaveClass('full');
    expect(confirmBtn).not.toHaveClass('full');
    expect(cancelBtn.parentElement).toHaveClass('flex', 'justify-end', 'gap-2');

    fireEvent.click(confirmBtn);
    await waitFor(() => expect(mocks.signOutAccount).toHaveBeenCalledTimes(1));
    expect(mocks.clearPendingSailReturn).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledTimes(1);
  });
});
