import { describe, expect, it } from 'vitest';
import { FISH } from '../content/fish';
import { MAX_BOAT, boatAt } from '../content/boats';
import { AUTO_ENERGY_BOAT, ENERGY_ITEM_IDS } from '../content/cooking';
import { WALK_BAG_CAP, newState, overflowUids } from './logic';
import type { FishInstance, GameState } from './logic';
import { AWAY_SETTLE_EVENT_TYPE, mergeAwaySummaries, summarizeAway } from './away';
import type { AwaySummary } from './away';
import { DEFAULT_MAX_IDLE_WINDOW_MS, createSeededRng, settleIdleWindow } from './awaySettle';
import { applyAction } from './actions';
import type { IntegrityConfig } from './integrity';

const T_DAY_START = Date.parse('2026-10-16T00:15:00.000Z');   // 00:15 UTC = 낮 시작 (06:00)
const T_NIGHT_CROSS = Date.parse('2026-10-16T00:50:00.000Z'); // 00:50 UTC (낮) → 00:55 UTC (밤) 교차
const HOUR_MS = 60 * 60 * 1000;

function makeLunchState(endsAtMs: number, over: Partial<GameState> = {}): GameState {
  return {
    ...newState(),
    slots: { lunch: { id: 'cook-lunch-rare', endsAt: new Date(endsAtMs).toISOString() }, bait: null },
    ...over,
  };
}

function mkBagFish(uid: string, fishId = 'carp', size = 20): FishInstance {
  return {
    uid,
    fishId,
    form: 'normal',
    size,
    caughtAt: '2026-10-16T00:00:00.000Z',
    spot: 'pond',
    judgment: 'auto',
    locked: false,
  };
}

describe('settleIdleWindow', () => {
  it('0초 및 음수 구간에서는 0건을 정산한다', async () => {
    const state = newState();

    const zero = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START,
      seed: 'seed-zero',
    });
    expect(zero.catches).toBe(0);
    expect(zero.autoExtracted).toBe(0);
    expect(zero.autoReleased).toBe(0);
    expect(zero.settledMs).toBe(0);
    expect(zero.settledAtMs).toBe(T_DAY_START);
    expect(zero.nextState).toEqual(state);

    const negative = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START - 10_000,
      seed: 'seed-neg',
    });
    expect(negative.catches).toBe(0);
    expect(negative.settledMs).toBe(0);
    expect(negative.settledAtMs).toBe(T_DAY_START);
  });

  it('기본 규칙에서 도시락 없이도 모든 플레이어의 방치를 정산한다', async () => {
    const noLunch = newState();
    const res = await settleIdleWindow({
      state: noLunch,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 30_000,
      seed: 'no-lunch-default',
      rules: { cycleMs: 10_000 },
    });
    expect(res.catches).toBe(3);
    expect(res.settledMs).toBe(30_000);
    expect(res.writes.instancesAdded.length).toBeGreaterThan(0);
    expect(res.writes.records.length).toBeGreaterThan(0);
    expect(res.commitData.fameDelta).toBeGreaterThan(0);
  });


  it('방치 정산의 자동 캐치마다 직전 압력 배수를 적용하고 누수를 다음 캐치에 반영한다', async () => {
    const config: IntegrityConfig = {
      spanMax: 0.01,
      runLength: 3,
      sessionGapMs: 10_000,
      pressureStep: 1.7,
      pressureLeak: 0.7,
      midPressure: 1.1,
      highPressure: 8.4,
      midModifier: 0.7,
      highModifier: 0.4,
    };
    const seen: Array<number | undefined> = [];
    const res = await settleIdleWindow({
      state: newState(),
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 30_000,
      seed: 'integrity-dynamic',
      integrity: { state: { pressure: 2, samples: [{ pos: 0.5, at: 1 }] }, config },
      rules: {
        cycleMs: 10_000,
        runCatch: (state, spotId, deps) => {
          seen.push(deps.integrityModifier);
          return applyAction(state, { type: 'catch', spot: spotId, judgment: 'auto' }, deps);
        },
      },
    });

    expect(res.catches).toBe(3);
    expect(seen).toEqual([0.7, 0.7, 1]);
    expect(res.integrityEvaluations).toHaveLength(3);
    expect(res.integrityState).toEqual({ pressure: 0, samples: [] });
    expect(res.integrityEvaluations?.[0]).toMatchObject({ pressureBefore: 2, pressureAfter: 1.3 });
    expect(res.integrityEvaluations?.[2].pressureBefore).toBeCloseTo(0.6, 12);
    expect(res.integrityEvaluations?.[2].pressureAfter).toBe(0);
  });

  it('강태공 선수권 대회(championship)는 방치 정산에서 제외한다', async () => {
    const state = { ...newState(), boat: 5, rod: 30 };
    const res = await settleIdleWindow({
      state,
      spotId: 'championship',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + HOUR_MS,
      seed: 'champ-excluded',
      rules: { cycleMs: 10_000 },
    });
    expect(res.catches).toBe(0);
    expect(res.settledMs).toBe(0);
    expect(res.nextState).toEqual(state);
  });

  it('rules.requireLunchbox=true 오버라이드 시 도시락 만료 시각까지만 절단한다', async () => {
    const lunchEndsAtMs = T_DAY_START + 30_000;
    const state = makeLunchState(lunchEndsAtMs);

    const res = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 120_000,
      seed: 'lunch-mid-expire',
      rules: { requireLunchbox: true, cycleMs: 10_000 },
    });

    expect(res.catches).toBe(2);
    expect(res.settledAtMs).toBe(lunchEndsAtMs);
    expect(res.settledMs).toBe(30_000);
    expect(res.summary.catches).toBe(2);
  });

  it('20시간 상한을 넘는 구간은 20시간까지만 정산한다', async () => {
    const fromMs = T_DAY_START;
    const toMs = fromMs + 48 * HOUR_MS;
    const state = newState();

    expect(DEFAULT_MAX_IDLE_WINDOW_MS).toBe(20 * HOUR_MS);

    const res = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs,
      toMs,
      seed: 'cap-20h',
      rules: { cycleMs: 60 * 60 * 1000 }, // 1시간당 1건
    });

    expect(res.settledMs).toBe(20 * HOUR_MS);
    expect(res.settledAtMs).toBe(fromMs + 20 * HOUR_MS);
    expect(res.catches).toBe(20);
  });

  it('낮/밤 경계를 교차하면 낮 구간에는 낮 어종만, 밤 구간에는 밤 어종도 함께 나온다', async () => {
    const nightFishIds = new Set(FISH.filter(f => f.spot === 'barrierreef' && f.night).map(f => f.id));
    expect(nightFishIds.size).toBeGreaterThan(0);

    const fromMs = T_NIGHT_CROSS;
    const toMs = fromMs + 18 * 60 * 1000;
    const state = { ...newState(), boat: 3, rod: 30 };

    const res = await settleIdleWindow({
      state,
      spotId: 'barrierreef',
      fromMs,
      toMs,
      seed: 'day-night-cross',
      rules: { cycleMs: 10_000 },
    });

    const catchEvents = res.events.filter(e => e.type === 'catch');
    expect(catchEvents.length).toBe(res.catches);

    const nightBoundaryIso = '2026-10-16T00:55:00.000Z';
    const dayCatches = catchEvents.filter(e => e.at < nightBoundaryIso);
    const nightCatches = catchEvents.filter(e => e.at >= nightBoundaryIso);

    expect(dayCatches.length).toBeGreaterThan(0);
    expect(nightCatches.length).toBeGreaterThan(0);

    for (const ev of dayCatches) {
      const fishId = (ev.payload as { fishId: string }).fishId;
      expect(nightFishIds.has(fishId)).toBe(false);
    }
    const nightCaughtNightSpecies = nightCatches.some(ev =>
      nightFishIds.has((ev.payload as { fishId: string }).fishId),
    );
    expect(nightCaughtNightSpecies).toBe(true);
  });

  it('가방이 가득 찬 상태에서 일반 배는 자동 방생, 가공 플랜트선은 자동 기운 추출로 분기한다', async () => {
    const fullBag = Array.from({ length: WALK_BAG_CAP }, (_, i) => mkBagFish(`full-${i}`));
    const releaseState = { ...newState(), bag: fullBag, boat: 0 };

    const releasedRes = await settleIdleWindow({
      state: releaseState,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 30_000,
      seed: 'overflow-release',
      rules: { cycleMs: 10_000 },
    });
    expect(releasedRes.catches).toBe(3);
    expect(releasedRes.autoReleased).toBe(3);
    expect(releasedRes.autoExtracted).toBe(0);
    expect(releasedRes.summary.released.count).toBe(3);
    expect(releasedRes.compactEvent.bagFullAt).not.toBeNull();
    // diffWrites는 최종 가방 차분만 포함한다
    expect(releasedRes.writes.instancesAdded.length).toBeLessThanOrEqual(WALK_BAG_CAP);

    const plantCap = boatAt(AUTO_ENERGY_BOAT)!.bagCap;
    const plantBag = Array.from({ length: plantCap }, (_, i) => mkBagFish(`plant-${i}`));
    const extractState = {
      ...newState(),
      bag: plantBag,
      boat: AUTO_ENERGY_BOAT,
      energyTargets: { pond: true },
    };

    const extractedRes = await settleIdleWindow({
      state: extractState,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 30_000,
      seed: 'overflow-extract',
      rules: { cycleMs: 10_000 },
    });
    expect(extractedRes.catches).toBe(3);
    expect(extractedRes.autoExtracted).toBe(3);
    expect(extractedRes.autoReleased).toBe(0);
    expect(extractedRes.summary.extracted.count).toBe(3);
    const totalEnergy = Object.values(ENERGY_ITEM_IDS).reduce(
      (sum, itemId) => sum + (extractedRes.nextState.items[itemId] ?? 0),
      0,
    );
    expect(totalEnergy).toBeGreaterThan(0);
  });

  it('토글식 자동 잠금이 켜져 있으면 가방 초과 시에도 자동 잠금 개체를 보호한다', async () => {
    const state: GameState = {
      ...newState(),
      autoLockOnCatch: true,
      bag: Array.from({ length: WALK_BAG_CAP }, (_, i) => mkBagFish(`auto-lock-${i}`, 'carp', 1)),
    };
    const res = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 100_000,
      seed: 'auto-lock-idle',
      rules: { cycleMs: 10_000 },
    });
    expect(res.catches).toBe(10);
    expect(res.nextState.bag.some(f => f.locked)).toBe(true);
    expect(Object.keys(res.nextState.autoLockedIds).length).toBeGreaterThan(0);
  });

  it('compactEvent 1행을 summarizeAway에 넣으면 원본 이벤트 요약과 동일한 집계를 복원한다', async () => {
    const fullBag = Array.from({ length: WALK_BAG_CAP }, (_, i) => mkBagFish(`compact-${i}`));
    const state = { ...newState(), bag: fullBag };
    const res = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 60_000,
      seed: 'compact-roundtrip',
      rules: { cycleMs: 10_000 },
    });
    const restored = summarizeAway(
      [{ type: AWAY_SETTLE_EVENT_TYPE, at: res.summary.to, payload: res.compactEvent }],
      { from: res.summary.from, to: res.summary.to, awayMs: res.summary.awayMs },
    );
    expect(restored).toEqual(res.summary);
  });

  it('동일한 시드로 호출하면 완전히 동일한 결과를 재현한다', async () => {
    const state = newState();

    const a = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 100_000,
      seed: 'deterministic-seed-42',
    });
    const b = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 100_000,
      seed: 'deterministic-seed-42',
    });

    expect(a).toEqual(b);
  });

  it('긴 정산은 이벤트 루프에 양보해 다른 작업을 막지 않는다', async () => {
    const state = newState();
    const fromMs = T_DAY_START;
    const toMs = fromMs + 2 * HOUR_MS;
    const settling = settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs,
      toMs,
      seed: 'yield-check',
      rules: { cycleMs: 10_000 },
    });

    const winner = await Promise.race([
      settling.then(() => 'settle'),
      new Promise(resolve => setImmediate(() => resolve('tick'))),
    ]);
    expect(winner).toBe('tick');

    const res = await settling;
    expect(res.catches).toBeGreaterThan(16);
  });

  it('overflowUids over === 1 패스트 패스는 동점 타이브레이커·전체 잠김 포함해 전체 정렬과 동치다', () => {
    const tiedBag: FishInstance[] = [
      mkBagFish('u-b', 'carp', 20),
      mkBagFish('u-a', 'carp', 20),
      mkBagFish('u-c', 'carp', 20),
    ];
    expect(overflowUids(tiedBag, 2)).toEqual(['u-a']);

    const lockedFirst: FishInstance[] = [
      { ...mkBagFish('u-a', 'carp', 10), locked: true },
      mkBagFish('u-c', 'carp', 20),
      mkBagFish('u-b', 'carp', 20),
    ];
    expect(overflowUids(lockedFirst, 2)).toEqual(['u-b']);

    const allLocked: FishInstance[] = [
      { ...mkBagFish('u-1', 'carp', 10), locked: true },
      { ...mkBagFish('u-2', 'carp', 20), locked: true },
    ];
    expect(overflowUids(allLocked, 1)).toEqual([]);
  });

  it('evaluateAchievements 지연 평가 시 기본 경로와 커스텀 runCatch 경로의 결과·업적 해금이 동일하다', async () => {
    const state: GameState = {
      ...newState(),
      dex: {
        crucian: {
          normal: { count: 99_995, maxSize: 20, first: '2026-10-16' },
        },
      },
    };
    const baseInput = {
      state,
      spotId: 'pond' as const,
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 150_000,
      seed: 'ach-deferred-parity',
    };
    const fastRes = await settleIdleWindow({
      ...baseInput,
      rules: { cycleMs: 10_000 },
    });
    const refRes = await settleIdleWindow({
      ...baseInput,
      rules: {
        cycleMs: 10_000,
        runCatch: (s, spot, deps) => applyAction(s, { type: 'catch', spot, judgment: 'auto' }, deps),
      },
    });
    const unlockedIds = (events: typeof fastRes.events) =>
      new Set(
        events
          .filter(e => e.type === 'unlockAchievement')
          .map(e => (e.payload as { id: string }).id),
      );
    expect(Object.keys(fastRes.nextState.achievements).length).toBeGreaterThan(0);
    expect(fastRes.nextState).toEqual(refRes.nextState);
    expect(fastRes.writes).toEqual(refRes.writes);
    expect(fastRes.summary).toEqual(refRes.summary);
    expect(fastRes.commitData).toEqual(refRes.commitData);
    expect(unlockedIds(fastRes.events)).toEqual(unlockedIds(refRes.events));
    expect(unlockedIds(fastRes.events).size).toBeGreaterThan(0);
  });

  it('createSeededRng는 getState와 초기 상태 주입으로 난수 시퀀스를 동일하게 이어간다', () => {
    const full = createSeededRng('rng-checkpoint-seed');
    const firstPart = Array.from({ length: 17 }, () => full());
    const savedState = full.getState();
    const secondPart = Array.from({ length: 23 }, () => full());

    const resumed = createSeededRng('rng-checkpoint-seed', savedState);
    const resumedPart = Array.from({ length: 23 }, () => resumed());
    expect(firstPart).toHaveLength(17);
    expect(resumedPart).toEqual(secondPart);
    expect(resumed.getState()).toBe(full.getState());
  });

  it('만재 가방 6,000마리(잠금·동점 포함) + 500캐치에서 고속 경로와 원형 applyAction 경로가 완전 동치다', async () => {
    const bag: FishInstance[] = Array.from({ length: 6000 }, (_, i) => {
      const fishId = i % 3 === 0 ? 'crucian' : i % 3 === 1 ? 'minnow' : 'carp';
      return {
        uid: `parity-${String(i).padStart(4, '0')}`,
        fishId,
        form: i % 20 === 0 ? 'variant' : 'normal',
        // 의도적으로 동일 크기 동점을 다수 생성해 compareBlandness uid 타이브레이커 일치까지 검증한다
        size: 15 + (i % 4),
        caughtAt: '2026-10-16T00:00:00.000Z',
        spot: 'pond',
        judgment: 'auto',
        locked: i < 200 || i % 250 === 0,
      };
    });
    const state: GameState = {
      ...newState(),
      boat: MAX_BOAT,
      autoLockOnCatch: true,
      bag,
      energyTargets: { pond: true, river: false },
    };
    const baseInput = {
      state,
      spotId: 'pond' as const,
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 500 * 10_000,
      seed: 'full-6000-parity',
    };
    const fastRes = await settleIdleWindow({
      ...baseInput,
      rules: { cycleMs: 10_000 },
    });
    const refRes = await settleIdleWindow({
      ...baseInput,
      rules: {
        cycleMs: 10_000,
        runCatch: (s, spot, deps) => applyAction(s, { type: 'catch', spot, judgment: 'auto' }, deps),
      },
    });
    expect(fastRes.catches).toBe(500);
    expect(fastRes.hasMore).toBe(false);
    expect(fastRes.nextCatchIndex).toBe(500);
    expect(fastRes.nextState).toEqual(refRes.nextState);
    expect(fastRes.writes).toEqual(refRes.writes);
    expect(fastRes.summary).toEqual(refRes.summary);
    expect(fastRes.commitData).toEqual(refRes.commitData);
  }, 20_000);

  it('동일 20시간 구간을 maxCatches로 분할 재개하고 mergeAwaySummaries로 합치면 무분할 단일 실행과 완전 동치다', async () => {
    const pondDex: GameState['dex'] = {};
    for (const f of FISH.filter(x => x.spot === 'pond')) {
      pondDex[f.id] = {
        normal: { count: 10, maxSize: 30, first: '2026-10-15' },
        variant: { count: 2, maxSize: 30, first: '2026-10-15' },
      };
    }
    const bag: FishInstance[] = Array.from({ length: WALK_BAG_CAP }, (_, i) => mkBagFish(`split-${i}`, 'carp', 12 + (i % 10)));
    const initialState: GameState = {
      ...newState(),
      boat: MAX_BOAT,
      autoLockOnCatch: true,
      dex: pondDex,
      bag,
      energyTargets: { pond: true },
    };
    const fromMs = T_DAY_START;
    const toMs = fromMs + 20 * HOUR_MS;
    const seed = 'split-20h-parity';

    const single = await settleIdleWindow({
      state: initialState,
      spotId: 'pond',
      fromMs,
      toMs,
      seed,
      rules: { cycleMs: 7_500 },
    });
    expect(single.hasMore).toBe(false);
    expect(single.catches).toBe(9600);

    let cursorState = initialState;
    let cursorMs = fromMs;
    let rngState: number | undefined;
    let catchIndex = 0;
    let mergedSummary: AwaySummary | undefined;
    let slices = 0;

    while (true) {
      const part = await settleIdleWindow({
        state: cursorState,
        spotId: 'pond',
        fromMs: cursorMs,
        toMs,
        seed,
        maxCatches: 2500,
        rngState,
        startCatchIndex: catchIndex,
        rules: { cycleMs: 7_500 },
      });
      slices += 1;
      expect(part.settledAtMs).toBeGreaterThan(cursorMs);
      mergedSummary = mergeAwaySummaries(mergedSummary, part.summary);
      cursorState = part.nextState;
      cursorMs = part.settledAtMs;
      rngState = part.nextRngState;
      catchIndex = part.nextCatchIndex;
      if (!part.hasMore) break;
    }

    expect(slices).toBe(4);
    expect(cursorMs).toBe(single.settledAtMs);
    expect(catchIndex).toBe(single.nextCatchIndex);
    expect(rngState).toBe(single.nextRngState);
    expect(cursorState).toEqual(single.nextState);
    expect(mergedSummary).toEqual(single.summary);
  }, 20_000);

  it('도감이 비어 있는 초기 상태에서 분할 정산 시 슬라이스 1 최초 발견 어종의 슬라이스 2 최대 크기가 단일 실행과 완전 동치다', async () => {
    const initialState: GameState = {
      ...newState(),
      dex: {},
    };
    const fromMs = T_DAY_START;
    const toMs = fromMs + 40 * 10_000;
    const seed = 'split-empty-dex-maxsize-parity';

    const single = await settleIdleWindow({
      state: initialState,
      spotId: 'pond',
      fromMs,
      toMs,
      seed,
      rules: { cycleMs: 10_000 },
    });
    expect(single.catches).toBe(40);
    expect(single.summary.newFish.length).toBeGreaterThan(0);

    let cursorState = initialState;
    let cursorMs = fromMs;
    let rngState: number | undefined;
    let catchIndex = 0;
    let mergedSummary: AwaySummary | undefined;
    const compactEvents: { type: typeof AWAY_SETTLE_EVENT_TYPE; at: string; payload: typeof single.compactEvent }[] = [];
    let slices = 0;

    while (true) {
      const part = await settleIdleWindow({
        state: cursorState,
        spotId: 'pond',
        fromMs: cursorMs,
        toMs,
        seed,
        maxCatches: 10,
        rngState,
        startCatchIndex: catchIndex,
        rules: { cycleMs: 10_000 },
      });
      slices += 1;
      mergedSummary = mergeAwaySummaries(mergedSummary, part.summary);
      compactEvents.push({ type: AWAY_SETTLE_EVENT_TYPE, at: part.summary.to, payload: part.compactEvent });
      cursorState = part.nextState;
      cursorMs = part.settledAtMs;
      rngState = part.nextRngState;
      catchIndex = part.nextCatchIndex;
      if (!part.hasMore) break;
    }

    expect(slices).toBe(4);
    expect(mergedSummary).toEqual(single.summary);

    const restoredFromCompact = summarizeAway(compactEvents, {
      from: single.summary.from,
      to: single.summary.to,
      awayMs: single.summary.awayMs,
    });
    expect(restoredFromCompact).toEqual(single.summary);

    // 실제로 슬라이스 1에서 최초 발견된 어종 중 슬라이스 2 이후 더 큰 크기가 갱신된 항목이 존재함을 확인한다
    const slice1 = await settleIdleWindow({
      state: initialState,
      spotId: 'pond',
      fromMs,
      toMs,
      seed,
      maxCatches: 10,
      rules: { cycleMs: 10_000 },
    });
    const grewInLaterSlice = slice1.summary.newFish.some(nf => {
      const finalNf = single.summary.newFish.find(x => x.fishId === nf.fishId && x.form === nf.form);
      return finalNf !== undefined && finalNf.maxSize > nf.maxSize;
    });
    expect(grewInLaterSlice).toBe(true);
  });

  it('budgetMs 예산 초과 시 최소 1캐치 처리 후 체크포인트로 중단하고 재개 시 남은 구간을 완결한다', async () => {
    const initialState = newState();
    const fromMs = T_DAY_START;
    const toMs = fromMs + 60_000;
    const first = await settleIdleWindow({
      state: initialState,
      spotId: 'pond',
      fromMs,
      toMs,
      seed: 'budget-ms-check',
      budgetMs: 0.0001,
      rules: { cycleMs: 10_000 },
    });
    expect(first.catches).toBeGreaterThanOrEqual(1);
    expect(first.hasMore).toBe(true);
    expect(first.settledAtMs).toBe(fromMs + first.catches * 10_000);

    const rest = await settleIdleWindow({
      state: first.nextState,
      spotId: 'pond',
      fromMs: first.settledAtMs,
      toMs,
      seed: 'budget-ms-check',
      rngState: first.nextRngState,
      startCatchIndex: first.nextCatchIndex,
      rules: { cycleMs: 10_000 },
    });
    expect(rest.hasMore).toBe(false);
    expect(first.catches + rest.catches).toBe(6);
    expect(rest.settledAtMs).toBe(toMs);
  });

  it('20시간·가방 6,000마리 만재 방치 정산 벤치마크가 3,000ms 이내에 완료된다', async () => {
    const bag: FishInstance[] = Array.from({ length: 6000 }, (_, i) => ({
      uid: `bench-${i}`,
      fishId: i % 2 === 0 ? 'crucian' : 'minnow',
      form: 'normal',
      size: 10 + (i % 30),
      caughtAt: '2026-10-16T00:00:00.000Z',
      spot: 'pond',
      judgment: 'auto',
      locked: false,
    }));
    const state: GameState = {
      ...newState(),
      boat: MAX_BOAT,
      autoLockOnCatch: true,
      bag,
      energyTargets: { pond: true, river: false },
    };
    const t0 = performance.now();
    const res = await settleIdleWindow({
      state,
      spotId: 'pond',
      fromMs: T_DAY_START,
      toMs: T_DAY_START + 20 * HOUR_MS,
      seed: 'bench-20h-6000',
      rules: { cycleMs: 7_500 },
    });
    const elapsedMs = performance.now() - t0;
    expect(res.catches).toBe(9600);
    expect(res.hasMore).toBe(false);
    expect(elapsedMs).toBeLessThan(3_000);
  }, 20_000);
});
