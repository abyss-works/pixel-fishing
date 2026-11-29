import { describe, expect, it } from 'vitest';
import { catchCardLayers } from './catchCardFx';

describe('catchCardLayers 동작 축소', () => {
  it('지시가 동작 축소를 알리면 움직이는 레이어를 모두 끄고 정적 모서리 발광만 남긴다', () => {
    expect(catchCardLayers('legendary', true, 'largest', true)).toEqual({
      cornerGlow: true, legendGlow: false, sweep: false, wisps: false, shimmer: false,
    });
  });

  it('동작 축소가 아니면 기존 레이어를 그대로 쓴다', () => {
    expect(catchCardLayers('legendary', true, 'largest', false)).toEqual(catchCardLayers('legendary', true, 'largest'));
  });
});
