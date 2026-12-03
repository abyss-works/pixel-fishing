import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { api } from '../../../platform/api';
import type { DevQaRequest, DevQaResponse, GuildState, ResetDevAccountResult } from '../../../platform/api/types';
import type { DebugStepInput, GameAction } from '../../../game/rules/actions';
import type { GameState } from '../../../game/rules/logic';
import { newState } from '../../../game/rules/logic';
import type { FortuneKind } from '../../../game/rules/fortune';
import { ARTIFACTS, artifactHasLevel, artifactsOfZone } from '../../../game/content/artifacts';
import { zoneOfPort } from '../../../game/content/bounties';
import { BASE_REGION } from '../../../game/content/places';
import type { BaseId } from '../../../game/content/places';
import type { SpotId } from '../../../game/content/spots';
import { REJECT_TEXT, canEnterBase } from '../../../game/rules/rules';
import { allowConsentGate, blockConsentGate } from '../../account/service/consentGate';
import type { DispatchResult, MaybePromise } from '../../gameplay/service/types';
import { armForceEncounter } from '../../bounty/service/forceEncounter';
import { guildQueryKey } from '../../guild/service/useGuild';
import type { DebugCommandId, DevBountySnapshot } from '../../../game/rules/debug';
import type { DevAccountInfo, DevOverlayTarget, DevUiBridge } from '../model/bridge';
import { DEV_BASES, DEV_NAMED_LIST, DEV_SPOTS, spotPowerPlan } from '../model/catalogs';
import type { SpotPowerMode } from '../model/catalogs';
import { DEV_COMMANDS } from '../model/commands';
import type { DevPreset, PresetContext, PresetStep } from '../model/presets';

export interface DevLogEntry { id: number; ok: boolean; text: string }

export type DevGuildRoleSummary = 'none' | 'member' | 'leader';

export interface DevCachedGuildSummary {
  role: DevGuildRoleSummary;
}

const LOG_MAX = 20;

const QA_INVALIDATE_KEYS = [
  ['bounty'],
  ['guild'],
  ['publicGuilds'],
  ['guildInvite'],
  ['friends'],
  ['chat-blocks'],
  ['mailbox'],
  ['fortune'],
  ['events'],
  ['ranking'],
] as const;

const ACCOUNT_OVERLAY_TARGETS = new Set<string>([
  'guild', 'events', 'mail', 'friends', 'rank', 'fortune', 'fortunePopup', 'fortuneCalendar',
]);

const GUEST_ACCOUNT_ONLY_LOG = '정식 계정 전용 기능입니다. [정식 승격] 후 실행하세요';

export interface DevTeleportOptions {
  skipBoatCheck?: boolean;
}

export interface DevTeleportHandlers {
  onTeleportBase?: (base: BaseId, opts?: DevTeleportOptions) => MaybePromise<boolean>;
  onTeleportSpot?: (spot: SpotId, opts?: DevTeleportOptions) => MaybePromise<boolean>;
}

export interface DevToolHandlers extends DevTeleportHandlers {
  accountInfo?: DevAccountInfo;
  onAccountPromoted?: (email: string) => MaybePromise<void>;
  onAccountReset?: (state: GameState) => MaybePromise<void>;
  onConsentRequired?: () => MaybePromise<void>;
  onConsentGranted?: () => MaybePromise<void>;
  onReload?: () => void;
  bridgeRef?: { current: DevUiBridge | null };
  onAutoCollapse?: () => void;
  onStateSynced?: (res: ResetDevAccountResult) => MaybePromise<void>;
  setToast?: (msg: string) => void;
  game?: GameState;
  getGame?: () => GameState;
}

type BatchedPresetStep =
  | { kind: 'debugBatch'; steps: DebugStepInput[] }
  | PresetStep;

/** 연속된 debug 스텝 2개 이상은 단일 debugBatch 액션으로 묶어 429와 왕복을 줄인다 */
export function groupPresetSteps(steps: readonly PresetStep[]): BatchedPresetStep[] {
  const out: BatchedPresetStep[] = [];
  let batch: DebugStepInput[] = [];
  const flush = () => {
    if (batch.length === 1) {
      out.push({ kind: 'debug', command: batch[0].command as DebugCommandId, args: batch[0].args ?? {} });
    } else if (batch.length >= 2) {
      out.push({ kind: 'debugBatch', steps: batch });
    }
    batch = [];
  };
  for (const step of steps) {
    if (step.kind === 'debug') {
      batch.push({ command: step.command, args: step.args });
    } else {
      flush();
      out.push(step);
    }
  }
  flush();
  return out;
}

function formatDispatchError(e: unknown): string {
  if (e && typeof e === 'object' && 'kind' in e && typeof (e as { kind?: unknown }).kind === 'string') {
    const kind = (e as { kind: string }).kind;
    const msg = e instanceof Error && e.message ? e.message : '';
    return msg ? `${kind}: ${msg}` : kind;
  }
  return e instanceof Error ? e.message : String(e);
}

/** 개발 도구 실행기 — 명령·프리셋·QA 보조 API·시나리오·순간이동을 실행하고 결과를 기록한다.
 *  프리셋은 연속 debug 명령을 debugBatch로 묶어 보내고, 한 단계라도 거부·실패하면 거기서 멈춘다.
 *  프리셋 스텝은 느림 창 대상이 아니라 따로 간격을 두지 않는다 */
export function useDevTools(
  dispatch: (action: GameAction) => MaybePromise<DispatchResult>,
  teleports: DevToolHandlers = {},
) {
  const queryClient = useContext(QueryClientContext);
  const [log, setLog] = useState<DevLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [lastScenario, setLastScenario] = useState<{ label: string } | null>(null);

  const busyCountRef = useRef(0);
  const championshipBusyRef = useRef(false);
  const dispatchRef = useRef(dispatch);
  const handlersRef = useRef(teleports);
  const lastScenarioFnRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    dispatchRef.current = dispatch;
    handlersRef.current = teleports;
  });

  const push = (ok: boolean, text: string) =>
    setLog(prev => [{ id: Date.now() + Math.random(), ok, text }, ...prev].slice(0, LOG_MAX));

  const labelOf = (command: DebugCommandId) => DEV_COMMANDS.find(c => c.id === command)?.label ?? command;

  const withBusy = async <T,>(job: () => Promise<T>): Promise<T> => {
    busyCountRef.current += 1;
    setBusy(true);
    try {
      return await job();
    } finally {
      busyCountRef.current = Math.max(0, busyCountRef.current - 1);
      if (busyCountRef.current === 0) setBusy(false);
    }
  };

  const guard = async (job: () => Promise<void>) => {
    if (busyCountRef.current > 0) return;
    await withBusy(job);
  };

  const send = async (action: GameAction, label: string): Promise<boolean> => {
    try {
      const r = await Promise.resolve(dispatchRef.current(action));
      if (r.status === 'ok') { push(true, label); return true; }
      push(false, `${label}: ${REJECT_TEXT[r.error]}`);
      return false;
    } catch (e) {
      push(false, `${label}: ${formatDispatchError(e)}`);
      return false;
    }
  };

  const invalidateQaCaches = async (): Promise<void> => {
    if (!queryClient) return;
    await Promise.all(
      QA_INVALIDATE_KEYS.map(queryKey => queryClient.invalidateQueries({ queryKey })),
    );
  };

  const execPromoteTestAccount = async (): Promise<boolean> => {
    const info = handlersRef.current.accountInfo;
    if (info && !info.isGuest) {
      push(true, '이미 정식 계정 상태입니다.');
      return true;
    }
    try {
      const r = await api.dev.promoteTestAccount();
      if (!r.ok) {
        push(false, `테스트 정식 계정 승격 실패: ${r.msg}`);
        return false;
      }
      if (handlersRef.current.accountInfo) {
        handlersRef.current = {
          ...handlersRef.current,
          accountInfo: { ...handlersRef.current.accountInfo, isGuest: false, email: r.email },
        };
      }
      await Promise.resolve(handlersRef.current.onAccountPromoted?.(r.email));
      push(true, `테스트 정식 계정 승격 (${r.email})`);
      return true;
    } catch (e) {
      push(false, `테스트 정식 계정 승격 실패: ${formatDispatchError(e)}`);
      return false;
    }
  };

  const execQa = async (req: DevQaRequest, label?: string): Promise<DevQaResponse> => {
    const title = label ?? req.op;
    try {
      const res = await api.dev.qa(req);
      if (res.ok) {
        if (req.op === 'consent.reset') {
          blockConsentGate();
          try {
            await Promise.resolve(handlersRef.current.onConsentRequired?.());
          } catch {
            // 서버 반영 성공 후 클라이언트 후처리 오류는 서버 실패로 오보고하지 않는다
          }
        } else if (req.op === 'consent.grant') {
          allowConsentGate();
          try {
            if (handlersRef.current.onConsentGranted) {
              await Promise.resolve(handlersRef.current.onConsentGranted());
            } else if (handlersRef.current.onAccountPromoted) {
              await Promise.resolve(handlersRef.current.onAccountPromoted(handlersRef.current.accountInfo?.email ?? ''));
            }
            await invalidateQaCaches();
          } catch {
            // 서버 반영 성공 후 클라이언트 후처리 오류는 서버 실패로 오보고하지 않는다
          }
        } else {
          if (res.state !== undefined && res.version !== undefined) {
            await Promise.resolve(handlersRef.current.onStateSynced?.({ state: res.state, version: res.version }));
          }
          await invalidateQaCaches();
        }
        const message = res.msg ? `${title}: ${res.msg}` : title;
        push(true, message);
        handlersRef.current.setToast?.(message);
        return res;
      }
      const failMessage = `${title}: ${res.msg || res.error}`;
      push(false, failMessage);
      handlersRef.current.setToast?.(failMessage);
      return res;
    } catch (e) {
      const msg = formatDispatchError(e);
      const failMessage = `${title}: ${msg}`;
      push(false, failMessage);
      handlersRef.current.setToast?.(failMessage);
      return { ok: false, error: 'network', msg };
    }
  };

  const execTeleportBase = async (
    base: BaseId,
    label: string,
    opts?: DevTeleportOptions,
  ): Promise<boolean> => {
    const cb = handlersRef.current.onTeleportBase;
    if (BASE_REGION[base] !== 'village' && handlersRef.current.accountInfo?.isGuest) {
      push(false, GUEST_ACCOUNT_ONLY_LOG);
      return false;
    }
    if (!cb) {
      return send({ type: 'travel', to: { kind: 'base', id: base } }, `${label} 이동`);
    }
    try {
      const ok = await Promise.resolve(opts ? cb(base, opts) : cb(base));
      push(ok, ok ? `${label} 이동` : `${label} 이동 불가`);
      return ok;
    } catch (e) {
      push(false, `${label} 이동: ${formatDispatchError(e)}`);
      return false;
    }
  };

  const execTeleportSpot = async (
    spot: SpotId,
    label: string,
    opts?: DevTeleportOptions,
  ): Promise<boolean> => {
    const cb = handlersRef.current.onTeleportSpot;
    if (!cb) {
      push(false, `${label}: 이동 콜백 없음`);
      return false;
    }
    if (spot !== 'pond' && handlersRef.current.accountInfo?.isGuest) {
      push(false, GUEST_ACCOUNT_ONLY_LOG);
      return false;
    }
    if (spot === 'championship') {
      if (championshipBusyRef.current) return false;
      championshipBusyRef.current = true;
      try {
        try {
          const evRes = await api.dev.qa({
            op: 'events.manage',
            kind: 'championship',
            action: 'create',
            reuseActive: true,
          });
          if (evRes.ok) {
            await invalidateQaCaches();
            const message = evRes.msg ? `대회장 개설: ${evRes.msg}` : '대회장 개설';
            push(true, message);
          } else if (evRes.error !== 'db-required') {
            const failMessage = `대회장 개설: ${evRes.msg || evRes.error}`;
            push(false, failMessage);
            handlersRef.current.setToast?.(failMessage);
            return false;
          }
        } catch (e) {
          const failMessage = `대회장 개설: ${formatDispatchError(e)}`;
          push(false, failMessage);
          handlersRef.current.setToast?.(failMessage);
          return false;
        }
        try {
          const ok = await Promise.resolve(opts ? cb(spot, opts) : cb(spot));
          push(ok, ok ? `${label} 이동` : `${label} 이동 불가`);
          return ok;
        } catch (e) {
          push(false, `${label} 이동: ${formatDispatchError(e)}`);
          return false;
        }
      } finally {
        championshipBusyRef.current = false;
      }
    }
    try {
      const ok = await Promise.resolve(opts ? cb(spot, opts) : cb(spot));
      push(ok, ok ? `${label} 이동` : `${label} 이동 불가`);
      return ok;
    } catch (e) {
      push(false, `${label} 이동: ${formatDispatchError(e)}`);
      return false;
    }
  };

  const runStep = async (step: BatchedPresetStep, presetLabel: string, presetBoat?: number): Promise<boolean> => {
    switch (step.kind) {
      case 'debug':
        return send({ type: 'debug', command: step.command, args: step.args }, labelOf(step.command));
      case 'debugBatch':
        return send({ type: 'debugBatch', steps: step.steps }, `${presetLabel} 일괄 적용 (${step.steps.length}건)`);
      case 'action':
        return send(step.action, step.action.type === 'acceptQuest' ? `수주 ${step.action.questId}` : step.action.type);
      case 'teleportBase':
        if (handlersRef.current.onTeleportBase) {
          try {
            const skipBoatCheck = presetBoat !== undefined
              && canEnterBase({ ...(resolveGame() ?? newState()), boat: presetBoat }, step.base).ok;
            const ok = await Promise.resolve(
              skipBoatCheck
                ? handlersRef.current.onTeleportBase(step.base, { skipBoatCheck: true })
                : handlersRef.current.onTeleportBase(step.base),
            );
            push(ok, ok ? `거점 이동 (${step.base})` : `거점 이동 실패 (${step.base})`);
            return ok;
          } catch (e) {
            push(false, `거점 이동 (${step.base}): ${formatDispatchError(e)}`);
            return false;
          }
        }
        return send({ type: 'travel', to: { kind: 'base', id: step.base } }, `거점 이동 (${step.base})`);
      case 'armEncounter':
        armForceEncounter();
        push(true, '강제 조우 대기');
        return true;
    }
  };

  const runScenario = async (
    label: string,
    fn: () => Promise<boolean | void>,
    opts?: { autoCollapse?: boolean },
  ): Promise<void> => {
    await withBusy(async () => {
      try {
        const outcome = await fn();
        if (outcome !== false) {
          lastScenarioFnRef.current = () => runScenario(label, fn, opts);
          setLastScenario({ label });
          if (opts?.autoCollapse) handlersRef.current.onAutoCollapse?.();
        }
      } catch (e) {
        push(false, `${label}: ${formatDispatchError(e)}`);
      }
    });
  };

  const resolveGame = (gameOverride?: GameState): GameState | undefined =>
    gameOverride ?? handlersRef.current.getGame?.() ?? handlersRef.current.game;

  const guildUid = teleports.accountInfo?.uid ?? null;
  const cachedGuildRef = useRef<DevCachedGuildSummary | null>(null);

  const subscribeGuildCache = useCallback((onStoreChange: () => void) => {
    if (!queryClient || !guildUid) return () => {};
    return queryClient.getQueryCache().subscribe(onStoreChange);
  }, [queryClient, guildUid]);

  const getGuildSnapshot = useCallback((): DevCachedGuildSummary | null => {
    if (!queryClient || !guildUid) {
      cachedGuildRef.current = null;
      return null;
    }
    const data = queryClient.getQueryData<GuildState>(guildQueryKey(guildUid));
    if (data === undefined) {
      cachedGuildRef.current = null;
      return null;
    }
    const nextRole: DevGuildRoleSummary = data.guild
      ? (data.guild.role === 'leader' ? 'leader' : 'member')
      : 'none';
    const prev = cachedGuildRef.current;
    if (prev && prev.role === nextRole) return prev;
    const next: DevCachedGuildSummary = { role: nextRole };
    cachedGuildRef.current = next;
    return next;
  }, [queryClient, guildUid]);

  const cachedGuild = useSyncExternalStore(subscribeGuildCache, getGuildSnapshot, getGuildSnapshot);

  return {
    log,
    busy,
    lastScenario,
    cachedGuild,
    pushLog: push,
    clearLog: () => setLog([]),
    captureBounty: async (): Promise<DevBountySnapshot | undefined> => {
      try {
        const r = await Promise.resolve(dispatchRef.current({ type: 'debugSnapshot' }));
        if (r.status === 'ok' && r.result.type === 'debugSnapshot') {
          return r.result.bounty;
        }
      } catch (e) {
        push(false, `스냅샷 수배 기록 조회: ${formatDispatchError(e)}`);
      }
      return undefined;
    },
    runCommand: (command: DebugCommandId, args: Record<string, unknown>, customLabel?: string) =>
      withBusy(() => send({ type: 'debug', command, args }, customLabel ?? labelOf(command))),
    runQa: (req: DevQaRequest, label?: string): Promise<DevQaResponse> =>
      withBusy(() => execQa(req, label)),
    runScenario,
    repeatLast: async (): Promise<void> => {
      if (busyCountRef.current > 0 || !lastScenarioFnRef.current) return;
      await lastScenarioFnRef.current();
    },
    setFortune: (kind: FortuneKind, index: 3 | 5, label?: string) =>
      withBusy(async () => {
        await send({ type: 'debug', command: 'fortune.set', args: { kind, index } }, label ?? `운세 전환 (${kind}:${index})`);
      }),
    runPreset: (preset: DevPreset, ctx: PresetContext) =>
      guard(async () => {
        const plan = preset.plan(ctx);
        if (!plan.ok) { push(false, `${preset.label}: ${plan.blocked}`); return; }
        const needsAccount = plan.steps.some(
          step => (step.kind === 'teleportBase' && BASE_REGION[step.base] !== 'village')
            || (step.kind === 'action' && step.action.type === 'acceptQuest'),
        );
        if (needsAccount && handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return;
        }
        let presetBoat: number | undefined;
        for (const step of groupPresetSteps(plan.steps)) {
          if (!await runStep(step, preset.label, presetBoat)) { push(false, `${preset.label}: 중단`); return; }
          if (step.kind === 'debug' && step.command === 'stats.set' && typeof step.args.boat === 'number') {
            presetBoat = step.args.boat;
          } else if (step.kind === 'debugBatch') {
            for (const s of step.steps) {
              if (s.command === 'stats.set' && typeof s.args?.boat === 'number') {
                presetBoat = s.args.boat;
              }
            }
          }
        }
        push(true, `${preset.label} 완료`);
      }),
    teleportBase: (base: BaseId, label: string) =>
      guard(async () => {
        await execTeleportBase(base, label);
      }),
    teleportSpot: (spot: SpotId, label: string) =>
      guard(async () => {
        await execTeleportSpot(spot, label);
      }),
    teleportBaseAuto: (
      baseId: BaseId,
      autoBoat: boolean,
      gameOverride?: GameState,
      opts?: DevTeleportOptions,
    ) =>
      withBusy(async () => {
        const meta = DEV_BASES.find(b => b.id === baseId);
        const label = meta?.name ?? baseId;
        if (BASE_REGION[baseId] !== 'village' && handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return;
        }
        const reqBoat = meta?.requiredBoat ?? 0;
        const curGame = resolveGame(gameOverride);
        let upgradedBoat = false;
        if (autoBoat && reqBoat > 0 && (!curGame || curGame.boat < reqBoat)) {
          const ok = await send(
            { type: 'debug', command: 'stats.set', args: { boat: reqBoat } },
            `${label} 필요 배 ${reqBoat}단계 설정`,
          );
          if (!ok) return;
          upgradedBoat = true;
        }
        const skipBoatCheck = opts?.skipBoatCheck || upgradedBoat;
        await execTeleportBase(baseId, label, skipBoatCheck ? { skipBoatCheck: true } : undefined);
      }),
    teleportSpotAuto: (
      spotId: SpotId,
      autoBoat: boolean,
      gameOverride?: GameState,
      opts?: DevTeleportOptions,
    ) =>
      withBusy(async () => {
        const meta = DEV_SPOTS.find(s => s.id === spotId);
        const label = meta?.name ?? spotId;
        if (!handlersRef.current.onTeleportSpot) {
          push(false, `${label}: 이동 콜백 없음`);
          return;
        }
        if (spotId !== 'pond' && handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return;
        }
        if (spotId === 'championship' && championshipBusyRef.current) return;
        const reqBoat = meta?.requiredBoat ?? 0;
        const curGame = resolveGame(gameOverride);
        let upgradedBoat = false;
        if (autoBoat && reqBoat > 0 && (!curGame || curGame.boat < reqBoat)) {
          const ok = await send(
            { type: 'debug', command: 'stats.set', args: { boat: reqBoat } },
            `${label} 필요 배 ${reqBoat}단계 설정`,
          );
          if (!ok) return;
          upgradedBoat = true;
        }
        const skipBoatCheck = opts?.skipBoatCheck || upgradedBoat;
        await execTeleportSpot(spotId, label, skipBoatCheck ? { skipBoatCheck: true } : undefined);
      }),
    applySpotPower: (spotId: SpotId, mode: SpotPowerMode, gameOverride?: GameState) => {
      const spotName = DEV_SPOTS.find(s => s.id === spotId)?.name ?? spotId;
      return runScenario(`${spotName} 파워 (${mode})`, async () => {
        const curGame = resolveGame(gameOverride);
        if (!curGame) {
          push(false, `${spotName} 파워 계산 실패: 현재 게임 상태 없음`);
          return false;
        }
        const plan = spotPowerPlan(curGame, spotId, mode);
        const args: Record<string, unknown> = { rod: plan.rod };
        if (plan.fame !== undefined) args.fame = plan.fame;
        if (plan.boat !== undefined) args.boat = plan.boat;
        return send({ type: 'debug', command: 'stats.set', args }, `${spotName} 파워 (${mode})`);
      });
    },
    launchNamedDuel: (questId: string, wounds = 0, fails = 0) => {
      const named = DEV_NAMED_LIST.find(n => n.questId === questId);
      const label = `${named?.name ?? questId} 결투 시작`;
      return runScenario(label, async () => {
        const bridge = handlersRef.current.bridgeRef?.current;
        if (!bridge) {
          push(false, `${label}: 화면 브리지 미연결`);
          return false;
        }
        if (handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return false;
        }
        const pityOk = await send(
          { type: 'debug', command: 'namedPity.set', args: { questId, wounds, fails } },
          `${named?.name ?? questId} 결투 조건 설정 (상처 ${wounds}, 실패 ${fails})`,
        );
        if (!pityOk) return false;
        const qaRes = await execQa(
          { op: 'bounty.issueNamedTicket', questId, wounds, fails },
          `${named?.name ?? questId} 도전권 발급`,
        );
        if (!qaRes.ok) {
          if (qaRes.error === 'account-only') {
            push(false, '게스트 계정은 네임드 도전권 발급 전 정식 계정 승격이 필요하다.');
          }
          return false;
        }
        bridge.openEncounter(questId);
        return true;
      }, { autoCollapse: true });
    },
    launchAwayReport: (spotId: SpotId, durationMin: number) => {
      const spotName = DEV_SPOTS.find(s => s.id === spotId)?.name ?? spotId;
      const label = `${spotName} 방치 복귀 (${durationMin}분)`;
      return runScenario(label, async () => {
        const qaRes = await execQa({ op: 'idle.settleNow', spotId, durationMin }, label);
        if (!qaRes.ok) return false;
        if (qaRes.summary) {
          handlersRef.current.bridgeRef?.current?.openAwayReport(qaRes.summary, 'modal');
        }
        return true;
      }, { autoCollapse: true });
    },
    launchRelicCompare: (portId: BaseId) => {
      const base = DEV_BASES.find(b => b.id === portId);
      const baseLabel = base?.name ?? portId;
      const label = `${baseLabel} 유물 비교 세팅`;
      return runScenario(label, async () => {
        const zone = zoneOfPort(portId);
        if (!zone) {
          push(false, `${baseLabel}에는 수배 창구가 없다.`);
          return false;
        }
        const bridge = handlersRef.current.bridgeRef?.current;
        if (!bridge) {
          push(false, `${label}: 화면 브리지 미연결`);
          return false;
        }
        if (handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return false;
        }
        const steps: DebugStepInput[] = [];
        const curGame = resolveGame();
        let upgradedBoat = false;
        if (base && base.requiredBoat > 0 && (!curGame || curGame.boat < base.requiredBoat)) {
          steps.push({ command: 'stats.set', args: { boat: base.requiredBoat } });
          upgradedBoat = true;
        }

        const zoneArtifacts = artifactsOfZone(zone);
        let zoneLevelableIdx = 0;
        for (const art of zoneArtifacts) {
          if (!artifactHasLevel(art)) {
            steps.push({ command: 'artifact.set', args: { artifact: art.id, level: 1 } });
          } else if (zoneLevelableIdx === 0) {
            steps.push({ command: 'artifact.set', args: { artifact: art.id, level: 1 } });
            steps.push({ command: 'bounty.grantMaterial', args: { artifact: art.id, count: 5 } });
            zoneLevelableIdx += 1;
          } else {
            steps.push({ command: 'artifact.set', args: { artifact: art.id, level: 5 } });
            zoneLevelableIdx += 1;
          }
        }

        const otherStates = [0, 1, 4, 5] as const;
        let otherIdx = 0;
        for (const art of ARTIFACTS) {
          if (art.zone === zone) continue;
          if (!artifactHasLevel(art)) {
            steps.push({ command: 'artifact.set', args: { artifact: art.id, level: 1 } });
            continue;
          }
          const level = otherStates[otherIdx % otherStates.length];
          otherIdx += 1;
          steps.push({ command: 'artifact.set', args: { artifact: art.id, level } });
          if (level === 1) {
            steps.push({ command: 'bounty.grantMaterial', args: { artifact: art.id, count: 5 } });
          }
        }

        const batchOk = await send({ type: 'debugBatch', steps }, `${baseLabel} 유물 상태 세팅 (${steps.length}건)`);
        if (!batchOk) return false;
        const moved = await execTeleportBase(portId, baseLabel, upgradedBoat ? { skipBoatCheck: true } : undefined);
        if (!moved) return false;
        handlersRef.current.bridgeRef?.current?.openFacility('bounty');
        return true;
      }, { autoCollapse: true });
    },
    launchGuildSandbox: (
      role: 'none' | 'member' | 'leader',
      memberCount?: number,
      openAfter = false,
    ) => {
      const label = role === 'none'
        ? '비소속으로 탈퇴'
        : `샌드박스 길드 (${role === 'leader' ? '길드장' : '길드원'})`;
      return runScenario(label, async () => {
        if (openAfter && !handlersRef.current.bridgeRef?.current) {
          push(false, `${label}: 화면 브리지 미연결`);
          return false;
        }
        if (handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return false;
        }
        const qaRes = await execQa(
          {
            op: 'guild.joinSandbox',
            role,
            ...(memberCount !== undefined ? { memberCount } : {}),
          },
          label,
        );
        if (!qaRes.ok) return false;
        if (openAfter) handlersRef.current.bridgeRef?.current?.openOverlay('guild');
        return true;
      }, { autoCollapse: openAfter });
    },
    openModal: (target: DevOverlayTarget, arg?: string): Promise<boolean> =>
      withBusy(async () => {
        const bridge = handlersRef.current.bridgeRef?.current;
        if (!bridge) {
          push(false, `오버레이 열기 실패 (${target}): 화면 브리지 미연결`);
          return false;
        }
        if (ACCOUNT_OVERLAY_TARGETS.has(target) && handlersRef.current.accountInfo?.isGuest) {
          push(false, GUEST_ACCOUNT_ONLY_LOG);
          return false;
        }
        bridge.openOverlay(target, arg);
        return true;
      }),
    promoteTestAccount: async (): Promise<boolean> => {
      if (busyCountRef.current > 0) return false;
      return withBusy(execPromoteTestAccount);
    },
    resetDevAccount: () =>
      guard(async () => {
        try {
          const r = await api.dev.resetDevAccount();
          await Promise.resolve(handlersRef.current.onAccountReset?.(r.state));
          push(true, `현재 계정 초기화 (v${r.version})`);
        } catch (e) {
          push(false, `현재 계정 초기화 실패: ${formatDispatchError(e)}`);
        }
      }),
    startNewGuest: () =>
      guard(async () => {
        try {
          await api.auth.signOut();
          push(true, '새 게스트 시작');
          (handlersRef.current.onReload ?? (() => window.location.reload()))();
        } catch (e) {
          push(false, `새 게스트 시작 실패: ${formatDispatchError(e)}`);
        }
      }),
  };
}
