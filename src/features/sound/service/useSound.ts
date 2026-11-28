import { useEffect, useSyncExternalStore } from 'react';
import {
  ensureSoundEngineSync,
  getSoundSettings,
  resetSoundSettings,
  setBgmEnabled,
  setBgmVolume,
  setSfxEnabled,
  setSfxVolume,
  subscribeSoundSettings,
  updateSoundSettings,
} from '../../../platform/api/sound';
import type { SoundSettings } from '../../../platform/api/sound';
import { setBgmTrack } from '../../../platform/api/sound';
import type { RegionId } from '../../../game/content/places';

export type { SoundSettings };
export {
  getSoundSettings,
  resetSoundSettings,
  setBgmEnabled,
  setBgmVolume,
  setSfxEnabled,
  setSfxVolume,
  updateSoundSettings,
};

/** 기기별 소리 설정을 구독하고 배경음·효과음 켜기와 음량 조절 동작을 제공한다 */
export function useSoundSettings() {
  const settings = useSyncExternalStore(subscribeSoundSettings, getSoundSettings, getSoundSettings);

  useEffect(() => {
    ensureSoundEngineSync();
  }, []);

  return {
    ...settings,
    setBgmEnabled,
    setSfxEnabled,
    setBgmVolume,
    setSfxVolume,
    toggleBgm: () => setBgmEnabled(!settings.bgmEnabled),
    toggleSfx: () => setSfxEnabled(!settings.sfxEnabled),
  };
}

/** 현재 바다 구역에 맞는 배경음 트랙을 엔진에 맡긴다 */
export function useRegionBgm(region: RegionId): void {
  useEffect(() => {
    setBgmTrack(region === 'championship' ? 'christmas' : 'voyage');
  }, [region]);
}

/** 게임 장면의 배경음 트랙을 먼저 고른 뒤 기기 소리 설정을 엔진에 연결한다 */
export function useGameSound(region: RegionId): void {
  useRegionBgm(region);
  useSoundSettings();
}
