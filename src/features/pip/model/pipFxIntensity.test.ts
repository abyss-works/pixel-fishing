import { describe, expect, it } from 'vitest';
import { pipCatchFlashes, pipSparkRarity } from './pipMonitor';

describe('pipSparkRarity', () => {
  it('작게는 등급과 관계없이 스파크를 내지 않는다', () => {
    expect(pipSparkRarity('legendary', 'small')).toBe('common');
    expect(pipSparkRarity('epic', 'small')).toBe('common');
  });

  it('크게는 전설을 영웅 스파크로 낮추고, 가장 크게는 등급 그대로 그린다', () => {
    expect(pipSparkRarity('legendary', 'large')).toBe('epic');
    expect(pipSparkRarity('epic', 'large')).toBe('epic');
    expect(pipSparkRarity('legendary', 'largest')).toBe('legendary');
    expect(pipSparkRarity('rare', 'largest')).toBe('rare');
  });
});

describe('pipCatchFlashes', () => {
  it('지시가 붙은 포획만 슬라이드 팝을 낸다', () => {
    expect(pipCatchFlashes(null)).toBe(false);
    expect(pipCatchFlashes('small')).toBe(true);
    expect(pipCatchFlashes('largest')).toBe(true);
  });
});
