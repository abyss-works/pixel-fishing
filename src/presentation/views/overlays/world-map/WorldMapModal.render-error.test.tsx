// 아틀라스 렌더(base/overlay)가 예외를 던져도 모달 전체가 죽지 않고 캔버스 자리에 안내·재시도를 남긴다.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./atlas', () => ({
  ATLAS_W: 1280, ATLAS_H: 604, earthMap: vi.fn(() => ({})),
  renderAtlasBase: vi.fn(() => { throw new Error('base 렌더 실패'); }),
  renderAtlasOverlay: vi.fn(() => { throw new Error('overlay 렌더 실패'); }),
}));

import WorldMapModal from './WorldMapModal';
import { earthMap, renderAtlasBase, renderAtlasOverlay } from './atlas';

const ctxStub = () => {
  const ctx = {
    canvas: { width: 1280, height: 604 },
    setTransform: () => {}, clearRect: () => {}, drawImage: () => {},
    imageSmoothingEnabled: false,
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
};

describe('세계지도 창 — 아틀라스 렌더 실패', () => {
  beforeEach(() => { localStorage.clear(); ctxStub(); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

  it('base 렌더가 던져도 안내·재시도를 보여 주고 모달 조작은 남는다', async () => {
    render(<WorldMapModal world={false} onClose={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('그리지 못했습니다');
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    // 배율 조작과 닫기는 그대로 살아 있다
    expect(screen.getByLabelText('확대')).toBeEnabled();
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('base가 성공해도 overlay가 던지면 루프만 멈추고 안내를 남긴다', async () => {
    vi.mocked(renderAtlasBase).mockImplementationOnce(() => {});
    render(<WorldMapModal world={false} onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('그리지 못했습니다');
    expect(renderAtlasOverlay).toHaveBeenCalled();
  });

  it('지형 컴파일(earthMap)이 던져도 렌더 루프가 잡아 안내를 남긴다', async () => {
    vi.mocked(earthMap).mockImplementationOnce(() => { throw new Error('지형 생성 실패'); });
    render(<WorldMapModal world={false} onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('그리지 못했습니다');
  });

  it('재시도는 렌더를 다시 시도하고, 계속 실패하면 안내를 유지한다', async () => {
    render(<WorldMapModal world={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('그리지 못했습니다');
    expect(vi.mocked(renderAtlasBase).mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(renderAtlasOverlay).not.toHaveBeenCalled();
  });
});
