// 실제 useDevTools + HttpGameGateway + 서버 액션/페이싱 통합 테스트.
// dispatch를 목으로 뭉개지 않고, 실제 HTTP 게이트웨이와 서버 페이싱·debugBatch·패치 복원을 연결해
// 전 프리셋 429 0건, 도감(selectDexGrid/selectNamedDex) 반영, 예외 안전성을 검증한다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { parseAction } from '../../../game/rules/actionSchema';
import { applyAction, pickScalars } from '../../../game/rules/actions';
import type { GameAction } from '../../../game/rules/actions';
import { MIN_ACTION_GAP_MS, PACING_SLOW_TYPES } from '../../../game/rules/balance';
import { isDebugTableCommand, parseBountyResetKind, parseSnapshotBounty } from '../../../game/rules/debug';
import type { DevBountySnapshot } from '../../../game/rules/debug';
import { newState } from '../../../game/rules/logic';
import type { GameState } from '../../../game/rules/logic';
import { catchTooSoon } from '../../../game/rules/pacing';
import { gameDayStartISO, previousGameDayISO } from '../../../game/rules/time';
import { bountyById, bountyKindOf } from '../../../game/content/bounties';
import { NAMED } from '../../../game/content/named';
import { ZONE_IDS } from '../../../game/content/zones';
import { selectDexGrid, selectNamedDex } from '../../dex/model/catalog';
import { DEV_NAMED_LIST } from '../model/catalogs';
import { DEV_PRESETS } from '../model/presets';
import { useDevTools } from './useDevTools';

vi.mock('../../../platform/adapters/auth', () => ({ isCloud: true }));

import { HttpGameGateway } from '../../../platform/adapters/httpGameGateway';

interface SimServer {
  state: GameState;
  version: number;
  updatedAtMs: number;
  lastCatchAt: string | null;
  bounty: DevBountySnapshot;
  rateLimit429Count: number;
  requests: GameAction[];
}

function createSimServer(initial: GameState = newState()): SimServer {
  return {
    state: initial,
    version: 2,
    updatedAtMs: 0,
    lastCatchAt: null,
    bounty: { clears: [], progress: [], tickets: [] },
    rateLimit429Count: 0,
    requests: [],
  };
}

function installSimFetch(sim: SimServer) {
  const slow = new Set<string>(PACING_SLOW_TYPES);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/me?q=state') {
      const { bag, exhibit, dex, gold, fame, boat, rod, achievementCounters: _ac, clearedNamed: _cn, ...rest } = sim.state;
      return json({
        cur: { data: rest, gold, fame, boat, rod, version: sim.version },
        instances: [
          ...bag.map(i => ({ uid: i.uid, fish_id: i.fishId, form: i.form, size: i.size, caught_at: i.caughtAt, spot: i.spot, judgment: i.judgment, slot: null, locked: i.locked })),
          ...exhibit.flatMap((i, slot) => i ? [{ uid: i.uid, fish_id: i.fishId, form: i.form, size: i.size, caught_at: i.caughtAt, spot: i.spot, judgment: i.judgment, slot, locked: i.locked }] : []),
        ],
        records: Object.entries(dex).flatMap(([fish_id, forms]) =>
          Object.entries(forms).flatMap(([form, rec]) => rec ? [{ fish_id, form, count: rec.count, max_size: rec.maxSize, first_caught: rec.first }] : [])),
        counters: sim.state.achievementCounters,
        clearedNamed: sim.state.clearedNamed,
        legacy: null,
      });
    }
    if (url !== '/api/action') return json({ error: 'not-found' }, 404);

    const parsed = parseAction(JSON.parse(String(init?.body ?? 'null')));
    if (!parsed) return json({ error: 'bad-action' }, 400);
    sim.requests.push(parsed);

    // 실제 api/action.ts와 동일한 페이싱 검사 (debug/debugBatch/debugSnapshot 및 강제 캐치는 면제)
    const nowMs = Date.now();
    const exempt = parsed.type === 'debug'
      || parsed.type === 'debugBatch'
      || parsed.type === 'debugSnapshot'
      || (parsed.type === 'catch' && Boolean(parsed.forceEncounter || parsed.forcePhase));
    if (!exempt && sim.updatedAtMs > 0) {
      if (slow.has(parsed.type) && nowMs - sim.updatedAtMs < MIN_ACTION_GAP_MS) {
        sim.rateLimit429Count++;
        return json({ error: 'too-fast' }, 429);
      }
      if (parsed.type === 'catch' && catchTooSoon(sim.state, parsed.spot, sim.lastCatchAt, new Date(nowMs).toISOString())) {
        sim.rateLimit429Count++;
        return json({ error: 'too-fast' }, 429);
      }
    }

    if (parsed.type === 'debugSnapshot') {
      return json({
        patch: {
          version: sim.version, baseVersion: sim.version, scalars: pickScalars(sim.state),
          writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
        },
        result: { type: 'debugSnapshot', bounty: structuredClone(sim.bounty) },
      });
    }

    const nowISO = new Date(nowMs).toISOString();
    const dayStart = gameDayStartISO(nowISO);
    const dayStartMs = Date.parse(dayStart);
    const bountyCtx = {
      clearsToday: {
        general: sim.bounty.clears.filter(c => c.kind === 'general' && Date.parse(c.clearedAt) >= dayStartMs).length,
        named: sim.bounty.clears.filter(c => c.kind === 'named' && Date.parse(c.clearedAt) >= dayStartMs).length,
      },
      tickets: sim.bounty.tickets,
      complete: [],
      active: sim.bounty.progress.map(p => p.questId),
    };

    const out = applyAction(sim.state, parsed, {
      rng: () => 0.1,
      today: '2026-10-16',
      now: nowISO,
      newUid: () => crypto.randomUUID(),
      bounty: bountyCtx,
    });
    if (!out.ok) return json({ error: out.error }, 422);

    // DB 수배 표 부작용 시뮬레이션
    const applyDbDebug = (cmd: string, args: Record<string, unknown> = {}) => {
      if (isDebugTableCommand(cmd)) {
        if (cmd === 'bounty.clearTickets') sim.bounty.tickets = [];
        else if (cmd === 'bounty.clearProgress') sim.bounty.progress = [];
        else if (cmd === 'bounty.resetToday') {
          const kind = parseBountyResetKind(args) ?? 'all';
          sim.bounty.clears = sim.bounty.clears.filter(c =>
            Date.parse(c.clearedAt) < dayStartMs || (kind !== 'all' && c.kind !== kind));
        }
      } else if (cmd === 'snapshot.restore' && args.bounty) {
        const b = parseSnapshotBounty(args.bounty);
        if (b) sim.bounty = structuredClone(b);
      } else if (cmd === 'named.unlock') {
        const prev = new Set(sim.state.clearedNamed);
        const addedAt = args.consumeDailyCap === true ? nowISO : previousGameDayISO(nowISO);
        for (const id of out.state.clearedNamed) {
          if (!prev.has(id)) sim.bounty.clears.push({ kind: 'named', questId: id, clearedAt: addedAt });
        }
      }
    };
    if (parsed.type === 'debug') applyDbDebug(parsed.command, parsed.args);
    else if (parsed.type === 'debugBatch') {
      for (const s of parsed.steps) applyDbDebug(s.command, s.args);
    } else if (parsed.type === 'acceptQuest') {
      const q = bountyById(parsed.questId)!;
      sim.bounty.progress.push({ zone: q.zone, questId: q.id, progress: 0, startedAt: nowISO });
    } else if (parsed.type === 'deliverBounty') {
      const q = bountyById(parsed.questId)!;
      sim.bounty.clears.push({ kind: bountyKindOf(q), questId: q.id, clearedAt: nowISO });
    }

    const baseVersion = sim.version;
    sim.state = {
      ...out.state,
      clearedNamed: sim.bounty.clears.filter(c => c.kind === 'named').map(c => c.questId),
    };
    sim.version += 1;
    sim.updatedAtMs = nowMs;
    if (parsed.type === 'catch') sim.lastCatchAt = nowISO;

    return json({
      patch: { version: sim.version, baseVersion, scalars: pickScalars(sim.state), writes: out.writes },
      result: out.result,
    });
  });
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('useDevTools + HttpGameGateway + 서버 페이싱 통합', () => {
  it('모든 DEV_PRESETS 실행 시 429 0건이며 도감(selectDexGrid/selectNamedDex)까지 즉시 반영된다', async () => {
    const sim = createSimServer();
    installSimFetch(sim);
    const gw = new HttpGameGateway();
    let latestState = (await gw.load())!;

    const dispatch = async (action: GameAction) => {
      const r = await gw.dispatch(action);
      if (r.status === 'ok') latestState = r.state;
      return r;
    };

    const { result } = renderHook(() => useDevTools(dispatch, {
      onTeleportBase: async base => (await dispatch({ type: 'travel', to: { kind: 'base', id: base } })).status === 'ok',
    }));

    for (const preset of DEV_PRESETS) {
      await act(async () => {
        await result.current.runPreset(preset, { game: latestState });
      });
      expect(result.current.log[0]?.ok, `${preset.id}: ${result.current.log[0]?.text}`).toBe(true);
    }

    // 전 프리셋 실행 중 429가 단 한 건도 발생하지 않는다
    expect(sim.rateLimit429Count).toBe(0);
    // 연속 debug 스텝들은 debugBatch로 묶여 전송된다
    expect(sim.requests.some(r => r.type === 'debugBatch')).toBe(true);

    // qa-dex-complete-all 재실행 후 도감·네임드 셀렉터 검증
    const dexAllPreset = DEV_PRESETS.find(p => p.id === 'qa-dex-complete-all')!;
    await act(async () => {
      await result.current.runPreset(dexAllPreset, { game: latestState });
    });
    for (const z of ZONE_IDS) {
      const normalGrid = selectDexGrid(latestState, z, 'normal');
      const variantGrid = selectDexGrid(latestState, z, 'variant');
      expect(normalGrid.foundCount).toBe(normalGrid.fishCount);
      expect(variantGrid.foundCount).toBe(variantGrid.fishCount);
    }
    const namedData = selectNamedDex(latestState, 'pacific');
    expect(namedData.foundCount).toBe(NAMED.length);
  }, 15_000);

  it('qa-v020-package 실행 시 북대서양 일반·변이·네임드 도감이 모두 채워진다', async () => {
    const sim = createSimServer();
    installSimFetch(sim);
    const gw = new HttpGameGateway();
    let latestState = (await gw.load())!;
    const dispatch = async (action: GameAction) => {
      const r = await gw.dispatch(action);
      if (r.status === 'ok') latestState = r.state;
      return r;
    };

    const { result } = renderHook(() => useDevTools(dispatch, {
      onTeleportBase: async base => (await dispatch({ type: 'travel', to: { kind: 'base', id: base } })).status === 'ok',
    }));

    const v020 = DEV_PRESETS.find(p => p.id === 'qa-v020-package')!;
    await act(async () => {
      await result.current.runPreset(v020, { game: latestState });
    });

    expect(sim.rateLimit429Count).toBe(0);
    expect(latestState.location).toEqual({ kind: 'base', id: 'lisbon' });
    const northZoneNormal = selectDexGrid(latestState, 'northatlantic', 'normal').zones.find(z => z.id === 'northatlantic')!;
    expect(northZoneNormal.foundCount).toBe(northZoneNormal.fishCount);
    const northNamed = selectNamedDex(latestState, 'northatlantic');
    expect(northNamed.foundCount).toBe(2);
  });

  it('HttpGameGateway가 429/500/네트워크 오류를 던져도 unhandledrejection 없이 tools.log에 원인을 남긴다', async () => {
    const rejections: unknown[] = [];
    const onRejected = (e: PromiseRejectionEvent) => { rejections.push(e.reason); };
    window.addEventListener('unhandledrejection', onRejected);

    try {
      const gw = new HttpGameGateway(newState());
      const { result } = renderHook(() => useDevTools(a => gw.dispatch(a)));

      vi.stubGlobal('fetch', async () => new Response('Too Many Requests', { status: 429 }));
      await act(async () => {
        await result.current.runCommand('stats.set', { gold: 100 });
      });
      expect(result.current.log[0].ok).toBe(false);
      expect(result.current.log[0].text).toContain('rate-limited');
      expect(result.current.busy).toBe(false);

      vi.stubGlobal('fetch', async () => new Response('Bad Gateway', { status: 502 }));
      await act(async () => {
        await result.current.runCommand('stats.set', { gold: 100 });
      });
      expect(result.current.log[0].ok).toBe(false);
      expect(result.current.log[0].text).toContain('server');

      vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
      await act(async () => {
        await result.current.runCommand('stats.set', { gold: 100 });
      });
      expect(result.current.log[0].ok).toBe(false);
      expect(result.current.log[0].text).toContain('network');

      expect(rejections).toEqual([]);
    } finally {
      window.removeEventListener('unhandledrejection', onRejected);
    }
  });

  it('계정 도구(승격·초기화·새 게스트)가 성공과 오류를 처리하고 실행 기록을 남긴다', async () => {
    const { api } = await import('../../../platform/api');
    const onAccountPromoted = vi.fn();
    const onAccountReset = vi.fn();
    const onReload = vi.fn();

    const promoteSpy = vi.spyOn(api.dev, 'promoteTestAccount')
      .mockResolvedValueOnce({ ok: true, email: 'stage-user@pixel-fishing.test', isAnonymous: false })
      .mockResolvedValueOnce({ ok: false, msg: 'forbidden' })
      .mockRejectedValueOnce(new Error('network down'));
    const nextState = { ...newState(), gold: 42 };
    vi.spyOn(api.dev, 'resetDevAccount')
      .mockResolvedValueOnce({ state: nextState, version: 5 })
      .mockRejectedValueOnce(new Error('reset error'));
    const signOutSpy = vi.spyOn(api.auth, 'signOut')
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('signout error'));

    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const { result } = renderHook(() => useDevTools(dispatch, { onAccountPromoted, onAccountReset, onReload }));

    await act(async () => { await result.current.promoteTestAccount(); });
    expect(onAccountPromoted).toHaveBeenCalledWith('stage-user@pixel-fishing.test');
    expect(result.current.log[0]).toMatchObject({ ok: true, text: '테스트 정식 계정 승격 (stage-user@pixel-fishing.test)' });

    await act(async () => { await result.current.promoteTestAccount(); });
    expect(result.current.log[0]).toMatchObject({ ok: false, text: '테스트 정식 계정 승격 실패: forbidden' });

    await act(async () => { await result.current.promoteTestAccount(); });
    expect(result.current.log[0]).toMatchObject({ ok: false, text: '테스트 정식 계정 승격 실패: network down' });
    expect(promoteSpy).toHaveBeenCalledTimes(3);

    await act(async () => { await result.current.resetDevAccount(); });
    expect(onAccountReset).toHaveBeenCalledWith(nextState);
    expect(result.current.log[0]).toMatchObject({ ok: true, text: '현재 계정 초기화 (v5)' });

    await act(async () => { await result.current.resetDevAccount(); });
    expect(result.current.log[0]).toMatchObject({ ok: false, text: '현재 계정 초기화 실패: reset error' });

    await act(async () => { await result.current.startNewGuest(); });
    expect(signOutSpy).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(result.current.log[0]).toMatchObject({ ok: true, text: '새 게스트 시작' });

    await act(async () => { await result.current.startNewGuest(); });
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(result.current.log[0]).toMatchObject({ ok: false, text: '새 게스트 시작 실패: signout error' });

    vi.restoreAllMocks();
  });

  it('launchNamedDuel은 선행 namedPity.set 없이 bounty.issueNamedTicket 1회로 상처·실패 전달과 세이브 동기화를 처리한다', async () => {
    const { api } = await import('../../../platform/api');
    const northQuestId = DEV_NAMED_LIST.find(n => n.zone === 'northatlantic')!.questId;
    const arcticQuestId = DEV_NAMED_LIST.find(n => n.zone === 'arctic')!.questId;

    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const syncedNorthState: GameState = {
      ...newState(),
      namedPity: { day: '2026-12-03', misses: 0, fails: 0, wounds: { [northQuestId]: 7 } },
    };
    const syncedArcticState: GameState = {
      ...newState(),
      namedPity: { day: '2026-12-03', misses: 0, fails: 1, wounds: { [arcticQuestId]: 8 } },
    };
    const qaSpy = vi.spyOn(api.dev, 'qa')
      .mockResolvedValueOnce({ ok: true, msg: '도전권 발급 완료', state: syncedNorthState, version: 3 })
      .mockResolvedValueOnce({ ok: true, msg: '도전권 발급 완료' })
      .mockResolvedValueOnce({ ok: true, msg: '도전권 발급 완료', state: syncedNorthState, version: 4 })
      .mockResolvedValueOnce({ ok: true, msg: '도전권 발급 완료', state: syncedArcticState, version: 5 });

    const onStateSynced = vi.fn();
    const openEncounter = vi.fn();
    const onAutoCollapse = vi.fn();
    const { result } = renderHook(() => useDevTools(dispatch, {
      bridgeRef: {
        current: {
          openEncounter,
          openAwayReport: vi.fn(),
          openFacility: vi.fn(),
          openOverlay: vi.fn(),
        },
      },
      onStateSynced,
      onAutoCollapse,
    }));

    // 1) 북대서양 네임드에 명시적 상처 7 설정 — 별도 namedPity.set 호출 없이 단일 QA 요청 및 세이브 동기화
    await act(async () => {
      await result.current.launchNamedDuel(northQuestId, 7, 0);
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(qaSpy).toHaveBeenCalledTimes(1);
    expect(qaSpy).toHaveBeenLastCalledWith({
      op: 'bounty.issueNamedTicket',
      questId: northQuestId,
      wounds: 7,
      fails: 0,
    });
    expect(onStateSynced).toHaveBeenLastCalledWith({ state: syncedNorthState, version: 3 });
    expect(openEncounter).toHaveBeenLastCalledWith(northQuestId);
    expect(onAutoCollapse).toHaveBeenCalledTimes(1);

    // 2) wounds·fails 모두 미지정(유지) 시 issueNamedTicket에 wounds·fails 키를 보내지 않는다
    await act(async () => {
      await result.current.launchNamedDuel(northQuestId);
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(qaSpy).toHaveBeenCalledTimes(2);
    expect(qaSpy).toHaveBeenLastCalledWith({
      op: 'bounty.issueNamedTicket',
      questId: northQuestId,
    });

    // 3) wounds만 미지정(유지)하고 fails만 지정 시 wounds를 생략한다
    await act(async () => {
      await result.current.launchNamedDuel(northQuestId, undefined, 2);
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(qaSpy).toHaveBeenCalledTimes(3);
    expect(qaSpy).toHaveBeenLastCalledWith({
      op: 'bounty.issueNamedTicket',
      questId: northQuestId,
      fails: 2,
    });

    // 4) 북극해 네임드에 명시적 상처 8 설정
    await act(async () => {
      await result.current.launchNamedDuel(arcticQuestId, 8, 1);
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(qaSpy).toHaveBeenCalledTimes(4);
    expect(qaSpy).toHaveBeenLastCalledWith({
      op: 'bounty.issueNamedTicket',
      questId: arcticQuestId,
      wounds: 8,
      fails: 1,
    });
    expect(onStateSynced).toHaveBeenLastCalledWith({ state: syncedArcticState, version: 5 });

    vi.restoreAllMocks();
  });

  it('launchNamedDuel은 bounty.issueNamedTicket 실패 시 선행 세이브 변이 없이 결투 창을 열지 않는다', async () => {
    const { api } = await import('../../../platform/api');
    const northQuestId = DEV_NAMED_LIST.find(n => n.zone === 'northatlantic')!.questId;

    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const qaSpy = vi.spyOn(api.dev, 'qa').mockResolvedValue({
      ok: false,
      error: 'account-only',
      msg: '정식 계정 필요',
    });
    const onStateSynced = vi.fn();
    const openEncounter = vi.fn();
    const onAutoCollapse = vi.fn();

    const { result } = renderHook(() => useDevTools(dispatch, {
      bridgeRef: {
        current: {
          openEncounter,
          openAwayReport: vi.fn(),
          openFacility: vi.fn(),
          openOverlay: vi.fn(),
        },
      },
      onStateSynced,
      onAutoCollapse,
    }));

    await act(async () => {
      await result.current.launchNamedDuel(northQuestId, 5, 1);
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(qaSpy).toHaveBeenCalledTimes(1);
    expect(onStateSynced).not.toHaveBeenCalled();
    expect(openEncounter).not.toHaveBeenCalled();
    expect(onAutoCollapse).not.toHaveBeenCalled();
    expect(result.current.log[0]?.ok).toBe(false);

    vi.restoreAllMocks();
  });

  it('게스트가 수동 비연못 순간이동·비마을 거점·정식 전용 모달을 실행하면 승격 없이 차단한다', async () => {
    const { api } = await import('../../../platform/api');
    const promoteSpy = vi.spyOn(api.dev, 'promoteTestAccount');
    const qaSpy = vi.spyOn(api.dev, 'qa');
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const onTeleportBase = vi.fn().mockResolvedValue(true);
    const onTeleportSpot = vi.fn().mockResolvedValue(true);
    const openOverlay = vi.fn();

    const { result } = renderHook(() => useDevTools(dispatch, {
      accountInfo: { isGuest: true, email: null, uid: 'guest-1' },
      onTeleportBase,
      onTeleportSpot,
      bridgeRef: {
        current: {
          openEncounter: vi.fn(),
          openAwayReport: vi.fn(),
          openFacility: vi.fn(),
          openOverlay,
        },
      },
    }));

    await act(async () => { await result.current.teleportSpot('deep', '마리아나 해구'); });
    await act(async () => { await result.current.teleportSpotAuto('deep', true, newState()); });
    await act(async () => { await result.current.teleportBase('manila', '마닐라항'); });
    await act(async () => { await result.current.teleportBaseAuto('manila', true, newState()); });
    let modalOk = true;
    await act(async () => { modalOk = await result.current.openModal('guild'); });

    expect(modalOk).toBe(false);
    expect(promoteSpy).not.toHaveBeenCalled();
    expect(qaSpy).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(onTeleportSpot).not.toHaveBeenCalled();
    expect(onTeleportBase).not.toHaveBeenCalled();
    expect(openOverlay).not.toHaveBeenCalled();
    expect(result.current.log[0]).toMatchObject({
      ok: false,
      text: '정식 계정 전용 기능입니다. [정식 승격] 후 실행하세요',
    });
  });

  it('대회장 순간이동은 onTeleportSpot 콜백 부재 시 events.manage를 호출하지 않고 동시 호출도 1회만 전송한다', async () => {
    const { api } = await import('../../../platform/api');
    const qaSpy = vi.spyOn(api.dev, 'qa');
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });

    const { result: noCb } = renderHook(() => useDevTools(dispatch, {
      accountInfo: { isGuest: false, email: 'qa@example.test', uid: 'u-1' },
    }));
    await act(async () => {
      await noCb.current.teleportSpot('championship', '대회장');
      await noCb.current.teleportSpotAuto('championship', false, newState());
    });
    expect(qaSpy).not.toHaveBeenCalled();

    let resolveQa!: (res: { ok: true; msg: string }) => void;
    qaSpy.mockImplementationOnce(() => new Promise(resolve => { resolveQa = resolve; }));
    const onTeleportSpot = vi.fn().mockResolvedValue(true);

    const { result: withCb } = renderHook(() => useDevTools(dispatch, {
      accountInfo: { isGuest: false, email: 'qa@example.test', uid: 'u-1' },
      onTeleportSpot,
    }));

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = withCb.current.teleportSpotAuto('championship', false, newState());
      p2 = withCb.current.teleportSpotAuto('championship', false, newState());
      resolveQa({ ok: true, msg: '진행 중인 championship 이벤트를 재사용합니다.' });
      await Promise.all([p1, p2]);
    });

    expect(qaSpy).toHaveBeenCalledTimes(1);
    expect(qaSpy).toHaveBeenCalledWith({
      op: 'events.manage',
      kind: 'championship',
      action: 'create',
      reuseActive: true,
    });
    expect(onTeleportSpot).toHaveBeenCalledTimes(1);
  });

  it('cachedGuild는 QueryClient의 guild 캐시 변경에 반응적으로 갱신된다', () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });

    const { result } = renderHook(
      () => useDevTools(dispatch, {
        accountInfo: { isGuest: false, email: 'qa@example.test', uid: 'u-guild' },
      }),
      { wrapper },
    );

    expect(result.current.cachedGuild).toBeNull();

    act(() => {
      queryClient.setQueryData(['guild', 'u-guild'], { guild: null, request: null });
    });
    expect(result.current.cachedGuild).toEqual({ role: 'none' });

    act(() => {
      queryClient.setQueryData(['guild', 'u-guild'], { guild: { role: 'leader' }, request: null });
    });
    expect(result.current.cachedGuild).toEqual({ role: 'leader' });
  });

  it('게스트가 원클릭 시나리오와 정식 전용 프리셋을 실행해도 자동 승격 없이 안내 로그 후 종료한다', async () => {
    const { api } = await import('../../../platform/api');
    const promoteSpy = vi.spyOn(api.dev, 'promoteTestAccount');
    const qaSpy = vi.spyOn(api.dev, 'qa');
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const bridge = {
      openEncounter: vi.fn(),
      openAwayReport: vi.fn(),
      openFacility: vi.fn(),
      openOverlay: vi.fn(),
    };

    const { result } = renderHook(() => useDevTools(dispatch, {
      accountInfo: { isGuest: true, email: null, uid: 'guest-2' },
      onTeleportBase: vi.fn().mockResolvedValue(true),
      bridgeRef: { current: bridge },
    }));

    const v020 = DEV_PRESETS.find(p => p.id === 'qa-v020-package')!;
    await act(async () => {
      await result.current.runPreset(v020, { game: newState() });
      await result.current.launchNamedDuel('bounty-pacific-named-1', 1, 0);
      await result.current.launchRelicCompare('harbor');
      await result.current.launchGuildSandbox('member', 4, true);
    });

    expect(promoteSpy).not.toHaveBeenCalled();
    expect(qaSpy).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(bridge.openEncounter).not.toHaveBeenCalled();
    expect(bridge.openFacility).not.toHaveBeenCalled();
    expect(bridge.openOverlay).not.toHaveBeenCalled();
    expect(result.current.log[0]).toMatchObject({
      ok: false,
      text: '정식 계정 전용 기능입니다. [정식 승격] 후 실행하세요',
    });
  });

  it('runPreset은 설정한 배 단계가 목표 항구 임계치 이상일 때만 skipBoatCheck를 전달한다', async () => {
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const onTeleportBase = vi.fn().mockResolvedValue(true);

    const { result } = renderHook(() => useDevTools(dispatch, {
      accountInfo: { isGuest: false, email: 'qa@example.test', uid: 'u-boat' },
      onTeleportBase,
      game: { ...newState(), boat: 3 },
    }));

    const makePreset = (boat: number) => ({
      id: `test-boat-${boat}`,
      label: `배 ${boat} 이동`,
      hint: '테스트',
      zone: 'all' as const,
      tags: ['test'] as const,
      plan: () => ({
        ok: true as const,
        steps: [
          { kind: 'debug' as const, command: 'stats.set' as const, args: { boat } },
          { kind: 'teleportBase' as const, base: 'manila' as const },
        ],
      }),
    });

    await act(async () => { await result.current.runPreset(makePreset(0), { game: newState() }); });
    expect(onTeleportBase).toHaveBeenLastCalledWith('manila');

    await act(async () => { await result.current.runPreset(makePreset(2), { game: newState() }); });
    expect(onTeleportBase).toHaveBeenLastCalledWith('manila');

    await act(async () => { await result.current.runPreset(makePreset(3), { game: newState() }); });
    expect(onTeleportBase).toHaveBeenLastCalledWith('manila', { skipBoatCheck: true });
  });

  it('consent.reset·consent.grant는 클라이언트 후처리 예외가 나도 서버 성공 결과를 유지한다', async () => {
    const { api } = await import('../../../platform/api');
    vi.spyOn(api.dev, 'qa')
      .mockResolvedValueOnce({ ok: true, msg: '약관 수락 기록을 초기화했습니다.' })
      .mockResolvedValueOnce({ ok: true, msg: '약관 수락 기록을 복구했습니다.' });
    const dispatch = vi.fn().mockResolvedValue({ status: 'ok', state: newState(), result: { type: 'none' } });
    const onConsentRequired = vi.fn().mockRejectedValue(new Error('client refresh failed'));
    const onConsentGranted = vi.fn().mockRejectedValue(new Error('client grant refresh failed'));

    const { result } = renderHook(() => useDevTools(dispatch, {
      accountInfo: { isGuest: false, email: 'qa@example.test', uid: 'u-consent' },
      onConsentRequired,
      onConsentGranted,
    }));

    let resetOut: Awaited<ReturnType<typeof result.current.runQa>> | undefined;
    await act(async () => { resetOut = await result.current.runQa({ op: 'consent.reset' }, '약관 초기화'); });
    expect(resetOut).toEqual({ ok: true, msg: '약관 수락 기록을 초기화했습니다.' });
    expect(onConsentRequired).toHaveBeenCalledTimes(1);
    expect(result.current.log[0]).toMatchObject({ ok: true, text: '약관 초기화: 약관 수락 기록을 초기화했습니다.' });

    let grantOut: Awaited<ReturnType<typeof result.current.runQa>> | undefined;
    await act(async () => { grantOut = await result.current.runQa({ op: 'consent.grant' }, '약관 복구'); });
    expect(grantOut).toEqual({ ok: true, msg: '약관 수락 기록을 복구했습니다.' });
    expect(onConsentGranted).toHaveBeenCalledTimes(1);
    expect(result.current.log[0]).toMatchObject({ ok: true, text: '약관 복구: 약관 수락 기록을 복구했습니다.' });
  });
});
