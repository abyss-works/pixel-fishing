import { describe, expect, it } from 'vitest';
import { artifactById } from '../../game/content/artifacts';
import {
  artifactEffectKeys, artifactEffectLabel, artifactEffectLine, artifactEffectLines, artifactEffectValue, artifactSystemLines,
} from './artifactEffects';

const art = (id: string) => artifactById(id)!;

describe('유물 효과 문장', () => {
  it('레벨을 넘기면 그 레벨의 수치로 쓴다', () => {
    expect(artifactEffectLine(art('wreck-compass'), 'sail', 1)).toBe('항해 속도 +10%');
    expect(artifactEffectLine(art('wreck-compass'), 'sail', 5)).toBe('항해 속도 +20%');
    expect(artifactEffectLines(art('abyss-angler'), 5)).toEqual(['네임드 결투 가속 −20%']);
    expect(artifactEffectLines(art('varuna-scale'), 5)).toEqual(['요리 추가 완성 +20%']);
    expect(artifactEffectLines(art('gloucester-vertebra'), 1)).toEqual(['희귀 이상 출현 비중 +10%']);
    expect(artifactEffectLines(art('gloucester-vertebra'), 5)).toEqual(['희귀 이상 출현 비중 +20%']);
    expect(artifactEffectLines(art('fjord-sinker'), 1)).toEqual(['영웅 이상 출현 비중 +20%']);
    expect(artifactEffectLines(art('fjord-sinker'), 5)).toEqual(['영웅 이상 출현 비중 +40%']);
    const bagRelic = { ...art('wreck-compass'), effects: { bagCap: 0.1 } };
    expect(artifactEffectLines(bagRelic, 1)).toEqual(['가방 용량 +10%']);
    expect(artifactEffectLines(bagRelic, 5)).toEqual(['가방 용량 +20%']);
  });

  it('전설 유물은 효과 줄이 없고 보너스와 페널티 줄이 따로 나온다', () => {
    const mirror = art('mami-wata-mirror');
    expect(artifactEffectLines(mirror, 1)).toEqual([]);
    expect(artifactSystemLines(mirror)).toEqual({ bonus: '네임드 토벌 하루 +1번', penalty: '네임드 토벌 골드 −30%' });
    const net = art('sargasso-net');
    expect(artifactEffectLines(net, 1)).toEqual([]);
    expect(artifactSystemLines(net)).toEqual({ bonus: '미끼 칸 +1칸', penalty: '미끼 지속 시간 −50%' });
    expect(artifactSystemLines(art('wreck-compass'))).toEqual({ bonus: null, penalty: null });
  });

  it('효과 값은 소수 둘째 자리까지 보이고 끝의 0은 뺀다', () => {
    expect(artifactEffectLine(art('wreck-compass'), 'sail', 2)).toBe('항해 속도 +12.5%');
    expect(artifactEffectLine(art('abyss-angler'), 'duelSpeedupCut', 2)).toBe('네임드 결투 가속 −12.5%');
    expect(artifactEffectValue(art('abyss-angler'), 'duelSpeedupCut', 5)).toBe('−20%');
    expect(artifactEffectLine(art('varuna-scale'), 'extraCookChance', 2)).toBe('요리 추가 완성 +12.5%');
    expect(artifactEffectValue(art('varuna-scale'), 'extraCookChance', 1)).toBe('+10%');
  });

  it('코모로의 골판은 돌연변이 출현 비중 증가율로 쓰고 확률로 환산하지 않는다', () => {
    expect(artifactEffectLine(art('elder-scale'), 'mutationWeight', 1)).toBe('돌연변이 출현 비중 +25%');
    expect(artifactEffectValue(art('elder-scale'), 'mutationWeight', 2)).toBe('+31.25%');
    expect(artifactEffectValue(art('elder-scale'), 'mutationWeight', 5)).toBe('+50%');
  });

  it('효과가 없으면 값도 문장도 없다', () => {
    expect(artifactEffectValue(art('wreck-compass'), 'duelSpeedupCut', 1)).toBeNull();
    expect(artifactEffectKeys(art('wreck-compass'))).toEqual(['sail']);
    expect(artifactEffectKeys(art('mami-wata-mirror'))).toEqual([]);
    expect(artifactEffectValue(art('wreck-compass'), 'extraCookChance', 1)).toBeNull();
    expect(artifactEffectKeys(art('varuna-scale'))).toEqual(['extraCookChance']);
  });

  it('효과 이름은 문장의 앞부분과 같다', () => {
    expect(artifactEffectLabel('duelSpeedupCut')).toBe('네임드 결투 가속');
    expect(artifactEffectLine(art('abyss-angler'), 'duelSpeedupCut', 1)).toBe(`${artifactEffectLabel('duelSpeedupCut')} −10%`);
  });

  it('유물 배율(scale)을 넘기면 실제 적용 배율이 반영된 수치와 문장을 만든다', () => {
    expect(artifactEffectValue(art('wreck-compass'), 'sail', 1, 1.15)).toBe('+11.5%');
    expect(artifactEffectLine(art('wreck-compass'), 'sail', 5, 1.15)).toBe('항해 속도 +23%');
    expect(artifactEffectLine(art('abyss-angler'), 'duelSpeedupCut', 1, 1.15)).toBe('네임드 결투 가속 −11.5%');
    expect(artifactEffectLine(art('outer-isle-sinker'), 'biteWaitCut', 1, 1.03)).toBe('입질 대기 −10.3%');
    expect(artifactEffectLine(art('gloucester-vertebra'), 'rareWeight', 5, 1.15)).toBe('희귀 이상 출현 비중 +23%');
    const bagRelic = { ...art('wreck-compass'), effects: { bagCap: 0.1 } };
    expect(artifactEffectLine(bagRelic, 'bagCap', 5, 1.15)).toBe('가방 용량 +23%');
    expect(artifactEffectLine(art('varuna-scale'), 'extraCookChance', 5, 1.15)).toBe('요리 추가 완성 +23%');
    expect(artifactEffectLine(art('elder-scale'), 'mutationWeight', 1, 1.15)).toBe('돌연변이 출현 비중 +28.75%');
    expect(artifactEffectValue(art('elder-scale'), 'mutationWeight', 5, 1.15)).toBe('+57.5%');
  });
});
