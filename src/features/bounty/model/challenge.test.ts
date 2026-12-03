import { describe, expect, it } from 'vitest';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { recordDuelFailure, newNamedPity } from '../../../game/rules/pity';
import { selectEncounter } from './challenge';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });
const QUEST = 'pacific-named-megalodon';
const NOW = '2027-01-01T03:00:00Z';

describe('selectEncounter', () => {
  it('해구의 이빨은 레벨이 오를수록 가속 배수를 더 줄인다', () => {
    const scale = (level: number) => selectEncounter(
      seed({ artifacts: ['abyss-angler'], artifactLevels: { 'abyss-angler': level } }), QUEST, NOW)!.speedupScale;
    expect(scale(1)).toBeCloseTo(1 - 0.1 * 1.005, 10);
    expect(scale(3)).toBeCloseTo(1 - 0.15 * 1.015, 10);
    // Lv5는 유물 레벨 합(5) 업적 누적 보너스(+2.5%)가 자동 적용된다: 1 - 0.2 * 1.025 = 0.795
    expect(scale(5)).toBeCloseTo(1 - 0.2 * 1.025, 10);
  });

  it('가속 배수는 유물이 없으면 1이다', () => {
    expect(selectEncounter(seed(), QUEST, NOW)?.speedupScale).toBe(1);
  });

  it('상처가 없으면 결투 체력이 네임드 체력과 같다', () => {
    const e = selectEncounter(seed(), QUEST, NOW)!;
    expect(e.hp).toBe(e.maxHp);
  });

  it('그날 상처가 있으면 결투 체력이 그만큼 줄고 전체 칸은 네임드 체력이다', () => {
    const e = selectEncounter(seed({ namedPity: recordDuelFailure(newNamedPity(), NOW, QUEST, 2) }), QUEST, NOW)!;
    expect(e.hp).toBe(e.maxHp - 2);
  });

  it('고체력 네임드도 다회 실패 누적 시 최저 결투 체력 3까지 내려간다', () => {
    const highQuest = 'northatlantic-named-gloucester-serpent';
    let pity = newNamedPity();
    pity = recordDuelFailure(pity, NOW, highQuest, 5);
    pity = recordDuelFailure(pity, NOW, highQuest, 5);
    pity = recordDuelFailure(pity, NOW, highQuest, 5);
    const e = selectEncounter(seed({ namedPity: pity }), highQuest, NOW)!;
    expect(e.maxHp).toBe(10);
    expect(e.hp).toBe(3);
  });

  it('해구의 이빨이 있으면 가속 배수가 줄어든다', () => {
    expect(selectEncounter(seed({ artifacts: ['abyss-angler'] }), QUEST, NOW)?.speedupScale).toBeCloseTo(1 - 0.1 * 1.005, 10);
  });
});
