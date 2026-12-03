import { describe, expect, it } from 'vitest';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { FISH } from '../../../game/content/fish';
import { ARTIFACTS } from '../../../game/content/artifacts';
import { NAMED } from '../../../game/content/named';
import { DEV_COMMANDS, devAllZoneOptions } from './commands';
import { DEV_PRESETS, STAGE_PRESETS, planPreset } from './presets';

const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });

describe('성장 단계 프리셋 정확 덮어쓰기(하향 포함)', () => {
  it('고스펙 계정에서도 starter-pond·mid-indian-kitchen·late-arctic-icebreaker·all-clear가 정확 스탯으로 덮어쓴다', () => {
    const maxed = seed({ gold: 99_999_999_999, fame: 9_999_999, boat: 10, rod: 120 });

    const starter = DEV_PRESETS.find(p => p.id === 'starter-pond')!;
    expect(starter).toBeDefined();
    const starterPlan = planPreset(starter, { game: maxed });
    if (!starterPlan.ok) throw new Error(starterPlan.blocked);
    expect(starterPlan.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 500, fame: 0, boat: 0, rod: 1 },
    });

    const mid = DEV_PRESETS.find(p => p.id === 'mid-indian-kitchen')!;
    expect(mid).toBeDefined();
    const midPlan = planPreset(mid, { game: maxed });
    if (!midPlan.ok) throw new Error(midPlan.blocked);
    expect(midPlan.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 10_000_000, fame: 7_500, boat: 5, rod: 26 },
    });

    const arctic = DEV_PRESETS.find(p => p.id === 'late-arctic-icebreaker')!;
    expect(arctic).toBeDefined();
    const arcticPlan = planPreset(arctic, { game: maxed });
    if (!arcticPlan.ok) throw new Error(arcticPlan.blocked);
    expect(arcticPlan.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 5_000_000_000, fame: 720_000, boat: 10, rod: 77 },
    });
    expect(arcticPlan.steps).toContainEqual({ kind: 'teleportBase', base: 'nyalesund' });

    const allClear = DEV_PRESETS.find(p => p.id === 'all-clear')!;
    expect(allClear).toBeDefined();
    const allClearPlan = planPreset(allClear, { game: maxed });
    if (!allClearPlan.ok) throw new Error(allClearPlan.blocked);
    expect(allClearPlan.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 10_000_000_000, fame: 4_000_000, boat: 10, rod: 80 },
    });

    expect(STAGE_PRESETS.map(p => p.id)).toEqual([
      'starter-pond',
      'mid-indian-kitchen',
      'late-arctic-icebreaker',
      'all-clear',
    ]);
  });

  it('기존 QA 패키지 프리셋들도 Math.max 없이 정확한 수치로 하향 덮어쓴다', () => {
    const maxed = seed({ gold: 99_999_999_999, fame: 9_999_999, boat: 10, rod: 120 });

    const v020 = planPreset(DEV_PRESETS.find(p => p.id === 'qa-v020-package')!, { game: maxed });
    if (!v020.ok) throw new Error(v020.blocked);
    expect(v020.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 1_000_000_000, fame: 230_000, boat: 9, rod: 65 },
    });

    const south = planPreset(DEV_PRESETS.find(p => p.id === 'qa-southatlantic-package')!, { game: maxed });
    if (!south.ok) throw new Error(south.blocked);
    expect(south.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 500_000_000, fame: 80_000, boat: 8, rod: 55 },
    });

    const cook = planPreset(DEV_PRESETS.find(p => p.id === 'qa-cooking-full')!, { game: maxed });
    if (!cook.ok) throw new Error(cook.blocked);
    expect(cook.steps[0]).toEqual({
      kind: 'debug',
      command: 'stats.set',
      args: { gold: 10_000_000, fame: 7_500, boat: 5, rod: 30 },
    });
  });

  it('commands와 presets 문구가 동적 콘텐츠 길이를 반영하고 items.grant에 비약(luck-small)을 포함한다', () => {
    expect(devAllZoneOptions()[0].label).toBe(`전체 구역 (${FISH.length}종)`);

    const itemsGrant = DEV_COMMANDS.find(c => c.id === 'items.grant')!;
    const itemParam = itemsGrant.params.find(p => p.key === 'itemId')!;
    if (itemParam.kind !== 'select') throw new Error('expected select');
    expect(itemParam.options().some(o => o.value === 'luck-small')).toBe(true);

    const artifactSet = DEV_COMMANDS.find(c => c.id === 'artifact.set')!;
    const artParam = artifactSet.params.find(p => p.key === 'artifact')!;
    if (artParam.kind !== 'select') throw new Error('expected select');
    expect(artParam.options()[0].label).toBe(`전체 유물 (${ARTIFACTS.length}종)`);

    const namedUnlock = DEV_COMMANDS.find(c => c.id === 'named.unlock')!;
    const namedParam = namedUnlock.params.find(p => p.key === 'namedId')!;
    if (namedParam.kind !== 'select') throw new Error('expected select');
    expect(namedParam.options()[0].label).toBe(`전체 네임드 (${NAMED.length}종)`);

    const dexAll = DEV_PRESETS.find(p => p.id === 'qa-dex-complete-all')!;
    expect(dexAll.hint).toContain(`${FISH.length}종`);
    expect(dexAll.hint).toContain(`${NAMED.length}종`);
    expect(dexAll.hint).toContain(`${ARTIFACTS.length}종`);
  });
});
