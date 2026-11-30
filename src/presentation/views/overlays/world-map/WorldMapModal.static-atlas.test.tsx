// 아틀라스는 정적 import라 첫 렌더에 바로 마운트된다 — 로딩 대기나 청크 로드 실패 안내가 없다.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./atlas', () => ({
  ATLAS_W: 1280, ATLAS_H: 604, earthMap: () => ({}),
  renderAtlasBase: () => {},
  renderAtlasOverlay: () => {},
}));

import WorldMapModal from './WorldMapModal';

describe('세계지도 창 — 정적 아틀라스 import', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(cleanup);

  it('로딩 대기 없이 캔버스가 바로 마운트되고 오류 안내가 없다', () => {
    render(<WorldMapModal world={false} onClose={() => {}} />);
    expect(document.querySelector('canvas[aria-label="세계지도"]')).not.toBeNull();
    expect(screen.queryByText('세계지도를 불러오는 중입니다.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
