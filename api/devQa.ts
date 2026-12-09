// 스테이징·로컬 전용 개발 QA 샌드박스 API — 수배·방치·운세·길드·친구·우편·쿠폰·이벤트·랭킹·실시간·무결성 보조 명령 (Node 런타임).
// 운영(production) 및 미설정 환경에서는 항상 404로 차단한다.
import { randomUUID } from 'node:crypto';
import type { SQL } from 'drizzle-orm';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { bountyById, dailyQuestFor } from '../src/game/content/bounties.js';
import type { BountyDifficulty, BountyZone } from '../src/game/content/bounties.js';
import { isKnownLocation } from '../src/game/content/places.js';
import type { RegionId } from '../src/game/content/places.js';
import { spotById } from '../src/game/content/spots.js';
import type { SpotId } from '../src/game/content/spots.js';
import type { GameEvent } from '../src/game/rules/actions.js';
import { AWAY_SETTLE_EVENT_TYPE } from '../src/game/rules/away.js';
import type { AwaySummary } from '../src/game/rules/away.js';
import { DEFAULT_MAX_IDLE_WINDOW_MS, settleIdleWindow } from '../src/game/rules/awaySettle.js';
import { SNAPSHOT_EVERY } from '../src/game/rules/balance.js';
import { reduceDebug } from '../src/game/rules/debug.js';
import {
  GUILD_LEVEL_FLOORS,
  GUILD_MAX_LEVEL,
  NO_GUILD_EFFECTS,
  guildEffectsOf,
  guildLevelOf,
} from '../src/game/rules/guild.js';
import type { GuildEffects } from '../src/game/rules/guild.js';
import { aggregateIntegrityEvaluations, parseIntegrityConfig } from '../src/game/rules/integrity.js';
import type { ChatLine } from '../src/game/rules/live.js';
import { canFish, ensureUuidInstances, migrate, newState } from '../src/game/rules/logic.js';
import type { FishInstance, FormId, FormRecord, GameState } from '../src/game/rules/logic.js';
import { gameDayOf, gameDayStartISO } from '../src/game/rules/time.js';
import { sessionOf } from './_auth/session.js';
import { ensureDevDummyUsers } from './_data/account.js';
import { counterUpsertFragment } from './_data/achievements.js';
import { activeDayUpsert } from './_data/activity.js';
import { devSetStaffBadge } from './_data/admin.js';
import { devSeedBlocks } from './_data/blocks.js';
import {
  devBountyAcceptGeneral,
  devBountyIssueNamedTicket,
  devBountySetNamedClearCount,
  devBountySetProgress,
  devBountyShiftDailyReset,
  runAdvanceProgressDeltas,
  ticketRowsFragment,
} from './_data/bounty.js';
import type { DevBountyProgressMode } from './_data/bounty.js';
import { devInsertTestChat } from './_data/chat.js';
import { devClearUserCouponRedemptions, devCreateTestCode } from './_data/codes.js';
import { COMMIT_GUARD, commitAction, runFollowUps } from './_data/commit.js';
import { devClearUserConsent, grantDevConsentFragment } from './_data/consent.js';
import {
  activeEventsOfKind,
  devManageEvent,
  trioTargetsOf,
  upsertTrioProgressBatchFragment,
} from './_data/events.js';
import {
  devClearFortunes,
  devClearTodayFortune,
  devSeedFortuneAll21,
  devSeedFortuneMonth,
  recordDailyFortuneFragment,
} from './_data/fortune.js';
import { devSeedFriends } from './_data/friends.js';
import {
  devAddDummyGuildMembers,
  devCreateTestInvite,
  devJoinSandboxGuild,
  devResetGuildDailyLimits,
  devSeedGuildJoinRequests,
  devSeedPublicGuilds,
  devSetGuildBonusRanks,
  devSetGuildLevel,
  guildIdOf,
  guildTotalOf,
  recordGuildActivity,
} from './_data/guilds.js';
import {
  devGetIntegrity,
  devResetIntegrity,
  devSetIntegrityStage,
  integrityEventFragment,
  integrityStateFragment,
  readIntegrityState,
} from './_data/integrity.js';
import { latestLegacySave, loadContext } from './_data/load.js';
import type { ActionContext, InstanceRow, RecordRow, StateRow } from './_data/load.js';
import { devClearUserMails, devSendTestMail } from './_data/mailbox.js';
import { devManageTestNotice, listLiveNotices } from './_data/notices.js';
import { ensureDevDummyProfiles, liveIdentity } from './_data/profile.js';
import { devInjectWeeklyRanking, weeklyFameFragment, weeklySellGoldFragment } from './_data/rank.js';
import {
  blobInput,
  devSetGuildEnhanceResetCount,
  devSetLastCatchAt,
  instRow,
  seedState,
  snapshotInsert,
  stateRow,
  versionUpdate,
  writeFragments,
} from './_data/save.js';
import { eventsInsert } from './_data/telemetry.js';
import { database } from './_db/client.js';
import type { Database, Executor } from './_db/client.js';
import { advanceIdleQueue, clearIdleQueue, readIdleQueue, startIdleQueue } from './_server/idleQueue.js';
import { broadcastCatchFx, notifyAll, notifyGuild, notifyUser, presenceOf } from './_server/livePresence.js';
import { toBountyCtx } from './action.js';
import { devToolsGranted } from './devAccess.js';
import { ApiError, toApiError } from './errors.js';
import { reportServerIssue } from './observability.js';

type Req = IncomingMessage & { body?: unknown };
type Res = ServerResponse & { status: (code: number) => Res; json: (body: unknown) => void };
type LiveEventKind = 'trio' | 'championship' | 'draw';

export type DevQaResponse =
  | { ok: true; msg: string; state?: GameState; version?: number; summary?: AwaySummary; data?: Record<string, unknown> }
  | { ok: false; error: string; msg: string };

const GENERAL_DIFFICULTIES = new Set<Exclude<BountyDifficulty, 'named'>>(['easy', 'normal', 'hard']);
const PROGRESS_MODES = new Set<DevBountyProgressMode>(['zero', 'almost', 'complete', 'expire']);
const GUILD_ROLES = new Set(['none', 'member', 'leader']);
const FRIEND_MODES = new Set(['incoming', 'accepted', 'outgoing', 'clear']);
const BLOCK_MODES = new Set(['add', 'clear']);
const MAIL_PRESETS = new Set(['notice', 'rewards', 'cosmetics', 'boatSkin']);
const CODE_KINDS = new Set(['coupon-active', 'coupon-expired', 'relief']);
const EVENT_KINDS = new Set<LiveEventKind>(['trio', 'championship', 'draw']);
const EVENT_ACTIONS = new Set(['create', 'end', 'seedAlmost', 'seedComplete', 'seedTie', 'clear']);
const NOTICE_MODES = new Set(['post', 'clear']);
const CHAT_CHANNELS = new Set(['global', 'local', 'guild']);
const INTEGRITY_MODES = new Set(['get', 'set', 'reset']);

function recordsToDex(records: RecordRow[]): GameState['dex'] {
  const dex: GameState['dex'] = {};
  for (const r of records) {
    const rec: FormRecord = {
      count: Number(r.count),
      maxSize: r.max_size,
      first: r.first_caught ?? '',
    };
    (dex[r.fish_id] ??= {})[r.form as FormId] = rec;
  }
  return dex;
}

function assembleState(
  row: StateRow,
  instances: InstanceRow[],
  records: RecordRow[],
  counters: Record<string, number>,
  clearedNamed: string[],
): GameState {
  const bag: FishInstance[] = [];
  const exhibit: FishInstance[] = [];
  for (const r of instances) {
    const inst: FishInstance = {
      uid: r.uid,
      fishId: r.fish_id,
      form: r.form as FishInstance['form'],
      size: r.size,
      caughtAt: r.caught_at,
      spot: r.spot as FishInstance['spot'],
      judgment: r.judgment as FishInstance['judgment'],
      locked: r.locked === true,
    };
    if (r.slot === null || r.slot === undefined) bag.push(inst);
    else exhibit[r.slot] = inst;
  }
  return migrate({
    ...blobInput(row.data),
    gold: Number(row.gold),
    fame: Number(row.fame),
    boat: row.boat,
    rod: row.rod,
    bag,
    exhibit,
    dex: recordsToDex(records),
    achievementCounters: counters,
    clearedNamed,
  });
}

async function ensureLoadedSave(
  db: Executor,
  withTransaction: Database['withTransaction'],
  uid: string,
  dayStart: string | null,
  includeGuild: boolean,
): Promise<{ loaded: ActionContext; row: StateRow; instances: InstanceRow[]; records: RecordRow[] }> {
  const loaded = await loadContext(db, uid, {
    skipDetailType: false,
    snapshotEvery: SNAPSHOT_EVERY,
    bountyDayStart: dayStart,
    guild: includeGuild,
  });
  let { row } = loaded;
  let instances = loaded.instances ?? [];
  let records = loaded.records ?? [];
  if (!row) {
    const old = await latestLegacySave(db, uid);
    const seed = ensureUuidInstances(migrate(old ?? newState(), randomUUID), randomUUID);
    const seeded = await seedState(withTransaction, uid, seed, new Date().toISOString());
    if (!seeded) {
      const again = await loadContext(db, uid, {
        skipDetailType: false,
        snapshotEvery: SNAPSHOT_EVERY,
        bountyDayStart: dayStart,
        guild: includeGuild,
      });
      if (!again.row) throw new ApiError(500, 'db-seed', { uid });
      return {
        loaded: again,
        row: again.row,
        instances: again.instances ?? [],
        records: again.records ?? [],
      };
    }
    row = {
      data: stateRow(seed).data,
      version: 1,
      gold: seed.gold,
      fame: seed.fame,
      boat: seed.boat,
      rod: seed.rod,
    };
    instances = seed.bag.map(i => instRow(uid, i, null) as InstanceRow);
    records = Object.entries(seed.dex).flatMap(([fishId, forms]) =>
      Object.entries(forms).flatMap(([form, rec]) =>
        rec ? [{ fish_id: fishId, form, count: rec.count, max_size: rec.maxSize, first_caught: rec.first }] : [],
      ),
    );
  }
  return { loaded, row, instances, records };
}

async function ensureBots(db: Executor, count: number): Promise<string[]> {
  const bots = await ensureDevDummyUsers(db, count);
  await ensureDevDummyProfiles(
    db,
    bots.map(b => ({ id: b.id, nickname: `테스트어부${String(b.index).padStart(2, '0')}` })),
  );
  return bots.map(b => b.id);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function sendOk(res: Res, body: Extract<DevQaResponse, { ok: true }>): void {
  res.status(200).json(body);
}

function sendDomainFail(res: Res, error: string, msg: string): void {
  res.status(200).json({ ok: false, error, msg } satisfies DevQaResponse);
}

function sendSandboxGuildFail(res: Res, error: 'no-guild' | 'not-sandbox-guild'): void {
  sendDomainFail(
    res,
    error,
    error === 'no-guild' ? '소속 길드가 없습니다.' : '본인 샌드박스 길드에서만 변경할 수 있습니다.',
  );
}

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    await route(req, res);
  } catch (e) {
    const err = toApiError(e);
    if (err.status >= 500) await reportServerIssue(err.code, err.cause ?? err, err.context);
    res.status(err.status).json({ error: err.code });
  }
}

async function route(req: Req, res: Res): Promise<void> {
  const deployEnv = process.env.DEPLOY_ENV;
  if (deployEnv !== 'preview' && deployEnv !== 'local') {
    throw new ApiError(404, 'not-found');
  }
  if (req.method !== 'POST') throw new ApiError(405, 'method-not-allowed');
  if (!process.env.DATABASE_URL) throw new ApiError(500, 'server-config');

  const user = await sessionOf(req.headers);
  if (!user) throw new ApiError(401, 'unauthorized');

  const { db, withTransaction } = database();
  if (!await devToolsGranted(db, user, deployEnv, req.headers)) {
    throw new ApiError(403, 'forbidden');
  }

  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw new ApiError(400, 'bad-request');
  }
  const body = req.body as Record<string, unknown>;
  const op = body.op;
  if (typeof op !== 'string') throw new ApiError(400, 'bad-request');

  const uid = user.id;
  const nowISO = new Date().toISOString();
  const today = gameDayOf(nowISO);
  const dayStart = gameDayStartISO(nowISO);

  switch (op) {
    case 'bounty.acceptGeneral': {
      if (!user.email) {
        sendDomainFail(res, 'account-only', '정식 계정에서만 의뢰를 진행할 수 있습니다.');
        return;
      }
      const zone = body.zone;
      const difficulty = body.difficulty;
      if (typeof zone !== 'string' || typeof difficulty !== 'string' || !GENERAL_DIFFICULTIES.has(difficulty as Exclude<BountyDifficulty, 'named'>)) {
        throw new ApiError(400, 'bad-request');
      }
      const diff = difficulty as Exclude<BountyDifficulty, 'named'>;
      const quest = dailyQuestFor(zone as BountyZone, diff, uid, today);
      if (!quest) throw new ApiError(400, 'bad-request');
      await devBountyAcceptGeneral(db, uid, quest.zone, quest.id, nowISO);
      sendOk(res, {
        ok: true,
        msg: `일반 의뢰를 수주했습니다 (${quest.id})`,
        data: { questId: quest.id, zone: quest.zone, difficulty: diff, count: quest.count },
      });
      return;
    }

    case 'bounty.setProgress': {
      const questId = body.questId;
      const mode = body.mode;
      if (typeof questId !== 'string' || typeof mode !== 'string' || !PROGRESS_MODES.has(mode as DevBountyProgressMode)) {
        throw new ApiError(400, 'bad-request');
      }
      const quest = bountyById(questId);
      if (!quest) throw new ApiError(400, 'bad-request');
      const updated = await devBountySetProgress(db, uid, quest.id, mode as DevBountyProgressMode, quest.count, nowISO);
      if (!updated) {
        sendDomainFail(res, 'quest-not-active', '진행 중인 해당 의뢰가 없습니다.');
        return;
      }
      sendOk(res, {
        ok: true,
        msg: `의뢰 진행도를 ${mode} 상태로 설정했습니다 (${quest.id})`,
        data: { questId: quest.id, mode },
      });
      return;
    }

    case 'bounty.issueNamedTicket': {
      if (!user.email) {
        sendDomainFail(res, 'account-only', '정식 계정에서만 의뢰를 진행할 수 있습니다.');
        return;
      }
      const questId = body.questId;
      const wounds = body.wounds;
      const fails = body.fails;
      if (typeof questId !== 'string') throw new ApiError(400, 'bad-request');
      if (wounds !== undefined && !isFiniteNumber(wounds)) throw new ApiError(400, 'bad-request');
      if (fails !== undefined && !isFiniteNumber(fails)) throw new ApiError(400, 'bad-request');
      const quest = bountyById(questId);
      if (!quest || quest.difficulty !== 'named') throw new ApiError(400, 'bad-request');

      await devBountyIssueNamedTicket(db, uid, quest.zone, quest.id, nowISO);

      if (wounds !== undefined || fails !== undefined) {
        const { loaded, row, instances, records } = await ensureLoadedSave(db, withTransaction, uid, null, false);
        const state = assembleState(row, instances, records, loaded.counters, loaded.clearedNamed);
        const nextState = reduceDebug(
          state,
          'namedPity.set',
          {
            questId: quest.id,
            ...(wounds !== undefined ? { wounds } : {}),
            ...(fails !== undefined ? { fails } : {}),
          },
          today,
          nowISO,
          () => crypto.randomUUID(),
        );
        if (!nextState) throw new ApiError(400, 'bad-request');
        const readVersion = Number(row.version);
        const nextVersion = readVersion + 1;
        const committed = await commitAction(db, versionUpdate(uid, nextState, readVersion, nowISO), []);
        if (!committed) throw new ApiError(409, 'version-conflict');
        sendOk(res, {
          ok: true,
          msg: `네임드 도전권과 조우 상태를 설정했습니다 (${quest.id})`,
          state: nextState,
          version: nextVersion,
          data: { questId: quest.id, zone: quest.zone },
        });
        return;
      }

      sendOk(res, {
        ok: true,
        msg: `네임드 도전권을 발급했습니다 (${quest.id})`,
        data: { questId: quest.id, zone: quest.zone },
      });
      return;
    }

    case 'bounty.setNamedClearCount': {
      const questId = body.questId;
      const count = body.count;
      if (typeof questId !== 'string' || !isFiniteNumber(count)) throw new ApiError(400, 'bad-request');
      const quest = bountyById(questId);
      if (!quest || quest.difficulty !== 'named') throw new ApiError(400, 'bad-request');
      const clamped = Math.max(0, Math.min(20, Math.floor(count)));
      await devBountySetNamedClearCount(db, uid, quest.id, clamped, nowISO);
      sendOk(res, {
        ok: true,
        msg: `네임드 토벌 횟수를 ${clamped}회로 설정했습니다 (${quest.id})`,
        data: { questId: quest.id, count: clamped },
      });
      return;
    }

    case 'idle.settleNow': {
      const spotId = body.spotId;
      const durationMin = body.durationMin;
      if (
        typeof spotId !== 'string'
        || spotId === 'championship'
        || spotById(spotId as SpotId) === undefined
        || !isFiniteNumber(durationMin)
        || durationMin <= 0
      ) {
        throw new ApiError(400, 'bad-request');
      }
      const spot = spotId as SpotId;
      const nowMs = Date.parse(nowISO);
      const durationMs = Math.min(DEFAULT_MAX_IDLE_WINDOW_MS, Math.max(1_000, Math.round(durationMin * 60_000)));
      const fromMs = nowMs - durationMs;
      const toMs = nowMs;

      const { loaded, row, instances, records } = await ensureLoadedSave(db, withTransaction, uid, dayStart, true);
      const state = assembleState(row, instances, records, loaded.counters, loaded.clearedNamed);
      const readVersion = Number(row.version);

      if (!canFish(state, spot).ok) {
        sendDomainFail(res, 'spot-locked', '현재 장비·배 단계로는 해당 해역에서 정산할 수 없습니다.');
        return;
      }

      const guildEffects: GuildEffects = loaded.guild
        ? guildEffectsOf(guildLevelOf(loaded.guild.total), loaded.guild.ranks, loaded.guild.enhanceRanks)
        : NO_GUILD_EFFECTS;
      const bounty = toBountyCtx(loaded.bounty ?? { clears: [], progress: [], tickets: [] }, dayStart);
      const integrityConfig = parseIntegrityConfig(process.env.DRAW_WEIGHTING_CONFIG);
      const integrityPrior = integrityConfig ? await readIntegrityState(db, uid) : null;

      const settled = await settleIdleWindow({
        state,
        spotId: spot,
        fromMs,
        toMs,
        seed: `${uid}:${readVersion}:${fromMs}:${toMs}`,
        maxWindowMs: DEFAULT_MAX_IDLE_WINDOW_MS,
        guild: guildEffects,
        bounty,
        guest: user.email === null,
        ...(integrityConfig && integrityPrior ? { integrity: { state: integrityPrior, config: integrityConfig } } : {}),
        newUid: () => crypto.randomUUID(),
      });

      if (settled.catches === 0) {
        sendOk(res, {
          ok: true,
          msg: '정산된 어획이 없습니다.',
          state,
          version: readVersion,
          summary: settled.summary,
        });
        return;
      }

      const guard = COMMIT_GUARD;
      const fragments: (SQL | null)[] = [...writeFragments(guard, uid, settled.writes, nowISO)];
      const integrityEvaluations = settled.integrityEvaluations ?? [];
      const integrityCommitEval = aggregateIntegrityEvaluations(integrityEvaluations);
      if (integrityCommitEval?.stateChanged) {
        fragments.push(integrityStateFragment(guard, uid, integrityCommitEval, nowISO));
      }
      if (integrityCommitEval) {
        for (const evaluation of integrityEvaluations) {
          fragments.push(integrityEventFragment(
            guard,
            uid,
            evaluation,
            new Date(evaluation.inputAt).toISOString(),
            integrityCommitEval.stateBefore,
          ));
        }
      }
      fragments.push(ticketRowsFragment(guard, uid, settled.commitData.ticketQuests));

      if (user.email !== null && settled.commitData.trioCatches.length > 0) {
        const trioEvents = await activeEventsOfKind(db, 'trio', nowISO);
        for (const ev of trioEvents) {
          const frag = upsertTrioProgressBatchFragment(
            guard,
            uid,
            ev.id,
            trioTargetsOf(ev.config),
            settled.commitData.trioCatches,
            nowISO,
          );
          if (frag) fragments.push(frag);
        }
      }

      const counterInc = settled.commitData.achievementDeltas;
      fragments.push(counterUpsertFragment(guard, uid, counterInc));
      if (user.email !== null) {
        for (const f of settled.commitData.fortunes) {
          fragments.push(recordDailyFortuneFragment(guard, uid, f));
        }
      }

      const fameDelta = settled.nextState.fame - Number(row.fame);
      if (fameDelta > 0) fragments.push(weeklyFameFragment(guard, uid, fameDelta, nowISO));
      const sellGoldDelta = counterInc['sell.gold'] ?? 0;
      if (sellGoldDelta > 0) fragments.push(weeklySellGoldFragment(guard, uid, sellGoldDelta, nowISO));

      const nextVersion = readVersion + 1;
      const versionWrite = versionUpdate(uid, settled.nextState, readVersion, nowISO, {
        lastCatchAt: new Date(settled.settledAtMs).toISOString(),
        lastSpot: spot,
      });
      const committed = await commitAction(db, versionWrite, fragments);
      if (!committed) throw new ApiError(409, 'version-conflict');

      await clearIdleQueue(uid);

      const deltas = settled.commitData.bountyMatches;
      if (Object.keys(deltas).length > 0) {
        await runAdvanceProgressDeltas(db, uid, deltas, nowISO);
      }

      if (loaded.guild) {
        const guildId = loaded.guild.id;
        const prevTotal = loaded.guild.total;
        const prevLevel = guildLevelOf(prevTotal);
        const add = { fame: settled.commitData.guildFameDelta, clears: 0 };
        const logEntries = settled.commitData.guildLogs.map(({ kind, detail }) => ({ kind, detail }));
        if (await recordGuildActivity(db, guildId, uid, nowISO, add, logEntries) > 0) {
          const mayLevelUp = prevLevel < GUILD_MAX_LEVEL
            && prevTotal + add.fame + add.clears >= GUILD_LEVEL_FLOORS[prevLevel];
          const leveledUp = mayLevelUp && guildLevelOf(await guildTotalOf(db, guildId)) > prevLevel;
          if (logEntries.length > 0 || leveledUp) {
            notifyGuild(guildId, { t: 'guild', kind: 'updated', guild: '', nick: null });
          }
        }
      }

      const awayEvent: GameEvent = {
        type: AWAY_SETTLE_EVENT_TYPE,
        payload: settled.compactEvent as unknown as Record<string, unknown>,
      };
      await runFollowUps(db, [
        eventsInsert(uid, [awayEvent], nowISO, Object.keys(counterInc).length > 0, null),
        activeDayUpsert(uid, nowISO),
        ...(nextVersion % SNAPSHOT_EVERY === 0 ? [snapshotInsert(uid, settled.nextState, nowISO)] : []),
      ]);

      sendOk(res, {
        ok: true,
        msg: `방치 ${Math.round(settled.settledMs / 60_000)}분 정산 완료 (${settled.catches}마리)`,
        state: settled.nextState,
        version: nextVersion,
        summary: settled.summary,
      });
      return;
    }

    case 'idle.rewindQueue': {
      const spotId = body.spotId;
      const durationMin = body.durationMin;
      if (
        typeof spotId !== 'string'
        || spotId === 'championship'
        || spotById(spotId as SpotId) === undefined
        || !isFiniteNumber(durationMin)
        || durationMin <= 0
      ) {
        throw new ApiError(400, 'bad-request');
      }
      const spot = spotId as SpotId;
      const nowMs = Date.parse(nowISO);
      const durationMs = Math.min(DEFAULT_MAX_IDLE_WINDOW_MS, Math.max(1_000, Math.round(durationMin * 60_000)));
      const rewoundMs = nowMs - durationMs;
      const rewoundISO = new Date(rewoundMs).toISOString();

      await startIdleQueue(uid, spot, rewoundMs);
      const queued = await advanceIdleQueue(uid, {
        spotId: spot,
        startedAtMs: rewoundMs,
        lastProcessedAtMs: rewoundMs,
        accumulatedSummary: null,
        updatedAtMs: nowMs,
      });
      await devSetLastCatchAt(db, uid, rewoundISO);

      const mins = Math.round(durationMs / 60_000);
      sendOk(res, {
        ok: true,
        msg: queued
          ? `방치 큐와 마지막 어획 시각을 ${mins}분 전으로 되감았습니다 (${spot})`
          : `마지막 어획 시각을 ${mins}분 전으로 되감았습니다 (Valkey 미연결)`,
        data: { spotId: spot, rewoundAt: rewoundISO, queued },
      });
      return;
    }

    case 'idle.status': {
      const queue = await readIdleQueue(uid);
      const disabled = process.env.IDLE_SETTLE_DISABLED === '1';
      sendOk(res, {
        ok: true,
        msg: queue ? `활성 방치 큐: ${queue.spotId}` : '활성 방치 큐가 없습니다.',
        data: { queue, disabled },
      });
      return;
    }

    case 'idle.clear': {
      const cleared = await clearIdleQueue(uid);
      sendOk(res, {
        ok: true,
        msg: '방치 큐를 비웠습니다.',
        data: { cleared },
      });
      return;
    }

    case 'fortune.seedMonth': {
      const days = body.days;
      if (!isFiniteNumber(days)) throw new ApiError(400, 'bad-request');
      const count = await devSeedFortuneMonth(db, uid, days, nowISO);
      sendOk(res, {
        ok: true,
        msg: `최근 ${count}일치 운세 이력을 생성했습니다.`,
        data: { count },
      });
      return;
    }

    case 'fortune.seedAll21': {
      const count = await devSeedFortuneAll21(db, uid, nowISO);
      sendOk(res, {
        ok: true,
        msg: `운세 도감 ${count}종 전체를 채웠습니다.`,
        data: { count },
      });
      return;
    }

    case 'fortune.clearHistory': {
      await devClearFortunes(db, uid);
      sendOk(res, {
        ok: true,
        msg: '운세 이력을 모두 비웠습니다.',
      });
      return;
    }

    case 'guild.seedPublic': {
      const clean = body.clean === true;
      const botIds = clean ? [] : await ensureBots(db, 14);
      const result = await devSeedPublicGuilds(withTransaction, botIds, clean);
      sendOk(res, {
        ok: true,
        msg: clean
          ? `테스트 공개 길드 ${result.count}개를 정리했습니다.`
          : `테스트 공개 길드 ${result.count}개를 생성했습니다.`,
        data: result,
      });
      return;
    }

    case 'guild.joinSandbox': {
      const role = body.role;
      const memberCount = body.memberCount;
      if (typeof role !== 'string' || !GUILD_ROLES.has(role)) throw new ApiError(400, 'bad-request');
      if (memberCount !== undefined && !isFiniteNumber(memberCount)) throw new ApiError(400, 'bad-request');
      const typedRole = role as 'none' | 'member' | 'leader';
      const botIds = typedRole === 'none' ? [] : await ensureBots(db, 9);
      const result = await devJoinSandboxGuild(withTransaction, uid, botIds, typedRole, memberCount);
      if (typedRole !== 'none' && !result.guildId) {
        sendDomainFail(res, 'no-bot', '사용 가능한 테스트 봇 계정이 없어 샌드박스 길드를 만들지 못했습니다.');
        return;
      }
      sendOk(res, {
        ok: true,
        msg: typedRole === 'none'
          ? '길드 비소속 상태로 전환했습니다.'
          : `샌드박스 길드(${result.guildName ?? ''})에 ${typedRole === 'leader' ? '길드장' : '길드원'}으로 합류했습니다.`,
        data: result,
      });
      return;
    }

    case 'guild.addDummyMembers': {
      const count = body.count;
      if (!isFiniteNumber(count)) throw new ApiError(400, 'bad-request');
      const botIds = await ensureBots(db, 9);
      const outcome = await devAddDummyGuildMembers(withTransaction, uid, botIds, count);
      if (!outcome.ok) {
        sendSandboxGuildFail(res, outcome.error);
        return;
      }
      sendOk(res, {
        ok: true,
        msg: count >= 0
          ? `더미 길드원 ${outcome.changed}명을 추가했습니다.`
          : `더미 길드원 ${outcome.changed}명을 제거했습니다.`,
        data: { changed: outcome.changed },
      });
      return;
    }

    case 'guild.seedRequests': {
      const count = body.count;
      if (!isFiniteNumber(count)) throw new ApiError(400, 'bad-request');
      const botIds = await ensureBots(db, 9);
      const outcome = await devSeedGuildJoinRequests(withTransaction, uid, botIds, count);
      if (!outcome.ok) {
        sendSandboxGuildFail(res, outcome.error);
        return;
      }
      sendOk(res, {
        ok: true,
        msg: `길드 가입 신청 ${outcome.count}건을 생성했습니다.`,
        data: { count: outcome.count },
      });
      return;
    }

    case 'guild.setLevel': {
      const level = body.level;
      if (!isFiniteNumber(level)) throw new ApiError(400, 'bad-request');
      const outcome = await devSetGuildLevel(withTransaction, uid, level);
      if (!outcome.ok) {
        sendSandboxGuildFail(res, outcome.error);
        return;
      }
      sendOk(res, {
        ok: true,
        msg: `길드 레벨을 Lv.${outcome.level}로 설정했습니다.`,
        data: { level: outcome.level, total: outcome.total },
      });
      return;
    }

    case 'guild.setBonuses': {
      const rank = body.rank;
      if (!isFiniteNumber(rank)) throw new ApiError(400, 'bad-request');
      const outcome = await devSetGuildBonusRanks(withTransaction, uid, rank);
      if (!outcome.ok) {
        sendSandboxGuildFail(res, outcome.error);
        return;
      }
      sendOk(res, {
        ok: true,
        msg: `길드 보너스 단계를 ${outcome.rank}단계로 설정했습니다.`,
        data: { rank: outcome.rank },
      });
      return;
    }

    case 'guild.resetLimits': {
      await withTransaction(tx => devResetGuildDailyLimits(tx, uid, today));
      await devSetGuildEnhanceResetCount(db, uid, 0);
      sendOk(res, {
        ok: true,
        msg: '길드 일일 기여·이름 변경·강화 초기화 횟수를 리셋했습니다.',
      });
      return;
    }

    case 'guild.createInvite': {
      const expired = body.expired === true;
      const outcome = await devCreateTestInvite(withTransaction, uid, expired);
      if (!outcome.ok) {
        sendSandboxGuildFail(res, outcome.error);
        return;
      }
      sendOk(res, {
        ok: true,
        msg: expired ? '만료된 테스트 초대 키를 발급했습니다.' : '유효한 테스트 초대 키를 발급했습니다.',
        data: { code: outcome.code, key: outcome.key, expired },
      });
      return;
    }

    case 'friends.seed': {
      const mode = body.mode;
      if (typeof mode !== 'string' || !FRIEND_MODES.has(mode)) throw new ApiError(400, 'bad-request');
      const typedMode = mode as 'incoming' | 'accepted' | 'outgoing' | 'clear';
      const botIds = typedMode === 'clear' ? [] : await ensureBots(db, 3);
      const count = await devSeedFriends(db, uid, botIds, typedMode);
      sendOk(res, {
        ok: true,
        msg: `친구 목록 시딩 완료 (${typedMode}, ${count}건)`,
        data: { mode: typedMode, count },
      });
      return;
    }

    case 'blocks.seed': {
      const mode = body.mode;
      if (typeof mode !== 'string' || !BLOCK_MODES.has(mode)) throw new ApiError(400, 'bad-request');
      const typedMode = mode as 'add' | 'clear';
      const botIds = typedMode === 'clear' ? [] : await ensureBots(db, 2);
      const count = await devSeedBlocks(withTransaction, uid, botIds, typedMode);
      sendOk(res, {
        ok: true,
        msg: `차단 목록 시딩 완료 (${typedMode}, ${count}건)`,
        data: { mode: typedMode, count },
      });
      return;
    }

    case 'mail.sendTest': {
      const preset = body.preset;
      if (typeof preset !== 'string' || !MAIL_PRESETS.has(preset)) throw new ApiError(400, 'bad-request');
      const typedPreset = preset as 'notice' | 'rewards' | 'cosmetics' | 'boatSkin';
      const sent = await devSendTestMail(db, uid, typedPreset, nowISO);
      notifyUser(uid, { t: 'mail' });
      sendOk(res, {
        ok: true,
        msg: `테스트 우편을 발송했습니다 (${typedPreset})`,
        data: { id: sent.id, preset: typedPreset },
      });
      return;
    }

    case 'mail.clearMine': {
      const deleted = await devClearUserMails(db, uid);
      sendOk(res, {
        ok: true,
        msg: `내 우편 ${deleted}통을 삭제했습니다.`,
        data: { deleted },
      });
      return;
    }

    case 'codes.resetMine': {
      await devClearUserCouponRedemptions(db, uid);
      sendOk(res, {
        ok: true,
        msg: '쿠폰 사용 이력을 초기화했습니다.',
      });
      return;
    }

    case 'codes.createTest': {
      const kind = body.kind;
      if (typeof kind !== 'string' || !CODE_KINDS.has(kind)) throw new ApiError(400, 'bad-request');
      const typedKind = kind as 'coupon-active' | 'coupon-expired' | 'relief';
      const created = await devCreateTestCode(db, typedKind, nowISO);
      sendOk(res, {
        ok: true,
        msg: `테스트 코드를 생성했습니다: ${created.code}`,
        data: { code: created.code, kind: typedKind },
      });
      return;
    }

    case 'events.manage': {
      const kind = body.kind;
      const action = body.action;
      if (
        typeof kind !== 'string'
        || !EVENT_KINDS.has(kind as LiveEventKind)
        || typeof action !== 'string'
        || !EVENT_ACTIONS.has(action)
      ) {
        throw new ApiError(400, 'bad-request');
      }
      const typedKind = kind as LiveEventKind;
      const typedAction = action as 'create' | 'end' | 'seedAlmost' | 'seedComplete' | 'seedTie' | 'clear';
      if (typedAction === 'seedTie' && typedKind !== 'draw') {
        throw new ApiError(400, 'bad-request');
      }
      const reuseActive = body.reuseActive === true;
      const botIds = (typedAction === 'seedAlmost' || typedAction === 'seedComplete' || typedAction === 'seedTie')
        ? await ensureBots(db, 9)
        : [];
      const result = await devManageEvent(withTransaction, uid, botIds, typedKind, typedAction, nowISO, { reuseActive });
      sendOk(res, {
        ok: true,
        msg: result.msg,
        data: { kind: typedKind, action: typedAction, ...(result.eventId ? { eventId: result.eventId } : {}) },
      });
      return;
    }

    case 'rank.injectWeekly': {
      const fame = body.fame;
      const sellGold = body.sellGold;
      const seedDummies = body.seedDummies === true;
      if (fame !== undefined && (!isFiniteNumber(fame) || fame < 0)) throw new ApiError(400, 'bad-request');
      if (sellGold !== undefined && (!isFiniteNumber(sellGold) || sellGold < 0)) throw new ApiError(400, 'bad-request');
      const botIds = seedDummies ? await ensureBots(db, 9) : [];
      await devInjectWeeklyRanking(db, uid, botIds, { fame, sellGold, seedDummies }, nowISO);
      sendOk(res, {
        ok: true,
        msg: '주간 랭킹 데이터를 주입했습니다.',
      });
      return;
    }

    case 'live.notice': {
      const mode = body.mode;
      const text = body.text;
      if (typeof mode !== 'string' || !NOTICE_MODES.has(mode)) throw new ApiError(400, 'bad-request');
      const typedMode = mode as 'post' | 'clear';
      const count = await devManageTestNotice(db, typedMode, typeof text === 'string' ? text : undefined, nowISO);
      try {
        notifyAll({ t: 'notices', notices: await listLiveNotices(db) });
      } catch {
        // 실시간 허브 미연결 시에도 DB 반영 성공을 유지한다
      }
      sendOk(res, {
        ok: true,
        msg: typedMode === 'post' ? '테스트 공지를 등록했습니다.' : `테스트 공지 ${count}건을 삭제했습니다.`,
        data: { mode: typedMode, count },
      });
      return;
    }

    case 'live.chat': {
      const channel = body.channel;
      const text = body.text;
      const staff = body.staff === true;
      if (typeof channel !== 'string' || !CHAT_CHANNELS.has(channel)) throw new ApiError(400, 'bad-request');
      const typedChannel = channel as 'global' | 'local' | 'guild';
      const guildId = typedChannel === 'guild' ? await guildIdOf(db, uid) : null;
      if (typedChannel === 'guild' && !guildId) {
        sendDomainFail(res, 'no-guild', '소속 길드가 없어 길드 채팅을 보낼 수 없습니다.');
        return;
      }
      let senderUid: string;
      if (staff) {
        senderUid = uid;
      } else {
        const bots = await ensureBots(db, 1);
        if (bots.length === 0) {
          sendDomainFail(res, 'no-bot', '사용 가능한 테스트 봇 계정이 없습니다.');
          return;
        }
        senderUid = bots[0];
      }
      const safeText = typeof text === 'string' && text.trim().length > 0 ? text.trim() : '[QA] 테스트 채팅 메시지';
      const inserted = await devInsertTestChat(db, senderUid, typedChannel, guildId, safeText, nowISO);
      try {
        const identity = await liveIdentity(db, senderUid);
        const line: ChatLine = {
          id: Number(inserted.id),
          uid: senderUid,
          nick: identity.nick ?? '테스트어부',
          text: [...safeText].slice(0, 100).join(''),
          at: nowISO,
          ...(staff ? { staffBadge: 'admin' as const } : {}),
        };
        if (typedChannel === 'guild' && guildId) {
          notifyGuild(guildId, { t: 'chat', room: 'guild', line });
        } else {
          notifyAll({ t: 'chat', room: typedChannel, line });
        }
      } catch {
        // 실시간 허브 미연결 시에도 DB 반영 성공을 유지한다
      }
      sendOk(res, {
        ok: true,
        msg: `${typedChannel} 채널에 테스트 채팅을 보냈습니다.`,
        data: { id: inserted.id, channel: typedChannel },
      });
      return;
    }

    case 'live.catchFx': {
      const bots = await ensureBots(db, 1);
      const p = await presenceOf(uid).catch(() => null);
      try {
        broadcastCatchFx(uid, { fishId: 'tuna', form: 'variant' });
        if (bots[0] && p && isKnownLocation({ kind: 'region', id: p.region })) {
          const pos = p.bob ?? { x: p.x, y: p.y };
          notifyUser(uid, {
            t: 'catchFx',
            uid: bots[0],
            region: p.region as RegionId,
            x: pos.x,
            y: pos.y,
            toX: p.x,
            toY: p.y - 6,
            fishId: 'tuna',
            form: 'variant',
          });
        }
      } catch {
        // 실시간 허브 미연결 시에도 성공 응답을 반환한다
      }
      sendOk(res, {
        ok: true,
        msg: '실시간 어획 연출을 트리거했습니다.',
        data: { fishId: 'tuna', form: 'variant', hasPresence: p !== null },
      });
      return;
    }

    case 'live.staffBadge': {
      const show = body.show;
      if (typeof show !== 'boolean') throw new ApiError(400, 'bad-request');
      const updated = await devSetStaffBadge(db, uid, show);
      if (!updated) {
        sendDomainFail(res, 'not-staff', '관리자 명부에 등록된 계정이 아닙니다.');
        return;
      }
      sendOk(res, {
        ok: true,
        msg: show ? '운영진 채팅 배지를 켰습니다.' : '운영진 채팅 배지를 껐습니다.',
        data: { show },
      });
      return;
    }

    case 'integrity.action': {
      const mode = body.mode;
      const stage = body.stage;
      if (typeof mode !== 'string' || !INTEGRITY_MODES.has(mode)) throw new ApiError(400, 'bad-request');
      if (mode === 'get') {
        const info = await devGetIntegrity(db, uid);
        sendOk(res, {
          ok: true,
          msg: `무결성 단계 ${info.stage} (압력 ${info.pressure}, 표본 ${info.samples})`,
          data: info,
        });
        return;
      }
      if (mode === 'set') {
        if (stage !== 0 && stage !== 1 && stage !== 2) throw new ApiError(400, 'bad-request');
        await devSetIntegrityStage(db, uid, stage, nowISO);
        const info = await devGetIntegrity(db, uid);
        sendOk(res, {
          ok: true,
          msg: `무결성 단계를 ${stage}로 설정했습니다.`,
          data: info,
        });
        return;
      }
      await devResetIntegrity(db, uid);
      sendOk(res, {
        ok: true,
        msg: '무결성 상태와 이력을 초기화했습니다.',
        data: { stage: 0, pressure: 0, samples: 0 },
      });
      return;
    }

    case 'consent.reset': {
      await devClearUserConsent(db, uid);
      sendOk(res, {
        ok: true,
        msg: '약관 수락 기록을 초기화했습니다.',
      });
      return;
    }

    case 'consent.grant': {
      await db.execute(grantDevConsentFragment(uid, nowISO));
      sendOk(res, {
        ok: true,
        msg: '약관 수락 기록을 복구했습니다.',
      });
      return;
    }

    case 'daily.resetAll': {
      const { loaded, row, instances, records } = await ensureLoadedSave(db, withTransaction, uid, null, false);
      const state = assembleState(row, instances, records, loaded.counters, loaded.clearedNamed);
      const nextState: GameState = {
        ...state,
        fortune: null,
        potions: {},
        namedPity: { day: today, misses: 0, fails: 0, wounds: {} },
      };
      const readVersion = Number(row.version);
      const nextVersion = readVersion + 1;
      const committed = await withTransaction(async tx => {
        const ok = await commitAction(tx, versionUpdate(uid, nextState, readVersion, nowISO), []);
        if (!ok) return false;
        await devClearTodayFortune(tx, uid, today);
        await devBountyShiftDailyReset(tx, uid, nowISO);
        await devResetGuildDailyLimits(tx, uid, today);
        return true;
      });
      if (!committed) throw new ApiError(409, 'version-conflict');
      sendOk(res, {
        ok: true,
        msg: '오늘 운세·수배·길드 일일 제한을 모두 초기화했습니다.',
        state: nextState,
        version: nextVersion,
      });
      return;
    }

    default:
      throw new ApiError(400, 'bad-request');
  }
}
