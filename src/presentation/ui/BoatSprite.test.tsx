import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BOAT_SPRITES } from '../../game/content/sprites/boatSprites.generated';
import BoatSprite from './BoatSprite';

afterEach(cleanup);

describe('배 스프라이트', () => {
  it('그림이 있는 단계는 캔버스를 그린다', () => {
    const { container } = render(<BoatSprite tier={1} preset="row" ariaLabel="조각배" />);
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  it('그림이 없는 단계는 같은 크기의 빈 자리만 두고 깨지지 않는다', () => {
    const tier = 999; // 그림이 없는 가짜 단계 번호
    expect(BOAT_SPRITES[tier]).toBeUndefined();
    const drawn = render(<BoatSprite tier={1} preset="row" />).container.querySelector('canvas')!;
    cleanup();
    const { container } = render(<BoatSprite tier={tier} preset="row" />);
    expect(container.querySelector('canvas')).toBeNull();
    const slot = container.firstElementChild as HTMLElement;
    expect(slot).not.toBeNull();
    expect(slot.style.width).toBe(`${drawn.width}px`);
    expect(slot.style.height).toBe(`${drawn.height}px`);
  });

  it('등록된 skinId가 있으면 해당 배 스킨 캔버스를 그리고, 모르는 skinId는 단계 배로 폴백한다', () => {
    const { container } = render(<BoatSprite tier={999} skinId="angler-raft" preset="row" ariaLabel="강태공 뗏목" />);
    expect(container.querySelector('canvas')).not.toBeNull();
    cleanup();
    const fallback = render(<BoatSprite tier={1} skinId="unknown-skin" preset="row" ariaLabel="조각배" />);
    expect(fallback.container.querySelector('canvas')).not.toBeNull();
  });
});
