// 아틀라스 지연 청크 로드가 실패해도 모달이 빈 화면으로 남지 않고 안내·재시도를 보여 준다.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./atlas', () => { throw new Error('atlas 청크 로드 실패'); });

import WorldMapModal from './WorldMapModal';

describe('세계지도 창 — 아틀라스 로드 실패', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(cleanup);

  it('빈 캔버스 대신 안내와 재시도·새로고침 안내를 보여 준다', async () => {
    render(<WorldMapModal world={false} onClose={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('세계지도를 불러오지 못했습니다');
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    expect(alert).toHaveTextContent('새로고침');
    // 모달 자체는 살아 있다 — 제목과 닫기가 남는다
    expect(screen.getByText('세계지도')).toBeInTheDocument();
  });

  it('재시도를 눌러도 실패하면 같은 안내를 유지한다', async () => {
    render(<WorldMapModal world={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('불러오지 못했습니다');
  });
});
