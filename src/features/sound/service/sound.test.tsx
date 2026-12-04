import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import * as soundApi from '../../../platform/api/sound';
import {
  emitBiteSound,
  emitButtonClickSound,
  emitCastSound,
  emitCatchSound,
  emitEventPullCue,
  emitEventSettleSound,
  emitGearUpgradeSound,
  emitHitSound,
  emitLineSnapSound,
  emitNamedClearSound,
  emitNamedEscapeSound,
  emitNamedHitSound,
  emitNamedMissSound,
  emitNamedSpawnSound,
  emitRewardClaimSound,
  emitShopSellSound,
} from './soundEvents';
import type { RegionId } from '../../../game/content/places';
import { resetSoundSettings, useGameSound, useRegionBgm, useSoundSettings } from './useSound';

describe('sound feature service', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSoundSettings();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    resetSoundSettings();
    vi.restoreAllMocks();
  });

  it('useSoundSettings는 기본값(꺼짐, 50%)으로 시작하고 토글과 음량을 저장한다', () => {
    const { result } = renderHook(() => useSoundSettings());
    expect(result.current.bgmEnabled).toBe(false);
    expect(result.current.sfxEnabled).toBe(false);
    expect(result.current.bgmVolume).toBe(0.5);
    expect(result.current.sfxVolume).toBe(0.5);

    act(() => {
      result.current.toggleBgm();
      result.current.setSfxEnabled(true);
      result.current.setBgmVolume(0.8);
      result.current.setSfxVolume(0.25);
    });

    expect(result.current.bgmEnabled).toBe(true);
    expect(result.current.sfxEnabled).toBe(true);
    expect(result.current.bgmVolume).toBe(0.8);
    expect(result.current.sfxVolume).toBe(0.25);
    expect(localStorage.getItem('pf-sound-bgm')).toBe('on');
    expect(localStorage.getItem('pf-sound-sfx')).toBe('on');
    expect(localStorage.getItem('pf-sound-bgm-volume')).toBe('0.8');
    expect(localStorage.getItem('pf-sound-sfx-volume')).toBe('0.25');
  });

  it('useRegionBgm은 분지 호수에서 크리스마스 배경음, 다른 구역에서 기본 배경음을 요청한다', () => {
    const spy = vi.spyOn(soundApi, 'setBgmTrack').mockImplementation(() => {});
    const { rerender } = renderHook(({ region }: { region: RegionId }) => useRegionBgm(region), {
      initialProps: { region: 'world' },
    });

    expect(spy).toHaveBeenLastCalledWith('voyage');
    rerender({ region: 'championship' });
    expect(spy).toHaveBeenLastCalledWith('christmas');
    rerender({ region: 'world' });
    expect(spy).toHaveBeenLastCalledWith('voyage');
  });

  it('useGameSound은 엔진 동기화 전에 현재 구역 트랙을 고른다', () => {
    const trackSpy = vi.spyOn(soundApi, 'setBgmTrack').mockImplementation(() => {});
    const syncSpy = vi.spyOn(soundApi, 'ensureSoundEngineSync').mockImplementation(() => {});

    renderHook(() => useGameSound('championship'));

    expect(trackSpy).toHaveBeenCalledWith('christmas');
    expect(syncSpy).toHaveBeenCalled();
    expect(trackSpy.mock.invocationCallOrder[0]).toBeLessThan(syncSpy.mock.invocationCallOrder[0]);
  });

  it('soundEvents는 명세된 조건과 우선순위로 playSfx를 호출한다', () => {
    const spy = vi.spyOn(soundApi, 'playSfx').mockReturnValue(true);

    emitCastSound(false);
    emitBiteSound(false);
    emitHitSound('auto');
    emitLineSnapSound({ manual: false, underpowered: true });
    emitCatchSound({ manual: false, rarity: 'rare', isMutation: false });
    expect(spy).not.toHaveBeenCalled();

    emitCastSound(true);
    emitBiteSound(true);
    emitHitSound('good');
    emitHitSound('perfect');
    emitLineSnapSound({ manual: true, underpowered: true });
    emitCatchSound({ manual: true, rarity: 'common', isMutation: false });
    emitCatchSound({ manual: false, rarity: 'legendary', isMutation: true });
    emitCatchSound({ manual: false, rarity: 'legendary', isMutation: false });
    emitCatchSound({ manual: false, rarity: 'epic', isMutation: false });
    emitNamedSpawnSound();
    emitNamedHitSound(7);
    emitNamedMissSound();
    emitNamedClearSound();
    emitNamedEscapeSound();
    emitShopSellSound();
    emitGearUpgradeSound();
    emitRewardClaimSound();
    emitEventSettleSound();
    emitButtonClickSound();

    expect(spy.mock.calls).toEqual([
      ['cast', undefined],
      ['bite', undefined],
      ['hitGood', undefined],
      ['hitPerfect', undefined],
      ['lineSnap', undefined],
      ['catchSplash', undefined],
      ['catchMutation', undefined],
      ['catchLegend', undefined],
      ['catchEpic', undefined],
      ['namedSpawn'],
      ['namedHit', 5],
      ['namedMiss'],
      ['namedClear'],
      ['namedEscape'],
      ['shopSell'],
      ['gearUpgrade'],
      ['rewardClaim'],
      ['eventSettle'],
      ['buttonClick'],
    ]);
  });

  it('emitEventPullCue는 결과 연출 단계 큐를 기존 합성 효과음으로 매핑한다', () => {
    const spy = vi.spyOn(soundApi, 'playSfx').mockReturnValue(true);

    emitEventPullCue('hook');
    emitEventPullCue('reel1');
    emitEventPullCue('reel2');
    emitEventPullCue('reel3');
    emitEventPullCue('reel4');
    emitEventPullCue('preCrown');
    emitEventPullCue('splash');
    emitEventPullCue('epic');
    emitEventPullCue('legend');
    emitEventPullCue('settle');

    expect(spy.mock.calls).toEqual([
      ['hitPerfect'],
      ['namedHit', 1],
      ['namedHit', 2],
      ['namedHit', 3],
      ['namedHit', 4],
      ['namedHit', 5],
      ['catchSplash'],
      ['catchEpic'],
      ['catchLegend'],
      ['eventSettle'],
    ]);
  });
});
