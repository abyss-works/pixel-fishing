// 유물 레벨과 레벨 적용 효과 — 유물 효과를 읽는 모든 규칙이 이 모듈의 함수를 거친다.
// 레벨은 보유 목록과 따로 유물 id별 맵(artifactLevels)에 있고, 값이 없으면 Lv1이다.
import {
  ARTIFACTS, ARTIFACT_LEVEL_COEF, ARTIFACT_MAX_LEVEL, artifactById, artifactHasLevel,
} from '../content/artifacts.js';
import type { Artifact, ArtifactEffects } from '../content/artifacts.js';
import type { BountyKind } from '../content/bounties.js';
import { MUTATION_WEIGHTS, bountyDailyCap } from './balance.js';
import type { GameState } from './logic.js';
import type { Stat, StatMod } from './stats.js';

/** 유물 레벨을 읽는 데 필요한 상태 */
export type ArtifactHolder = Pick<GameState, 'artifacts' | 'artifactLevels'>;

/** 보유 유물의 현재 레벨 — 갖지 않았거나 알 수 없는 id는 0, 레벨이 없는 유물(전설)은 최고 레벨(5), 맵에 값이 없는 유물은 1.
 *  저장된 값이 범위 밖이어도 1~최고 레벨로 접는다 */
export function artifactLevelOf(state: ArtifactHolder, id: string): number {
  if (!state.artifacts.includes(id)) return 0;
  const art = artifactById(id);
  if (!art) return 0;
  if (!artifactHasLevel(art)) return ARTIFACT_MAX_LEVEL;
  const stored = state.artifactLevels?.[id];
  if (typeof stored !== 'number' || !Number.isFinite(stored)) return 1;
  return Math.min(ARTIFACT_MAX_LEVEL, Math.max(1, Math.floor(stored)));
}

/** 부동소수 오차를 걷어 낸다 — 0.1 × 1.5가 0.15000000000000002로 나오지 않게 한다 */
const clean = (x: number): number => Math.round(x * 1e9) / 1e9;

const coefOf = (level: number): number =>
  ARTIFACT_LEVEL_COEF[Math.min(ARTIFACT_MAX_LEVEL, Math.max(1, Math.floor(level))) - 1];

/** 그 레벨에서의 효과 — Lv1 효과에 레벨 계수를 곱한다. 비율을 바꾸는 효과(폼 가중치)는 기본보다 올린 몫에 곱한다.
 *  레벨이 없는 유물은 레벨과 무관하게 Lv1 효과다 */
export function artifactEffectsAt(art: Artifact, level: number): ArtifactEffects {
  const k = artifactHasLevel(art) ? coefOf(level) : 1;
  const e = art.effects;
  const out: ArtifactEffects = {};
  if (e.sail !== undefined) out.sail = clean(e.sail * k);
  if (e.duelSpeedupCut !== undefined) out.duelSpeedupCut = clean(e.duelSpeedupCut * k);
  if (e.biteWaitCut !== undefined) out.biteWaitCut = clean(e.biteWaitCut * k);
  if (e.commonWeightCut !== undefined) out.commonWeightCut = clean(e.commonWeightCut * k);
  if (e.rareWeight !== undefined) out.rareWeight = clean(e.rareWeight * k);
  if (e.epicWeight !== undefined) out.epicWeight = clean(e.epicWeight * k);
  if (e.bagCap !== undefined) out.bagCap = clean(e.bagCap * k);
  if (e.mutationWeight !== undefined) {
    const boost = e.mutationWeight.variant / MUTATION_WEIGHTS.variant - 1;
    out.mutationWeight = {
      variant: clean(MUTATION_WEIGHTS.variant * (1 + boost * k)), normal: e.mutationWeight.normal,
    };
  }
  return out;
}

/** 그 레벨에서의 요리 추가 완성 확률 — Lv1 값에 레벨 계수를 곱한다. 요리 효과가 없는 유물은 0이다.
 *  조리 시작 리듀서와 부엌 창 표시가 이 값을 함께 쓴다 */
export function artifactExtraCookChanceAt(art: Artifact, level: number): number {
  if (art.cook === undefined) return 0;
  return clean(art.cook.extraCookChance * (artifactHasLevel(art) ? coefOf(level) : 1));
}

/** 보유 유물의 요리 추가 완성 확률 — 보유 유물의 확률을 더한 합에 유물 배율(1 + artifactBoost)을 곱하고 1을 넘지 않는다 */
export function extraCookChance(state: ArtifactHolder, artifactBoost = 0): number {
  const sum = ARTIFACTS.reduce((acc, a) => {
    const level = artifactLevelOf(state, a.id);
    return level === 0 ? acc : acc + artifactExtraCookChanceAt(a, level);
  }, 0);
  return Math.min(1, clean(sum * (1 + artifactBoost)));
}

/** 보유 유물의 효과 값을 모두 더한다 — 같은 종류의 효과는 합한 뒤 한 번 적용한다. pick은 레벨을 적용한 효과에서 값을 고른다 */
export function sumArtifactEffect(state: ArtifactHolder, pick: (e: ArtifactEffects) => number | undefined): number {
  return ARTIFACTS.reduce((sum, a) => {
    const level = artifactLevelOf(state, a.id);
    return level === 0 ? sum : sum + (pick(artifactEffectsAt(a, level)) ?? 0);
  }, 0);
}

/** 돌연변이 가중치 증가율 — 보유한 골판의 현재 레벨 기준 증가율의 합. 없으면 0 */
export function variantBoostOf(state: ArtifactHolder): number {
  return sumArtifactEffect(state, e => e.mutationWeight && e.mutationWeight.variant / MUTATION_WEIGHTS.variant - 1);
}

/** 희귀 이상 등급 가중치 증가율 합 — 보유 유물의 증가율 합에 유물 배율(1 + artifactBoost)을 곱한다 */
export function rareWeightOf(state: ArtifactHolder, artifactBoost = 0): number {
  return clean(sumArtifactEffect(state, e => e.rareWeight) * (1 + artifactBoost));
}

/** 영웅 이상 등급 가중치 증가율 합 — 보유 유물의 증가율 합에 유물 배율(1 + artifactBoost)을 곱한다 */
export function epicWeightOf(state: ArtifactHolder, artifactBoost = 0): number {
  return clean(sumArtifactEffect(state, e => e.epicWeight) * (1 + artifactBoost));
}

/** 일반 등급 가중치 감소율 합 — 보유 유물의 감소율 합에 유물 배율(1 + artifactBoost)을 곱한다 */
export function commonWeightCutOf(state: ArtifactHolder, artifactBoost = 0): number {
  return clean(sumArtifactEffect(state, e => e.commonWeightCut) * (1 + artifactBoost));
}

/** 감소율의 합을 한 번 적용한 배수 (1 − 합). 합이 1 이상이어도 음수가 되지 않도록 0에서 멈춘다 */
export function scaleAfterCuts(cuts: readonly number[]): number {
  return Math.max(0, 1 - cuts.reduce((sum, c) => sum + c, 0));
}

/** 결투 가속 단위에 거는 유물 배수 — 보유 유물의 감소율 합에 유물 배율(1 + artifactBoost)을 곱해 (1 − 합)으로 한 번 적용한다 */
export function duelSpeedupScale(state: ArtifactHolder, artifactBoost = 0): number {
  return scaleAfterCuts([clean(sumArtifactEffect(state, e => e.duelSpeedupCut) * (1 + artifactBoost))]);
}

/** 네임드 토벌 하루 클리어 상한 — 기본 상한에 보유 전설 유물의 가산을 더한다 */
export function namedDailyCap(state: ArtifactHolder): number {
  return bountyDailyCap('named') + ARTIFACTS.reduce((sum, a) =>
    state.artifacts.includes(a.id) ? sum + (a.system?.namedCapBonus ?? 0) : sum, 0);
}

/** 갈래별 하루 클리어 상한 — 일반 의뢰는 유물의 영향을 받지 않는다 */
export function dailyClearCap(state: ArtifactHolder, kind: BountyKind): number {
  return kind === 'named' ? namedDailyCap(state) : bountyDailyCap(kind);
}

/**
 * 네임드 토벌로 받는 골드의 내역 — 원본(base), 보유 전설 유물마다의 감소(mods, 유물 이름), 받는 값(value).
 * 교환 재료 수에는 영향이 없다. 감소가 여럿이면 올림 차이는 마지막 유물의 증감이 맡아 증감의 합이 항상 value - base다.
 */
export function namedRewardStat(state: ArtifactHolder, reward: number): Stat {
  const owned = ARTIFACTS.filter(a => state.artifacts.includes(a.id) && (a.system?.namedRewardCut ?? 0) > 0);
  const cut = owned.reduce((sum, a) => sum + (a.system?.namedRewardCut ?? 0), 0);
  const value = Math.floor(clean(reward * (1 - Math.min(1, cut))));
  const mods: StatMod[] = owned.map(a => ({
    id: `relic-${a.id}`, label: a.name, delta: -Math.round(clean(reward * (a.system?.namedRewardCut ?? 0))),
  }));
  if (mods.length > 0) {
    const rest = mods.slice(0, -1).reduce((sum, mod) => sum + mod.delta, 0);
    mods[mods.length - 1].delta = value - reward - rest;
  }
  return { base: reward, mods, value };
}

/** 네임드 토벌로 받는 골드 — 보유 전설 유물의 보상 감소를 적용한 값 */
export function namedRewardOf(state: ArtifactHolder, reward: number): number {
  return namedRewardStat(state, reward).value;
}
