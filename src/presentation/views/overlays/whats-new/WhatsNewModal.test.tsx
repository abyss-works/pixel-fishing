// 업데이트 소식 창 — 고정 높이 창에서 소식·새 설정 단계를 전환하며 중복 메뉴 경로 안내문과 전폭 확인 버튼을 두지 않는다.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetAnnouncements, setLastSeenVersion } from '../../../../platform/api/announcements';
import { reopenWhatsNew, resetWhatsNewSession } from '../../../../features/announcements/service/whatsNew';
import { resetKeyScopes } from '../../../ui/hotkeys';
import WhatsNewModal from './WhatsNewModal';

const FOOTER_GUIDE = '자세한 전체 패치노트는 설정 > 패치노트에서 언제든 볼 수 있어요.';

beforeEach(() => {
  localStorage.clear();
  resetAnnouncements();
  resetWhatsNewSession();
  resetKeyScopes();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAnnouncements();
  resetWhatsNewSession();
  resetKeyScopes();
});

describe('WhatsNewModal 단계 전환과 버튼 배치', () => {
  it('소식·새 설정 단계에서 고정 높이를 유지하고 중복 메뉴 경로 안내문과 전폭 버튼을 두지 않는다', () => {
    setLastSeenVersion('0.20.0');
    render(<WhatsNewModal game={{ fame: 200, dex: {} }} ready />);

    const newsDialog = screen.getByRole('dialog', { name: '업데이트 소식' });
    expect(newsDialog).toBeInTheDocument();
    expect(newsDialog.firstElementChild).toHaveClass('flex-1');
    expect(screen.queryByText(FOOTER_GUIDE)).not.toBeInTheDocument();

    const nextBtn = screen.getByRole('button', { name: /다음: 새 설정 고르기/ });
    expect(nextBtn).toBeInTheDocument();
    fireEvent.click(nextBtn);

    const settingsDialog = screen.getByRole('dialog', { name: '새 설정' });
    expect(settingsDialog).toBeInTheDocument();
    expect(screen.queryByText(FOOTER_GUIDE)).not.toBeInTheDocument();
    expect(settingsDialog.className).toMatch(/\bh-\[min\(/);
    expect(settingsDialog.firstElementChild).toHaveClass('flex-1');
    const doneBtn = screen.getByRole('button', { name: '완료' });
    expect(doneBtn).toBeInTheDocument();
  });

  it('단일 단계(업데이트 소식만 열릴 때)에서는 중복 하단 확인 버튼을 두지 않고 우상단 닫기 버튼만 둔다', () => {
    reopenWhatsNew();
    render(<WhatsNewModal game={{ fame: 200, dex: {} }} ready />);

    const newsDialog = screen.getByRole('dialog', { name: '업데이트 소식' });
    expect(newsDialog).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '확인' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '닫기' })).toBeInTheDocument();
  });
});
