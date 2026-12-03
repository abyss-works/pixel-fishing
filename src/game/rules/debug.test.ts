// 개발 도구 서버 명령 — debug 액션의 리듀서 몫과 forcePhase 캐치 판정 검증.
import { describe, it, expect } from 'vitest';
import { applyAction, prepareCatchDraw } from './actions';
import type { ActionDeps } from './actions';
import {
  isBigSize, licenseConditions, migrate, newState, zoneDexMissing,
} from './logic';
import { EXHIBIT_SLOTS } from './balance';
import type { GameState } from './logic';
import { DEBUG_COMMAND_IDS, DEBUG_TABLE_COMMANDS, parseFortuneSetArgs } from './debug';
import { ARTIFACT_MAX_LEVEL, artifactById } from '../content/artifacts';
import { artifactLevelOf } from './artifactLevel';
import { FISH, fishById } from '../content/fish';
import { NAMED } from '../content/named';
import { BOAT_SKINS, COSTUMES, HATS, OUTFITS } from '../content/wardrobe';
import { ENERGY_ITEM_IDS, toStoredEnergy } from '../content/cooking';
import { TUTORIAL_IDS } from '../content/tutorials';
import { achievementBonusesOf } from './achievements';
import { bagCapacityOf, createPlayerContext } from './effects';
import { NO_GUILD_EFFECTS } from './guild';
import { duelWoundCapOf, namedPityCeiling, SPECIES_PITY_K } from './pity';
import { powerZones } from './stats';

const deps: ActionDeps = {
  rng: () => 0, today: '2026-10-16', now: '2026-10-16T03:00:00.000Z', newUid: () => 'uid-1',
};
const seed = (over: Partial<GameState> = {}): GameState => ({ ...newState(), ...over });
const debug = (state: GameState, command: string, args?: Record<string, unknown>, over: Partial<ActionDeps> = {}) =>
  applyAction(state, { type: 'debug', command, args }, { ...deps, ...over });

describe('debug 액션 — 공통', () => {
  it('모르는 명령은 bad-request', () => {
    expect(debug(seed(), 'nope')).toEqual({ ok: false, error: 'bad-request' });
  });

  it('모든 명령은 명령 id와 인자를 debug 감사 이벤트로 남긴다', () => {
    const out = debug(seed(), 'bounty.clearTickets');
    if (!out.ok) throw new Error(out.error);
    expect(out.events).toEqual([{ type: 'debug', payload: { command: 'bounty.clearTickets', args: {} } }]);
  });

  it('전용 테이블 명령은 상태를 바꾸지 않는다 — 행은 서버가 이벤트를 보고 쓴다', () => {
    const state = seed();
    for (const command of DEBUG_TABLE_COMMANDS) {
      const out = debug(state, command);
      if (!out.ok) throw new Error(`${command}: ${out.error}`);
      expect(out.state).toBe(state);
    }
    expect(DEBUG_TABLE_COMMANDS.every(c => DEBUG_COMMAND_IDS.includes(c))).toBe(true);
  });
});

describe('stats.set', () => {
  it('준 값만 바꾼다', () => {
    const out = debug(seed({ gold: 1, fame: 2 }), 'stats.set', { fame: 300000, boat: 2 });
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toMatchObject({ gold: 1, fame: 300000, boat: 2 });
  });

  it('0(골드/명성/배)과 1(낚싯대) 포함 하향 절대값 덮어쓰기가 정확히 동작한다', () => {
    const out = debug(
      seed({ gold: 999999, fame: 500000, boat: 9, rod: 65 }),
      'stats.set',
      { gold: 0, fame: 0, boat: 0, rod: 1 },
    );
    if (!out.ok) throw new Error(out.error);
    expect(out.state).toMatchObject({ gold: 0, fame: 0, boat: 0, rod: 1 });
  });

  it('빈 입력·음수·소수 낚싯대·범위 밖 배는 bad-request', () => {
    expect(debug(seed(), 'stats.set', {})).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'stats.set', { gold: -1 })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'stats.set', { rod: 1.5 })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'stats.set', { boat: 99 })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'stats.set', { fame: '많이' })).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('dex.completeZone', () => {
  it('구역 도감을 채워 네임드 라이선스 도감 조건(전설 제외)을 만족시킨다 — 판정 함수와 같은 기준', () => {
    const out = debug(seed(), 'dex.completeZone', { zone: 'madagascar' });
    if (!out.ok) throw new Error(out.error);
    expect(zoneDexMissing(out.state, 'madagascar', ['common', 'rare', 'epic'])).toEqual([]);
    expect(zoneDexMissing(out.state, 'madagascar', ['legendary']).length).toBeGreaterThan(0);
    expect(licenseConditions(out.state, 'madagascar', 'named').find(c => c.key === 'dex')?.ok).toBe(true);
  });

  it('이미 잡은 기록은 건드리지 않고, 새 기록은 첫 조우일을 오늘로 둔다', () => {
    const kept = { count: 7, maxSize: 30, first: '2026-01-01' };
    const out = debug(seed({ dex: { mackerel: { normal: kept } } }), 'dex.completeZone', { zone: 'pacific' });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.dex.mackerel?.normal).toEqual(kept);
    expect(out.state.dex.hairtail?.normal).toEqual({ count: 1, maxSize: null, first: '2026-10-16' });
  });

  it('없는 구역은 bad-request', () => {
    expect(debug(seed(), 'dex.completeZone', { zone: 'atlantis' })).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('dex.fill / dex.reset', () => {
  it('마을 포함 구역과 전체 도감의 일반·돌연변이·대어 크기를 채운다', () => {
    const village = debug(seed(), 'dex.fill', { zone: 'village', form: 'variant', big: true });
    if (!village.ok) throw new Error(village.error);
    const crucian = fishById('crucian')!;
    expect(village.state.dex.crucian?.normal).toBeUndefined();
    expect(village.state.dex.crucian?.variant?.count).toBe(1);
    expect(isBigSize(crucian, village.state.dex.crucian!.variant!.maxSize!)).toBe(true);

    const all = debug(seed(), 'dex.fill', { zone: 'all', form: 'both', big: true });
    if (!all.ok) throw new Error(all.error);
    for (const f of FISH) {
      expect(all.state.dex[f.id]?.normal?.count).toBe(1);
      expect(all.state.dex[f.id]?.variant?.count).toBe(1);
      expect(isBigSize(f, all.state.dex[f.id]!.normal!.maxSize!)).toBe(true);
    }
    expect(all.state.dex.megalodon).toBeUndefined();

    const withNamed = debug(seed(), 'dex.fill', { zone: 'all', form: 'both', big: true, includeNamed: true });
    if (!withNamed.ok) throw new Error(withNamed.error);
    for (const n of NAMED) {
      expect(withNamed.state.dex[n.id]?.normal?.count).toBe(1);
    }
    expect(withNamed.state.clearedNamed).toHaveLength(NAMED.length);

    const northOnly = debug(seed(), 'dex.fill', { zone: 'northatlantic', form: 'normal', includeNamed: true });
    if (!northOnly.ok) throw new Error(northOnly.error);
    expect(northOnly.state.dex['gloucester-serpent']?.normal?.count).toBe(1);
    expect(northOnly.state.dex.guabancex?.normal?.count).toBe(1);
    expect(northOnly.state.dex.megalodon).toBeUndefined();
    expect(northOnly.state.clearedNamed.sort()).toEqual(['northatlantic-named-gloucester-serpent', 'northatlantic-named-guabancex']);
  });

  it('dex.reset은 지정 구역 도감을 비우고 writes.recordsRemoved를 생성하며 조건이 깨진 미수령 claimable 업적을 회수한다', () => {
    const filled = debug(seed({
      clearedNamed: ['pacific-named-megalodon'],
      dex: { megalodon: { normal: { count: 1, maxSize: null, first: '2026-10-16' } } },
    }), 'dex.fill', { zone: 'pacific', form: 'both', includeNamed: true });
    if (!filled.ok) throw new Error(filled.error);
    expect(filled.state.achievements['spot-basic-sea']).toBe('claimable');
    expect(filled.state.achievements['variant-pacific']).toBe('claimable');
    expect(filled.state.achievements['named-megalodon-1']).toBe('claimable');

    const resetOnlyFish = debug({ ...filled.state, achievements: { ...filled.state.achievements, 'spot-basic-sea': 'claimed' } },
      'dex.reset', { zone: 'pacific', includeNamed: false });
    if (!resetOnlyFish.ok) throw new Error(resetOnlyFish.error);
    expect(resetOnlyFish.state.dex.mackerel).toBeUndefined();
    expect(resetOnlyFish.state.dex.megalodon).toBeDefined();
    expect(resetOnlyFish.state.clearedNamed).toEqual(['pacific-named-megalodon']);
    expect(resetOnlyFish.writes.recordsRemoved?.some(r => r.fishId === 'mackerel')).toBe(true);
    expect(resetOnlyFish.state.achievements['variant-pacific']).toBeUndefined();
    expect(resetOnlyFish.state.achievements['spot-basic-sea']).toBe('claimed');
    expect(resetOnlyFish.state.achievements['named-megalodon-1']).toBe('claimable');

    const resetAll = debug(filled.state, 'dex.reset', { zone: 'pacific', includeNamed: true });
    if (!resetAll.ok) throw new Error(resetAll.error);
    expect(resetAll.state.dex.megalodon).toBeUndefined();
    expect(resetAll.state.clearedNamed).toEqual([]);
    expect(resetAll.state.achievements['named-megalodon-1']).toBeUndefined();
  });
});

describe('named.unlock / named.reset', () => {
  it('네임드 도감과 토벌 기록(clearedNamed)을 함께 열고 지운다', () => {
    const unlocked = debug(seed(), 'named.unlock', { namedId: 'all' });
    if (!unlocked.ok) throw new Error(unlocked.error);
    for (const n of NAMED) {
      expect(unlocked.state.dex[n.id]?.normal?.count).toBe(1);
    }
    expect(unlocked.state.clearedNamed).toHaveLength(NAMED.length);
    expect(unlocked.state.achievements['named-all']).toBe('claimable');

    const resetOne = debug(unlocked.state, 'named.reset', { namedId: 'guabancex' });
    if (!resetOne.ok) throw new Error(resetOne.error);
    expect(resetOne.state.dex.guabancex).toBeUndefined();
    expect(resetOne.state.clearedNamed).not.toContain('northatlantic-named-guabancex');
    expect(resetOne.writes.recordsRemoved).toEqual([{ fishId: 'guabancex', form: 'normal' }]);
    expect(resetOne.state.achievements['named-all']).toBeUndefined();

    expect(debug(seed(), 'named.unlock', { namedId: 'megalodon', consumeDailyCap: true }).ok).toBe(true);
    expect(debug(seed(), 'named.unlock', { namedId: 'megalodon', consumeDailyCap: 'yes' })).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('items.grant / cooking.finish / artifact.set / hat.set', () => {
  it('기운(화면 단위→저장 단위), 요리, 유물 재료를 지급한다', () => {
    const e = debug(seed(), 'items.grant', { itemId: ENERGY_ITEM_IDS.common, count: 600 });
    if (!e.ok) throw new Error(e.error);
    expect(e.state.items[ENERGY_ITEM_IDS.common]).toBe(toStoredEnergy(600));

    const r = debug(e.state, 'items.grant', { itemId: 'cook-bait-night', count: 3 });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.items['cook-bait-night']).toBe(3);

    const p = debug(r.state, 'items.grant', { itemId: 'luck-small', count: 2 });
    if (!p.ok) throw new Error(p.error);
    expect(p.state.items['luck-small']).toBe(2);

    expect(debug(seed(), 'items.grant', { itemId: 'nope', count: 1 })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('cooking.finish는 진행 중인 조리와 대기열 전체를 즉시 완료해 보관함으로 옮긴다', () => {
    const cookingState = seed({
      cooking: { id: 'c1', recipe: 'cook-lunch-rare', count: 2, bonus: [true, false], startedAt: '2026-10-16T03:00:00.000Z' },
      cookingQueue: [{ id: 'q1', recipe: 'cook-lunch-mutation', count: 2, bonus: [false, true] }],
    });
    const out = debug(cookingState, 'cooking.finish', {});
    if (!out.ok) throw new Error(out.error);
    expect(out.state.cooking).toBeNull();
    expect(out.state.cookingQueue).toEqual([]);
    expect(out.state.items['cook-lunch-rare']).toBe(3);
    expect(out.state.items['cook-lunch-mutation']).toBe(3);
  });

  it('artifact.set은 보유·레벨(0=회수, 1..5=레벨)을 설정하고 전설 유물은 레벨 맵에 남기지 않는다', () => {
    const all = debug(seed(), 'artifact.set', { artifact: 'all', level: 5 });
    if (!all.ok) throw new Error(all.error);
    expect(all.state.artifacts).toHaveLength(10);
    expect(all.state.artifactLevels?.['wreck-compass']).toBe(5);
    expect(all.state.artifactLevels?.['mami-wata-mirror']).toBeUndefined();
    expect(artifactLevelOf(all.state, 'mami-wata-mirror')).toBe(ARTIFACT_MAX_LEVEL);
    expect(artifactLevelOf(all.state, 'sargasso-net')).toBe(ARTIFACT_MAX_LEVEL);

    const removed = debug(all.state, 'artifact.set', { artifact: 'wreck-compass', level: 0 });
    if (!removed.ok) throw new Error(removed.error);
    expect(removed.state.artifacts).not.toContain('wreck-compass');
    expect(removed.state.artifactLevels?.['wreck-compass']).toBeUndefined();
    expect(removed.state.achievements['artifact-all']).toBeUndefined();
  });

  it('hat.set은 모자를 해금/회수하고 회수 시 착용 중인 모자도 벗긴다', () => {
    const unlocked = debug(seed(), 'hat.set', { hat: 'all', owned: true });
    if (!unlocked.ok) throw new Error(unlocked.error);
    expect(unlocked.state.hats).toHaveLength(HATS.length);

    const worn = { ...unlocked.state, look: { ...unlocked.state.look, hat: 'cap-red' } };
    const removed = debug(worn, 'hat.set', { hat: 'cap-red', owned: false });
    if (!removed.ok) throw new Error(removed.error);
    expect(removed.state.hats).not.toContain('cap-red');
    expect(removed.state.look.hat).toBeNull();
  });
});

describe('achievement.setCounter / resetCounters / evaluate & bag.spawn & snapshot.restore', () => {
  it('카운터를 설정하면 누적 보너스가 즉시 반영되고 resetCounters로 초기화한다', () => {
    const set = debug(seed({ achievements: { 'spot-basic-sea': 'claimable' } }), 'achievement.setCounter', { key: 'sell.gold', value: 1_000_000_000 });
    if (!set.ok) throw new Error(set.error);
    expect(set.state.achievementCounters['sell.gold']).toBe(1_000_000_000);
    expect(achievementBonusesOf(set.state).sellBonus).toBeGreaterThan(0);

    const reset = debug(set.state, 'achievement.resetCounters', { resetAchievements: true });
    if (!reset.ok) throw new Error(reset.error);
    expect(reset.state.achievementCounters).toEqual({});
    expect(reset.state.achievements).toEqual({});
    const filledSea = debug(seed(), 'dex.fill', { zone: 'pacific', form: 'normal' });
    if (!filledSea.ok) throw new Error(filledSea.error);
    expect(filledSea.state.achievements['spot-basic-sea']).toBe('claimable');
    const resetWithDex = debug(filledSea.state, 'achievement.resetCounters', { resetAchievements: true });
    if (!resetWithDex.ok) throw new Error(resetWithDex.error);
    expect(resetWithDex.state.achievements).toEqual({});
    expect(resetWithDex.events.some(e => e.type === 'unlockAchievement')).toBe(false);
  });

  it('achievement.evaluate로 특정 업적 상태 지정 및 재평가가 동작한다', () => {
    const s = debug(seed(), 'achievement.evaluate', { id: 'spot-basic-sea', status: 'claimed' });
    if (!s.ok) throw new Error(s.error);
    expect(s.state.achievements['spot-basic-sea']).toBe('claimed');
  });

  it('achievement.evaluate reset은 도감 조건이 채워져 있어도 같은 턴에 다시 claimable로 덮어쓰지 않는다', () => {
    const filled = debug(seed(), 'dex.fill', { zone: 'pacific', form: 'normal' });
    if (!filled.ok) throw new Error(filled.error);
    expect(filled.state.achievements['spot-basic-sea']).toBe('claimable');
    expect(filled.state.achievements['spot-full-sea']).toBe('claimable');

    const resetOne = debug(filled.state, 'achievement.evaluate', { id: 'spot-basic-sea', status: 'reset' });
    if (!resetOne.ok) throw new Error(resetOne.error);
    expect(resetOne.state.achievements['spot-basic-sea']).toBeUndefined();
    expect(resetOne.state.achievements['spot-full-sea']).toBe('claimable');
    expect(resetOne.events.some(e => e.type === 'unlockAchievement')).toBe(false);

    const resetAll = debug(filled.state, 'achievement.evaluate', { id: 'all', status: 'reset' });
    if (!resetAll.ok) throw new Error(resetAll.error);
    expect(resetAll.state.achievements).toEqual({});
    expect(resetAll.events.some(e => e.type === 'unlockAchievement')).toBe(false);
  });

  it('bag.spawn은 지정 어종·폼·대어 크기 개체를 가방에 추가한다', () => {
    let n = 0;
    const out = debug(seed(), 'bag.spawn', { fishId: 'vanishingpoint', form: 'variant', big: true, count: 2 }, { newUid: () => `sp-${++n}` });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.bag).toHaveLength(2);
    expect(out.state.bag[0]).toMatchObject({ uid: 'sp-1', fishId: 'vanishingpoint', form: 'variant' });
    expect(isBigSize(fishById('vanishingpoint')!, out.state.bag[0].size!)).toBe(true);
  });

  it('snapshot.restore는 스냅샷으로 상태를 복원하고 빠진 도감을 recordsRemoved로 표시하며 감사 이벤트는 요약만 남긴다', () => {
    const uid1 = '00000000-0000-4000-8000-000000000001';
    const uid2 = '00000000-0000-4000-8000-000000000002';
    const prev = seed({
      gold: 999,
      dex: { crucian: { normal: { count: 2, maxSize: 20, first: '2026-10-01' } } },
      clearedNamed: ['pacific-named-megalodon'],
      achievementCounters: { 'sell.gold': 500 },
    });
    const snap = seed({
      gold: 10,
      bag: [{ uid: uid1, fishId: 'carp', form: 'normal', size: 20, caughtAt: null, spot: null, judgment: null, locked: false }],
      exhibit: [{ uid: uid2, fishId: 'carp', form: 'variant', size: 22, caughtAt: null, spot: null, judgment: null, locked: true }],
      dex: { carp: { normal: { count: 1, maxSize: 30, first: '2026-10-02' } } },
      clearedNamed: ['seasia-named-leviathan'],
      achievementCounters: { 'catch.auto': 3 },
    });
    const out = debug(prev, 'snapshot.restore', { snapshot: snap });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(10);
    expect(out.state.dex.crucian).toBeUndefined();
    expect(out.state.dex.carp?.normal?.count).toBe(1);
    expect(out.state.clearedNamed).toEqual(['seasia-named-leviathan']);
    expect(out.state.achievementCounters).toEqual({ 'catch.auto': 3 });
    expect(out.writes.recordsRemoved).toEqual([{ fishId: 'crucian', form: 'normal' }]);
    expect(out.events[0]).toEqual({
      type: 'debug', payload: { command: 'snapshot.restore', bagCount: 1, exhibitCount: 1, dexCount: 1 },
    });
  });

  it('snapshot.restore는 비-UUID uid, 중복 uid, 비정상 스칼라, 과대 배열을 bad-request로 거부한다', () => {
    const validUid = '00000000-0000-4000-8000-000000000001';
    const makeInst = (uid: string) => ({
      uid, fishId: 'carp', form: 'normal' as const, size: 20, caughtAt: null, spot: null, judgment: null, locked: false,
    });
    // 비-UUID uid (가방 / 전시대)
    expect(debug(seed(), 'snapshot.restore', { snapshot: { bag: [makeInst('not-a-uuid')] } }))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'snapshot.restore', { snapshot: { exhibit: [null, makeInst('short')] } }))
      .toEqual({ ok: false, error: 'bad-request' });
    // 중복 uid (가방 내 중복, 가방-전시대 간 대소문자 무시 중복)
    expect(debug(seed(), 'snapshot.restore', { snapshot: { bag: [makeInst(validUid), makeInst(validUid)] } }))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'snapshot.restore', {
      snapshot: { bag: [makeInst(validUid)], exhibit: [makeInst(validUid.toUpperCase())] },
    })).toEqual({ ok: false, error: 'bad-request' });
    // 비정상 스칼라
    for (const bad of [
      { gold: Number.NaN },
      { gold: -1 },
      { gold: 1.5 },
      { fame: Number.POSITIVE_INFINITY },
      { fame: -10 },
      { boat: -1 },
      { boat: 99 },
      { rod: 0 },
      { rod: 2.5 },
      { gold: '100' },
    ]) {
      expect(debug(seed(), 'snapshot.restore', { snapshot: bad })).toEqual({ ok: false, error: 'bad-request' });
    }
    // 과대 배열 (10,000 초과)
    const over = Array.from({ length: 10_001 }, () => null);
    expect(debug(seed(), 'snapshot.restore', { snapshot: { exhibit: over } }))
      .toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'snapshot.restore', { snapshot: { bag: over } }))
      .toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('bounty.grantMaterial', () => {
  it('고른 유물의 교환 재료를 1개 준다', () => {
    const out = debug(seed(), 'bounty.grantMaterial', { artifact: 'wreck-compass' });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.items[artifactById('wreck-compass')!.materialId]).toBe(1);
  });

  it('같은 구역의 두 번째 유물(바깥섬의 봉돌) 재료도 받을 수 있다', () => {
    const out = debug(seed(), 'bounty.grantMaterial', { artifact: 'outer-isle-sinker' });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.items[artifactById('outer-isle-sinker')!.materialId]).toBe(1);
    expect(Object.keys(out.state.items)).toHaveLength(1);
  });

  it('고른 개수만큼 주고 이미 가진 재료에 더한다', () => {
    const out = debug(seed({ items: { 'mat-wreck-compass': 2 } }), 'bounty.grantMaterial', { artifact: 'wreck-compass', count: 5 });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.items[artifactById('wreck-compass')!.materialId]).toBe(7);
  });

  it.each([0, -1, 1.5, '3', null])('개수가 양의 정수가 아니면(%s) bad-request', count => {
    expect(debug(seed(), 'bounty.grantMaterial', { artifact: 'wreck-compass', count })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('bounty.resetToday는 kind(all|general|named)만 허용하고 잘못된 kind는 bad-request를 반환한다', () => {
    for (const kind of [undefined, 'all', 'general', 'named']) {
      expect(debug(seed(), 'bounty.resetToday', kind === undefined ? {} : { kind }).ok).toBe(true);
    }
    expect(debug(seed(), 'bounty.resetToday', { kind: 'invalid' })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('debugBatch는 여러 명령을 순서대로 원자 적용하고 중간 실패 시 전체를 거부한다', () => {
    const out = applyAction(seed(), {
      type: 'debugBatch',
      steps: [
        { command: 'stats.set', args: { gold: 5000, boat: 9, rod: 65 } },
        { command: 'dex.fill', args: { zone: 'northatlantic', form: 'both', big: true, includeNamed: true } },
        { command: 'artifact.set', args: { artifact: 'all', level: 5 } },
      ],
    }, deps);
    if (!out.ok) throw new Error(out.error);
    expect(out.state.gold).toBe(5000);
    expect(out.state.dex.guabancex?.normal?.count).toBe(1);
    expect(out.state.artifacts).toHaveLength(10);
    expect(out.events.filter(e => e.type === 'debug')).toHaveLength(3);

    const failed = applyAction(seed({ gold: 10 }), {
      type: 'debugBatch',
      steps: [
        { command: 'stats.set', args: { gold: 999 } },
        { command: 'stats.set', args: { boat: 999 } },
      ],
    }, deps);
    expect(failed).toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('catch forcePhase (요청 단위 낮/밤 강제 전환)', () => {
  const dayISO = '2026-10-16T03:25:00.000Z';   // 분 25 = 낮
  const nightISO = '2026-10-16T03:55:00.000Z'; // 분 55 = 밤

  it('수동·방치(auto) 모두 forcePhase를 따라 시간대 풀을 전환한다', () => {
    const s = seed({ boat: 9, rod: 65 });
    const pz = powerZones(s, 'bermuda');
    for (const j of ['normal', 'auto'] as const) {
      expect(prepareCatchDraw(s, j, dayISO, pz, 'night').phaseOpts.phase).toBe('night');
      expect(prepareCatchDraw(s, j, nightISO, pz, 'day').phaseOpts.phase).toBe('day');
    }
  });

  it('낮 시각에 forcePhase=night로 방치 캐치 시 밤 전용 어종을 뽑을 수 있다', () => {
    // 버뮤다 삼각지대(bermuda)의 밤 전용 어종 포함 추첨 확인 (rng=0.999로 풀 뒤쪽 밤 어종 유도)
    const s = seed({ boat: 9, rod: 65 });
    const out = applyAction(s, { type: 'catch', spot: 'bermuda', judgment: 'auto', forcePhase: 'night' }, {
      ...deps,
      now: dayISO,
      rng: () => 0.999999,
    });
    if (!out.ok) throw new Error(out.error);
    expect(out.result.type).toBe('catch');
    if (out.result.type === 'catch') {
      expect(fishById(out.result.fishId)?.night).toBe(true);
    }
  });
});

describe('외형·코스튬·배 스킨·look 설정 (outfit.set / costume.set / boatSkin.set / look.set)', () => {
  it('outfit.set은 구매 의상을 해금·착용·회수하고 회수 시 착용 중이면 base로 복귀한다', () => {
    const all = debug(seed(), 'outfit.set', { id: 'all', owned: true });
    if (!all.ok) throw new Error(all.error);
    expect(all.state.outfits).toHaveLength(OUTFITS.filter(o => o.id !== 'base').length);
    expect(all.state.outfits).not.toContain('base');

    const worn = debug(seed(), 'outfit.set', { id: 'raincoat', owned: true, wear: true });
    if (!worn.ok) throw new Error(worn.error);
    expect(worn.state.outfits).toContain('raincoat');
    expect(worn.state.look.outfit).toBe('raincoat');

    const revoked = debug(worn.state, 'outfit.set', { id: 'raincoat', owned: false });
    if (!revoked.ok) throw new Error(revoked.error);
    expect(revoked.state.outfits).not.toContain('raincoat');
    expect(revoked.state.look.outfit).toBe('base');

    expect(debug(seed(), 'outfit.set', { id: 'unknown', owned: true })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('costume.set은 코스튬을 해금·착용·해제·회수한다', () => {
    const all = debug(seed(), 'costume.set', { id: 'all', owned: true });
    if (!all.ok) throw new Error(all.error);
    expect(all.state.costumes).toHaveLength(COSTUMES.length);

    const worn = debug(seed(), 'costume.set', { id: 'snowman', owned: true, wear: true });
    if (!worn.ok) throw new Error(worn.error);
    expect(worn.state.costumes).toContain('snowman');
    expect(worn.state.look.costume).toBe('snowman');

    const unequipped = debug(worn.state, 'costume.set', { id: 'snowman', owned: true, wear: false });
    if (!unequipped.ok) throw new Error(unequipped.error);
    expect(unequipped.state.costumes).toContain('snowman');
    expect(unequipped.state.look.costume).toBeNull();

    const revoked = debug(worn.state, 'costume.set', { id: 'snowman', owned: false });
    if (!revoked.ok) throw new Error(revoked.error);
    expect(revoked.state.costumes).not.toContain('snowman');
    expect(revoked.state.look.costume).toBeNull();
  });

  it('boatSkin.set은 배 스킨을 해금·착용·회수하며 착용 시 배 0단계면 1단계로 올린다', () => {
    const worn = debug(seed({ boat: 0 }), 'boatSkin.set', { id: 'angler-raft', owned: true, wear: true });
    if (!worn.ok) throw new Error(worn.error);
    expect(worn.state.boatSkins).toEqual(BOAT_SKINS.map(s => s.id));
    expect(worn.state.boat).toBe(1);
    expect(worn.state.look.boatSkin).toBe('angler-raft');

    const revoked = debug(worn.state, 'boatSkin.set', { id: 'angler-raft', owned: false });
    if (!revoked.ok) throw new Error(revoked.error);
    expect(revoked.state.boatSkins).toEqual([]);
    expect(revoked.state.look.boatSkin).toBeNull();
  });

  it('look.set은 유효한 팔레트와 보유 외형만 반영하고 미보유·잘못된 값은 거부한다', () => {
    const base = seed({
      boat: 1,
      hats: ['cap-red'],
      outfits: ['uniform'],
      costumes: ['snowman'],
      boatSkins: ['angler-raft'],
    });
    const out = debug(base, 'look.set', {
      shirt: 3,
      pants: 2,
      hat: 'cap-red',
      outfit: 'uniform',
      costume: 'snowman',
      boatSkin: 'angler-raft',
    });
    if (!out.ok) throw new Error(out.error);
    expect(out.state.look).toEqual({
      shirt: 3,
      pants: 2,
      hat: 'cap-red',
      outfit: 'uniform',
      costume: 'snowman',
      boatSkin: 'angler-raft',
    });

    expect(debug(seed(), 'look.set', {})).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'look.set', { shirt: 999 })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'look.set', { hat: 'cap-red' })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'look.set', { outfit: 'uniform' })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed(), 'look.set', { costume: 'snowman' })).toEqual({ ok: false, error: 'bad-request' });
    expect(debug(seed({ boat: 0, boatSkins: ['angler-raft'] }), 'look.set', { boatSkin: 'angler-raft' }))
      .toEqual({ ok: false, error: 'bad-request' });
  });
});

describe('버프·조리·슬롯·환불·운세 (potion.set / cooking.set / slots.set / baitRefund.set / fortune.set)', () => {
  it('potion.set은 유효한 비약의 오늘 활성 상태를 켜고 끈다', () => {
    const on = debug(seed(), 'potion.set', { id: 'luck-small', active: true });
    if (!on.ok) throw new Error(on.error);
    expect(on.state.potions['luck-small']).toBe('2026-10-16');

    const off = debug(on.state, 'potion.set', { id: 'luck-small', active: false });
    if (!off.ok) throw new Error(off.error);
    expect(off.state.potions['luck-small']).toBeUndefined();

    expect(debug(seed(), 'potion.set', { id: 'nope', active: true })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('cooking.set은 finishAll, almostDoneSec, clearQueue를 처리한다', () => {
    const cookingState = seed({
      cooking: { id: 'c1', recipe: 'cook-lunch-rare', count: 2, bonus: [false, false], startedAt: '2026-10-16T03:00:00.000Z' },
      cookingQueue: [{ id: 'q1', recipe: 'cook-lunch-mutation', count: 1, bonus: [false] }],
    });

    const cleared = debug(cookingState, 'cooking.set', { clearQueue: true });
    if (!cleared.ok) throw new Error(cleared.error);
    expect(cleared.state.cooking).not.toBeNull();
    expect(cleared.state.cookingQueue).toEqual([]);

    // cook-lunch-rare 2개 = 6분(360,000ms), almostDoneSec: 5 → startedAt = now - 355,000ms
    const almost = debug(cookingState, 'cooking.set', { almostDoneSec: 5 });
    if (!almost.ok) throw new Error(almost.error);
    expect(Date.parse(almost.state.cooking!.startedAt)).toBe(Date.parse(deps.now) - (360_000 - 5_000));

    const done = debug(cookingState, 'cooking.set', { finishAll: true });
    if (!done.ok) throw new Error(done.error);
    expect(done.state.cooking).toBeNull();
    expect(done.state.cookingQueue).toEqual([]);
    expect(done.state.items['cook-lunch-rare']).toBe(2);
    expect(done.state.items['cook-lunch-mutation']).toBe(1);
  });

  it('slots.set은 지정 슬롯 장착·해제·남은 시간 시프트와 전체 해제를 처리한다', () => {
    const equipped = debug(seed(), 'slots.set', { slot: 'lunch', itemId: 'cook-lunch-bite', remainingSec: 90 });
    if (!equipped.ok) throw new Error(equipped.error);
    expect(equipped.state.slots.lunch).toEqual({
      id: 'cook-lunch-bite',
      endsAt: new Date(Date.parse(deps.now) + 90_000).toISOString(),
    });

    const bait2 = debug(equipped.state, 'slots.set', { slot: 'bait2', itemId: 'cook-bait-night' });
    if (!bait2.ok) throw new Error(bait2.error);
    expect(bait2.state.slots.bait2?.id).toBe('cook-bait-night');

    const shifted = debug(bait2.state, 'slots.set', { slot: 'all', remainingSec: 15 });
    if (!shifted.ok) throw new Error(shifted.error);
    const expectedEnd = new Date(Date.parse(deps.now) + 15_000).toISOString();
    expect(shifted.state.slots.lunch?.endsAt).toBe(expectedEnd);
    expect(shifted.state.slots.bait2?.endsAt).toBe(expectedEnd);

    const cleared = debug(shifted.state, 'slots.set', { slot: 'all', itemId: null });
    if (!cleared.ok) throw new Error(cleared.error);
    expect(cleared.state.slots).toEqual({ lunch: null, bait: null });

    expect(debug(seed(), 'slots.set', { slot: 'lunch', itemId: 'cook-bait-night' })).toEqual({ ok: false, error: 'bad-request' });
  });

  it('baitRefund.set은 샘플 환불 영수증을 켜고 끄며 migrate에서도 유지된다', () => {
    const on = debug(seed(), 'baitRefund.set', { active: true });
    if (!on.ok) throw new Error(on.error);
    expect(on.state.baitRefund).not.toBeNull();
    expect(on.state.baitRefund!.gold).toBe(12500);
    expect(migrate(on.state).baitRefund).toEqual(on.state.baitRefund);

    const off = debug(on.state, 'baitRefund.set', { active: false });
    if (!off.ok) throw new Error(off.error);
    expect(off.state.baitRefund).toBeNull();
  });

  it('fortune.set은 reduceDebug와 debugBatch에서 동작하고 3등급 index 규칙을 지킨다', () => {
    const set = debug(seed(), 'fortune.set', { kind: 'energy', index: 3, score: 92 });
    if (!set.ok) throw new Error(set.error);
    expect(set.state.fortune).toEqual({ day: '2026-10-16', kind: 'energy', index: 3, score: 92 });

    const tier3 = debug(seed(), 'fortune.set', { kind: 'golden-scale' });
    if (!tier3.ok) throw new Error(tier3.error);
    expect(tier3.state.fortune?.kind).toBe('golden-scale');
    expect(tier3.state.fortune?.index).toBe(5);
    expect(parseFortuneSetArgs({ kind: 'golden-scale', index: 3 })).toBeNull();
    expect(debug(seed(), 'fortune.set', { kind: 'golden-scale', index: 3 })).toEqual({ ok: false, error: 'bad-request' });

    const batch = applyAction(seed(), {
      type: 'debugBatch',
      steps: [
        { command: 'stats.set', args: { gold: 100 } },
        { command: 'fortune.set', args: { kind: 'mirage' } },
      ],
    }, deps);
    if (!batch.ok) throw new Error(batch.error);
    expect(batch.state.gold).toBe(100);
    expect(batch.state.fortune?.kind).toBe('mirage');
    expect(batch.state.fortune?.index).toBe(5);
  });
});

describe('천장·온보딩·가방·전시대 (pity / namedPity / firstCatch / tutorial / coupons / bag / exhibit)', () => {
  it('pity.set은 almost(1.59), ready(1.62), reset을 단일 어종 및 전체에 적용한다', () => {
    const almost = debug(seed(), 'pity.set', { fishId: 'crucian', mode: 'almost' });
    if (!almost.ok) throw new Error(almost.error);
    expect(almost.state.pity.crucian).toBe(1.59);
    expect(almost.state.pity.crucian).toBeLessThan(SPECIES_PITY_K);

    const ready = debug(almost.state, 'pity.set', { fishId: 'crucian', mode: 'ready' });
    if (!ready.ok) throw new Error(ready.error);
    expect(ready.state.pity.crucian).toBe(1.62);
    expect(ready.state.pity.crucian).toBeGreaterThan(SPECIES_PITY_K);

    const allReady = debug(seed(), 'pity.set', { fishId: 'all', mode: 'ready' });
    if (!allReady.ok) throw new Error(allReady.error);
    expect(Object.keys(allReady.state.pity)).toHaveLength(FISH.length);

    const resetOne = debug(allReady.state, 'pity.set', { fishId: 'crucian', mode: 'reset' });
    if (!resetOne.ok) throw new Error(resetOne.error);
    expect(resetOne.state.pity.crucian).toBeUndefined();

    const resetAll = debug(allReady.state, 'pity.set', { fishId: 'all', mode: 'reset' });
    if (!resetAll.ok) throw new Error(resetAll.error);
    expect(resetAll.state.pity).toEqual({});
  });

  it('namedPity.set은 구역별 상처 상한(체력-3), 실패(0..2), 천장 직전, 전체 초기화를 적용한다', () => {
    const pacific = debug(seed(), 'namedPity.set', {
      questId: 'pacific-named-megalodon',
      wounds: 9,
      fails: 5,
      missesMode: 'almostCeiling',
    });
    if (!pacific.ok) throw new Error(pacific.error);
    expect(pacific.state.namedPity.day).toBe('2026-10-16');
    expect(pacific.state.namedPity.fails).toBe(2);
    expect(pacific.state.namedPity.wounds['pacific-named-megalodon']).toBe(2);
    expect(pacific.state.namedPity.misses).toBe(namedPityCeiling(2) - 1);

    const seasia = debug(pacific.state, 'namedPity.set', {
      questId: 'seasia-named-leviathan',
      wounds: 5,
    });
    if (!seasia.ok) throw new Error(seasia.error);
    expect(seasia.state.namedPity.wounds['seasia-named-leviathan']).toBe(3);

    const northExact = debug(seasia.state, 'namedPity.set', {
      questId: 'northatlantic-named-guabancex',
      wounds: 7,
    });
    if (!northExact.ok) throw new Error(northExact.error);
    expect(northExact.state.namedPity.wounds['northatlantic-named-guabancex']).toBe(7);

    const northClamped = debug(northExact.state, 'namedPity.set', {
      questId: 'northatlantic-named-guabancex',
      wounds: 9,
    });
    if (!northClamped.ok) throw new Error(northClamped.error);
    expect(northClamped.state.namedPity.wounds['northatlantic-named-guabancex']).toBe(7);

    const arcticExact = debug(northClamped.state, 'namedPity.set', {
      questId: 'arctic-named-kalupiruk',
      wounds: 8,
    });
    if (!arcticExact.ok) throw new Error(arcticExact.error);
    expect(arcticExact.state.namedPity.wounds['arctic-named-kalupiruk']).toBe(8);

    const arcticClamped = debug(arcticExact.state, 'namedPity.set', {
      questId: 'arctic-named-kalupiruk',
      wounds: 10,
    });
    if (!arcticClamped.ok) throw new Error(arcticClamped.error);
    expect(arcticClamped.state.namedPity.wounds['arctic-named-kalupiruk']).toBe(8);

    expect(duelWoundCapOf('pacific-easy-common')).toBe(0);
    expect(debug(arcticClamped.state, 'namedPity.set', {
      questId: 'pacific-easy-common',
      wounds: 2,
    })).toEqual({ ok: false, error: 'bad-request' });

    const cleared = debug(arcticClamped.state, 'namedPity.set', { resetAll: true });
    if (!cleared.ok) throw new Error(cleared.error);
    expect(cleared.state.namedPity).toEqual({ day: '', misses: 0, fails: 0, wounds: {} });
  });

  it('namedPity.set은 wounds나 fails가 생략되면 오늘 기존 값을 보존하고 다른 날이면 0에서 시작한다', () => {
    const withWound = debug(seed(), 'namedPity.set', {
      questId: 'northatlantic-named-guabancex',
      wounds: 6,
    });
    if (!withWound.ok) throw new Error(withWound.error);
    expect(withWound.state.namedPity.wounds['northatlantic-named-guabancex']).toBe(6);
    expect(withWound.state.namedPity.fails).toBe(0);

    const failsOnly = debug(withWound.state, 'namedPity.set', {
      questId: 'northatlantic-named-guabancex',
      wounds: undefined,
      fails: 2,
    });
    if (!failsOnly.ok) throw new Error(failsOnly.error);
    expect(failsOnly.state.namedPity.wounds['northatlantic-named-guabancex']).toBe(6);
    expect(failsOnly.state.namedPity.fails).toBe(2);

    const woundsOnly = debug(failsOnly.state, 'namedPity.set', {
      questId: 'northatlantic-named-guabancex',
      wounds: 5,
      fails: undefined,
    });
    if (!woundsOnly.ok) throw new Error(woundsOnly.error);
    expect(woundsOnly.state.namedPity.wounds['northatlantic-named-guabancex']).toBe(5);
    expect(woundsOnly.state.namedPity.fails).toBe(2);

    const stale = seed({
      namedPity: {
        day: '2026-10-15',
        misses: 10,
        fails: 1,
        wounds: { 'northatlantic-named-guabancex': 6 },
      },
    });
    const nextDay = debug(stale, 'namedPity.set', { fails: 2 });
    if (!nextDay.ok) throw new Error(nextDay.error);
    expect(nextDay.state.namedPity).toEqual({ day: '2026-10-16', misses: 0, fails: 2, wounds: {} });
  });

  it('firstCatch.set은 첫 경험 보장을 초기화하거나 비활성화한다', () => {
    const off = debug(seed(), 'firstCatch.set', { reset: false });
    if (!off.ok) throw new Error(off.error);
    expect(off.state.firstCatch.pond.active).toBe(false);
    expect(off.state.firstCatch.river.active).toBe(false);

    const on = debug(off.state, 'firstCatch.set', { reset: true });
    if (!on.ok) throw new Error(on.error);
    expect(on.state.firstCatch).toEqual(newState().firstCatch);
  });

  it('tutorial.set과 coupons.clearStatic은 튜토리얼 본 목록과 정적 쿠폰을 갱신한다', () => {
    const allSeen = debug(seed(), 'tutorial.set', { id: 'all', seen: true });
    if (!allSeen.ok) throw new Error(allSeen.error);
    expect(allSeen.state.tutorials).toEqual([...TUTORIAL_IDS]);

    const unseen = debug(allSeen.state, 'tutorial.set', { id: 'sea', seen: false });
    if (!unseen.ok) throw new Error(unseen.error);
    expect(unseen.state.tutorials).not.toContain('sea');

    const clearedCoupons = debug(seed({ coupons: ['WELCOME', 'TEST'] }), 'coupons.clearStatic', {});
    if (!clearedCoupons.ok) throw new Error(clearedCoupons.error);
    expect(clearedCoupons.state.coupons).toEqual([]);
  });

  it('bag.clear와 bag.fillBoundary는 가방 상한 경계와 잠금 개체를 정확히 다룬다', () => {
    let seq = 0;
    const base = seed({ boat: 0 });
    const cap = bagCapacityOf(
      createPlayerContext({ state: base, guild: NO_GUILD_EFFECTS, now: deps.now, achievements: achievementBonusesOf(base) }),
      0,
    ).value;

    const almost = debug(base, 'bag.fillBoundary', { mode: 'almostFull', spotId: 'pond' }, { newUid: () => `b-${++seq}` });
    if (!almost.ok) throw new Error(almost.error);
    expect(almost.state.bag).toHaveLength(cap - 1);
    expect(almost.state.bag.every(i => i.spot === 'pond' && !i.locked)).toBe(true);

    const lockedFull = debug(almost.state, 'bag.fillBoundary', { mode: 'lockedFull', spotId: 'pond' }, { newUid: () => `b-${++seq}` });
    if (!lockedFull.ok) throw new Error(lockedFull.error);
    expect(lockedFull.state.bag).toHaveLength(cap);
    expect(lockedFull.state.bag.every(i => i.locked)).toBe(true);

    const clearUnlocked = debug(lockedFull.state, 'bag.clear', { includeLocked: false });
    if (!clearUnlocked.ok) throw new Error(clearUnlocked.error);
    expect(clearUnlocked.state.bag).toHaveLength(cap);

    const clearAll = debug(lockedFull.state, 'bag.clear', { includeLocked: true });
    if (!clearAll.ok) throw new Error(clearAll.error);
    expect(clearAll.state.bag).toHaveLength(0);
    expect(clearAll.writes.instancesRemoved).toHaveLength(cap);
  });

  it('exhibit.set은 전시대 3칸을 채우거나 비운다', () => {
    let seq = 0;
    const filled = debug(seed(), 'exhibit.set', { mode: 'fill3' }, { newUid: () => `ex-${++seq}` });
    if (!filled.ok) throw new Error(filled.error);
    expect(filled.state.exhibit).toHaveLength(EXHIBIT_SLOTS);
    expect(filled.state.exhibit.filter(Boolean)).toHaveLength(EXHIBIT_SLOTS);
    expect(filled.writes.instancesAdded.map(a => a.slot)).toEqual([0, 1, 2]);

    const cleared = debug(filled.state, 'exhibit.set', { mode: 'clear' });
    if (!cleared.ok) throw new Error(cleared.error);
    expect(cleared.state.exhibit).toEqual([]);
    expect(cleared.writes.instancesRemoved).toHaveLength(EXHIBIT_SLOTS);
  });
});
