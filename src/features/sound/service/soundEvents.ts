import type { Judgment, RarityId } from '../../../game/rules/logic';
import { playSfx } from '../../../platform/api/sound';
import type { SfxKey } from '../../../platform/api/sound';
import {
  clampNamedHitStep,
  resolveBiteSfx,
  resolveCastSfx,
  resolveCatchSfx,
  resolveHitSfx,
  resolveLineSnapSfx,
} from '../model/sound';

function emitIf(key: SfxKey | null, arg?: number): boolean {
  return key ? playSfx(key, arg) : false;
}

export function emitCastSound(manual: boolean): boolean {
  return emitIf(resolveCastSfx(manual));
}

export function emitBiteSound(manual: boolean): boolean {
  return emitIf(resolveBiteSfx(manual));
}

export function emitHitSound(judgment: Judgment): boolean {
  return emitIf(resolveHitSfx(judgment));
}

export function emitLineSnapSound(opts: { manual: boolean; underpowered: boolean }): boolean {
  return emitIf(resolveLineSnapSfx(opts));
}

export function emitCatchSound(opts: {
  manual: boolean;
  rarity: RarityId;
  isMutation: boolean;
  isNamedClear?: boolean;
}): boolean {
  return emitIf(resolveCatchSfx(opts));
}

export function emitNamedSpawnSound(): boolean {
  return playSfx('namedSpawn');
}

export function emitNamedHitSound(step: number): boolean {
  return playSfx('namedHit', clampNamedHitStep(step));
}

export function emitNamedMissSound(): boolean {
  return playSfx('namedMiss');
}

export function emitNamedClearSound(): boolean {
  return playSfx('namedClear');
}

export function emitNamedEscapeSound(): boolean {
  return playSfx('namedEscape');
}

export function emitShopSellSound(): boolean {
  return playSfx('shopSell');
}

export function emitGearUpgradeSound(): boolean {
  return playSfx('gearUpgrade');
}

export function emitRewardClaimSound(): boolean {
  return playSfx('rewardClaim');
}

export function emitEventSettleSound(): boolean {
  return playSfx('eventSettle');
}

export type PullRevealSfxCue =
  | 'hook'
  | 'reel1'
  | 'reel2'
  | 'reel3'
  | 'reel4'
  | 'preCrown'
  | 'splash'
  | 'epic'
  | 'legend'
  | 'settle';

export function emitEventPullCue(cue: PullRevealSfxCue): boolean {
  switch (cue) {
    case 'hook':
      return playSfx('hitPerfect');
    case 'reel1':
      return playSfx('namedHit', 1);
    case 'reel2':
      return playSfx('namedHit', 2);
    case 'reel3':
      return playSfx('namedHit', 3);
    case 'reel4':
      return playSfx('namedHit', 4);
    case 'preCrown':
      return playSfx('namedHit', 5);
    case 'splash':
      return playSfx('catchSplash');
    case 'epic':
      return playSfx('catchEpic');
    case 'legend':
      return playSfx('catchLegend');
    case 'settle':
      return playSfx('eventSettle');
  }
}

export function emitButtonClickSound(): boolean {
  return playSfx('buttonClick');
}
