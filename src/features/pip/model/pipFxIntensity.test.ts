import { describe, expect, it } from 'vitest';
import { catchCardLayers } from '../../../presentation/ui/hud/catchCardFx';
import { FISH } from '../../../game/content/fish';
import {
  buildPipCatchItem,
  initialPipMonitorState,
  pipCardFxIntensity,
  pipMonitorReducer,
  type PipCatchItem,
  type PipLeapTrigger,
} from './pipMonitor';

function makeItem(eventId: string, rarity: PipCatchItem['rarity'], isMutant = false): PipCatchItem {
  const fish = FISH.find(f => f.rarity === rarity) ?? FISH[0];
  return {
    ...buildPipCatchItem(
      {
        type: 'catch',
        uid: eventId,
        fishId: fish.id,
        released: [],
        info: { form: isMutant ? 'variant' : 'normal', size: 20, percentile: 50, isBig: false, isNew: false },
      },
      0,
    )!,
    eventId,
    rarity,
    isMutant,
  };
}

function makeTrigger(eventId: string, intensity: PipLeapTrigger['intensity']): PipLeapTrigger {
  return { seq: 1, item: makeItem(eventId, 'legendary'), intensity, reducedMotion: false };
}

describe('pipCardFxIntensity', () => {
  it('같은 포획에 붙은 도약 지시의 강도를 카드에 그대로 넘긴다', () => {
    const item = makeItem('c-1', 'legendary');
    expect(pipCardFxIntensity(item, makeTrigger('c-1', 'largest'))).toBe('largest');
    expect(pipCardFxIntensity(item, makeTrigger('c-1', 'large'))).toBe('large');
    expect(pipCardFxIntensity(item, makeTrigger('c-1', 'small'))).toBe('small');
  });

  it('지시가 없거나 다른 포획에 붙었으면 강도를 넘기지 않는다', () => {
    const item = makeItem('c-1', 'legendary');
    expect(pipCardFxIntensity(item, null)).toBeNull();
    expect(pipCardFxIntensity(null, makeTrigger('c-1', 'largest'))).toBeNull();
    expect(pipCardFxIntensity(item, makeTrigger('c-2', 'largest'))).toBeNull();
  });
});

describe('PiP 최신 포획 카드 레이어', () => {
  it('가장 큰 강도의 전설은 모서리 발광·광채·스윕을 모두 켠다', () => {
    const layers = catchCardLayers('legendary', false, 'largest');
    expect(layers).toEqual({ cornerGlow: true, legendGlow: true, sweep: true, wisps: false, shimmer: false });
  });

  it('큰 강도는 모서리 발광만 켜고 전설 광채와 스윕은 켜지 않는다', () => {
    const layers = catchCardLayers('legendary', false, 'large');
    expect(layers).toEqual({ cornerGlow: true, legendGlow: false, sweep: false, wisps: false, shimmer: false });
  });

  it('작게이거나 지시가 없으면 레이어를 모두 끄고 등장 이동만 남긴다', () => {
    const none = { cornerGlow: false, legendGlow: false, sweep: false, wisps: false, shimmer: false };
    expect(catchCardLayers('legendary', false, 'small')).toEqual(none);
    expect(catchCardLayers('legendary', false, null)).toEqual(none);
    expect(catchCardLayers('legendary', true, 'small')).toEqual(none);
  });

  it('돌연변이는 큰 강도에서 위습과 이름 쉬머를 켠다', () => {
    const epicMutant = catchCardLayers('epic', true, 'large');
    expect(epicMutant).toEqual({ cornerGlow: true, legendGlow: false, sweep: false, wisps: true, shimmer: true });
    const commonMutant = catchCardLayers('common', true, 'largest');
    expect(commonMutant).toEqual({ cornerGlow: false, legendGlow: false, sweep: false, wisps: true, shimmer: true });
  });

  it('동작 축소 지시는 움직이는 레이어를 끄고 정적 모서리 발광만 남긴다', () => {
    const layers = catchCardLayers('legendary', true, 'largest', true);
    expect(layers).toEqual({ cornerGlow: true, legendGlow: false, sweep: false, wisps: false, shimmer: false });
  });
});

describe('PiP 등장 이동과 강도 전달', () => {
  it('append는 강도와 무관하게 등장 이동 순번을 올리고 play는 도약 지시에 강도를 싣는다', () => {
    const item = makeItem('c-1', 'legendary');
    let state = pipMonitorReducer(initialPipMonitorState, { type: 'append', item });
    expect(state.catchFxSeq).toBe(1);
    for (const intensity of ['small', 'large', 'largest'] as const) {
      state = pipMonitorReducer(state, { type: 'play', item, intensity, reducedMotion: false });
      expect(state.leapTrigger?.intensity).toBe(intensity);
      expect(state.catchFxSeq).toBe(1);
    }
  });
});
