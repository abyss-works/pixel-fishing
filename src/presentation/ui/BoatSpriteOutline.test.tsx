import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import BoatSprite from './BoatSprite';

const captured = vi.hoisted(() => ({ props: undefined as undefined | Record<string, unknown> }));

vi.mock('./SpriteCanvas', () => ({
  default: (props: Record<string, unknown>) => {
    captured.props = props;
    return null;
  },
}));

describe('배 UI 스프라이트 외곽선', () => {
  it('조선소·목록·튜토리얼·관리자의 배 그림은 외곽선을 넘기지 않는다', () => {
    render(<BoatSprite tier={4} preset="row" ariaLabel="범선" />);
    expect(captured.props).toBeDefined();
    expect(captured.props).not.toHaveProperty('outline');
  });
});
