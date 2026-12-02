// 액션 API — 모든 상태 변경의 유일한 서버 경로 (서버 권위 v0.5.0, Node 런타임)
// 규칙 실행은 applyAction — 클라이언트 LocalGameGateway와 같은 리듀서.
// 저장 모델(0005): saves_current(유저당 1행, 낙관 락) + events(append-only 정본 스트림)
// + saves(스냅샷 아카이브 — 50액션마다 append, 롤백 안전망).
// DB는 Postgres 직접 연결(DATABASE_URL)로 읽고 쓴다. 표마다 쓰기를 맡는 저장 모듈이 하나씩 있고,
// 이 파일은 읽기 → 규칙 실행 → 확정 → 응답의 순서만 조율한다. 요청 사용자는 로그인 세션으로 정한다.
//
// 왕복 순서: 상태 읽기 1회 → (캐치면 도감·가방 수 1회, 가방이 가득 차면 방생 후보 1회) → 확정 1회 → 응답.
// 이벤트·주기 스냅샷처럼 유실을 허용하는 쓰기는 응답 뒤에 한 번에 실행하고, 캐치의 의뢰 진행도와 길드 기여·항해일지는 응답 전에 반영한다.
// 일일 운세 이력은 확정 문장 안에서 쓴다.
//
// ⚠️ 시그니처는 Node 스타일(req, res)만 쓴다 — Web 표준 시그니처로 배포했다가 전부 500이 났던
// 사고의 재발을 막기 위해서다. default export = Node 시그니처.
import type { SQL } from 'drizzle-orm';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterResponse } from './_server/afterResponse.js';
import {
  acquireIdleSettleLock,
  advanceIdleQueue,
  clearIdleQueue,
  readIdleQueue,
  releaseIdleSettleLock,
  startIdleQueue,
  touchIdleQueueCatch,
} from './_server/idleQueue.js';
import { markRateLimitReason } from './_server/httpMetrics.js';
import { broadcastCatchFx, notifyGuild, setBoat, setFame, setNick } from './_server/livePresence.js';
import { isPrerenderRequest } from './_server/prerender.js';
import { widgetHub } from './_server/widgetHub.js';
// 확장자(.js) 필수 — Node 순수 ESM 로더가 src 모듈을 그대로 import한다
import { migrate, newState } from '../src/game/rules/logic.js';
import type { FishInstance, FormId, FormRecord, GameState, Judgment } from '../src/game/rules/logic.js';
import {
  autoLockKey, buildCatchInfo, canFish, catchFameOf, decideCatchAutoLock, FISH, fishPool, formName, instanceFish,
  evictionPriceRows, makeInstance, nextDexRec, pickEvict, priceOf, pruneAutoLockedIds, RARITY_ORDER,
  rodStats, timingPos, matchBountyCatch, rollCatchExtras,
} from '../src/game/rules/logic.js';
import {
  buildWidgetBagSummary,
  buildWidgetCatchItem,
  findWidgetSpot,
  resolveEventCatchValue,
  resolveSpotSeaTheme,
  widgetFishById,
} from '../src/game/rules/widget.js';
import type { WidgetBagSummary, WidgetCatchValue } from '../src/game/rules/widget.js';
import { fishById } from '../src/game/content/fish.js';
import { catalogFishById } from '../src/game/content/catalog.js';
import { demoteJudgment, evaluateCatchTiming, isEventCatchPayload, spotRuleProfileOf } from '../src/game/rules/catchPipeline.js';
import { appliedSlots, applyEnergyGain, planOverflow } from '../src/game/rules/cooking.js';
import { isFirstCatchSpot, needsLegacyFirstCatchMigration } from '../src/game/rules/firstCatch.js';
import { drawNamedEncounter, speciesPityCandidates } from '../src/game/rules/pity.js';
import { ensureFortune, fortuneEntryOf, fortuneScoreOf, fortuneScoreRange, totalLuckMultOf } from '../src/game/rules/fortune.js';
import type { DailyFortune, FortuneKind } from '../src/game/rules/fortune.js';
import { bountyById, isQuestOffered } from '../src/game/content/bounties.js';
import type { BountyKind, BountyQuest } from '../src/game/content/bounties.js';
import type { SpotId } from '../src/game/content/spots.js';
import { EVENT_FISH, EVENT2_SETTLEMENT_RATES, EVENT2_STANDARD_SPEC, EVENT2_ZONE, EVENT_HAT_IDS } from '../src/game/content/eventFish.js';
import type { Coupon } from '../src/game/content/coupons.js';
import { COUPONS } from '../src/game/content/coupons.js';
import { applyAction, drawCatch, namedWeightBonus, pickScalars, prepareCatchDraw } from '../src/game/rules/actions.js';
import type { ActionDeps, ApplyOutcome, DebugStepInput, GameAction, GameEvent, ReleasedFish, StatePatch, StateWrites } from '../src/game/rules/actions.js';
import { AWAY_SETTLE_EVENT_TYPE } from '../src/game/rules/away.js';
import { DEFAULT_MAX_IDLE_WINDOW_MS, settleIdleWindow } from '../src/game/rules/awaySettle.js';
import type { IdleSettleResult } from '../src/game/rules/awaySettle.js';
import { achievementBonusesOf, counterIncrementsForEvents, evaluateAchievements } from '../src/game/rules/achievements.js';
import { bagCapacityOf, createPlayerContext } from '../src/game/rules/effects.js';
import type { AchievementCounters } from '../src/game/content/achievements.js';
import { ACHIEVEMENTS } from '../src/game/content/achievements.js';
import { encounterQuests } from '../src/game/rules/rules.js';
import type { BountyCtx } from '../src/game/rules/rules.js';
import { parseAction } from '../src/game/rules/actionSchema.js';
import {
  isDebugTableCommand, parseBountyResetKind, parseSnapshotBounty, reduceDebug, revokeUnmetClaimableAchievements,
} from '../src/game/rules/debug.js';
import { guestActionVerdict, guestCouponVerdict } from '../src/game/rules/guest.js';
import type { DebugTableCommand } from '../src/game/rules/debug.js';
import { event2CommonWeightOf } from '../src/game/rules/events.js';
import { expiredTicketIssuedAt } from '../src/game/rules/challenge.js';
import { clearsOf, splitQuestRows } from '../src/game/rules/bountyRows.js';
import type { QuestRow } from '../src/game/rules/bountyRows.js';
import { gameDayOf, gameDayStartISO, previousGameDayISO } from '../src/game/rules/time.js';
import type { DayPhase } from '../src/game/rules/time.js';
import { aggregateIntegrityEvaluations, parseIntegrityConfig, processIntegrityInput } from '../src/game/rules/integrity.js';
import type { IntegrityEvaluation, IntegrityInput, IntegrityState } from '../src/game/rules/integrity.js';
import { checkNickname, pickGuestName } from '../src/game/rules/nickname.js';
import { powerZones, rodPower } from '../src/game/rules/stats.js';
import { MIN_ACTION_GAP_MS, SNAPSHOT_EVERY } from '../src/game/rules/balance.js';
import { catchWaitMs } from '../src/game/rules/pacing.js';
import { APP_VERSION } from '../src/version.js';
import { staleClient } from './_server/clientBuild.js';
import { sessionOf } from './_auth/session.js';
import { database } from './_db/client.js';
import type { Executor } from './_db/client.js';
import {
  abandonFragments, abandonGate, acceptFragments, bountyRestoreFragments, challengeFragments, clearFragment,
  consumeDeliveryFragment, debugFragment, deliveryGate, expiredCleanup, isQuestProgressComplete,
  namedClearDeleteFragment, namedClearInsertFragment, namedClearReplaceFragments, readSnapshotBounty,
  runAdvanceProgress, runAdvanceProgressDeltas, ticketFragment, ticketRowsFragment,
} from './_data/bounty.js';
import { consumeCoupon, consumeRelief, findCouponForUser, findRelief } from './_data/codes.js';
import type { DynamicCouponForUser } from './_data/codes.js';
import { claimMailFragment, claimableMail, sendIdempotentMail, snowmanGiftMailFragment } from './_data/mailbox.js';
import { COMMIT_GUARD, commitAction, commitConsumingCode, commitGated, runFollowUps } from './_data/commit.js';
import {
  counterClearFragment, counterRestoreFragments, counterSetFragment, counterUpsertFragment,
} from './_data/achievements.js';
import { catchLookup, evictionCandidates, latestLegacySave, loadContext, loadRecords, ownedNormalForms } from './_data/load.js';
import type { BountyRows, InstanceRow, RecordRow, StateRow } from './_data/load.js';
import { lastLetterAt, letterFragment } from './_data/mail.js';
import { ensureProfile, nicknameTaken, profileExists, setNicknameFragment } from './_data/profile.js';
import { ALWAYS_GUARD, blobInput, commitDebugBatch, instRow, seedState, snapshotInsert, stateRow, versionUpdate, writeFragments } from './_data/save.js';
import { eventsInsert } from './_data/telemetry.js';
import { activeDayUpsert } from './_data/activity.js';
import { recordDailyFortuneFragment, upsertDailyFortuneFragment } from './_data/fortune.js';
import {
  activeEventOfKind, activeEventsOfKind, championshipSettleGate, findSettleableChampionshipRow,
  readChampionshipRow, settleChampionshipFragment, trioTargetsOf, upsertChampionshipCatchFragment,
  upsertTrioProgressBatchFragment, upsertTrioProgressFragment,
} from './_data/events.js';
import { guildTotalOf, recordGuildActivity } from './_data/guilds.js';
import { integrityEventFragment, integrityStateFragment, readIntegrityState } from './_data/integrity.js';
import { loadWidgetSummary } from './_data/widget.js';
import { weeklyFameFragment, weeklySellGoldFragment } from './_data/rank.js';
import {
  GUILD_LEVEL_FLOORS, GUILD_MAX_LEVEL, NO_GUILD_EFFECTS, contributionFor, guildEffectsOf, guildLevelOf,
} from '../src/game/rules/guild.js';
import type { GuildEffects, GuildLogKind } from '../src/game/rules/guild.js';

export type { BountyRows } from './_data/load.js';

export const SANTA_HAT_GIFT_KEY = 'santa-hat-2026-gift';
const SANTA_HAT_GIFT_START_MS = Date.parse('2026-11-26T15:00:00.000Z');
const SANTA_HAT_GIFT_END_EXCLUSIVE_MS = Date.parse('2026-12-31T15:00:00.000Z');

/** 겨울맞이 산타모자 기간 접속 선물 활성 여부를 판정한다 (KST 2026-11-27 00:00 ~ 2026-12-31 23:59:59) */
export function isSantaHatGiftActive(nowIso: string): boolean {
  if (process.env.SANTA_HAT_GIFT_ENABLED === '0' || process.env.SANTA_HAT_GIFT_ENABLED === 'false') {
    return false;
  }
  const ms = Date.parse(nowIso);
  return Number.isFinite(ms) && ms >= SANTA_HAT_GIFT_START_MS && ms < SANTA_HAT_GIFT_END_EXCLUSIVE_MS;
}

// 창 식별자 형식 — 클라이언트는 crypto.randomUUID()를 쓴다
const CLIENT_ID_PATTERN = /^[0-9a-f-]{36}$/;
/** 창 인계 기준(ms) — 마지막으로 상태를 저장한 창이 이 시간 안에 조작했으면 다른 창의 액션은 423이고,
 *  지나면 이 액션이 창을 넘겨받는다 */
export const ACTIVE_CLIENT_HOLD_MS = 2 * 60_000;

/** 저장 행의 스칼라와 blob만으로 조립한 상태 — 개체·도감은 비어 있다. 낚싯대·유물 판정에만 쓴다 */
function scalarState(row: StateRow, counters: Record<string, number> = {}, clearedNamed: string[] = []): GameState {
  return migrate({ ...blobInput(row.data), gold: Number(row.gold),
    fame: Number(row.fame), boat: row.boat, rod: row.rod, bag: [], exhibit: [], dex: {},
    achievementCounters: counters, clearedNamed });
}

/** 추첨 가중치 입력 — 위치가 있는 수동 캐치만 sample이고, 위치 없는 정규 수동 캐치는 manual-missing-pos,
 *  auto 캐치·위치 없는 선수권 수동 캐치·다른 게임 조작은 연속을 끊는다.
 *  boot와 읽기 전용 스냅샷은 플레이 조작이 아니라 연속에 영향을 주지 않는다. */
function integrityInputOf(action: GameAction, row: StateRow, atMs: number): IntegrityInput | null {
  if (action.type === 'boot' || action.type === 'debugSnapshot'
    || action.type === 'startIdle' || action.type === 'stopIdle' || action.type === 'settleIdle') return null;
  if (action.type !== 'catch') return { kind: 'action-break', at: atMs };
  const profile = spotRuleProfileOf(action.spot);
  const rodLevel = profile.rodSpec.kind === 'standard' ? profile.rodSpec.rodLevel : row.rod;
  const pos = timingPos(action.biteElapsed, rodStats(rodLevel).sweep);
  if (action.judgment === 'auto') return { kind: 'catch-break', at: atMs };
  if (pos !== null) return { kind: 'sample', pos, at: atMs };
  return profile.mode === 'event'
    ? { kind: 'catch-break', at: atMs }
    : { kind: 'manual-missing-pos', at: atMs };
}
import { reportServerIssue } from './observability.js';
import { ApiError, toApiError } from './errors.js';
import { debugTriggerAllowed, importVerdict, isListedAdmin } from './devAccess.js';

type Req = IncomingMessage & { body?: unknown };
type Res = ServerResponse & { status: (code: number) => Res; json: (body: unknown) => void };

/** 개발 도구 테이블 명령 → 본인 행에 대한 쓰기 계획. 시각 기준은 도전권 판정·일일 한도와 같은 함수를 쓴다 */
export type DebugTablePlan =
  | { table: string; op: 'delete'; since?: { column: string; iso: string }; kind?: BountyKind }
  | { table: string; op: 'update'; values: Record<string, unknown> };
export function debugTablePlan(
  command: DebugTableCommand,
  nowMs: number,
  args: Record<string, unknown> = {},
): DebugTablePlan {
  switch (command) {
    case 'bounty.expireTickets':
      return { table: 'bounty_tickets', op: 'update', values: { issued_at: expiredTicketIssuedAt(nowMs) } };
    case 'bounty.clearTickets':
      return { table: 'bounty_tickets', op: 'delete' };
    case 'bounty.resetToday': {
      const kind = parseBountyResetKind(args);
      return {
        table: 'bounty_clears',
        op: 'delete',
        since: { column: 'cleared_at', iso: gameDayStartISO(new Date(nowMs).toISOString()) },
        ...(kind === 'general' || kind === 'named' ? { kind } : {}),
      };
    }
    case 'bounty.clearProgress':
      return { table: 'bounty_progress', op: 'delete' };
  }
}

// 첫 조우일은 유저 체감 날짜 — 서버는 UTC라 KST(UTC+9)로 고정 계산 (친구 그룹 전원 한국).
// 달력 날짜다. 바운티 헌팅의 하루(의뢰 배정·만료·클리어 한도)는 06:00 경계의 게임 날짜를 쓴다(gameDayOf).
const todayKST = (): string => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 도감 기록 행 → GameState['dex'] 변환 */
export function recordsToDex(records: readonly RecordRow[]): GameState['dex'] {
  const dex: GameState['dex'] = {};
  for (const r of records) {
    (dex[r.fish_id] ??= {})[r.form as keyof GameState['dex'][string]] =
      { count: Number(r.count), maxSize: r.max_size, first: r.first_caught?.slice(0, 10) ?? null };
  }
  return dex;
}

/** 3소스 + 런타임 업적 근거 → GameState 조립. 카운터·토벌 기록은 표에 있고 저장 blob에는 넣지 않는다 */
function assemble(row: StateRow, instances: InstanceRow[], records: RecordRow[],
  counters: Record<string, number>, clearedNamed: string[]): GameState {
  const bag: FishInstance[] = [];
  const exhibit: FishInstance[] = [];
  for (const r of instances) {
    const inst: FishInstance = {
      uid: r.uid, fishId: r.fish_id, form: r.form as FishInstance['form'],
      size: r.size, caughtAt: r.caught_at, spot: r.spot as FishInstance['spot'],
      judgment: r.judgment as FishInstance['judgment'],
      locked: r.locked === true,
    };
    if (r.slot === null || r.slot === undefined) bag.push(inst);
    else exhibit[r.slot] = inst;
  }
  const dex = recordsToDex(records);
  // blob에 남은 나머지(coupons·locked 등)를 얹고 migrate로 위생 처리.
  // 카운터·토벌 기록은 표에서 읽은 런타임 값으로 덮어 저장 blob과 무관하게 판정한다
  return migrate({ ...blobInput(row.data), gold: Number(row.gold), fame: Number(row.fame),
    boat: row.boat, rod: row.rod, bag, exhibit, dex,
    achievementCounters: counters, clearedNamed });
}

/** 알려진 업적이 모두 확정(claimable·claimed)인가 — 미확정이 남아 있으면 도감을 읽어 재평가해야 한다 */
const achievementsDecided = (map: GameState['achievements']): boolean =>
  ACHIEVEMENTS.every(a => map[a.id] === 'claimable' || map[a.id] === 'claimed');

/** 진행 행(DB 표기) → 판정 함수의 입력 */
const questRows = (rows: BountyRows): QuestRow[] =>
  rows.progress.map(p => ({ questId: p.quest_id, progress: Number(p.progress), startedAt: p.started_at }));

/** DB 행 → 리듀서 주입 진실. 하루의 시작 이전에 수주하고 마치지 못한 의뢰는 없는 것으로 친다(진행도·도전권 포함).
 *  마쳐서 보상을 받을 수 있는 의뢰는 날이 바뀌어도 남는다. 미등록 의뢰 행은 무시한다.
 *  클리어는 갈래별로 센다 */
export function toBountyCtx(rows: BountyRows, dayStartISO: string): BountyCtx {
  const { live } = splitQuestRows(questRows(rows), dayStartISO);
  return {
    clearsToday: clearsOf(rows.clears.map(c => ({ kind: c.kind, clearedAt: c.cleared_at })), dayStartISO),
    tickets: rows.tickets.map(t => ({
      questId: t.quest_id, issuedAt: t.issued_at,
    })),
    complete: live.filter(r => r.progress >= bountyById(r.questId)!.count).map(r => r.questId),
    active: live.map(r => r.questId),
  };
}

/** 정리할 만료 의뢰 — 의뢰 id와 수량(SQL이 같은 조건을 다시 걸 때 쓴다) */
export function expiredQuests(rows: BountyRows, dayStartISO: string): { id: string; count: number }[] {
  return splitQuestRows(questRows(rows), dayStartISO).expired
    .map(r => ({ id: r.questId, count: bountyById(r.questId)!.count }));
}

/** 개체·도감 스킵 — 이 액션들의 리듀서는 스칼라/blob만 건드린다(가방·도감 무접촉 검증됨):
 * sendLetter/setNickname(상태불변) · boot(그날 첫 접속이면 운세 스칼라만 고정) · upgradeRod/buyBoat/travel(스칼라만) · redeemCoupon/seeTutorial/wearOutfit/buyOutfit/changeClothes/buyHat/wearHat(골드·blob만).
 * debug는 도감 명령(dex.completeZone)이 있어 스킵하지 않는다.
 * deliverBounty·abandonQuest는 서버 주입 완료 여부만 보니 스킵 유지.
 * exchangeArtifact·levelUpArtifact는 재료(items)와 유물·레벨 맵이 모두 blob이라 스킵한다.
 * 요리(cook·cancelCook·eat·transmuteEnergy)는 아이템 수량·조리 상태·대기열·슬롯이 모두 blob이라 가방 개체를 쓰지 않고, 기운 대상 설정과 환불 안내 닫기는 blob 스칼라만 바꾼다.
 * extractEnergy는 가방 개체를 소비하므로 스킵하지 않는다.
 * acceptQuest는 네임드 라이선스 도감 판정을 상태로 보므로(records 필요) 스킵 금지 —
 * 스킵하면 dex가 빈 채로 조립되어 네임드 수주 시 도감과 무관하게 dex-incomplete 422가 된다.
 * 회귀 가드는 acceptQuest가 이 경로에 포함되지 않음을 검증한다. */
export const SKIP_DETAIL = new Set([
  'boot', 'sendLetter', 'upgradeRod', 'buyBoat', 'travel', 'redeemCoupon', 'catch',
  'setNickname', 'deliverBounty', 'abandonQuest', 'exchangeArtifact', 'levelUpArtifact', 'claimMail', 'seeTutorial',
  'wearOutfit', 'buyOutfit', 'changeClothes', 'buyHat', 'wearHat',
  'cook', 'cancelCook', 'eat', 'transmuteEnergy', 'usePotion', 'setEnergyTarget', 'resetEnergyTargets', 'dismissBaitRefund', 'setAutoLockOnCatch',
  'enterEventZone', 'leaveEventZone', 'settleEventReward',
  'startIdle',
  'debugSnapshot',
]);

export function isIdleSettleDisabled(): boolean {
  const v = process.env.IDLE_SETTLE_DISABLED;
  return v === '1' || v === 'true';
}

/** 수배 진실이 필요한 액션 — 라이선스·일일 카운트·진행도·도전권은 전용 표에 있다 */
const BOUNTY_ACTIONS = new Set(['acceptQuest', 'deliverBounty', 'abandonQuest', 'resolveChallenge', 'catch', 'stopIdle', 'settleIdle']);

/** 길드가 필요한 액션 — 보너스 효과를 쓰거나(캐치, 판매, 전시대 회수의 가방 상한) 기여를 쌓는다(명성을 얻는 캐치·지원 코드,
 *  의뢰 클리어). 이사 코드와 개발 도구는 플레이로 얻은 명성이 아니라 기여로 세지 않는다.
 *  네임드 결투 성공(resolveChallenge)은 명성을 주지 않고 납품을 열 뿐이라, 토벌 기여와 항해일지는 뒤이은 납품(deliverBounty)이 한 번만 쓴다 */
const GUILD_ACTIONS = new Set(['catch', 'sell', 'exhibit', 'deliverBounty', 'claimRelief', 'stopIdle', 'settleIdle']);

/** 주간 명성 집계 제외 액션 — 비게임플레이 주입(이사·개발 명령·지원 코드)은 주간 순위에 넣지 않는다 */
const WEEKLY_FAME_EXCLUDED = new Set(['import', 'debug', 'debugBatch', 'claimRelief']);

// 액션 페이싱 게이트 — 서버 추첨으로 가치를 생성하는 catch(last_catch_at 기준)와
// 쓰기 비용이 큰 sendLetter(letters 최근 발송 시각 기준)만 각각 독립 간격을 검사한다.
// 그 밖의 일반 액션에는 saves_current.updated_at 기반 간격 제한을 두지 않는다.

const isPlainRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** 개발 도구 fortune.set 인자 검증 — 12종 kind, 3등급은 index 생략 시 5 허용(3 거부), 1·2등급은 3|5 필수, 선택 score는 해당 강도 구간 정수만 허용 */
export function parseFortuneSetArgs(args: unknown): { kind: FortuneKind; index: 3 | 5; score?: number } | null {
  if (!isPlainRecord(args) || typeof args.kind !== 'string') return null;
  const tier5 = fortuneEntryOf(args.kind as FortuneKind, 5);
  if (!tier5) return null;
  let index: 3 | 5 | null = null;
  if (tier5.tier === 3) {
    if (args.index === undefined || args.index === 5) index = 5;
  } else if (args.index === 3 || args.index === 5) {
    index = args.index;
  }
  if (!index) return null;
  if (args.score !== undefined) {
    const [min, max] = fortuneScoreRange(tier5.kind, index);
    if (typeof args.score !== 'number' || !Number.isInteger(args.score) || args.score < min || args.score > max) {
      return null;
    }
    return { kind: tier5.kind, index, score: args.score };
  }
  return { kind: tier5.kind, index };
}

/** 게임 규칙 스키마(parseAction) 외 서버 전용 debug 명령(fortune.set 및 이를 포함한 debugBatch) 파싱 */
export function parseServerAction(body: unknown): GameAction | null {
  const standard = parseAction(body);
  if (standard) return standard;
  if (!isPlainRecord(body)) return null;
  if (body.type === 'debug' && body.command === 'fortune.set') {
    if (body.args !== undefined && !isPlainRecord(body.args)) return null;
    return {
      type: 'debug',
      command: 'fortune.set',
      ...(body.args !== undefined ? { args: body.args } : {}),
    };
  }
  if (body.type === 'debugBatch' && Array.isArray(body.steps) && body.steps.length > 0 && body.steps.length <= 50) {
    const steps: DebugStepInput[] = [];
    for (const step of body.steps) {
      if (!isPlainRecord(step) || typeof step.command !== 'string') return null;
      if (step.args !== undefined && !isPlainRecord(step.args)) return null;
      if (step.command !== 'fortune.set' && !parseAction({
        type: 'debug', command: step.command, ...(step.args !== undefined ? { args: step.args } : {}),
      })) {
        return null;
      }
      steps.push({ command: step.command, ...(step.args !== undefined ? { args: step.args } : {}) });
    }
    return { type: 'debugBatch', steps };
  }
  return null;
}

function applyFortuneSet(state: GameState, args: unknown, now: string): ApplyOutcome {
  const parsed = parseFortuneSetArgs(args);
  if (!parsed) return { ok: false, error: 'bad-request' };
  const day = gameDayOf(now);
  const score = parsed.score ?? fortuneScoreOf({ day, kind: parsed.kind, index: parsed.index });
  const fortune: DailyFortune = { day, kind: parsed.kind, index: parsed.index, score };
  return {
    ok: true,
    state: { ...state, fortune },
    result: { type: 'none' },
    events: [{ type: 'debug', payload: { command: 'fortune.set', args: parsed } }],
    writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
  };
}

function mergeWrites(prev: StateWrites, next: StateWrites): StateWrites {
  const removedNow = new Set(next.instancesRemoved);
  const addedNow = new Set(next.instancesAdded.map(a => a.inst.uid));
  const instancesAdded = [
    ...prev.instancesAdded.filter(a => !removedNow.has(a.inst.uid) && !addedNow.has(a.inst.uid)),
    ...next.instancesAdded,
  ];
  const instancesRemoved = [
    ...new Set([...prev.instancesRemoved.filter(u => !addedNow.has(u)), ...next.instancesRemoved]),
  ];
  const movedMap = new Map(prev.instancesMoved.map(m => [m.uid, m.slot]));
  for (const m of next.instancesMoved) movedMap.set(m.uid, m.slot);
  for (const u of removedNow) movedMap.delete(u);
  const lockedMap = new Map(prev.instancesLocked.map(l => [l.uid, l.locked]));
  for (const l of next.instancesLocked) lockedMap.set(l.uid, l.locked);
  for (const u of removedNow) lockedMap.delete(u);
  const recKey = (r: { fishId: string; form: string }) => `${r.fishId}\0${r.form}`;
  const removedRecKeys = new Set((next.recordsRemoved ?? []).map(recKey));
  const recMap = new Map(prev.records.filter(r => !removedRecKeys.has(recKey(r))).map(r => [recKey(r), r]));
  for (const r of next.records) recMap.set(recKey(r), r);
  const nextRemovedRecs = new Map((prev.recordsRemoved ?? []).filter(r => !recMap.has(recKey(r))).map(r => [recKey(r), r]));
  for (const r of next.recordsRemoved ?? []) nextRemovedRecs.set(recKey(r), r);
  return {
    instancesAdded,
    instancesRemoved,
    instancesMoved: [...movedMap.entries()].map(([uid, slot]) => ({ uid, slot })),
    instancesLocked: [...lockedMap.entries()].map(([uid, locked]) => ({ uid, locked })),
    records: [...recMap.values()],
    ...(nextRemovedRecs.size > 0 ? { recordsRemoved: [...nextRemovedRecs.values()] } : {}),
  };
}

function applyServerDebugBatch(state: GameState, steps: readonly DebugStepInput[], deps: ActionDeps): ApplyOutcome {
  let cur = state;
  const events: GameEvent[] = [];
  let writes: StateWrites = { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] };
  let chunk: DebugStepInput[] = [];

  const flushChunk = (): ApplyOutcome | null => {
    if (chunk.length === 0) return null;
    const out = applyAction(cur, { type: 'debugBatch', steps: chunk }, deps);
    chunk = [];
    if (!out.ok) return out;
    cur = out.state;
    events.push(...out.events);
    writes = mergeWrites(writes, out.writes);
    return null;
  };

  for (const s of steps) {
    if (s.command === 'fortune.set') {
      const failed = flushChunk();
      if (failed) return failed;
      const out = applyFortuneSet(cur, s.args ?? {}, deps.now);
      if (!out.ok) return out;
      cur = out.state;
      events.push(...out.events);
    } else {
      chunk.push(s);
    }
  }
  const failed = flushChunk();
  if (failed) return failed;
  return { ok: true, state: cur, result: { type: 'none' }, events, writes };
}

/** DB 단계 실행 — 실패는 그 단계의 오류 코드로 500을 던진다 */
async function step<T>(code: 'db-read' | 'db-write' | 'db-seed', context: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(500, code, context, { cause: e });
  }
}

export default async function handler(req: Req, res: Res): Promise<void> {
  try {
    await route(req, res);
  } catch (e) {
    const err = toApiError(e);
    if (err.status >= 500) await reportServerIssue(err.code, err.cause ?? err, err.context);
    if (typeof err.context.retryAfter === 'string') res.setHeader?.('Retry-After', err.context.retryAfter);
    res.status(err.status).json({ error: err.code, ...err.context.body as object });
  }
}

async function route(req: Req, res: Res): Promise<void> {
  // GET = 워밍/헬스 핑 (클라 캐스팅 워밍 + 업타임 모니터 대상) — 204는 브라우저 콘솔에
  // 에러로 찍히지 않는다 (405를 주면 캐스팅마다 콘솔 노이즈).
  if (req.method === 'GET') { res.status(204).end(); return; }
  if (req.method !== 'POST') throw new ApiError(405, 'method-not-allowed');
  if (isPrerenderRequest(req.headers)) throw new ApiError(403, 'prerender-blocked');

  // 낡은 탭 차단 — 운영은 릴리즈 버전(APP_VERSION)으로, 그 밖의 배포는 커밋 단위 배포 식별자로 판정한다.
  // 운영 배포는 릴리즈마다 버전이 오르므로 같은 버전의 재배포는 열린 탭을 끊지 않는다.
  // 개발·스테이징 배포는 버전을 올리지 않고 규칙을 바꾸므로 배포 식별자로 가른다.
  // 인증/리듀서보다 먼저: 새 서버의 결과를 낡은 번들이 해석 못 해 깨지는 것을 원천 차단하고,
  // 클라이언트는 업데이트 모달(새로고침 안내)을 띄운다. 헤더 부재 = 기능 도입 전 구버전 → 동일 처리.
  if (staleClient({ build: req.headers['x-build-id'], version: req.headers['x-client-version'] })) {
    throw new ApiError(426, 'version-mismatch', { body: { server: APP_VERSION } });
  }

  if (!process.env.DATABASE_URL) throw new ApiError(500, 'server-config');
  const { db, withTransaction } = database();

  // 유저 확인 — 요청 쿠키의 로그인 세션
  const user = await sessionOf(req.headers);
  if (!user) throw new ApiError(401, 'unauthorized');
  const uid = user.id;
  // 창 식별자 — 클라이언트가 창(탭)마다 만들어 보낸다. 형식이 맞지 않으면 없는 것으로 본다.
  // 인계 요청은 423 안내의 새로고침 뒤 접속(boot)에 한 번 실린다. 창 식별자가 없으면 인계로 치지 않는다.
  const rawClient = req.headers['x-client-id'];
  const clientId = typeof rawClient === 'string' && CLIENT_ID_PATTERN.test(rawClient) ? rawClient : null;
  const claimWindow = req.headers['x-claim-window'] === '1';

  // 프로필 보장 — 행이 없으면 게스트명을 지어 넣는다 (첫 액션 1회).
  // 표시용 읽기는 클라이언트가 /api/me로 가져간다.
  const ensureGuestName = async () => {
    const ok = await step('db-write', { uid, action: 'profile' }, () => ensureProfile(db, uid, i => {
      const base = pickGuestName(Math.random);
      return i === 0 ? base : `${base}_${i + 1}`;
    }));
    if (!ok) throw new ApiError(500, 'db-write', { uid, action: 'profile' });
  };

  // body = GameAction (content-type: application/json이면 서버 진입점이 파싱해 둔다).
  // 런타임 검증은 actionSchema가 맡는다 — type 화이트리스트와 judgment enum을 여기서
  // 잠그지 않으면 미지 문자열이 NaN 가중합 → 풀末尾 전설 확정으로 이어진다.
  let body: unknown = req.body ?? null;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const parsed = parseServerAction(body);
  if (!parsed) {
    if (!await step('db-read', { uid }, () => profileExists(db, uid))) await ensureGuestName();
    throw new ApiError(400, 'bad-action');
  }
  let action = parsed;

  const isIdleAction = action.type === 'startIdle' || action.type === 'stopIdle' || action.type === 'settleIdle';
  const idleSettleDisabled = isIdleSettleDisabled() && isIdleAction;

  // 게스트(계정을 연결하지 않은 익명 계정)는 허용 목록의 액션만 받는다. 상태를 읽기 전에 거른다.
  // 방치 정산 킬스위치가 켜져 있으면 게스트의 방치 액션도 아래 no-op 경로에서 200으로 흡수한다.
  if (user.email === null && !idleSettleDisabled) {
    const verdict = guestActionVerdict(action);
    if (verdict !== 'ok') throw new ApiError(403, verdict);
  }

  // 현재 상태 로드 — 프로필·저장 상태와, 필요한 액션이면 개체·도감·수배 행까지 한 번에 읽는다.
  // sendLetter는 상태 참조를 그대로 반환하고, boot는 그날 첫 접속에 운세 스칼라만 고정한다 —
  // 둘 다 개체·도감을 건드리지 않아 조회가 불필요하고, 응답 델타도 빈 writes다. 스냅샷 경계 버전에서는
  // 풀 조회로 돌아간다 (saves 아카이브는 풀 스냅샷이 계약이라 빈 가방 스냅샷을 남기면 안 된다).
  const idleSettleBypass = isIdleSettleDisabled() && (action.type === 'stopIdle' || action.type === 'settleIdle');
  const wantsBounty = !idleSettleBypass && BOUNTY_ACTIONS.has(action.type)
    && (action.type === 'catch' ? action.spot !== 'championship' : typeof (action as { questId?: unknown }).questId === 'string');
  const wantsGuild = !idleSettleBypass && GUILD_ACTIONS.has(action.type)
    && !(action.type === 'catch' && action.spot === 'championship');
  // 하루의 경계 — 의뢰 배정·만료·클리어 한도가 모두 이 게임 날짜(KST 06:00)를 쓴다. 한 요청 안에서는 한 시각으로 정한다
  const requestISO = new Date().toISOString();
  const dayStart = gameDayStartISO(requestISO);
  const loaded = await step('db-read', { uid, action: action.type }, () => loadContext(db, uid, {
    skipDetailType: SKIP_DETAIL.has(action.type) || idleSettleBypass, snapshotEvery: SNAPSHOT_EVERY,
    bountyDayStart: wantsBounty ? dayStart : null, guild: wantsGuild,
  }));
  // 길드 보너스 효과 — 서버가 소속 길드의 레벨(레벨로 열린 1단계), 기부로 오른 단계, 자유 강화 단계에서 정한다. 클라이언트가 보낸 값은 받지 않는다
  const guildEffects = loaded.guild
    ? guildEffectsOf(guildLevelOf(loaded.guild.total), loaded.guild.ranks, loaded.guild.enhanceRanks)
    : NO_GUILD_EFFECTS;
  if (loaded.nickname === null) await ensureGuestName();

  // 호출자 판정 — 서버 환경과 계정만 쓴다. 요청 헤더(Origin 등)는 호출자가 정하므로 읽지 않는다.
  // 관리자 명부는 개발 도구 계열 액션에서만 조회한다.
  const isAdminCaller = (): Promise<boolean> =>
    step('db-read', { uid, action: action.type }, () => isListedAdmin(db, user, process.env.DEPLOY_ENV, req.headers));
  const debugAllowed = async (): Promise<boolean> =>
    debugTriggerAllowed({ deployEnv: process.env.DEPLOY_ENV, admin: await isAdminCaller() });

  // 이사 코드 import — 무검증 수입이라 골드·명성·도감을 통째로 주입할 수 있다.
  if (action.type === 'import') {
    const verdict = importVerdict({ deployEnv: process.env.DEPLOY_ENV, admin: await isAdminCaller() });
    if (verdict !== 'ok') throw new ApiError(403, verdict);
  }

  // 개발 도구 명령 — 스테이징은 관리자 명부의 계정만, 로컬은 모두, 그 밖은 거부한다.
  // 규칙 거부(422)로 돌려 제재 안내(403 정책)와 섞이지 않게 한다.
  if ((action.type === 'debug' || action.type === 'debugBatch' || action.type === 'debugSnapshot') && !await debugAllowed()) {
    throw new ApiError(422, 'debug-forbidden');
  }

  // 테스트용 강제 조우·낮/밤 전환 — 허용되지 않으면 표시만 떼어 내고 통상 캐치로 처리한다(거부하지 않는다).
  let forceCatchAllowed = false;
  if (action.type === 'catch' && (action.forceEncounter || action.forcePhase)) {
    forceCatchAllowed = await debugAllowed();
    if (!forceCatchAllowed) {
      action = {
        type: 'catch', spot: action.spot, judgment: action.judgment,
        ...(action.biteElapsed !== undefined ? { biteElapsed: action.biteElapsed } : {}),
      };
    }
  }

  let row = loaded.row;
  const snapshotDue = row !== null && (Number(row.version) + 1) % SNAPSHOT_EVERY === 0;
  // 개체·도감 스킵 — 대상은 모듈 상수 SKIP_DETAIL. catch는 아래 fast path가
  // COUNT+피해자1행+도감1행만 읽는다. sell/setLocked/claimRelief/import는 가방·도감을
  // 직접 다루어 풀 유지. 스냅샷 경계 버전은 전부 풀 조회로 복귀
  // (saves 아카이브는 풀 스냅샷이 계약).
  let skipDetail = row !== null && !snapshotDue && SKIP_DETAIL.has(action.type);
  let instances: InstanceRow[] = loaded.instances ?? [];
  let records: RecordRow[] = loaded.records ?? [];

  // 구 단일 firstCatch가 진행 중인 계정은 마을 강 도감 유무로 이관해야 하므로 fastCatch를 쓰지 않고 풀 경로로 폴백한다.
  if (skipDetail && action.type === 'catch' && row
      && needsLegacyFirstCatchMigration((row.data as { firstCatch?: unknown } | null)?.firstCatch)) {
    const full = await step('db-read', { uid, action: action.type }, () => loadContext(db, uid, {
      skipDetailType: false, snapshotEvery: SNAPSHOT_EVERY, bountyDayStart: null,
    }));
    instances = full.instances ?? [];
    records = full.records ?? [];
    skipDetail = false;
  }

  // 소급 업적 판정 — 개체·도감을 건너뛴 액션(catch 제외: fast path가 따로 판정한다)도 확정에서
  // 평가되므로, 미확정 업적이 남은 계정은 도감을 한 번 더 읽어 합친다. 이미 모두 확정이면 읽지 않는다.
  // blob의 achievements만 본다 — 런타임 주입값(카운터·토벌)은 조건에 영향이 없다.
  if (skipDetail && action.type !== 'catch' && action.type !== 'debugSnapshot' && row) {
    const storedAchievements = (row.data as { achievements?: GameState['achievements'] } | null)?.achievements ?? {};
    if (!achievementsDecided(storedAchievements)) {
      records = await step('db-read', { uid, action: action.type }, () => loadRecords(db, uid));
    }
  }

  // 행이 없으면 구 saves(아카이브) 최신 blob에서 1회 시딩 = 정규화 이관 지점.
  if (!row) {
    const old = await step('db-read', { uid }, () => latestLegacySave(db, uid));
    const seed = migrate(old ?? newState());
    const seeded = await step('db-seed', { uid }, () => seedState(withTransaction, uid, seed, new Date().toISOString()));
    if (!seeded) { // 동시 첫 액션 경합 — 상대가 시딩했으니 다시 읽는다
      const again = await step('db-read', { uid }, () => loadContext(db, uid, {
        skipDetailType: false, snapshotEvery: SNAPSHOT_EVERY, bountyDayStart: null,
      }));
      if (!again.row) throw new ApiError(500, 'db-seed', { uid });
      row = again.row;
      instances = again.instances ?? [];
      records = again.records ?? [];
    } else {
      // 방금 쓴 값을 다시 읽지 않는다 — 시딩 결과가 곧 현재 상태다(개체·도감 포함).
      row = { data: stateRow(seed).data, version: 1,
              gold: seed.gold, fame: seed.fame, boat: seed.boat, rod: seed.rod };
      instances = seed.bag.map(i => instRow(uid, i, null) as InstanceRow);
      records = Object.entries(seed.dex).flatMap(([fishId, forms]) => Object.entries(forms).flatMap(([form, rec]) =>
        rec ? [{ fish_id: fishId, form, count: rec.count, max_size: rec.maxSize, first_caught: rec.first }] : []));
    }
  }

  // 제재 계정 — 0008 restricted 플래그. 자산·기록은 그대로 두고 활동만 막는다(삭제 아님).
  // 시딩 직후의 새 행은 default false라 여기서 걸리는 건 운영자가 명시적으로 표시한 계정뿐.
  if (row.restricted) throw new ApiError(403, 'restricted');

  // 창 검사 — 다른 창이 최근에 상태를 저장했다면 이 창의 액션은 423이다.
  // 마지막 저장 시각이 인계 기준을 지났으면 이 액션이 저장되며 창을 넘겨받는다.
  // 인계 요청이 없는 접속(boot)은 창을 바꾸지 않고, 창 식별자가 없으면 활성 창 기록이 있는 동안 거부한다.
  if (action.type !== 'boot') {
    if (clientId === null) {
      if (row.active_client) throw new ApiError(423, 'session-replaced');
    } else if (row.active_client && row.active_client !== clientId) {
      const heldSinceMs = row.active_client_at ? Date.parse(row.active_client_at) : Number.NaN;
      const stillHeld = Number.isFinite(heldSinceMs) && Date.now() - heldSinceMs < ACTIVE_CLIENT_HOLD_MS;
      if (stillHeld) throw new ApiError(423, 'session-replaced');
    }
  }

  // 액션별 독립 페이싱 검사 — sendLetter는 최근 편지 발송 시각만 보고, catch는 last_catch_at 기반 낚시 한 사이클만 본다.
  // 일반 액션의 saves_current.updated_at과는 분리해 판매·어획 직후 편지 발송이나 409 재시도를 막지 않는다.
  // 개발 도구 명령과 승인된 강제 조우·시간대 테스트 캐치는 면제한다.
  const pacingExempt = action.type === 'debug'
    || action.type === 'debugBatch'
    || action.type === 'debugSnapshot'
    || forceCatchAllowed;
  if (!pacingExempt) {
    if (action.type === 'sendLetter') {
      const sentAt = await step('db-read', { uid, action: action.type }, () => lastLetterAt(db, uid));
      const lastSentMs = sentAt ? Date.parse(sentAt) : Number.NaN;
      const elapsedMs = Date.now() - lastSentMs;
      if (Number.isFinite(lastSentMs) && elapsedMs < MIN_ACTION_GAP_MS) {
        const retryAfter = String(Math.max(1, Math.ceil((MIN_ACTION_GAP_MS - elapsedMs) / 1000)));
        markRateLimitReason(res, 'letter-gap');
        throw new ApiError(429, 'too-fast', { retryAfter });
      }
    }
    // 캐치 간격 검사 — 직전 캐치로부터 낚시 한 사이클(획득 표시 + 최소 입질 대기)이 지나야 다음 캐치를 받는다.
    // 이벤트 전용 구역은 보유 낚싯대·외부 버프와 무관한 Lv20 표준 스펙 기준으로 페이싱을 판정한다.
    if (action.type === 'catch') {
      const pacingState = action.spot === 'championship'
        ? { ...newState(), rod: EVENT2_STANDARD_SPEC.rodLevel }
        : scalarState(row, loaded.counters, loaded.clearedNamed);
      const waitMs = catchWaitMs(
        pacingState,
        action.spot,
        row.last_catch_at ?? null,
        new Date().toISOString(),
      );
      if (waitMs > 0) {
        markRateLimitReason(res, 'catch-too-soon');
        throw new ApiError(429, 'too-fast', { retryAfter: String(Math.max(1, Math.ceil(waitMs / 1000))) });
      }
    }
  }

  // 계정별 추첨 가중치 평가는 액션 확정 전에 하되,
  // 상태·이력 기록은 아래 확정 문장에 조각으로만 들어가 규칙 거부나 낙관 락 경합 때는 남지 않는다.
  const integrityConfig = parseIntegrityConfig(process.env.DRAW_WEIGHTING_CONFIG);
  let integrityEval: IntegrityEvaluation | null = null;
  let integrityPrior: IntegrityState | null = null;
  if (integrityConfig) {
    const input = integrityInputOf(action, row, Date.now());
    const settlesIdle = (action.type === 'stopIdle' || action.type === 'settleIdle') && !isIdleSettleDisabled();
    if (input || settlesIdle) {
      integrityPrior = await step('db-read', { uid, action: action.type }, () => readIntegrityState(db, uid));
      if (input) integrityEval = processIntegrityInput(integrityPrior, input, integrityConfig);
    }
  }

  // 개발 도구 스냅샷 저장용 수배 DB 행 조회 — 상태를 바꾸지 않고 현재 버전과 수배 표 행만 돌려준다.
  if (action.type === 'debugSnapshot') {
    const snapshotBounty = await step('db-read', { uid, action: action.type }, () => readSnapshotBounty(db, uid));
    const readVersion = Number(row.version);
    const state = assemble(row, [], [], loaded.counters, loaded.clearedNamed);
    const patch: StatePatch = {
      version: readVersion,
      baseVersion: readVersion,
      scalars: pickScalars(state),
      writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
    };
    res.status(200).json({ patch, result: { type: 'debugSnapshot', bounty: snapshotBounty } });
    return;
  }

  // 동적 쿠폰(coupons 테이블) — 비정적 쿠폰 액션일 때 서버가 조회하며, 선착순 제한이 있는 쿠폰은 게스트 사용을 막는다
  let dynamicCoupon: Coupon | null = null;
  let dynamicCouponMeta: DynamicCouponForUser | null = null;
  let consumeCode: ((tx: Executor) => Promise<boolean>) | null = null;
  const consumeUnavailable: {
    reason: 'relief-invalid' | 'coupon-used' | 'coupon-invalid' | 'account-only';
  } = { reason: 'relief-invalid' };

  if (action.type === 'redeemCoupon' && typeof action.code === 'string') {
    const code = action.code.trim();
    if (!Object.hasOwn(COUPONS, code)) {
      const found = await step('db-read', { uid, action: action.type }, () => findCouponForUser(db, code, uid, requestISO));
      if (found) {
        if (user.email === null && guestCouponVerdict(code, found.maxRedemptions) !== 'ok') {
          throw new ApiError(403, 'account-only');
        }
        if (found.userRedemptions >= found.perAccountLimit) throw new ApiError(422, 'coupon-used');
        if (found.maxRedemptions !== null && found.totalRedemptions >= found.maxRedemptions) {
          throw new ApiError(422, 'coupon-invalid');
        }
        dynamicCoupon = { gold: found.gold, items: found.items, desc: found.desc };
        dynamicCouponMeta = found;
        consumeCode = async tx => {
          const verdict = await consumeCoupon(tx, code, uid, requestISO, user.email === null);
          if (verdict === 'account-only') { consumeUnavailable.reason = 'account-only'; return false; }
          if (verdict === 'used') { consumeUnavailable.reason = 'coupon-used'; return false; }
          if (verdict === 'invalid') { consumeUnavailable.reason = 'coupon-invalid'; return false; }
          return true;
        };
      }
    }
  }

  // 지원 코드(reliefs 테이블) — 여기서는 지급분을 읽기만 한다. 활성 코드를 조건부로 비활성화한 요청 하나만
  // 확정되므로(코드당 1행) 동시 수령은 한 번만 지급된다.
  let relief: ActionDeps['relief'] = null;
  if (action.type === 'claimRelief' && typeof action.code === 'string') {
    const code = action.code.trim();
    if (code) {
      const g = await step('db-read', { uid, action: action.type }, () => findRelief(db, code));
      if (g) {
        relief = { gold: g.gold, fame: g.fame, rod: g.rod, boat: g.boat, dex: g.dex as GameState['dex'] };
        consumeCode = async tx => await consumeRelief(tx, code, uid) !== null;
      }
    }
  }

  // 우편 보상 — 본인의 받지 않은 우편이면 골드·첨부 아이템·첨부 모자·첨부 의상·첨부 코스튬·첨부 배 스킨을 주입한다. 받은 기록은 아래 확정 문장에서 함께 쓰므로
  // 낙관 락을 통과한 요청 하나만 받고, 그 뒤의 요청은 여기서 받을 수 있는 보상이 없어 거부된다.
  let mail: ActionDeps['mail'] = null;
  if (action.type === 'claimMail') {
    const mailId = action.id;
    const claimable = await step('db-read', { uid, action: action.type }, () => claimableMail(db, uid, mailId));
    if (claimable !== null) {
      mail = { id: mailId, gold: claimable.gold, items: claimable.items, hats: claimable.hats, outfits: claimable.outfits, costumes: claimable.costumes, boatSkins: claimable.boatSkins };
    }
  }

  // 닉네임 변경 — 형태는 리듀서가 재검증한다. 여기서는 중복만 먼저 거르고, 실제 쓰기는 확정 문장에서 낙관 락과 함께 원자 실행한다.
  let pendingNickname: string | null = null;
  if (action.type === 'setNickname' && typeof action.nickname === 'string'
      && checkNickname(action.nickname).ok) {
    const wanted = action.nickname;
    if (await step('db-read', { uid, action: action.type }, () => nicknameTaken(db, uid, wanted))) {
      throw new ApiError(422, 'nickname-taken');
    }
    pendingNickname = wanted;
  }

  // 현상금 — DB가 진실의 원천인 데이터에 대한 서버 담당분.
  // 라이선스 소유·일일 카운트·진행도·도전권은 saves가 아니라 전용 테이블에 있다.
  // 리듀서는 검증+감사 이벤트(+납품 골드)만 맡고, 행 기록·주입은 여기서 한다.
  let bounty: ActionDeps['bounty'] = null;
  let deliveryRow: { gate: SQL; questId: string } | null = null; // 납품이 소비할 진행 행
  let abandonRow: { gate: SQL; questId: string } | null = null; // 포기가 지울 미완료 진행 행
  let expired: ReturnType<typeof expiredQuests> = []; // 이번 읽기에서 만료로 판정한 의뢰 — 응답 뒤에 정리한다
  if (wantsBounty) {
    const rows = loaded.bounty ?? { clears: [], progress: [], tickets: [] };
    bounty = toBountyCtx(rows, dayStart);
    expired = expiredQuests(rows, dayStart);

    // 일일 의뢰 검증 — 오늘(게임 날짜) 그 사람에게 뜬 의뢰가 아니면 변조다.
    // 리듀서는 uid를 몰라 서버가 여기서 잠근다.
    if (action.type === 'acceptQuest') {
      const quest = bountyById(action.questId);
      if (!quest || !isQuestOffered(quest, uid, gameDayOf(requestISO))) {
        throw new ApiError(422, 'bad-request');
      }
    }

    // 납품 — 완료한 진행 행이 있어야 확정하고, 진행 행은 확정 문장 안에서 지운다.
    if (action.type === 'deliverBounty' && bounty.complete.includes(action.questId)) {
      deliveryRow = { gate: deliveryGate(uid, action.questId), questId: action.questId };
    }

    // 포기 — 수주 중이며 아직 미완료인 진행 행이 있어야 확정하고, 진행 행과 도전권을 확정 문장 안에서 지운다.
    if (action.type === 'abandonQuest' && bounty.active.includes(action.questId) && !bounty.complete.includes(action.questId)) {
      abandonRow = { gate: abandonGate(uid, action.questId, dayStart), questId: action.questId };
    }
  }

  // 라이브 이벤트 — 구역 입장·정산 요청 시 DB에서 활성 여부 및 미정산 저금통 잔액을 읽어 주입한다.
  let eventDeps: ActionDeps['event'] = null;
  let championshipSettleTarget: { eventId: string; gold: number; fame: number; gate: SQL } | null = null;
  if (action.type === 'enterEventZone' && user.email !== null) {
    const activeChamp = await step('db-read', { uid, action: action.type }, () => activeEventOfKind(db, 'championship', requestISO));
    eventDeps = { championshipActive: activeChamp !== null };
  } else if (action.type === 'settleEventReward' && user.email !== null) {
    const settleRow = await step('db-read', { uid, action: action.type },
      () => findSettleableChampionshipRow(db, uid, action.eventId));
    if (settleRow) {
      eventDeps = { championshipActive: true, settle: settleRow };
      championshipSettleTarget = { ...settleRow, gate: championshipSettleGate(uid, settleRow.eventId) };
    }
  }

  // 액션 시각 — 서버 시각(UTC)이다. 슬롯 효과의 활성 여부, 조리와 먹기의 시각이 모두 이 값 하나로 정해진다.
  const now = new Date().toISOString();
  const today = todayKST();
  let out: ApplyOutcome;
  let initialState: GameState | null = null;
  // fast path의 조립 상태 — 네임드 교체 블록이 재사용한다 (아래 out 교체 참조)
  let catchBase: GameState | null = null;
  let catchBagSummary: WidgetBagSummary | null = null;
  let prevFortune: GameState['fortune'] = null;
  let champCatchCommit: ChampionshipCatchCommit | null = null;
  let idleSettled: {
    result: IdleSettleResult;
    spotId: SpotId;
    startedAtMs: number;
    keepActive: boolean;
  } | null = null;
  if (action.type === 'startIdle') {
    const startState = scalarState(row, loaded.counters, loaded.clearedNamed);
    if (!isIdleSettleDisabled()) {
      const startCheck = applyAction(startState, action, {
        rng: Math.random, today, now, newUid: () => crypto.randomUUID(),
      });
      if (!startCheck.ok) throw new ApiError(422, startCheck.error);
      await startIdleQueue(uid, action.spot, Date.parse(now));
    }
    const readVer = Number(row.version);
    const patch: StatePatch = {
      version: readVer,
      baseVersion: readVer,
      scalars: pickScalars(startState),
      writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
    };
    res.status(200).json({ patch, result: { type: 'none' } });
    return;
  }
  let idleSettleLockToken: string | null = null;
  try {
  if (action.type === 'stopIdle' || action.type === 'settleIdle') {
    const state = assemble(row, instances, records, loaded.counters, loaded.clearedNamed);
    const noopIdleResponse = () => {
      const readVer = Number(row.version);
      const patch: StatePatch = {
        version: readVer,
        baseVersion: readVer,
        scalars: pickScalars(state),
        writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
      };
      res.status(200).json({ patch, result: { type: 'idleSettled', catches: 0, settledMs: 0 } });
    };
    if (isIdleSettleDisabled()) {
      noopIdleResponse();
      return;
    }
    const lock = await acquireIdleSettleLock(uid);
    if (!lock.acquired) {
      noopIdleResponse();
      return;
    }
    idleSettleLockToken = lock.token;
    const keepActive = action.type === 'settleIdle' && action.keepActive === true;
    const idleState = await readIdleQueue(uid);
    const nowMs = Date.parse(now);
    const lastCatchMs = row.last_catch_at ? Date.parse(row.last_catch_at) : 0;
    const fromMs = idleState
      ? Math.max(idleState.lastProcessedAtMs, Number.isFinite(lastCatchMs) ? lastCatchMs : 0)
      : nowMs;
    const toMs = idleState
      ? Math.min(nowMs, idleState.startedAtMs + DEFAULT_MAX_IDLE_WINDOW_MS)
      : nowMs;
    const settled = idleState && idleState.spotId !== 'championship' && toMs > fromMs
      ? await settleIdleWindow({
        state,
        spotId: idleState.spotId,
        fromMs,
        toMs,
        seed: `${uid}:${Number(row.version)}:${fromMs}:${toMs}`,
        maxWindowMs: DEFAULT_MAX_IDLE_WINDOW_MS,
        guild: guildEffects,
        bounty,
        guest: user.email === null,
        integrityModifier: integrityEval?.modifier,
        ...(integrityConfig && integrityPrior ? { integrity: { state: integrityPrior, config: integrityConfig } } : {}),
        newUid: () => crypto.randomUUID(),
      })
      : null;
    if (!settled || settled.catches === 0) {
      if (idleState) {
        if (keepActive && toMs < idleState.startedAtMs + DEFAULT_MAX_IDLE_WINDOW_MS) {
          await advanceIdleQueue(uid, { ...idleState, updatedAtMs: nowMs });
        } else {
          await clearIdleQueue(uid);
        }
      }
      const readVer = Number(row.version);
      const patch: StatePatch = {
        version: readVer,
        baseVersion: readVer,
        scalars: pickScalars(state),
        writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
      };
      res.status(200).json({ patch, result: { type: 'idleSettled', catches: 0, settledMs: 0 } });
      return;
    }
    idleSettled = {
      result: settled,
      spotId: idleState!.spotId,
      startedAtMs: idleState!.startedAtMs,
      keepActive: keepActive && settled.settledAtMs < idleState!.startedAtMs + DEFAULT_MAX_IDLE_WINDOW_MS,
    };
    prevFortune = state.fortune;
    out = {
      ok: true,
      state: settled.nextState,
      result: {
        type: 'idleSettled',
        catches: settled.catches,
        settledMs: settled.settledMs,
        summary: settled.summary,
      },
      events: [{ type: AWAY_SETTLE_EVENT_TYPE, payload: settled.compactEvent as unknown as Record<string, unknown> }],
      writes: settled.writes,
    };
  } else if (action.type === 'catch' && action.spot === 'championship') {
    const champStateBase = skipDetail
      ? scalarState(row, loaded.counters, loaded.clearedNamed)
      : assemble(row, instances, records, loaded.counters, loaded.clearedNamed);
    const champRes = await championshipCatch(db, uid, row, champStateBase, action.judgment, now, integrityEval?.modifier ?? 1, action.biteElapsed);
    out = champRes.outcome;
    champCatchCommit = champRes.commit;
    if (out.ok) prevFortune = champStateBase.fortune;
  } else if (action.type === 'catch' && skipDetail) {
    out = await fastCatch(db, uid, row, action.spot, action.judgment, now, guildEffects, user.email === null,
      loaded.counters, loaded.clearedNamed, action.forcePhase, action.biteElapsed, bag => { catchBagSummary = bag; },
      integrityEval?.modifier ?? 1);
    if (out.ok) {
      catchBase = scalarState(row, loaded.counters, loaded.clearedNamed);
      prevFortune = catchBase.fortune;
    }
  } else {
    let state = assemble(row, instances, records, loaded.counters, loaded.clearedNamed);
    // 수령 액션은 저장된 achievements가 아니라 표 기준으로 서버가 다시 판정한다.
    // 이미 채운 조건은 이 자리에서 claimable로 전이돼 claimable→claimed 멱등이 성립한다.
    if (action.type === 'claimAchievement' || action.type === 'claimAllAchievements') {
      state = { ...state, achievements: evaluateAchievements(state).achievements };
    }
    initialState = state;
    prevFortune = state.fortune;
    const deps: ActionDeps = {
      rng: Math.random, today,
      now, newUid: () => crypto.randomUUID(),
      dynamicCoupon,
      relief,
      bounty,
      mail,
      guild: guildEffects,
      event: eventDeps,
      guest: user.email === null,
      redZoneSeed: `${uid}:${Number(row.version)}`,
      ...(integrityEval ? { integrityModifier: integrityEval.modifier } : {}),
    };
    const actionState = action.type === 'redeemCoupon' && dynamicCouponMeta && dynamicCouponMeta.perAccountLimit > 1
      && dynamicCouponMeta.userRedemptions < dynamicCouponMeta.perAccountLimit
      ? { ...state, coupons: state.coupons.filter(c => c !== action.code.trim()) }
      : state;
    if (action.type === 'debug' && action.command === 'fortune.set') {
      out = applyFortuneSet(actionState, action.args ?? {}, now);
    } else if (action.type === 'debugBatch' && action.steps.some(s => s.command === 'fortune.set')) {
      out = applyServerDebugBatch(actionState, action.steps, deps);
    } else {
      out = applyAction(actionState, action, deps);
    }
  }
  if (!out.ok) throw new ApiError(422, out.error); // 규칙 거부 — 정상 응답이라 보고하지 않는다

  // 지명 수배 조우 (fast path) — 게이트 명중해도 통상 결과를 버리지 않는다.
  // 도전권 발급 이벤트만 덧붙이고 낚시는 그대로 진행한다 (챌린지절).
  // 네임드 조우 천장의 진척도 여기서 센다 — 리듀서 catch와 같은 drawNamedEncounter.
  if (action.type === 'catch' && catchBase && bounty && out.ok) {
    // 운 배율은 리듀서와 같은 규칙 — fastCatch/applyAction이 이미 오늘의 운세를 out.state에 고정해 뒀다
    const named = drawNamedEncounter(catchBase.namedPity, encounterQuests(bounty), action.spot, now,
      Math.random, action.forceEncounter === true,
      namedWeightBonus(catchBase, action.judgment, now, guildEffects, achievementBonusesOf(catchBase)),
      totalLuckMultOf(out.state, now, 'named') * (integrityEval?.modifier ?? 1));
    out = { ...out, state: { ...out.state, namedPity: named.pity } };
    if (named.quest) {
      out.events.push({ type: 'ticket', payload: { questId: named.quest.id, ...(named.byCeiling ? { pity: true } : {}) } });
      if (out.result.type === 'catch') out.result.ticket = named.quest.id;
    }
  }

  // 확정 — 낙관 락 갱신과, 그것이 성공했을 때만 쓰는 행(개체·도감·수배·편지)을 한 문장으로 쓴다.
  // 읽은 version이 그대로가 아니면 아무것도 쓰지 않고 409를 돌려준다. 클라이언트(HttpGameGateway)가
  // 최신 상태 위에 1회 재시도한다. 납품은 소비할 진행 행이 이미 없으면 409가 아니라 422다. 멀티탭 동시 수주도 이 락이 하나만 통과시킨다.
  const nowISO = new Date().toISOString();
  // 이벤트 시각 단일화 — letters와 events가 같은 created_at을 써야 복사 INSERT의 dedupe가 성립한다.
  const eventNow = nowISO;
  const guard = COMMIT_GUARD;
  const fragments: (SQL | null)[] = [...writeFragments(guard, uid, out.writes, nowISO)];
  const integrityEvaluations = idleSettled?.result.integrityEvaluations?.length
    ? idleSettled.result.integrityEvaluations
    : (integrityEval ? [integrityEval] : []);
  const integrityCommitEval = aggregateIntegrityEvaluations(integrityEvaluations);
  if (integrityCommitEval?.stateChanged) fragments.push(integrityStateFragment(guard, uid, integrityCommitEval, nowISO));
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
  if (action.type === 'acceptQuest' && typeof action.questId === 'string' && typeof action.port === 'string') {
    const quest = bountyById(action.questId);
    if (quest) fragments.push(...acceptFragments(guard, uid, quest, action.port, nowISO, dayStart));
  }
  // 클리어 기록 — 일반 의뢰는 납품(deliverBounty), 네임드는 결투 성공(resolveChallenge)에서 단일 기록한다.
  const clearQuest = clearQuestForAction(action);
  if (clearQuest) fragments.push(clearFragment(guard, uid, clearQuest, nowISO));
  if (deliveryRow) fragments.push(consumeDeliveryFragment(guard, uid, deliveryRow.questId));
  if (abandonRow) fragments.push(...abandonFragments(guard, uid, abandonRow.questId));
  // 도전권 발급 — catch의 ticket 이벤트 또는 방치 일괄 소모의 추정 포획 시각별 도전권을 행으로 확정한다.
  if (idleSettled) {
    fragments.push(ticketRowsFragment(guard, uid, idleSettled.result.commitData.ticketQuests));
  } else {
    const ticketQuests = out.events.flatMap(e => {
      if (e.type !== 'ticket') return [];
      const questId = (e.payload as { questId?: unknown }).questId;
      return typeof questId === 'string' && bountyById(questId) ? [questId] : [];
    });
    fragments.push(ticketFragment(guard, uid, ticketQuests, nowISO));
  }
  // 챌린지 결과 확정 — 리듀서가 티켓 유효·수주 활성·주장 정합성을 이미 검증했다.
  if (action.type === 'resolveChallenge' && typeof action.questId === 'string' && bountyById(action.questId)) {
    fragments.push(...challengeFragments(guard, uid, action.questId, action.success === true, nowISO));
  }
  // 개발 도구 테이블·정규화 표 명령 — 허용 판정은 위에서 끝났다. 리듀서가 검증한 명령만 여기 온다.
  const nowMs = Date.now();
  const dayStartMs = Date.parse(dayStart);
  const batchStepFragments: (SQL | null)[] = [];
  if (action.type === 'debug') {
    if (action.command === 'fortune.set') {
      if (user.email !== null && out.state.fortune) {
        fragments.push(upsertDailyFortuneFragment(guard, uid, out.state.fortune));
      }
    } else {
      if (action.command === 'bounty.resetToday') {
        const kind = parseBountyResetKind(action.args ?? {}) ?? 'all';
        if (kind !== 'general') {
          const snapBounty = await step('db-read', { uid, action: action.type }, () => readSnapshotBounty(db, uid));
          const remaining = snapBounty.clears
            .filter(c => c.kind === 'named' && Date.parse(c.clearedAt) < dayStartMs)
            .map(c => c.questId);
          if (remaining.length !== out.state.clearedNamed.length) {
            out = { ...out, state: revokeUnmetClaimableAchievements({ ...out.state, clearedNamed: remaining }) };
          }
        }
      }
      fragments.push(...debugStepDbFragments(
        guard, uid, action.command, action.args ?? {},
        loaded.clearedNamed, out.state.clearedNamed,
        loaded.counters, out.state.achievementCounters,
        nowMs, nowISO,
      ));
    }
  } else if (action.type === 'debugBatch' && initialState) {
    const needsBountyRead = action.steps.some(
      s => s.command === 'bounty.resetToday' && (parseBountyResetKind(s.args ?? {}) ?? 'all') !== 'general',
    );
    const snapBounty = needsBountyRead
      ? await step('db-read', { uid, action: action.type }, () => readSnapshotBounty(db, uid))
      : null;
    let namedClears = snapBounty
      ? snapBounty.clears.filter(c => c.kind === 'named').map(c => ({ questId: c.questId, clearedAt: c.clearedAt }))
      : loaded.clearedNamed.map(questId => ({ questId, clearedAt: previousGameDayISO(nowISO) }));
    let curState = initialState;
    let resetTodayDeletedNamed = false;
    for (const s of action.steps) {
      const args = s.args ?? {};
      if (s.command === 'fortune.set') {
        const res = applyFortuneSet(curState, args, now);
        if (!res.ok) throw new ApiError(422, res.error);
        curState = res.state;
        if (user.email !== null && curState.fortune) {
          batchStepFragments.push(upsertDailyFortuneFragment(ALWAYS_GUARD, uid, curState.fortune));
        }
        continue;
      }
      const nextStepState = reduceDebug(curState, s.command, args, today, now, () => crypto.randomUUID());
      if (!nextStepState) throw new ApiError(422, 'bad-request');
      let reconciled = nextStepState;
      if (s.command === 'bounty.resetToday' && (parseBountyResetKind(args) ?? 'all') !== 'general') {
        const beforeLen = namedClears.length;
        namedClears = namedClears.filter(c => Date.parse(c.clearedAt) < dayStartMs);
        if (namedClears.length !== beforeLen) resetTodayDeletedNamed = true;
        reconciled = { ...reconciled, clearedNamed: namedClears.map(c => c.questId) };
      } else if (s.command === 'snapshot.restore') {
        const b = args.bounty !== undefined ? parseSnapshotBounty(args.bounty) : null;
        namedClears = b
          ? b.clears.filter(c => c.kind === 'named').map(c => ({ questId: c.questId, clearedAt: c.clearedAt }))
          : reconciled.clearedNamed.map(questId => ({ questId, clearedAt: previousGameDayISO(nowISO) }));
      } else if (s.command === 'named.unlock' || s.command === 'dex.fill' || s.command === 'named.reset' || s.command === 'dex.reset') {
        const prevSet = new Set(curState.clearedNamed);
        const nextSet = new Set(reconciled.clearedNamed);
        const addedAt = s.command === 'named.unlock' && args.consumeDailyCap === true ? nowISO : previousGameDayISO(nowISO);
        namedClears = namedClears.filter(c => nextSet.has(c.questId));
        for (const id of reconciled.clearedNamed) {
          if (!prevSet.has(id)) namedClears.push({ questId: id, clearedAt: addedAt });
        }
      }
      batchStepFragments.push(...debugStepDbFragments(
        ALWAYS_GUARD, uid, s.command, args,
        curState.clearedNamed, reconciled.clearedNamed,
        curState.achievementCounters, reconciled.achievementCounters,
        nowMs, nowISO,
      ));
      curState = reconciled;
    }
    const outState = out.state;
    if (resetTodayDeletedNamed) {
      out = { ...out, state: revokeUnmetClaimableAchievements({ ...outState, clearedNamed: curState.clearedNamed }) };
    } else if (curState.clearedNamed.length !== outState.clearedNamed.length
        || curState.clearedNamed.some((id, idx) => outState.clearedNamed[idx] !== id)) {
      out = { ...out, state: { ...outState, clearedNamed: curState.clearedNamed } };
    }
  }
  fragments.push(letterFragment(guard, uid, out.events, eventNow));
  if (pendingNickname !== null) fragments.push(setNicknameFragment(guard, uid, pendingNickname, nowISO));
  if (action.type === 'claimMail' && mail) fragments.push(claimMailFragment(guard, uid, mail.id, nowISO));
  if (
    action.type === 'enterEventZone' && out.ok
    && out.state.location.kind === 'region' && out.state.location.id === 'championship'
    && user.email !== null
  ) {
    fragments.push(snowmanGiftMailFragment(guard, uid, nowISO));
  }
  if (champCatchCommit) {
    fragments.push(upsertChampionshipCatchFragment(guard, uid, champCatchCommit.eventId, champCatchCommit.catchData, nowISO));
  }
  if (championshipSettleTarget) {
    fragments.push(settleChampionshipFragment(guard, uid, championshipSettleTarget.eventId, nowISO));
  }
  if (idleSettled && user.email !== null && idleSettled.result.commitData.trioCatches.length > 0) {
    const trioEvents = await step('db-read', { uid, action: action.type }, () => activeEventsOfKind(db, 'trio', now));
    for (const ev of trioEvents) {
      const frag = upsertTrioProgressBatchFragment(
        guard, uid, ev.id, trioTargetsOf(ev.config), idleSettled.result.commitData.trioCatches, nowISO,
      );
      if (frag) fragments.push(frag);
    }
  } else if (action.type === 'catch' && action.spot !== 'championship' && user.email !== null && out.ok) {
    const catchEvent = out.events.find(e => e.type === 'catch');
    const caughtFishId = (catchEvent?.payload as { fishId?: unknown } | undefined)?.fishId;
    const caughtForm = (catchEvent?.payload as { form?: unknown } | undefined)?.form;
    if (typeof caughtFishId === 'string' && (caughtForm === 'normal' || caughtForm === 'variant')) {
      const trioEvents = await step('db-read', { uid, action: action.type }, () => activeEventsOfKind(db, 'trio', now));
      for (const ev of trioEvents) {
        const frag = upsertTrioProgressFragment(guard, uid, ev.id, trioTargetsOf(ev.config), caughtFishId, caughtForm, nowISO);
        if (frag) fragments.push(frag);
      }
    }
  }
  // 업적 카운터 — 확정 문장 안에서 상태 변경과 같은 원자 단위로 오른다. 클라이언트 주장으로 올리지 않는다.
  const counterInc = idleSettled
    ? idleSettled.result.commitData.achievementDeltas
    : counterIncrementsForEvents(out.events);
  fragments.push(counterUpsertFragment(guard, uid, counterInc));
  // 일일 운세 이력 — 로그인 계정의 첫 접속(boot)과 당일 운세 확정(catch·sell·extractEnergy·방치 일괄 소모)만 멱등 기록한다. 게스트는 저장하지 않는다.
  // 응답 직후의 운세 조회가 오늘 운세를 보도록 확정 문장 안에서 쓴다
  if (idleSettled && user.email !== null) {
    for (const f of idleSettled.result.commitData.fortunes) {
      fragments.push(recordDailyFortuneFragment(guard, uid, f));
    }
  } else if (user.email !== null && out.state.fortune
      && (action.type === 'boot' || ((action.type === 'catch' && action.spot !== 'championship' || action.type === 'sell' || action.type === 'extractEnergy') && prevFortune?.day !== out.state.fortune.day))) {
    fragments.push(recordDailyFortuneFragment(guard, uid, out.state.fortune));
  }
  // 주간 명성·판매골드 집계 — 빠른 캐치와 일반 확정 경로 모두에서 플레이로 얻은 증가분을 원자적으로 누적한다.
  const fameDelta = out.state.fame - Number(row.fame);
  if (!WEEKLY_FAME_EXCLUDED.has(action.type) && fameDelta > 0) {
    fragments.push(weeklyFameFragment(guard, uid, fameDelta, nowISO));
  }
  const sellGoldDelta = counterInc['sell.gold'] ?? 0;
  if (!WEEKLY_FAME_EXCLUDED.has(action.type) && sellGoldDelta > 0) {
    fragments.push(weeklySellGoldFragment(guard, uid, sellGoldDelta, nowISO));
  }

  const readVersion = Number(row.version);
  const nextVersion = readVersion + 1;
  const gated = deliveryRow
    ? { gate: deliveryRow.gate, unavailable: 'quest-incomplete' as const }
    : championshipSettleTarget
      ? { gate: championshipSettleTarget.gate, unavailable: 'event-nothing-to-settle' as const }
      : null;
  // 이 저장이 어떤 창의 것이 되는지 — 게임 액션은 자기 창을, 인계 요청을 실은 접속만 요청한 창을 남긴다
  const windowMark = clientId !== null && (action.type !== 'boot' || claimWindow)
    ? { activeClient: clientId, activeClientAt: nowISO }
    : null;
  // 유저 입장에서는 "행동이 저장되지 않음" — 가장 아픈 실패. 500이라 자동 보고된다
  const versionWrite = versionUpdate(uid, out.state, readVersion, nowISO, {
    ...(action.type === 'catch'
      ? { lastCatchAt: nowISO, ...(action.spot !== 'championship' ? { lastSpot: action.spot } : {}) }
      : {}),
    ...(idleSettled
      ? { lastCatchAt: new Date(idleSettled.result.settledAtMs).toISOString(), lastSpot: idleSettled.spotId }
      : {}),
    ...(windowMark ?? {}),
  }, gated?.gate ?? abandonRow?.gate ?? null);
  if (consumeCode) {
    const consuming = consumeCode;
    const result = await step('db-write', { uid, action: action.type },
      () => commitConsumingCode(withTransaction, consuming, versionWrite, fragments));
    if (result === 'unavailable') {
      throw new ApiError(consumeUnavailable.reason === 'account-only' ? 403 : 422, consumeUnavailable.reason);
    }
    if (result === 'conflict') throw new ApiError(409, 'version-conflict');
  } else if (gated) {
    const { gate, unavailable } = gated;
    const result = await step('db-write', { uid, action: action.type },
      () => commitGated(db, versionWrite, fragments, gate));
    if (result === 'unavailable') throw new ApiError(422, unavailable);
    if (result === 'conflict') throw new ApiError(409, 'version-conflict');
  } else if (abandonRow) {
    const rowToAbandon = abandonRow;
    const result = await step('db-write', { uid, action: action.type },
      () => commitGated(db, versionWrite, fragments, rowToAbandon.gate));
    if (result === 'unavailable') {
      const quest = bountyById(rowToAbandon.questId);
      const completed = quest !== undefined && await step('db-read', { uid, action: action.type },
        () => isQuestProgressComplete(db, uid, rowToAbandon.questId, quest.count));
      throw new ApiError(422, completed ? 'quest-already-complete' : 'quest-not-active');
    }
    if (result === 'conflict') throw new ApiError(409, 'version-conflict');
  } else if (action.type === 'debugBatch') {
    const batchWrites = out.writes;
    const committed = await step('db-write', { uid, action: action.type },
      () => commitDebugBatch(withTransaction, versionWrite, batchWrites, batchStepFragments, uid, nowISO));
    if (!committed) throw new ApiError(409, 'version-conflict');
  } else {
    const committed = await step('db-write', { uid, action: action.type },
      () => commitAction(db, versionWrite, fragments));
    if (!committed) throw new ApiError(409, 'version-conflict');
  }

  // 겨울맞이 산타모자 기간 접속 선물 — 게스트·정식 계정 구분 없이 첫 접속 시 1회 멱등 지급한다(응답 전에 커밋 완료).
  if (action.type === 'boot' && isSantaHatGiftActive(now)) {
    try {
      await sendIdempotentMail(db, {
        userId: uid,
        idempotencyKey: SANTA_HAT_GIFT_KEY,
        title: '겨울맞이 산타모자 선물',
        body: '차가운 바닷바람이 부는 겨울을 맞아 작은 선물을 보냈어요. 산타모자를 받아 집의 옷장에서 써 보세요.',
        gold: 0,
        items: [],
        hats: ['santa-hat'],
      }, nowISO);
    } catch (e) {
      await reportServerIssue('후속 쓰기 실패 — 산타모자 선물 우편 발송 실패', e, { uid, action: action.type, version: nextVersion });
    }
  }

  // 방치 일괄 소모가 DB에 확정된 뒤 Valkey 큐를 전진 또는 해제한다
  if (idleSettled) {
    if (idleSettled.keepActive) {
      await advanceIdleQueue(uid, {
        spotId: idleSettled.spotId,
        startedAtMs: idleSettled.startedAtMs,
        lastProcessedAtMs: idleSettled.result.settledAtMs,
        accumulatedSummary: idleSettled.result.summary,
        updatedAtMs: Date.parse(nowISO),
      });
    } else {
      await clearIdleQueue(uid);
    }
  } else if (action.type === 'catch' && action.spot !== 'championship' && !isIdleSettleDisabled()) {
    afterResponse(touchIdleQueueCatch(uid, action.spot, Date.parse(nowISO)).catch(() => {}));
  } else if (action.type === 'travel' || action.type === 'enterEventZone') {
    afterResponse(clearIdleQueue(uid).catch(() => {}));
  }

  // 캐치의 일반 의뢰 진행도는 증분이라 자가 치유가 없다. 응답 전에 반영하되, 실패가 확정된 캐치를 되돌리지는 않게 보고만 한다.
  if (idleSettled && bounty) {
    const deltas = idleSettled.result.commitData.bountyMatches;
    if (Object.keys(deltas).length > 0) {
      try {
        const rowCount = await runAdvanceProgressDeltas(db, uid, deltas, nowISO);
        if (rowCount > 0 && out.result.type === 'idleSettled') out.result.bountyProgressed = true;
      } catch (e) {
        await reportServerIssue('후속 쓰기 실패 — 방치 의뢰 진행도 반영 실패', e, { uid, action: action.type, version: nextVersion });
      }
    }
  } else if (action.type === 'catch' && bounty) {
    const questIds = catchProgressQuests(out.events, bounty.active);
    if (questIds.length > 0) {
      try {
        const rowCount = await runAdvanceProgress(db, uid, questIds, nowISO);
        if (rowCount > 0 && out.result.type === 'catch') out.result.bountyProgressed = true;
      } catch (e) {
        await reportServerIssue('후속 쓰기 실패 — 의뢰 진행도 반영 실패', e, { uid, action: action.type, version: nextVersion });
      }
    }
  }
  // 길드 기여와 항해일지 — 확정된 액션마다 한 번 쓴다(낙관 락을 통과한 요청만 여기 온다). 응답 직후의 길드 조회가 보도록 응답 전에 쓰되,
  // 실패가 확정된 액션을 되돌리지 않게 보고만 한다. 전체 길드원 브로드캐스트는 길드 레벨업이나 전설/네임드 항해일지가 생긴 때만 보낸다.
  if (loaded.guild && wantsGuild) {
    const guildId = loaded.guild.id;
    const prevTotal = loaded.guild.total;
    const prevLevel = guildLevelOf(prevTotal);
    const cleared = action.type === 'deliverBounty' ? bountyById(action.questId) ?? null : null;
    const add = idleSettled
      ? { fame: idleSettled.result.commitData.guildFameDelta, clears: 0 }
      : contributionFor(out.state.fame - Number(row.fame), cleared);
    const logEntries = idleSettled
      ? idleSettled.result.commitData.guildLogs.map(({ kind, detail }) => ({ kind, detail }))
      : guildLogsOf(out.events);
    try {
      if (await recordGuildActivity(db, guildId, uid, nowISO, add, logEntries) > 0) {
        const r = out.result;
        if (r.type === 'catch' || r.type === 'sell' || r.type === 'none' || r.type === 'idleSettled') r.guildUpdated = true;
        const mayLevelUp = prevLevel < GUILD_MAX_LEVEL
          && prevTotal + add.fame + add.clears >= GUILD_LEVEL_FLOORS[prevLevel];
        const leveledUp = mayLevelUp && guildLevelOf(await guildTotalOf(db, guildId)) > prevLevel;
        if (logEntries.length > 0 || leveledUp) {
          notifyGuild(guildId, { t: 'guild', kind: 'updated', guild: '', nick: null });
        }
      }
    } catch (e) {
      await reportServerIssue('후속 쓰기 실패 — 길드 기여/항해일지 반영 실패', e, { uid, action: action.type, version: nextVersion });
    }
  }
  if (pendingNickname !== null) setNick(uid, pendingNickname);
  if (out.state.fame !== Number(row.fame)) setFame(uid, out.state.fame);
  if (out.state.boat !== row.boat && user.email !== null) setBoat(uid, out.state.boat);
  if (user.email !== null && action.type === 'catch' && out.result.type === 'catch') {
    broadcastCatchFx(uid, { fishId: out.result.fishId, form: out.result.info.form });
  }

  // 후속 쓰기 — 이벤트 append, 활동일, 주기 스냅샷, 만료 의뢰 정리. 유실 허용 묶음이라 응답 뒤에 실행하고
  // 실패해도 상태는 되돌리지 않는다. 다만 조용히 잃지 않도록 보고한다.
  // 만료 정리는 읽을 때 이미 판정이 끝나 있어 늦거나 유실돼도 판정은 같다. 다음 수배 액션이 다시 정리한다.
  // 활동일은 DAU·리텐션의 장기 정본이다. 이 쓰기가 유실되면 예약 작업이 남아 있는 events로 다시 채운다
  const followUps: (SQL | null)[] = [
    eventsInsert(uid, out.events, eventNow, Object.keys(counterInc).length > 0,
      action.type === 'catch' ? integrityEval?.modifier ?? null : null),
    activeDayUpsert(uid, eventNow),
  ];
  if (nextVersion % SNAPSHOT_EVERY === 0) followUps.push(snapshotInsert(uid, out.state, nowISO));
  followUps.push(...expiredCleanup(uid, expired, dayStart));
  const actionType = action.type;
  afterResponse(runFollowUps(db, followUps).catch(e =>
    reportServerIssue('후속 쓰기 실패 — events/스냅샷 유실', e, { uid, action: actionType, version: nextVersion })));

  const committedOut = out;
  const emitWidgetEvents = (): void => {
    const hub = widgetHub();
    if (!hub.hasSubscribers(uid)) return;
    try {
      const serverTimeMs = Date.parse(nowISO);
      if (action.type === 'catch') {
        const catchEvt = committedOut.events.find(e => e.type === 'catch' || e.type === 'eventCatch');
        const p = catchEvt?.payload as {
          uid?: unknown;
          fishId?: unknown;
          form?: unknown;
          size?: unknown;
          isBig?: unknown;
          score?: unknown;
          priceText?: unknown;
          priceGold?: unknown;
        } | undefined;
        const isEventCatch = catchEvt ? isEventCatchPayload(catchEvt.type, catchEvt.payload) : false;
        const regularFish = isEventCatch ? undefined : fishById(p?.fishId);
        const fishDef = regularFish ?? widgetFishById(p?.fishId);
        if (!fishDef) return;
        const form: FormId = p?.form === 'variant' ? 'variant' : 'normal';
        const value: WidgetCatchValue = isEventCatch
          ? resolveEventCatchValue(p)
          : (regularFish ? { kind: 'gold', amount: priceOf(regularFish, form) } : resolveEventCatchValue(p));
        const spotDef = findWidgetSpot(action.spot);
        const catchItem = buildWidgetCatchItem({
          eventId: typeof p?.uid === 'string' && p.uid.length > 0 ? p.uid : crypto.randomUUID(),
          fish: fishDef,
          form,
          sizeCm: typeof p?.size === 'number' ? p.size : 0,
          value,
          isBig: Boolean(p?.isBig),
          caughtAtMs: serverTimeMs,
        });
        if (isEventCatch) {
          afterResponse(
            loadWidgetSummary(db, uid, { isOnline: true, nowMs: serverTimeMs })
              .then(summary => {
                hub.publishCatch(uid, {
                  catchItem,
                  bag: summary.bag,
                  fishingState: 'active',
                  spotId: action.spot,
                  spotName: spotDef?.name ?? action.spot,
                  seaTheme: resolveSpotSeaTheme(action.spot),
                  serverTimeMs,
                });
              })
              .catch(e => reportServerIssue('후속 쓰기 실패 — 이벤트 위젯 포획 전송 실패', e, { uid, action: actionType })),
          );
          return;
        }
        const bag = catchBagSummary ?? (() => {
          const ach = achievementBonusesOf(committedOut.state);
          const ctx = createPlayerContext({ state: committedOut.state, guild: guildEffects, now, achievements: ach });
          return buildWidgetBagSummary(committedOut.state.bag.length, bagCapacityOf(ctx, committedOut.state.bag.length).value);
        })();
        hub.publishCatch(uid, {
          catchItem,
          bag,
          fishingState: 'active',
          spotId: action.spot,
          spotName: spotDef?.name ?? action.spot,
          seaTheme: resolveSpotSeaTheme(action.spot),
          serverTimeMs,
        });
        return;
      }

      if (action.type === 'enterEventZone' && committedOut.state.location.kind === 'region') {
        const spotDef = findWidgetSpot(committedOut.state.location.id);
        if (spotDef) {
          hub.publishSpotChanged(uid, {
            spotId: spotDef.id,
            spotName: spotDef.name,
            seaTheme: resolveSpotSeaTheme(spotDef.id),
          }, serverTimeMs);
        }
        return;
      }

      if ((action.type === 'travel' && action.to.kind === 'base') || action.type === 'leaveEventZone') {
        hub.publishStatusChanged(uid, 'idle', serverTimeMs);
        return;
      }

      const bagChanged =
        committedOut.writes.instancesAdded.length > 0 ||
        committedOut.writes.instancesRemoved.length > 0 ||
        committedOut.writes.instancesMoved.length > 0 ||
        action.type === 'buyBoat' ||
        action.type === 'exchangeArtifact' ||
        action.type === 'levelUpArtifact' ||
        action.type === 'import';
      if (!bagChanged) return;

      if (action.type === 'sell' || action.type === 'exhibit') {
        const ach = achievementBonusesOf(committedOut.state);
        const ctx = createPlayerContext({ state: committedOut.state, guild: guildEffects, now, achievements: ach });
        const bag = buildWidgetBagSummary(committedOut.state.bag.length, bagCapacityOf(ctx, committedOut.state.bag.length).value);
        hub.publishBagSync(uid, bag, serverTimeMs);
        return;
      }

      afterResponse(
        loadWidgetSummary(db, uid, { isOnline: false, nowMs: serverTimeMs })
          .then(summary => { hub.publishBagSync(uid, summary.bag, serverTimeMs); })
          .catch(e => reportServerIssue('후속 쓰기 실패 — 위젯 가방 동기화 실패', e, { uid, action: actionType })),
      );
    } catch (e) {
      void reportServerIssue('위젯 SSE 이벤트 발행 실패', e, { uid, action: actionType });
    }
  };

  // 응답은 델타가 기본 — 풀가방 왕복이 egress 주범이라 초기 로드 이후에는 변경분만
  // 보낸다. import는 통째 교체라 풀 유지 (빈도 극저, 예외).
  // 클라(HttpGameGateway)는 델타를 캐시에 적용해 풀을 복원하므로 UI 계약은 불변이다.
  if (action.type === 'import') {
    res.status(200).json({ state: out.state, result: out.result, version: nextVersion });
    emitWidgetEvents();
    return;
  }
  const patch: StatePatch = {
    version: nextVersion, baseVersion: readVersion,
    scalars: pickScalars(out.state), writes: out.writes,
  };
  res.status(200).json({ patch, result: out.result });
  emitWidgetEvents();
  } finally {
    if (idleSettleLockToken) await releaseIdleSettleLock(uid, idleSettleLockToken);
  }
}

function debugStepDbFragments(
  guard: SQL,
  uid: string,
  command: string,
  args: Record<string, unknown>,
  prevClearedNamed: readonly string[],
  nextClearedNamed: readonly string[],
  prevCounters: AchievementCounters,
  nextCounters: AchievementCounters,
  nowMs: number,
  nowISO: string,
): (SQL | null)[] {
  const out: (SQL | null)[] = [];
  if (isDebugTableCommand(command)) {
    out.push(debugFragment(guard, uid, debugTablePlan(command, nowMs, args)));
    return out;
  }
  if (command === 'snapshot.restore') {
    const bounty = args.bounty !== undefined ? parseSnapshotBounty(args.bounty) : null;
    if (bounty) out.push(...bountyRestoreFragments(guard, uid, bounty));
    else out.push(...namedClearReplaceFragments(guard, uid, nextClearedNamed, previousGameDayISO(nowISO)));
    out.push(...counterRestoreFragments(guard, uid, nextCounters));
    return out;
  }
  if (command === 'named.unlock' || command === 'named.reset' || command === 'dex.reset' || command === 'dex.fill') {
    const prevSet = new Set(prevClearedNamed);
    const nextSet = new Set(nextClearedNamed);
    const added = nextClearedNamed.filter(id => !prevSet.has(id));
    const removed = prevClearedNamed.filter(id => !nextSet.has(id));
    const clearedAt = command === 'named.unlock' && args.consumeDailyCap === true
      ? nowISO
      : previousGameDayISO(nowISO);
    out.push(namedClearInsertFragment(guard, uid, added, clearedAt));
    out.push(namedClearDeleteFragment(guard, uid, removed));
    return out;
  }
  if (command === 'achievement.setCounter' || command === 'achievement.resetCounters') {
    if (command === 'achievement.resetCounters' && Object.keys(nextCounters).length === 0) {
      out.push(counterClearFragment(guard, uid));
    } else {
      const changed: Record<string, number> = {};
      for (const [k, v] of Object.entries(nextCounters)) {
        if (typeof v === 'number' && prevCounters[k] !== v) changed[k] = v;
      }
      const removedKeys = Object.keys(prevCounters).filter(k => nextCounters[k] === undefined);
      out.push(counterSetFragment(guard, uid, changed));
      out.push(counterClearFragment(guard, uid, removedKeys));
    }
  }
  return out;
}

/** 액션 확정 시 bounty_clears에 클리어 행을 추가할 의뢰 — 일반 의뢰는 납품(deliverBounty), 네임드는 결투 성공(resolveChallenge)이 단일 지점이다 */
export function clearQuestForAction(action: GameAction): BountyQuest | null {
  if (action.type === 'deliverBounty' && typeof action.questId === 'string') {
    const quest = bountyById(action.questId);
    return quest && quest.difficulty !== 'named' ? quest : null;
  }
  if (action.type === 'resolveChallenge' && action.success === true && typeof action.questId === 'string') {
    const quest = bountyById(action.questId);
    return quest && quest.difficulty === 'named' ? quest : null;
  }
  return null;
}

/** 액션 이벤트가 길드 항해일지에 남기는 줄 — 전설 등급 캐치(돌연변이는 |variant 구분)와 네임드 토벌 납품 */

export function guildLogsOf(events: readonly GameEvent[]): { kind: GuildLogKind; detail: string }[] {
  return events.flatMap((e): { kind: GuildLogKind; detail: string }[] => {
    const p = e.payload as { fishId?: unknown; form?: unknown; questId?: unknown };
    if (e.type === 'catch' && typeof p.fishId === 'string'
      && FISH.find(f => f.id === p.fishId)?.rarity === 'legendary') {
      const detail = p.form === 'variant' ? `${p.fishId}|variant` : p.fishId;
      return [{ kind: 'legendary', detail }];
    }
    if (e.type === 'deliverBounty' && typeof p.questId === 'string'
      && bountyById(p.questId)?.difficulty === 'named') return [{ kind: 'named', detail: p.questId }];
    return [];
  });
}

/** 캐치가 진전시키는 일반 의뢰 — 수주 중(만료되지 않은) 의뢰만 본다. 네임드는 결투 성공(resolveChallenge)으로만 진전한다 */
export function catchProgressQuests(events: readonly GameEvent[], activeIds: readonly string[]): string[] {
  const caught = events.find(e => e.type === 'catch');
  const spot = (caught?.payload as { spot?: unknown } | undefined)?.spot;
  const fishId = (caught?.payload as { fishId?: unknown } | undefined)?.fishId;
  if (typeof spot !== 'string' || typeof fishId !== 'string') return [];
  return activeIds
    .map(id => bountyById(id))
    .filter(q => q && q.difficulty !== 'named' && matchBountyCatch(q, spot as SpotId, fishId))
    .map(q => q!.id);
}

/**
 * catch fast path — 풀가방 조회 없이 도감(records) + 캐치 대상 도감 1행 + 가방 수, 가방이 가득 차면 등급별 방생 후보 1마리씩.
 * 지역 누적 업적 보너스가 도감 포획 수를 보므로 추첨 전에 도감을 1회 읽고, 확정 후 업적 판정에도 같은 도감을 재사용한다.
 * 추첨(prepareCatchDraw·drawCatch)은 리듀서와 같은 헬퍼를 호출한다 — 규칙이 여기 새로 생기지 않는다.
 * 스냅샷 경계 버전은 풀 경로(아카이브용 풀 상태).
 */
export async function fastCatch(db: Executor, uid: string, row: StateRow, spot: SpotId, judgmentIn: Judgment, now: string,
  guild: GuildEffects, guest: boolean, counters: Record<string, number>, clearedNamed: string[],
  forcePhase?: DayPhase, biteElapsed?: number, onBagSummary?: (bag: WidgetBagSummary) => void,
  integrityModifier = 1): Promise<ApplyOutcome> {
  const initialBase = migrate({ ...blobInput(row.data), gold: Number(row.gold),
    fame: Number(row.fame), boat: row.boat, rod: row.rod, bag: [], exhibit: [], dex: {},
    achievementCounters: counters, clearedNamed });
  const gate = canFish(initialBase, spot);
  if (!gate.ok) return { ok: false, error: gate.reason };
  const recordRows = await step('db-read', { uid, action: 'catch' }, () => loadRecords(db, uid));
  const dex = recordsToDex(recordRows);
  let base = migrate({ ...blobInput(row.data), gold: Number(row.gold),
    fame: Number(row.fame), boat: row.boat, rod: row.rod, bag: [], exhibit: [], dex,
    achievementCounters: counters, clearedNamed });
  // 오늘의 운세 — 리듀서 catch와 같은 규칙. 첫 판정에서 굴려 게임 날짜에 고정하고,
  // 이미 그날의 운세면 그대로 쓴다(불변 — rng를 쓰지 않는다)
  base = ensureFortune(base, now, Math.random);
  const achBonuses = achievementBonusesOf(base);
  const pz = powerZones(base, spot);
  const { judgment, phaseOpts, cook } = prepareCatchDraw(
    base, judgmentIn, now, pz, forcePhase,
    { bait: achBonuses.baitAmplify, lunch: achBonuses.lunchAmplify },
  );
  const today = todayKST();
  // 어종 천장·첫 경험 보장 — 후보가 있을 때만 그 어종들의 일반 폼 소유를 조회한다
  const pityCandidates = speciesPityCandidates(base.pity, spot, phaseOpts);
  const firstCatchActive = isFirstCatchSpot(spot) && base.firstCatch[spot].active;
  const candidates = firstCatchActive
    ? [...new Set([...pityCandidates, ...fishPool(spot, 'night').map(f => f.id)])]
    : pityCandidates;
  const owned = candidates.length === 0 ? new Set<string>()
    : await step('db-read', { uid, action: 'catch' }, () => ownedNormalForms(db, uid, candidates));
  const drawn = drawCatch(
    base, spot, judgment, rodPower(base), pz.mult, Math.random,
    {
      ...phaseOpts,
      rarityLuck: totalLuckMultOf(base, now, 'rarity') * integrityModifier,
      legendaryLuck: totalLuckMultOf(base, now, 'legendary') * integrityModifier,
      nightLuck: totalLuckMultOf(base, now, 'night'),
      mutationLuck: totalLuckMultOf(base, now, 'mutation') * integrityModifier,
    },
    id => owned.has(id), guild, cook, achBonuses,
  );
  const { fish, extras } = drawn;
  // 조회 실패는 신규로 간주하지 않는다 — count 1로 upsert하면 진짜 도감을 덮어쓴다
  // 토글식 자동 잠금이 켜져 있으면 같은 왕복에서 잠금 최대 크기와 직전 자동 잠금 개체도 함께 읽는다(추가 DB 왕복 0회)
  const lockKey = autoLockKey(fish.id, extras.form);
  const prevAutoUid = Object.hasOwn(base.autoLockedIds, lockKey) ? base.autoLockedIds[lockKey] : null;
  const { dex: d, bagCount, maxLockedSize, prevAuto } = await step('db-read', { uid, action: 'catch' }, () =>
    catchLookup(db, uid, fish.id, extras.form, base.autoLockOnCatch ? { prevUid: prevAutoUid } : undefined));
  const prev: FormRecord | undefined = d
    ? { count: Number(d.count), maxSize: d.max_size, first: d.first_caught?.slice(0, 10) ?? null }
    : undefined;
  const isNew = (prev?.count ?? 0) === 0;
  const info = buildCatchInfo(fish, extras, isNew, totalLuckMultOf(base, now, 'bigCatch') * integrityModifier);
  const rawInst = makeInstance(fish, extras, { uid: crypto.randomUUID(), now, spot, judgment });
  const prevAutoInst: FishInstance | null = prevAuto
    ? {
      uid: prevAuto.uid, fishId: prevAuto.fish_id, form: prevAuto.form as FishInstance['form'],
      size: prevAuto.size, caughtAt: null, spot: null, judgment: null, locked: prevAuto.locked === true,
    }
    : null;
  // 토글식 자동 잠금은 가방 초과(방생·자동 기운 얻기) 판정보다 먼저 적용한다 — 리듀서(applyAction)와 동일한 결정 함수
  const lockDecision = decideCatchAutoLock(base.autoLockOnCatch, base.autoLockedIds, rawInst, maxLockedSize, prevAutoInst);
  const inst = lockDecision.inst;
  const unlockedPrev = lockDecision.unlockedPrev;
  const rec = nextDexRec(prev, inst.size, today);
  const ctx = createPlayerContext({ state: base, guild, now, achievements: achBonuses });
  const over = bagCount + 1 - bagCapacityOf(ctx, bagCount).value;
  let added: { inst: FishInstance; slot: number | null }[] = [{ inst, slot: null }];
  let removed: string[] = [];
  let evictBag: FishInstance[] = [];
  if (over > 0) {
    // 등급별 top-1 — [삭제어종, 일반, 희귀, 영웅, 전설] 순 첫 비어있지 않은 칸이 풀가방 정렬의 선두와 같다.
    // 등급 목록은 FISH에서 뽑으니 신어종 자동 반영, 스키마 변경 없이 끝난다. 묶음 안 정렬(판매가, 크기, uid)의
    // 판매가는 게임 계층의 evictionPriceRows를 조인한 값이라 비교자(compareBlandness)와 같은 기준이다.
    // 조회 실패를 빈 칸으로 취급하면 엉뚱한 놈을 방생한다 — 조용히 넘기지 않는다
    const victims = await step('db-read', { uid, action: 'catch' }, () => evictionCandidates(db, uid,
      FISH.map(f => f.id), RARITY_ORDER.map(r => FISH.filter(f => f.rarity === r).map(f => f.id)), evictionPriceRows()));
    const tops: (FishInstance | null)[] = victims.map(t => t ? {
      uid: t.uid, fishId: t.fish_id, form: t.form as FishInstance['form'],
      size: t.size, caughtAt: null, spot: null, judgment: null, locked: false,
    } : null);
    // 방금 해제된 기존 자동 잠금 개체는 DB에 아직 locked=true이므로 메모리에서 초과 후보에 합류시킨다(재조회 0회)
    const pick = pickEvict(tops, inst, unlockedPrev);
    if (pick.evictUid) {
      removed = [pick.evictUid];
    } else if (pick.evictNew) {
      added = []; // 새 놈이 가장 안 특별 — 그 자리에서 내보낸다
    }
    // 둘 다 아니면 전부 잠김 — 상한 초과 유지 (리듀서와 동일)
    evictBag = [inst, ...(unlockedPrev ? [unlockedPrev] : []), ...tops.filter((t): t is FishInstance => t !== null)];
  }
  // 해제된 기존 개체가 초과로 제거(instancesRemoved)되면 instancesLocked에서 빼서 동일 행 중복 갱신을 막는다
  const instancesLocked: StateWrites['instancesLocked'] =
    unlockedPrev && !removed.includes(unlockedPrev.uid)
      ? [{ uid: unlockedPrev.uid, locked: false }]
      : [];
  const nextAutoLockedIds = removed.length > 0
    ? pruneAutoLockedIds(lockDecision.autoLockedIds, new Set(removed))
    : lockDecision.autoLockedIds;
  const overflow = removed.length > 0 ? removed : (added.length === 0 ? [inst.uid] : []);
  // 내보낼 개체를 놓아줄 것과 기운으로 바꿀 것으로 나누는 판정은 게임 규칙이 한다
  const plan = planOverflow(
    { boat: base.boat, energyTargets: base.energyTargets, bag: evictBag },
    overflow,
    guest,
    achBonuses.energyYield,
    totalLuckMultOf(base, now, 'energy'),
  );
  const fameLuck = totalLuckMultOf(base, now, 'fame');
  const gainedFame = catchFameOf(fish, fameLuck);
  const view = (uids: readonly string[]) => uids.map(uid => evictBag.find(i => i.uid === uid)!);
  const toReleased = (i: FishInstance): ReleasedFish => {
    const f = instanceFish(i);
    return { uid: i.uid, name: f ? formName(f, i.form) : i.fishId };
  };
  const goneFish = view(plan.released);
  const takenFish = view(plan.gain.uids);
  const released = goneFish.map(toReleased);
  const extracted = takenFish.map(toReleased);
  const { pos, redPos, redWidth, claimCheck } = evaluateCatchTiming({
    claimedJudgment: judgmentIn,
    biteElapsed,
    rodLevel: base.rod,
    pz,
    redZoneSeed: `${uid}:${Number(row.version)}`,
  });
  const isPersonalBest = prev !== undefined && prev.maxSize !== null && inst.size !== null && inst.size > prev.maxSize;
  const events: GameEvent[] = [{ type: 'catch', payload: {
    mode: 'regular',
    uid: inst.uid, fishId: fish.id, judgment, spot,
    size: info.size, form: info.form, isNew: info.isNew, isBig: info.isBig, fame: gainedFame,
    ...(drawn.byCeiling ? { pity: true } : {}),
    ...(pos !== null ? { pos } : {}),
    ...(redPos !== null ? { redPos, redWidth } : {}),
    ...(claimCheck !== null ? { claimCheck } : {}),
    ...appliedSlots(base, now, judgmentIn),
  } }];
  if (goneFish.length > 0) {
    events.push({ type: 'autoRelease', payload: { uids: plan.released, reason: 'bag-full',
      fish: goneFish.map(i => ({ uid: i.uid, fishId: i.fishId, form: i.form })) } });
  }
  if (takenFish.length > 0) {
    events.push({ type: 'autoExtractEnergy', payload: { uids: plan.gain.uids, reason: 'bag-full', energy: plan.gain.byGrade,
      fish: takenFish.map(i => ({ uid: i.uid, fishId: i.fishId, form: i.form })) } });
  }
  // 업적 판정 — 매 확정마다 이루어진다(명세 §6, 빠른 경로 포함). 추첨 전에 읽은 도감에
  // 방금 잡은 폼의 새 도감까지 합친 상태로 판정한다. 알려진 업적이 모두 확정(claimable·claimed)이면 재평가를 건너뛴다.
  const allDecided = achievementsDecided(base.achievements);
  const inc = counterIncrementsForEvents(events);
  const counters2: Record<string, number> = {};
  for (const [k, v] of Object.entries(base.achievementCounters)) if (typeof v === 'number') counters2[k] = v;
  for (const [k, v] of Object.entries(inc)) if (v !== undefined) counters2[k] = (counters2[k] ?? 0) + v;
  const evalDex = allDecided ? undefined : { ...base.dex, [fish.id]: { ...base.dex[fish.id], [inst.form]: rec } };
  let evalState: GameState = { ...base, achievementCounters: counters2 };
  if (evalDex) evalState = { ...evalState, dex: evalDex };
  const evaluated = allDecided ? { achievements: base.achievements, newlyClaimable: [] as string[] }
    : evaluateAchievements(evalState);
  const claimableEvents = evaluated.newlyClaimable.map(id => ({ type: 'unlockAchievement', payload: { id } }));
  const nextState: GameState = { ...applyEnergyGain({ ...evalState,
    achievements: evaluated.achievements,
    achievementCounters: counters2,
    autoLockedIds: nextAutoLockedIds,
    fame: base.fame + gainedFame, pity: drawn.pity, firstCatch: drawn.firstCatch }, plan.gain) };
  if (onBagSummary) {
    const nextBagCount = bagCount + added.length - removed.length;
    const nextCtx = createPlayerContext({
      state: nextState,
      guild,
      now,
      achievements: achievementBonusesOf(nextState),
    });
    onBagSummary(buildWidgetBagSummary(nextBagCount, bagCapacityOf(nextCtx, nextBagCount).value));
  }
  return {
    ok: true,
    state: nextState,
    result: {
      type: 'catch',
      fishId: fish.id,
      uid: inst.uid,
      info,
      released,
      value: { kind: 'gold', amount: priceOf(fish, inst.form) },
      ...(isPersonalBest ? { isPersonalBest: true } : {}),
      ...(takenFish.length > 0 ? { extracted, energy: plan.gain.byGrade } : {}),
    },
    events: [...events, ...claimableEvents],
    writes: {
      instancesAdded: added, instancesRemoved: removed,
      instancesMoved: [], instancesLocked,
      records: [{ fishId: fish.id, form: inst.form, rec }],
    },
  };
}

interface ChampionshipCatchCommit {
  eventId: string;
  catchData: {
    fishId: string;
    form: 'normal' | 'variant';
    score: number;
    pendingGold: number;
    pendingFame: number;
    hatsToGrant: string[];
  };
}

function pickWeightedEvent<T>(entries: readonly (readonly [T, number])[], rng: () => number): T {
  const total = entries.reduce((sum, [, w]) => sum + Math.max(0, w), 0);
  if (total <= 0) return entries[0][0];
  let r = rng() * total;
  for (const [item, w] of entries) {
    const weight = Math.max(0, w);
    if (r < weight) return item;
    r -= weight;
  }
  return entries[entries.length - 1][0];
}

async function championshipCatch(
  db: Executor,
  uid: string,
  row: StateRow,
  baseState: GameState,
  claimedJudgment: Judgment,
  nowISO: string,
  integrityModifier = 1,
  biteElapsed?: number,
): Promise<{ outcome: ApplyOutcome; commit: ChampionshipCatchCommit | null }> {
  const activeChamp = await step('db-read', { uid, action: 'catch' }, () => activeEventOfKind(db, 'championship', nowISO));
  if (!activeChamp) {
    return { outcome: { ok: false, error: 'event-inactive' }, commit: null };
  }
  const prev = await step('db-read', { uid, action: 'catch' }, () => readChampionshipRow(db, uid, activeChamp.id));

  const pz = EVENT2_ZONE;
  const judgment = demoteJudgment(claimedJudgment, pz);
  const { pos, redPos, redWidth, claimCheck } = evaluateCatchTiming({
    claimedJudgment,
    biteElapsed,
    rodLevel: EVENT2_STANDARD_SPEC.rodLevel,
    pz,
    redZoneSeed: `${uid}:${Number(row.version)}`,
  });

  const commonMult = event2CommonWeightOf(judgment);
  const [wCommon, wRare, wEpic, wLegendary] = EVENT2_STANDARD_SPEC.weights;
  const rarity = pickWeightedEvent([
    ['common', wCommon * commonMult],
    ['rare', wRare * integrityModifier],
    ['epic', wEpic * integrityModifier],
    ['legendary', wLegendary * integrityModifier * integrityModifier],
  ] as const, Math.random);

  const pool = EVENT_FISH.filter(f => f.rarity === rarity);
  const ef = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))] ?? EVENT_FISH[0];
  const catalogEntry = catalogFishById(ef.id)!;
  const fishLike = catalogEntry.sprite;
  const extras = rollCatchExtras(fishLike, Math.random, { normal: 75, variant: 25 * integrityModifier });
  const prevDex = prev?.dex ?? {};
  const prevFormCount = prevDex[ef.id]?.[extras.form] ?? 0;
  const isNew = prevFormCount === 0;
  const info = buildCatchInfo(fishLike, extras, isNew, integrityModifier);

  const catchScore = extras.form === 'variant' ? ef.variant.score : ef.score;
  const boatIdx = Math.max(0, Math.min(EVENT2_SETTLEMENT_RATES.idle.length - 1, row.boat));
  const goldRate = judgment === 'auto'
    ? EVENT2_SETTLEMENT_RATES.idle[boatIdx]
    : EVENT2_SETTLEMENT_RATES.manual[boatIdx];
  const pendingGold = Math.floor((catchScore * goldRate) / 10);
  const pendingFame = Math.floor((catchScore * EVENT2_SETTLEMENT_RATES.fame) / 10);

  const prevNormalComplete = EVENT_FISH.every(f => (prevDex[f.id]?.normal ?? 0) > 0);
  const prevVariantComplete = EVENT_FISH.every(f => (prevDex[f.id]?.variant ?? 0) > 0);
  const nextDex: Record<string, { normal: number; variant: number }> = { ...prevDex };
  const prevEntry = nextDex[ef.id] ?? { normal: 0, variant: 0 };
  nextDex[ef.id] = {
    normal: prevEntry.normal + (extras.form === 'normal' ? 1 : 0),
    variant: prevEntry.variant + (extras.form === 'variant' ? 1 : 0),
  };

  const normalComplete = EVENT_FISH.every(f => (nextDex[f.id]?.normal ?? 0) > 0);
  const variantComplete = EVENT_FISH.every(f => (nextDex[f.id]?.variant ?? 0) > 0);
  const eventDexCompleted: ('normal' | 'variant')[] = [];
  if (!prevNormalComplete && normalComplete) eventDexCompleted.push('normal');
  if (!prevVariantComplete && variantComplete) eventDexCompleted.push('variant');

  const prevGranted = new Set(prev?.hatsGranted ?? []);
  const hatsToGrant: string[] = [];
  const nextHats = [...baseState.hats];
  if (normalComplete) {
    if (!prevGranted.has(EVENT_HAT_IDS.normal)) hatsToGrant.push(EVENT_HAT_IDS.normal);
    if (!nextHats.includes(EVENT_HAT_IDS.normal)) nextHats.push(EVENT_HAT_IDS.normal);
  }
  if (variantComplete) {
    if (!prevGranted.has(EVENT_HAT_IDS.variant)) hatsToGrant.push(EVENT_HAT_IDS.variant);
    if (!nextHats.includes(EVENT_HAT_IDS.variant)) nextHats.push(EVENT_HAT_IDS.variant);
  }

  const nextState: GameState = nextHats.length === baseState.hats.length ? baseState : { ...baseState, hats: nextHats };
  const catchUid = crypto.randomUUID();
  return {
    outcome: {
      ok: true,
      state: nextState,
      result: {
        type: 'catch',
        fishId: ef.id,
        uid: catchUid,
        info,
        released: [],
        value: catalogEntry.valueOf(extras.form),
        ...(info.isBig ? { isPersonalBest: true } : {}),
        ...(hatsToGrant.length > 0 ? { hatsGranted: hatsToGrant } : {}),
        ...(eventDexCompleted.length > 0 ? { eventDexCompleted } : {}),
      },
      events: [{
        type: 'catch',
        payload: {
          mode: 'event',
          uid: catchUid,
          eventId: activeChamp.id,
          spot: 'championship',
          fishId: ef.id,
          form: extras.form,
          score: catchScore,
          size: info.size,
          isBig: info.isBig,
          judgment,
          pendingGold,
          pendingFame,
          ...(pos !== null ? { pos } : {}),
          ...(redPos !== null ? { redPos, redWidth } : {}),
          ...(claimCheck !== null ? { claimCheck } : {}),
          ...(hatsToGrant.length > 0 ? { hatsGranted: hatsToGrant } : {}),
        },
      }],
      writes: { instancesAdded: [], instancesRemoved: [], instancesMoved: [], instancesLocked: [], records: [] },
    },
    commit: {
      eventId: activeChamp.id,
      catchData: {
        fishId: ef.id,
        form: extras.form,
        score: catchScore,
        pendingGold,
        pendingFame,
        hatsToGrant,
      },
    },
  };
}
