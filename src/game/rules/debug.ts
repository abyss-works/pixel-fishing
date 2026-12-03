// 개발 도구 서버 명령 — debug 액션의 리듀서 몫(서버·로컬 게이트웨이 공유).
// 새 규칙·수치를 두지 않는다. 각 명령은 기존 규칙 함수(도감 판정·지원 코드 지급·아이템 지급·업적 평가)를
// 엮는 얇은 어댑터다. 전용 테이블(수주·진행·도전권)을 바꾸는 명령은 상태를 그대로 두고,
// 서버가 감사 이벤트를 보고 행을 쓴다. 허용 판정(운영 차단)은 서버 몫이다.
//
// 상대 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 직접 불러온다.
import {
  applyRelief, LICENSE_GRADES, MAX_BOAT, addItem, isBigSize, makeInstance, migrate,
  nextDexRec, pruneAutoLockedIds, sizeParams, zoneDexMissing,
} from './logic.js';
import type { Fish, FishInstance, FormId, GameState } from './logic.js';
import { EXHIBIT_SLOTS, NAMED_DUEL_WOUND_CAP } from './balance.js';
import { settleCooking, slotEndsAt } from './cooking.js';
import { achievementBonusesOf, achievementProgress, evaluateAchievements } from './achievements.js';
import { bagCapacityOf, createPlayerContext } from './effects.js';
import { NO_GUILD_EFFECTS } from './guild.js';
import { canWearBoatSkin, canWearCostume, canWearHat, canWearOutfit } from './rules.js';
import { NAMED_PITY_MAX_RELIEF, namedPityCeiling, newNamedPity } from './pity.js';
import { endedFirstCatch, newFirstCatch } from './firstCatch.js';
import { fortuneEntryOf, fortuneScoreOf, fortuneScoreRange } from './fortune.js';
import type { FortuneKind } from './fortune.js';
import { gameDayOf } from './time.js';
import { BOUNTIES, BOUNTY_ZONES, bountyById, bountyKindOf, isBountyKind } from '../content/bounties.js';
import type { BountyKind, BountyZone } from '../content/bounties.js';
import { ARTIFACT_MAX_LEVEL, ARTIFACTS, artifactById, artifactHasLevel } from '../content/artifacts.js';
import { FISH, fishById } from '../content/fish.js';
import { NAMED, namedById } from '../content/named.js';
import {
  BOAT_SKINS, COSTUMES, HATS, OUTFITS, PANTS_COLORS, SHIRT_COLORS,
  boatSkinById, costumeById, hatById, inPalette, isStarterOutfit, outfitById,
} from '../content/wardrobe.js';
import { isPotionId } from '../content/potions.js';
import { TUTORIAL_IDS, isTutorialId } from '../content/tutorials.js';
import type { TutorialId } from '../content/tutorials.js';
import { spotById } from '../content/spots.js';
import type { SpotId } from '../content/spots.js';
import { ZONE_IDS, topZoneOf, topZoneOfSpot, zoneById, zoneOfSpot } from '../content/zones.js';
import type { ZoneId } from '../content/zones.js';
import {
  isEnergyAmount, isEnergyItemId, recipeById, recipeWaitMs, toStoredEnergy,
} from '../content/cooking.js';
import { isStackableItemId } from '../content/itemCatalog.js';
import {
  ACHIEVEMENTS, achievementById, isAchievementCounterKey,
} from '../content/achievements.js';
import type { AchievementMap } from '../content/achievements.js';

/** 상태를 바꾸는 명령 */
const STATE_COMMANDS = [
  'stats.set',
  'dex.completeZone',
  'dex.fill',
  'dex.reset',
  'named.unlock',
  'named.reset',
  'items.grant',
  'cooking.finish',
  'cooking.set',
  'slots.set',
  'artifact.set',
  'hat.set',
  'outfit.set',
  'costume.set',
  'boatSkin.set',
  'look.set',
  'potion.set',
  'baitRefund.set',
  'pity.set',
  'namedPity.set',
  'firstCatch.set',
  'tutorial.set',
  'coupons.clearStatic',
  'achievement.setCounter',
  'achievement.resetCounters',
  'achievement.evaluate',
  'bag.spawn',
  'bag.clear',
  'bag.fillBoundary',
  'exhibit.set',
  'bounty.grantMaterial',
  'fortune.set',
  'snapshot.restore',
] as const;

/** 전용 테이블만 바꾸는 명령 — 리듀서는 상태를 그대로 둔다 */
export const DEBUG_TABLE_COMMANDS = [
  'bounty.expireTickets',
  'bounty.clearTickets',
  'bounty.resetToday',
  'bounty.clearProgress',
] as const;

export type DebugCommandId = typeof STATE_COMMANDS[number] | typeof DEBUG_TABLE_COMMANDS[number];
export type DebugTableCommand = typeof DEBUG_TABLE_COMMANDS[number];
export type BountyResetKind = 'all' | BountyKind;
export const DEBUG_COMMAND_IDS: readonly DebugCommandId[] = [...STATE_COMMANDS, ...DEBUG_TABLE_COMMANDS];

export interface BountyClearSnapshot {
  kind: BountyKind;
  questId: string;
  clearedAt: string;
}

export interface BountyProgressSnapshot {
  zone: BountyZone;
  questId: string;
  progress: number;
  startedAt: string;
}

export interface BountyTicketSnapshot {
  questId: string;
  issuedAt: string;
}

export interface DevBountySnapshot {
  clears: BountyClearSnapshot[];
  progress: BountyProgressSnapshot[];
  tickets: BountyTicketSnapshot[];
}

export const isDebugTableCommand = (command: string): command is DebugTableCommand =>
  (DEBUG_TABLE_COMMANDS as readonly string[]).includes(command);

/** 역방향 초기화 뒤 현재 상태 기준으로 조건이 깨진 미수령('claimable') 업적 상태를 회수한다 */
export function revokeUnmetClaimableAchievements(state: GameState): GameState {
  let changed = false;
  const next: AchievementMap = { ...state.achievements };
  for (const [id, status] of Object.entries(next)) {
    if (status !== 'claimable') continue;
    if (!achievementProgress(state, id).met) {
      delete next[id];
      changed = true;
    }
  }
  return changed ? { ...state, achievements: next } : state;
}

/** 수배 구역 목록 */
export const DEBUG_ZONES: readonly BountyZone[] = BOUNTY_ZONES;

const zoneArg = (args: Record<string, unknown>): BountyZone | null =>
  DEBUG_ZONES.includes(args.zone as BountyZone) ? args.zone as BountyZone : null;

const isGrantableItem = (id: string): boolean => isStackableItemId(id);

const namedQuestIdOf = (namedId: string): string | undefined =>
  BOUNTIES.find(q => q.difficulty === 'named' && q.targetFish === namedId)?.id;

function bigSizeFor(fish: Fish): number {
  const { mean, std } = sizeParams(fish);
  let size = Math.ceil((mean + 2.5 * std) * 10) / 10;
  while (!isBigSize(fish, size)) size = Math.ceil((size + std * 0.5) * 10) / 10;
  return size;
}

function matchFishZone(fish: Fish, zone: string): boolean {
  if (zone === 'all') return true;
  if ((ZONE_IDS as readonly string[]).includes(zone)) return topZoneOfSpot(fish.spot) === zone;
  return zoneOfSpot(fish.spot) === zone;
}

function matchZoneArg(zone: unknown): string | null {
  if (zone === 'all') return 'all';
  if (typeof zone !== 'string') return null;
  return zoneById(zone as ZoneId) ? zone : null;
}

/** stats.set 인자 — 준 값만 바꾼다. 빈 입력·음수·비정수 낚싯대·범위 밖 배는 거부 */
function setStats(state: GameState, args: Record<string, unknown>): GameState | null {
  const keys = ['gold', 'fame', 'rod', 'boat'] as const;
  const next: Partial<Record<typeof keys[number], number>> = {};
  for (const key of keys) {
    const v = args[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
    next[key] = v;
  }
  if (Object.keys(next).length === 0) return null;
  if (next.rod !== undefined && (!Number.isInteger(next.rod) || next.rod < 1)) return null;
  if (next.boat !== undefined && (!Number.isInteger(next.boat) || next.boat > MAX_BOAT)) return null;
  return { ...state, ...next };
}

/** dex.completeZone — 네임드 라이선스 도감 판정이 비었다고 보는 어종만 일반 폼 1마리로 채운다.
 *  지원 코드 지급 경로(applyRelief)로 합쳐 기존 기록은 그대로 둔다 */
function completeZoneDex(state: GameState, zone: BountyZone, today: string): GameState {
  const missing = zoneDexMissing(state, zone, LICENSE_GRADES.named);
  const dex: GameState['dex'] = Object.fromEntries(
    missing.map(id => [id, { normal: nextDexRec(undefined, null, today) }]),
  );
  return applyRelief(state, { gold: 0, fame: 0, rod: 0, boat: 0, dex });
}

/** dex.fill — 마을 포함 구역 또는 전체 도감을 지정 폼(normal/variant/both), 대어, 네임드 포함 여부로 채운다 */
function fillDex(state: GameState, args: Record<string, unknown>, today: string): GameState | null {
  const zone = matchZoneArg(args.zone);
  if (!zone) return null;
  const rawForm = args.form ?? 'both';
  if (rawForm !== 'normal' && rawForm !== 'variant' && rawForm !== 'both') return null;
  if (args.big !== undefined && typeof args.big !== 'boolean') return null;
  if (args.includeNamed !== undefined && typeof args.includeNamed !== 'boolean') return null;
  const big = args.big === true;
  const includeNamed = args.includeNamed === true;
  const forms: FormId[] = rawForm === 'both' ? ['normal', 'variant'] : [rawForm];
  const dex: GameState['dex'] = { ...state.dex };

  for (const fish of FISH) {
    if (!matchFishZone(fish, zone)) continue;
    const prevForms = dex[fish.id] ?? {};
    const nextForms = { ...prevForms };
    const bigSize = big ? bigSizeFor(fish) : null;
    for (const form of forms) {
      const existing = nextForms[form];
      if (!existing || existing.count <= 0) {
        nextForms[form] = nextDexRec(undefined, bigSize, today);
      } else if (bigSize !== null) {
        nextForms[form] = { ...existing, maxSize: Math.max(existing.maxSize ?? 0, bigSize) };
      }
    }
    dex[fish.id] = nextForms;
  }

  let clearedNamed = state.clearedNamed;
  if (includeNamed) {
    const topZone = zone === 'all' ? 'all' : topZoneOf(zone as ZoneId);
    const nextCleared = [...clearedNamed];
    for (const named of NAMED) {
      if (topZone === 'all' || named.zones.includes(topZone as BountyZone)) {
        const existing = dex[named.id]?.normal;
        if (!existing || existing.count <= 0) {
          dex[named.id] = { ...dex[named.id], normal: nextDexRec(undefined, null, today) };
        }
        const qid = namedQuestIdOf(named.id);
        if (qid && !nextCleared.includes(qid)) nextCleared.push(qid);
      }
    }
    clearedNamed = nextCleared;
  }
  return { ...state, dex, clearedNamed };
}

/** dex.reset — 지정 구역 또는 전체 도감 초기화(선택 시 네임드 도감·토벌 기록 포함) */
function resetDex(state: GameState, args: Record<string, unknown>): GameState | null {
  const zone = matchZoneArg(args.zone);
  if (!zone) return null;
  if (args.includeNamed !== undefined && typeof args.includeNamed !== 'boolean') return null;
  const includeNamed = args.includeNamed === true;
  const dex: GameState['dex'] = { ...state.dex };

  for (const fish of FISH) {
    if (matchFishZone(fish, zone)) delete dex[fish.id];
  }

  let clearedNamed = state.clearedNamed;
  if (includeNamed) {
    const topZone = zone === 'all' ? 'all' : topZoneOf(zone as ZoneId);
    const removedQuests = new Set<string>();
    for (const named of NAMED) {
      if (topZone === 'all' || named.zones.includes(topZone as BountyZone)) {
        delete dex[named.id];
        const qid = namedQuestIdOf(named.id);
        if (qid) removedQuests.add(qid);
      }
    }
    if (removedQuests.size > 0) {
      clearedNamed = clearedNamed.filter(id => !removedQuests.has(id));
    }
  }
  return revokeUnmetClaimableAchievements({ ...state, dex, clearedNamed });
}

/** named.unlock / named.reset — 네임드 도감과 토벌 기록을 함께 갱신·삭제한다 */
function setNamed(state: GameState, args: Record<string, unknown>, unlock: boolean, today: string): GameState | null {
  const raw = args.namedId;
  if (typeof raw !== 'string') return null;
  if (unlock && args.consumeDailyCap !== undefined && typeof args.consumeDailyCap !== 'boolean') return null;
  const targets = raw === 'all' ? NAMED : (() => {
    const n = namedById(raw);
    return n ? [n] : null;
  })();
  if (!targets) return null;

  const dex: GameState['dex'] = { ...state.dex };
  let clearedNamed = [...state.clearedNamed];

  for (const named of targets) {
    const qid = namedQuestIdOf(named.id);
    if (unlock) {
      const existing = dex[named.id]?.normal;
      if (!existing || existing.count <= 0) {
        dex[named.id] = { ...dex[named.id], normal: nextDexRec(undefined, null, today) };
      }
      if (qid && !clearedNamed.includes(qid)) clearedNamed.push(qid);
    } else {
      delete dex[named.id];
      if (qid) clearedNamed = clearedNamed.filter(id => id !== qid);
    }
  }
  const next = { ...state, dex, clearedNamed };
  return unlock ? next : revokeUnmetClaimableAchievements(next);
}

/** items.grant — 기운 4종, 요리 10종, 유물 재료 8종 지급 */
function grantItems(state: GameState, args: Record<string, unknown>): GameState | null {
  const itemId = args.itemId;
  if (typeof itemId !== 'string' || !isGrantableItem(itemId)) return null;
  const count = args.count === undefined ? 1 : args.count;
  if (isEnergyItemId(itemId)) {
    if (typeof count !== 'number' || !isEnergyAmount(count) || count <= 0) return null;
    return addItem(state, itemId, toStoredEnergy(count));
  }
  if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return null;
  return addItem(state, itemId, count);
}

/** cooking.finish — 진행 중인 조리와 대기열 전체를 즉시 완료해 보관함으로 옮긴다 */
function finishCooking(state: GameState, now: string): GameState {
  const cooking = state.cooking;
  if (!cooking) return state;
  let totalWaitMs = 0;
  const recipe = recipeById(cooking.recipe);
  if (recipe) totalWaitMs += recipeWaitMs(recipe) * cooking.count;
  for (const item of state.cookingQueue) {
    const queuedRecipe = recipeById(item.recipe);
    if (queuedRecipe) totalWaitMs += recipeWaitMs(queuedRecipe) * item.count;
  }
  const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
  const startedAt = new Date(nowMs - totalWaitMs - 1000).toISOString();
  return settleCooking({ ...state, cooking: { ...cooking, startedAt } }, now);
}

/** artifact.set — 유물 보유 여부 및 레벨(0=회수, 1..5=보유+레벨) 설정 */
function setArtifact(state: GameState, args: Record<string, unknown>): GameState | null {
  const raw = args.artifact;
  if (typeof raw !== 'string') return null;
  const targets = raw === 'all' ? ARTIFACTS : (() => {
    const a = artifactById(raw);
    return a ? [a] : null;
  })();
  if (!targets) return null;
  const level = args.level === undefined ? 1 : args.level;
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > ARTIFACT_MAX_LEVEL) return null;

  let artifacts = [...state.artifacts];
  const levels: Record<string, number> = { ...state.artifactLevels };

  for (const art of targets) {
    if (level === 0) {
      artifacts = artifacts.filter(id => id !== art.id);
      delete levels[art.id];
    } else {
      if (!artifacts.includes(art.id)) artifacts.push(art.id);
      if (artifactHasLevel(art) && level > 1) levels[art.id] = level;
      else delete levels[art.id];
    }
  }
  const { artifactLevels: _prevLevels, ...rest } = state;
  const next: GameState = {
    ...rest,
    artifacts,
    ...(Object.keys(levels).length > 0 ? { artifactLevels: levels } : {}),
  };
  return level === 0 ? revokeUnmetClaimableAchievements(next) : next;
}

/** hat.set — 모자 해금 또는 회수(착용 중이던 모자가 회수되면 벗는다) */
function setHat(state: GameState, args: Record<string, unknown>): GameState | null {
  const raw = args.hat;
  if (typeof raw !== 'string') return null;
  const targets = raw === 'all' ? HATS : (() => {
    const h = hatById(raw);
    return h ? [h] : null;
  })();
  if (!targets) return null;
  const owned = args.owned === undefined ? true : args.owned;
  if (typeof owned !== 'boolean') return null;

  const targetIds = new Set(targets.map(h => h.id));
  let hats: string[];
  if (owned) {
    hats = [...state.hats];
    for (const h of targets) {
      if (!hats.includes(h.id)) hats.push(h.id);
    }
  } else {
    hats = state.hats.filter(id => !targetIds.has(id));
  }
  const look = state.look.hat !== null && !hats.includes(state.look.hat)
    ? { ...state.look, hat: null }
    : state.look;
  const next = { ...state, hats, look };
  return owned ? next : revokeUnmetClaimableAchievements(next);
}

/** achievement.setCounter — 카운터 절대값 설정 */
function setAchievementCounter(state: GameState, args: Record<string, unknown>): GameState | null {
  const key = args.key;
  const value = args.value;
  if (typeof key !== 'string' || !isAchievementCounterKey(key)) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
  const next = { ...state.achievementCounters };
  if (value === 0) delete next[key];
  else next[key] = value;
  return { ...state, achievementCounters: next };
}

/** achievement.resetCounters — 지정 키 또는 전체 카운터 초기화 */
function resetAchievementCounters(state: GameState, args: Record<string, unknown>): GameState | null {
  const key = args.key;
  if (args.resetAchievements !== undefined && typeof args.resetAchievements !== 'boolean') return null;
  let next = { ...state.achievementCounters };
  if (key !== undefined && key !== '') {
    if (typeof key !== 'string' || !isAchievementCounterKey(key)) return null;
    delete next[key];
  } else {
    next = {};
  }
  const achievements = args.resetAchievements === true ? {} : state.achievements;
  const result = { ...state, achievementCounters: next, achievements };
  return args.resetAchievements === true ? result : revokeUnmetClaimableAchievements(result);
}

/** achievement.evaluate — 업적 재평가 또는 상태 지정 */
function evaluateDebugAchievements(state: GameState, args: Record<string, unknown>): GameState | null {
  const rawId = args.id;
  const rawStatus = args.status ?? 'recompute';
  if (rawStatus !== 'recompute' && rawStatus !== 'claimable' && rawStatus !== 'claimed' && rawStatus !== 'reset') {
    return null;
  }
  if (rawId !== undefined && rawId !== '' && rawId !== 'all') {
    if (typeof rawId !== 'string' || !achievementById(rawId)) return null;
    const next: AchievementMap = { ...state.achievements };
    if (rawStatus === 'reset') {
      delete next[rawId];
      return { ...state, achievements: next };
    }
    if (rawStatus === 'recompute') {
      delete next[rawId];
      const evaluated = evaluateAchievements({ ...state, achievements: next });
      return { ...state, achievements: evaluated.achievements };
    }
    next[rawId] = rawStatus;
    return { ...state, achievements: next };
  }

  if (rawStatus === 'reset') return { ...state, achievements: {} };
  if (rawStatus === 'recompute') {
    const fresh = evaluateAchievements({ ...state, achievements: {} }).achievements;
    const next: AchievementMap = {};
    for (const a of ACHIEVEMENTS) {
      if (state.achievements[a.id] === 'claimed' && fresh[a.id] === 'claimable') next[a.id] = 'claimed';
      else if (fresh[a.id]) next[a.id] = fresh[a.id];
    }
    return { ...state, achievements: next };
  }
  const next: AchievementMap = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, rawStatus]));
  return { ...state, achievements: next };
}

/** bag.spawn — 특정 어종·폼·크기·수량의 개체를 가방에 생성한다 */
function spawnBagFish(
  state: GameState, args: Record<string, unknown>, now: string, newUid: () => string,
): GameState | null {
  const fish = fishById(args.fishId);
  if (!fish) return null;
  const form = args.form ?? 'normal';
  if (form !== 'normal' && form !== 'variant') return null;
  if (args.big !== undefined && typeof args.big !== 'boolean') return null;
  const count = args.count === undefined ? 1 : args.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 50) return null;

  let size: number;
  if (args.size !== undefined) {
    if (typeof args.size !== 'number' || !Number.isFinite(args.size) || args.size <= 0) return null;
    size = args.size;
  } else if (args.big === true) {
    size = bigSizeFor(fish);
  } else {
    size = Math.round(sizeParams(fish).mean * 10) / 10;
  }

  const spawned = Array.from({ length: count }, () =>
    makeInstance(fish, { form, size }, { uid: newUid(), now, spot: fish.spot, judgment: 'normal' }),
  );
  return { ...state, bag: [...state.bag, ...spawned] };
}

const SNAPSHOT_MAX_INSTANCES = 10_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isSnapshotScalarValid = (v: unknown, min: number, max?: number): boolean =>
  typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= min && (max === undefined || v <= max);

function validateSnapshotInstances(
  list: unknown, allowEmptySlots: boolean, seenUids: Set<string>,
): boolean {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > SNAPSHOT_MAX_INSTANCES) return false;
  for (const item of list) {
    if (allowEmptySlots && (item === null || item === undefined)) continue;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
    const uid = (item as { uid?: unknown }).uid;
    if (typeof uid !== 'string' || !UUID_PATTERN.test(uid)) return false;
    const key = uid.toLowerCase();
    if (seenUids.has(key)) return false;
    seenUids.add(key);
  }
  return true;
}

/** 스냅샷에 실린 수배 DB 행 묶음의 형태를 검증·정규화한다 */
export function parseSnapshotBounty(raw: unknown): DevBountySnapshot | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.clears) || !Array.isArray(obj.progress) || !Array.isArray(obj.tickets)) return null;
  if (obj.clears.length > SNAPSHOT_MAX_INSTANCES || obj.progress.length > SNAPSHOT_MAX_INSTANCES || obj.tickets.length > SNAPSHOT_MAX_INSTANCES) {
    return null;
  }
  const clears: BountyClearSnapshot[] = [];
  for (const item of obj.clears) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const c = item as Record<string, unknown>;
    if (typeof c.kind !== 'string' || !isBountyKind(c.kind)) return null;
    if (typeof c.questId !== 'string') return null;
    const quest = bountyById(c.questId);
    if (!quest || bountyKindOf(quest) !== c.kind) return null;
    if (typeof c.clearedAt !== 'string' || !Number.isFinite(Date.parse(c.clearedAt))) return null;
    clears.push({ kind: c.kind, questId: c.questId, clearedAt: c.clearedAt });
  }
  const progress: BountyProgressSnapshot[] = [];
  const seenProgress = new Set<string>();
  for (const item of obj.progress) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const p = item as Record<string, unknown>;
    if (typeof p.questId !== 'string') return null;
    const quest = bountyById(p.questId);
    if (!quest || seenProgress.has(p.questId)) return null;
    seenProgress.add(p.questId);
    if (p.zone !== undefined && p.zone !== quest.zone) return null;
    if (typeof p.progress !== 'number' || !Number.isInteger(p.progress) || p.progress < 0) return null;
    if (typeof p.startedAt !== 'string' || !Number.isFinite(Date.parse(p.startedAt))) return null;
    progress.push({ zone: quest.zone, questId: p.questId, progress: p.progress, startedAt: p.startedAt });
  }
  const tickets: BountyTicketSnapshot[] = [];
  const seenTickets = new Set<string>();
  for (const item of obj.tickets) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const t = item as Record<string, unknown>;
    if (typeof t.questId !== 'string') return null;
    const quest = bountyById(t.questId);
    if (!quest || quest.difficulty !== 'named' || seenTickets.has(t.questId)) return null;
    seenTickets.add(t.questId);
    if (typeof t.issuedAt !== 'string' || !Number.isFinite(Date.parse(t.issuedAt))) return null;
    tickets.push({ questId: t.questId, issuedAt: t.issuedAt });
  }
  return { clears, progress, tickets };
}

/** snapshot.restore — 저장된 스냅샷으로 상태 전체를 복원한다 */
function restoreSnapshot(args: Record<string, unknown>, newUid: () => string): GameState | null {
  const raw = args.snapshot;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  if (src.gold !== undefined && !isSnapshotScalarValid(src.gold, 0)) return null;
  if (src.fame !== undefined && !isSnapshotScalarValid(src.fame, 0)) return null;
  if (src.boat !== undefined && !isSnapshotScalarValid(src.boat, 0, MAX_BOAT)) return null;
  if (src.rod !== undefined && !isSnapshotScalarValid(src.rod, 1)) return null;

  const seenUids = new Set<string>();
  if (!validateSnapshotInstances(src.bag, false, seenUids)) return null;
  if (!validateSnapshotInstances(src.exhibit, true, seenUids)) return null;

  let bounty: DevBountySnapshot | null = null;
  if (args.bounty !== undefined) {
    bounty = parseSnapshotBounty(args.bounty);
    if (!bounty) return null;
  }

  const restored = migrate(raw, newUid);
  const clearedNamed = bounty
    ? bounty.clears.filter(c => c.kind === 'named' && bountyById(c.questId)?.difficulty === 'named').map(c => c.questId)
    : restored.clearedNamed.filter(id => bountyById(id)?.difficulty === 'named');
  return { ...restored, clearedNamed };
}

/** bounty.resetToday의 kind 인자를 검증·정규화한다 */
export function parseBountyResetKind(args: Record<string, unknown>): BountyResetKind | null {
  const kind = args.kind;
  if (kind === undefined || kind === 'all') return 'all';
  if (kind === 'general' || kind === 'named') return kind;
  return null;
}

const isPlainRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const resolveGameDay = (now: string, today: string): string =>
  (Number.isFinite(Date.parse(now)) ? gameDayOf(now) : today);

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

/** outfit.set — 구매 의상 보유 목록 갱신, 선택 착용, 회수 시 착용 중이면 기본 의상으로 복귀 */
function setOutfit(state: GameState, args: Record<string, unknown>): GameState | null {
  const raw = args.id;
  if (typeof raw !== 'string') return null;
  const owned = args.owned === undefined ? true : args.owned;
  if (typeof owned !== 'boolean') return null;
  const wear = args.wear;
  if (wear !== undefined && typeof wear !== 'boolean') return null;
  if (!owned && wear === true) return null;

  const purchasable = OUTFITS.filter(o => !isStarterOutfit(o.id));
  let targets = purchasable;
  if (raw !== 'all') {
    const found = outfitById(raw);
    if (!found) return null;
    targets = isStarterOutfit(found.id) ? [] : [found];
  }

  const targetIds = new Set(targets.map(o => o.id));
  let outfits: string[];
  if (owned) {
    outfits = [...state.outfits];
    for (const o of targets) {
      if (!outfits.includes(o.id)) outfits.push(o.id);
    }
  } else {
    outfits = state.outfits.filter(id => !targetIds.has(id));
  }

  let nextOutfit = state.look.outfit;
  if (wear === true && raw !== 'all') nextOutfit = raw;
  else if (wear === false && (raw === 'all' || nextOutfit === raw)) nextOutfit = 'base';
  if (nextOutfit !== 'base' && !outfits.includes(nextOutfit)) nextOutfit = 'base';

  const look = nextOutfit === state.look.outfit ? state.look : { ...state.look, outfit: nextOutfit };
  return { ...state, outfits, look };
}

/** costume.set — 코스튬 보유 목록 갱신 및 착용·해제 */
function setCostume(state: GameState, args: Record<string, unknown>): GameState | null {
  const raw = args.id;
  if (typeof raw !== 'string') return null;
  const owned = args.owned === undefined ? true : args.owned;
  if (typeof owned !== 'boolean') return null;
  const wear = args.wear;
  if (wear !== undefined && typeof wear !== 'boolean') return null;
  if (!owned && wear === true) return null;

  const targets = raw === 'all' ? COSTUMES : (() => {
    const c = costumeById(raw);
    return c ? [c] : null;
  })();
  if (!targets) return null;

  const targetIds = new Set(targets.map(c => c.id));
  let costumes: string[];
  if (owned) {
    costumes = [...state.costumes];
    for (const c of targets) {
      if (!costumes.includes(c.id)) costumes.push(c.id);
    }
  } else {
    costumes = state.costumes.filter(id => !targetIds.has(id));
  }

  let nextCostume = state.look.costume;
  if (wear === true && raw !== 'all') nextCostume = raw;
  else if (wear === false && (raw === 'all' || nextCostume === raw)) nextCostume = null;
  if (nextCostume !== null && !costumes.includes(nextCostume)) nextCostume = null;

  const look = nextCostume === state.look.costume ? state.look : { ...state.look, costume: nextCostume };
  return { ...state, costumes, look };
}

/** boatSkin.set — 배 스킨 보유 목록 갱신 및 착용(배 0단계면 1단계로 승격)·해제 */
function setBoatSkin(state: GameState, args: Record<string, unknown>): GameState | null {
  const raw = args.id;
  if (typeof raw !== 'string') return null;
  const owned = args.owned === undefined ? true : args.owned;
  if (typeof owned !== 'boolean') return null;
  const wear = args.wear;
  if (wear !== undefined && typeof wear !== 'boolean') return null;
  if (!owned && wear === true) return null;

  const targets = raw === 'all' ? BOAT_SKINS : (() => {
    const s = boatSkinById(raw);
    return s ? [s] : null;
  })();
  if (!targets) return null;

  const targetIds = new Set(targets.map(s => s.id));
  let boatSkins: string[];
  if (owned) {
    boatSkins = [...state.boatSkins];
    for (const s of targets) {
      if (!boatSkins.includes(s.id)) boatSkins.push(s.id);
    }
  } else {
    boatSkins = state.boatSkins.filter(id => !targetIds.has(id));
  }

  let boat = state.boat;
  let nextSkin = state.look.boatSkin;
  if (wear === true && raw !== 'all') {
    nextSkin = raw;
    if (boat < 1) boat = 1;
  } else if (wear === false && (raw === 'all' || nextSkin === raw)) {
    nextSkin = null;
  }
  if (nextSkin !== null && !boatSkins.includes(nextSkin)) nextSkin = null;

  const look = nextSkin === state.look.boatSkin ? state.look : { ...state.look, boatSkin: nextSkin };
  return { ...state, boat, boatSkins, look };
}

/** look.set — 유효한 팔레트와 보유 외형을 직접 반영한다 */
function setLook(state: GameState, args: Record<string, unknown>): GameState | null {
  const next = { ...state.look };
  let touched = false;
  if (args.shirt !== undefined) {
    if (!inPalette(args.shirt, SHIRT_COLORS)) return null;
    next.shirt = args.shirt;
    touched = true;
  }
  if (args.pants !== undefined) {
    if (!inPalette(args.pants, PANTS_COLORS)) return null;
    next.pants = args.pants;
    touched = true;
  }
  if (args.hat !== undefined) {
    if (!canWearHat(state, args.hat).ok) return null;
    next.hat = args.hat as string | null;
    touched = true;
  }
  if (args.outfit !== undefined) {
    if (!canWearOutfit(state, args.outfit).ok) return null;
    next.outfit = args.outfit as string;
    touched = true;
  }
  if (args.costume !== undefined) {
    if (!canWearCostume(state, args.costume).ok) return null;
    next.costume = args.costume as string | null;
    touched = true;
  }
  if (args.boatSkin !== undefined) {
    if (!canWearBoatSkin(state, args.boatSkin).ok) return null;
    next.boatSkin = args.boatSkin as string | null;
    touched = true;
  }
  if (!touched) return null;
  return { ...state, look: next };
}

/** potion.set — 지정 비약의 오늘 게임 날짜 활성 상태를 켜거나 끈다 */
function setPotion(state: GameState, args: Record<string, unknown>, now: string, today: string): GameState | null {
  const id = args.id;
  const active = args.active;
  if (!isPotionId(id) || typeof active !== 'boolean') return null;
  const potions = { ...state.potions };
  if (active) potions[id] = resolveGameDay(now, today);
  else delete potions[id];
  return { ...state, potions };
}

/** cooking.set — 진행 중 조리 완료·완료 직전 시프트·대기열 비우기 */
function setCooking(state: GameState, args: Record<string, unknown>, now: string): GameState | null {
  const { finishAll, almostDoneSec, clearQueue } = args;
  if (finishAll !== undefined && typeof finishAll !== 'boolean') return null;
  if (almostDoneSec !== undefined && (typeof almostDoneSec !== 'number' || !Number.isFinite(almostDoneSec) || almostDoneSec < 0)) {
    return null;
  }
  if (clearQueue !== undefined && typeof clearQueue !== 'boolean') return null;
  if (finishAll === undefined && almostDoneSec === undefined && clearQueue === undefined) return null;

  if (finishAll === true) return finishCooking(state, now);

  let cur = state;
  if (clearQueue === true) cur = { ...cur, cookingQueue: [] };
  if (almostDoneSec !== undefined && cur.cooking) {
    const recipe = recipeById(cur.cooking.recipe);
    if (recipe) {
      const waitMs = recipeWaitMs(recipe) * cur.cooking.count;
      const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
      const startedAt = new Date(nowMs - Math.max(0, waitMs - almostDoneSec * 1000)).toISOString();
      cur = { ...cur, cooking: { ...cur.cooking, startedAt } };
    }
  }
  return cur;
}

/** slots.set — 지정 슬롯에 요리 장착/해제 또는 남은 시간 시프트 */
function setSlots(state: GameState, args: Record<string, unknown>, now: string): GameState | null {
  const slot = args.slot;
  if (slot !== 'lunch' && slot !== 'bait' && slot !== 'bait2' && slot !== 'all') return null;
  const itemId = args.itemId;
  const remainingSec = args.remainingSec;
  if (itemId !== undefined && itemId !== null && typeof itemId !== 'string') return null;
  if (remainingSec !== undefined && (typeof remainingSec !== 'number' || !Number.isFinite(remainingSec) || remainingSec < 0)) {
    return null;
  }
  if (itemId === undefined && remainingSec === undefined) return null;

  const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
  const shiftedEnd = remainingSec !== undefined ? new Date(nowMs + remainingSec * 1000).toISOString() : null;

  if (slot === 'all') {
    if (typeof itemId === 'string') return null;
    if (itemId === null) return { ...state, slots: { lunch: null, bait: null } };
    if (shiftedEnd === null) return null;
    const nextSlots: GameState['slots'] = {
      lunch: state.slots.lunch ? { ...state.slots.lunch, endsAt: shiftedEnd } : null,
      bait: state.slots.bait ? { ...state.slots.bait, endsAt: shiftedEnd } : null,
      ...(state.slots.bait2 ? { bait2: { ...state.slots.bait2, endsAt: shiftedEnd } } : {}),
    };
    return { ...state, slots: nextSlots };
  }

  const nextSlots: GameState['slots'] = { ...state.slots };
  if (itemId === null) {
    if (slot === 'bait2') delete nextSlots.bait2;
    else nextSlots[slot] = null;
    return { ...state, slots: nextSlots };
  }
  if (typeof itemId === 'string') {
    const recipe = recipeById(itemId);
    if (!recipe) return null;
    if (slot === 'lunch' && recipe.kind !== 'lunch') return null;
    if ((slot === 'bait' || slot === 'bait2') && recipe.kind !== 'bait') return null;
    const endsAt = shiftedEnd ?? slotEndsAt(recipe, now, state);
    nextSlots[slot] = { id: recipe.id, endsAt };
    return { ...state, slots: nextSlots };
  }
  if (shiftedEnd !== null) {
    const existing = nextSlots[slot];
    if (existing) nextSlots[slot] = { ...existing, endsAt: shiftedEnd };
    return { ...state, slots: nextSlots };
  }
  return null;
}

const SAMPLE_BAIT_REFUND = {
  gold: 12_500,
  items: { 'bait-common': 100, 'bait-rare': 50 },
} as const;

/** baitRefund.set — 이전 미끼 환불 영수증 안내를 켜거나 끈다 */
function setBaitRefund(state: GameState, args: Record<string, unknown>): GameState | null {
  if (typeof args.active !== 'boolean') return null;
  return {
    ...state,
    baitRefund: args.active ? { gold: SAMPLE_BAIT_REFUND.gold, items: { ...SAMPLE_BAIT_REFUND.items } } : null,
  };
}

/** pity.set — 어종 천장 누적을 거의 도달(1.59)·도달(1.62)·초기화로 설정한다 */
function setPity(state: GameState, args: Record<string, unknown>): GameState | null {
  const fishId = args.fishId;
  const mode = args.mode;
  if (typeof fishId !== 'string') return null;
  if (mode !== 'almost' && mode !== 'ready' && mode !== 'reset') return null;
  if (fishId !== 'all' && !fishById(fishId)) return null;

  if (mode === 'reset') {
    if (fishId === 'all') return { ...state, pity: {} };
    const next = { ...state.pity };
    delete next[fishId];
    return { ...state, pity: next };
  }
  const value = mode === 'almost' ? 1.59 : 1.62;
  const next = { ...state.pity };
  if (fishId === 'all') {
    for (const f of FISH) next[f.id] = value;
  } else {
    next[fishId] = value;
  }
  return { ...state, pity: next };
}

/** namedPity.set — 네임드 조우 천장과 상처를 오늘 게임 날짜 기준으로 갱신한다 */
function setNamedPity(state: GameState, args: Record<string, unknown>, now: string, today: string): GameState | null {
  if (args.resetAll !== undefined && typeof args.resetAll !== 'boolean') return null;
  if (args.resetAll === true) return { ...state, namedPity: newNamedPity() };

  const questId = args.questId;
  const wounds = args.wounds;
  const fails = args.fails;
  const missesMode = args.missesMode;
  if (questId === undefined && wounds === undefined && fails === undefined && missesMode === undefined) return null;

  if (questId !== undefined) {
    if (typeof questId !== 'string' || bountyById(questId)?.difficulty !== 'named') return null;
  }
  if (wounds !== undefined) {
    if (typeof questId !== 'string') return null;
    if (typeof wounds !== 'number' || !Number.isFinite(wounds)) return null;
  }
  if (fails !== undefined && (typeof fails !== 'number' || !Number.isFinite(fails))) return null;
  if (missesMode !== undefined && missesMode !== 'reset' && missesMode !== 'almostCeiling') return null;

  const day = resolveGameDay(now, today);
  const base = state.namedPity.day === day
    ? state.namedPity
    : { day, misses: 0, fails: 0, wounds: {} as Record<string, number> };

  const nextFails = fails !== undefined
    ? Math.max(0, Math.min(NAMED_PITY_MAX_RELIEF, Math.round(fails)))
    : base.fails;
  const nextMisses = missesMode === 'reset'
    ? 0
    : missesMode === 'almostCeiling'
      ? Math.max(0, namedPityCeiling(nextFails) - 1)
      : base.misses;
  const nextWounds = { ...base.wounds };
  if (typeof questId === 'string' && typeof wounds === 'number') {
    const clamped = Math.max(0, Math.min(NAMED_DUEL_WOUND_CAP, Math.round(wounds)));
    if (clamped === 0) delete nextWounds[questId];
    else nextWounds[questId] = clamped;
  }
  return { ...state, namedPity: { day, misses: nextMisses, fails: nextFails, wounds: nextWounds } };
}

/** firstCatch.set — 첫 경험 보장을 초기 상태 또는 비활성화로 설정한다 */
function setFirstCatch(state: GameState, args: Record<string, unknown>): GameState | null {
  if (typeof args.reset !== 'boolean') return null;
  return { ...state, firstCatch: args.reset ? newFirstCatch() : endedFirstCatch() };
}

/** tutorial.set — 본 튜토리얼 목록에 지정 항목(또는 전체)을 추가·제거한다 */
function setTutorial(state: GameState, args: Record<string, unknown>): GameState | null {
  const id = args.id;
  const seen = args.seen;
  if (typeof seen !== 'boolean') return null;
  if (id !== 'all' && !isTutorialId(id)) return null;
  const targets: readonly TutorialId[] = id === 'all' ? TUTORIAL_IDS : [id];
  const tutorials = seen
    ? [...state.tutorials, ...targets.filter(t => !state.tutorials.includes(t))]
    : state.tutorials.filter(t => !targets.includes(t));
  return { ...state, tutorials };
}

/** bag.clear — 가방 비우기(includeLocked가 false면 잠금 개체 유지) */
function clearBag(state: GameState, args: Record<string, unknown>): GameState | null {
  if (args.includeLocked !== undefined && typeof args.includeLocked !== 'boolean') return null;
  const includeLocked = args.includeLocked === true;
  const bag = includeLocked ? [] : state.bag.filter(i => i.locked);
  const kept = new Set(bag.map(i => i.uid));
  const removed = new Set(state.bag.filter(i => !kept.has(i.uid)).map(i => i.uid));
  const autoLockedIds = removed.size > 0 ? pruneAutoLockedIds(state.autoLockedIds, removed) : state.autoLockedIds;
  return { ...state, bag, autoLockedIds };
}

/** bag.fillBoundary — 현재 가방 상한 기준 cap-1 또는 cap 마리까지 채운다(lockedFull은 전부 잠금) */
function fillBagBoundary(
  state: GameState, args: Record<string, unknown>, now: string, newUid: () => string,
): GameState | null {
  const mode = args.mode;
  if (mode !== 'almostFull' && mode !== 'exactFull' && mode !== 'lockedFull') return null;
  let pool: readonly Fish[];
  if (args.spotId !== undefined) {
    if (typeof args.spotId !== 'string' || !spotById(args.spotId as SpotId)) return null;
    pool = FISH.filter(f => f.spot === args.spotId);
    if (pool.length === 0) return null;
  } else {
    const pond = FISH.filter(f => f.spot === 'pond');
    pool = pond.length > 0 ? pond : FISH;
  }

  const ctx = createPlayerContext({
    state,
    guild: NO_GUILD_EFFECTS,
    now,
    achievements: achievementBonusesOf(state),
  });
  const cap = bagCapacityOf(ctx, 0).value;
  const target = mode === 'almostFull' ? Math.max(0, cap - 1) : cap;
  const lockAll = mode === 'lockedFull';

  let bag: FishInstance[] = lockAll
    ? state.bag.map(i => (i.locked ? i : { ...i, locked: true }))
    : [...state.bag];
  let autoLockedIds = state.autoLockedIds;
  if (bag.length > target) {
    const removed = new Set(bag.slice(target).map(i => i.uid));
    bag = bag.slice(0, target);
    autoLockedIds = pruneAutoLockedIds(autoLockedIds, removed);
  }
  const need = target - bag.length;
  for (let i = 0; i < need; i++) {
    const fish = pool[i % pool.length];
    const size = Math.round(sizeParams(fish).mean * 10) / 10;
    const inst = makeInstance(fish, { form: 'normal', size }, {
      uid: newUid(), now, spot: fish.spot, judgment: 'normal',
    });
    bag.push(lockAll ? { ...inst, locked: true } : inst);
  }
  return { ...state, bag, autoLockedIds };
}

/** exhibit.set — 전시대 3칸 채우기 또는 비우기 */
function setExhibit(
  state: GameState, args: Record<string, unknown>, now: string, newUid: () => string,
): GameState | null {
  const mode = args.mode;
  if (mode !== 'fill3' && mode !== 'clear') return null;
  if (mode === 'clear') return { ...state, exhibit: [] };

  const legendaries = FISH.filter(f => f.rarity === 'legendary');
  const pool = legendaries.length >= EXHIBIT_SLOTS ? legendaries : FISH;
  const exhibit: FishInstance[] = [];
  for (let slot = 0; slot < EXHIBIT_SLOTS; slot++) {
    const existing = state.exhibit[slot];
    if (existing) {
      exhibit[slot] = existing;
      continue;
    }
    const fish = pool[slot % pool.length];
    const size = bigSizeFor(fish);
    exhibit[slot] = makeInstance(fish, { form: 'normal', size }, {
      uid: newUid(), now, spot: fish.spot, judgment: 'perfect',
    });
  }
  return { ...state, exhibit };
}

/** fortune.set — 오늘의 운세를 지정 점괘로 설정한다 */
function setFortune(state: GameState, args: Record<string, unknown>, now: string, today: string): GameState | null {
  const parsed = parseFortuneSetArgs(args);
  if (!parsed) return null;
  const day = resolveGameDay(now, today);
  const score = parsed.score ?? fortuneScoreOf({ day, kind: parsed.kind, index: parsed.index });
  return { ...state, fortune: { day, kind: parsed.kind, index: parsed.index, score } };
}

/** 명령 하나를 적용한다. 모르는 명령·잘못된 인자는 null(= bad-request) */
export function reduceDebug(
  state: GameState,
  command: string,
  args: Record<string, unknown>,
  today: string,
  now: string = new Date().toISOString(),
  newUid: () => string = () => crypto.randomUUID(),
): GameState | null {
  if (isDebugTableCommand(command)) {
    if (command === 'bounty.resetToday' && parseBountyResetKind(args) === null) return null;
    return state;
  }
  switch (command) {
    case 'stats.set':
      return setStats(state, args);
    case 'dex.completeZone': {
      const zone = zoneArg(args);
      return zone ? completeZoneDex(state, zone, today) : null;
    }
    case 'dex.fill':
      return fillDex(state, args, today);
    case 'dex.reset':
      return resetDex(state, args);
    case 'named.unlock':
      return setNamed(state, args, true, today);
    case 'named.reset':
      return setNamed(state, args, false, today);
    case 'items.grant':
      return grantItems(state, args);
    case 'cooking.finish':
      return finishCooking(state, now);
    case 'cooking.set':
      return setCooking(state, args, now);
    case 'slots.set':
      return setSlots(state, args, now);
    case 'artifact.set':
      return setArtifact(state, args);
    case 'hat.set':
      return setHat(state, args);
    case 'outfit.set':
      return setOutfit(state, args);
    case 'costume.set':
      return setCostume(state, args);
    case 'boatSkin.set':
      return setBoatSkin(state, args);
    case 'look.set':
      return setLook(state, args);
    case 'potion.set':
      return setPotion(state, args, now, today);
    case 'baitRefund.set':
      return setBaitRefund(state, args);
    case 'pity.set':
      return setPity(state, args);
    case 'namedPity.set':
      return setNamedPity(state, args, now, today);
    case 'firstCatch.set':
      return setFirstCatch(state, args);
    case 'tutorial.set':
      return setTutorial(state, args);
    case 'coupons.clearStatic':
      return { ...state, coupons: [] };
    case 'achievement.setCounter':
      return setAchievementCounter(state, args);
    case 'achievement.resetCounters':
      return resetAchievementCounters(state, args);
    case 'achievement.evaluate':
      return evaluateDebugAchievements(state, args);
    case 'bag.spawn':
      return spawnBagFish(state, args, now, newUid);
    case 'bag.clear':
      return clearBag(state, args);
    case 'bag.fillBoundary':
      return fillBagBoundary(state, args, now, newUid);
    case 'exhibit.set':
      return setExhibit(state, args, now, newUid);
    case 'bounty.grantMaterial': {
      const art = typeof args.artifact === 'string' ? artifactById(args.artifact) : undefined;
      const count = args.count === undefined ? 1 : args.count; // 개수를 주지 않으면 1개
      if (!art || typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return null;
      return addItem(state, art.materialId, count);
    }
    case 'fortune.set':
      return setFortune(state, args, now, today);
    case 'snapshot.restore':
      return restoreSnapshot(args, newUid);
    default:
      return null;
  }
}
