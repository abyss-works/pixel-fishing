import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BOAT_SKIN_SPRITES } from '../../game/content/sprites/boatSkinSprites';
import BoatSprite from './BoatSprite';

const captured = vi.hoisted(() => ({ props: undefined as undefined | Record<string, unknown> }));

vi.mock('./SpriteCanvas', () => ({
  default: (props: Record<string, unknown>) => {
    captured.props = props;
    return null;
  },
}));

describe('배 UI 스프라이트 외곽선', () => {
  afterEach(() => {
    cleanup();
    captured.props = undefined;
  });

  it('조선소·목록·튜토리얼·관리자의 배 그림은 외곽선을 넘기지 않는다', () => {
    render(<BoatSprite tier={4} preset="row" ariaLabel="범선" />);
    expect(captured.props).toBeDefined();
    expect(captured.props).not.toHaveProperty('outline');
  });

  it('배 스킨 그림도 외곽선 없이 배 스킨 스프라이트를 넘긴다', () => {
    render(<BoatSprite tier={1} skinId="angler-raft" preset="row" ariaLabel="강태공 뗏목" />);
    expect(captured.props).toBeDefined();
    expect(captured.props?.sprite).toBe(BOAT_SKIN_SPRITES['angler-raft']);
    expect(captured.props).not.toHaveProperty('outline');
  });
});
